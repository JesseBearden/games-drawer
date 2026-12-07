/** The minute counts that go to CloudWatch (metrics.ts): who counts, what's sent, and how. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { GAME_IDS, PROTOCOL_VERSION, parseClientMessage } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { cloudSenders } from '../src/cloud';
import { MemoryLog } from '../src/eventlog';
import { RoomManager } from '../src/manager';
import {
  CloudWatchPublisher,
  DayDevices,
  devicesInLogs,
  METRICS_NAMESPACE,
  minuteMetrics,
  OLD_METRICS_NAMESPACE,
  putMetricDataBody,
  startMinuteMetrics,
  takesNewTables,
  type CensusEntry,
  type MetricDatum,
} from '../src/metrics';
import { CloudWatchLogsSink } from '../src/problems';
import { devicePseudonym, type Conn } from '../src/room';
import { startGameServer } from '../src/server';

const DEV_A = 'a'.repeat(32);
const DEV_B = 'b'.repeat(32);

function table() {
  const clock = { now: Date.parse('2026-11-26T15:00:00Z') };
  const log = new MemoryLog();
  const seen: string[] = [];
  const mgr = new RoomManager({
    now: () => clock.now,
    log,
    moderator: new ChatModerator(),
    emptyRoomMs: 3_600_000,
    idleRoomMs: 3_600_000,
    maxPrivateRooms: 10,
    chatHistorySize: 10,
    seen: (key) => seen.push(key),
  });
  const open = () => {
    const made = mgr.resolve({ kind: 'create-private' }, 'starter');
    if (!made.ok) throw new Error(made.code);
    return made.room;
  };
  return { clock, log, seen, mgr, open };
}

const conn = (over: Partial<Conn> = {}): Conn => ({ send() {}, close() {}, ...over });

describe('who counts', () => {
  it('a device at a table once, however many tabs; someone away or automated not at all', () => {
    const t = table();
    const room = t.open();
    room.join(conn({ kind: 'phone' }), 's1', 'Mom', 'phone', DEV_A);
    room.join(conn({ kind: 'phone' }), 's2', 'Mom again', 'desktop', DEV_A); // a second tab on the same device
    room.join(conn({ kind: 'tablet' }), 's3', 'Liz', 'phone'); // no device number (storage off): counted by seat
    room.join(conn({ test: true }), 's4', 'Robot', 'desktop', DEV_B);
    const away = conn();
    room.join(away, 's5', 'Dad', 'phone', 'c'.repeat(32));
    room.disconnect('s5', away, 'disconnect');

    const people = t.mgr.census();
    expect(people).toHaveLength(3);
    expect(new Set(people.map((p) => p.key)).size).toBe(2);
    expect(people.every((p) => p.game === 'lobby' && p.table === room.code)).toBe(true);
    const sent = minuteMetrics(people);
    expect(sent.find((d) => d.name === 'People' && !d.dims)?.value).toBe(2);
    expect(sent.find((d) => d.dims?.Game === 'lobby')?.value).toBe(2);
    expect(sent.find((d) => d.dims?.Kind === 'phone')?.value).toBe(1);
    expect(sent.find((d) => d.dims?.Kind === 'tablet')?.value).toBe(1);
    expect(sent.find((d) => d.dims?.Kind === 'computer')).toBeUndefined();
    expect(sent.find((d) => d.name === 'Tables')?.value).toBe(1);
  });

  it('marks test joins in the log, notes the kind of device, and only counts the rest toward the day', () => {
    const t = table();
    const room = t.open();
    room.join(conn({ kind: 'tablet' }), 's1', 'Mom', 'phone', DEV_A);
    room.join(conn({ test: true }), 's2', 'Robot', 'desktop', DEV_B);
    const joins = t.log.events.filter((e) => e.type === 'join');
    expect(joins.map((e) => e.test ?? false)).toEqual([false, true]);
    expect(joins[0].did).toMatch(/^[0-9a-f]{16}$/);
    expect(joins[0].kind).toBe('tablet');
    expect(joins[1]).not.toHaveProperty('kind');
    expect(t.seen).toEqual([joins[0].did]);
  });

  it('counts each person under the game their table is playing', () => {
    const t = table();
    const room = t.open();
    room.join(conn(), 's1', 'Mom', 'phone', DEV_A);
    room.handle('s1', { t: 'pick', game: 'tanks' });
    room.handle('s1', { t: 'ready', ready: true });
    expect(room.game?.id).toBe('tanks');
    expect(t.mgr.census().map((p) => p.game)).toEqual(['tanks']);
  });

  it('counts a table once however many are at it', () => {
    const t = table();
    const a = t.open();
    const b = t.open();
    a.join(conn(), 's1', 'Mom', 'phone', DEV_A);
    a.join(conn(), 's2', 'Liz', 'phone', DEV_B);
    b.join(conn(), 's3', 'Dad', 'phone', 'c'.repeat(32));
    t.open(); // nobody at it yet: not counted
    expect(minuteMetrics(t.mgr.census()).find((d) => d.name === 'Tables')?.value).toBe(2);
  });

  it('knows who is in voice, and who goes through the relay to someone still in it', () => {
    const t = table();
    const room = t.open();
    room.join(conn(), 's1', 'Mom', 'phone', DEV_A);
    room.join(conn(), 's2', 'Liz', 'phone', DEV_B);
    room.handle('s1', { t: 'voice', join: true });
    room.handle('s2', { t: 'voice', join: true });
    const liz = room.players.get('s2')!.alias;
    room.handle('s1', { t: 'voice-route', to: liz, route: 'relayed' });
    const mom = devicePseudonym(DEV_A);
    const byName = () => Object.fromEntries(t.mgr.census().map((p) => [p.key === mom ? 'mom' : 'liz', p]));
    expect(byName().mom).toMatchObject({ inVoice: true, relayed: true });
    expect(byName().liz).toMatchObject({ inVoice: true, relayed: false });

    // A new route replaces the old one (the link was restarted and went direct).
    room.handle('s1', { t: 'voice-route', to: liz, route: 'direct' });
    expect(byName().mom.relayed).toBe(false);
    room.handle('s1', { t: 'voice-route', to: liz, route: 'relayed' });
    // Liz leaving voice ends Mom's relayed link; Mom leaving forgets her routes.
    room.handle('s2', { t: 'voice', join: false });
    expect(byName().mom.relayed).toBe(false);
    room.handle('s2', { t: 'voice', join: true });
    expect(byName().mom.relayed).toBe(true);
    room.handle('s1', { t: 'voice', join: false });
    room.handle('s1', { t: 'voice', join: true });
    expect(byName().mom.relayed).toBe(false);
  });
});

describe('what a minute sends', () => {
  const entry = (key: string, game: CensusEntry['game'], inVoice = false, relayed = false, o: Partial<CensusEntry> = {}): CensusEntry => ({
    key,
    table: 'BCDFGH',
    game,
    kind: null,
    inVoice,
    relayed,
    ...o,
  });

  it('leaves zeros out (the user, 2026-11-26), and sends nothing at all for nobody', () => {
    expect(minuteMetrics([])).toEqual([]);
    const sent = minuteMetrics([
      entry('a', 'hearts', true, false, { kind: 'phone', table: 'BBBBBB' }),
      entry('b', 'hearts', false, false, { kind: 'computer', table: 'BBBBBB' }),
      entry('a', 'tanks', true, true, { kind: 'phone', table: 'CCCCCC' }),
    ]);
    expect(sent).toEqual([
      { name: 'People', value: 2 },
      { name: 'People', value: 1, dims: { Game: 'tanks' } },
      { name: 'People', value: 2, dims: { Game: 'hearts' } },
      { name: 'People', value: 1, dims: { Kind: 'phone' } },
      { name: 'People', value: 1, dims: { Kind: 'computer' } },
      { name: 'InVoice', value: 1 },
      { name: 'OnRelay', value: 1 },
      { name: 'Tables', value: 2 },
    ]);
    // DevicesToday is gone (the user, 2026-12-06): the day's devices go once, as DevicesPerDay.
    expect(sent.find((d) => d.name === 'DevicesToday')).toBeUndefined();
    expect(sent.every((d) => d.value > 0)).toBe(true);
  });

  it('has a Game value for every game and the lobby, River Game among them', () => {
    const everyone = [...GAME_IDS, 'lobby' as const].map((g, i) => entry(String(i), g));
    const games = minuteMetrics(everyone).filter((d) => d.dims?.Game);
    expect(games).toHaveLength(GAME_IDS.length + 1);
    expect(games.map((d) => d.dims!.Game)).toContain('river');
  });

  it('is CloudWatch’s PutMetricData, form-encoded, in the new namespace, with each number’s unit', () => {
    const at = new Date('2026-11-26T15:04:00Z');
    const body = new URLSearchParams(
      putMetricDataBody(
        METRICS_NAMESPACE,
        [
          { name: 'People', value: 3, dims: { Game: 'threethirteen' } },
          { name: 'DevicesPerDay', value: 9, at: new Date('2026-11-25T20:00:00Z') },
          { name: 'CPU', value: 12.5, unit: 'Percent', dims: { Box: 'a' } },
        ],
        at,
      ),
    );
    expect(Object.fromEntries(body)).toEqual({
      Action: 'PutMetricData',
      Version: '2010-08-01',
      Namespace: 'GamesDrawer2',
      'MetricData.member.1.MetricName': 'People',
      'MetricData.member.1.Value': '3',
      'MetricData.member.1.Unit': 'Count',
      'MetricData.member.1.Timestamp': '2026-11-26T15:04:00.000Z',
      'MetricData.member.1.Dimensions.member.1.Name': 'Game',
      'MetricData.member.1.Dimensions.member.1.Value': 'threethirteen',
      'MetricData.member.2.MetricName': 'DevicesPerDay',
      'MetricData.member.2.Value': '9',
      'MetricData.member.2.Unit': 'Count',
      'MetricData.member.2.Timestamp': '2026-11-25T20:00:00.000Z',
      'MetricData.member.3.MetricName': 'CPU',
      'MetricData.member.3.Value': '12.5',
      'MetricData.member.3.Unit': 'Percent',
      'MetricData.member.3.Timestamp': '2026-11-26T15:04:00.000Z',
      'MetricData.member.3.Dimensions.member.1.Name': 'Box',
      'MetricData.member.3.Dimensions.member.1.Value': 'a',
    });
  });

  it('goes to the region’s CloudWatch, signed with the box’s role, and says why when refused', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let status = 200;
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(status === 200 ? '<PutMetricDataResponse/>' : '<ErrorResponse><Error><Code>AccessDenied</Code></Error></ErrorResponse>', { status });
    }) as unknown as typeof fetch;
    const cw = new CloudWatchPublisher({
      region: 'us-east-2',
      fetch: fetchFn,
      credentials: async () => ({ accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret', sessionToken: 'token' }),
      now: () => new Date('2026-11-26T15:04:02Z'),
    });
    await cw.put([{ name: 'People', value: 1 }], new Date('2026-11-26T15:04:00Z'));
    expect(calls[0].url).toBe('https://monitoring.us-east-2.amazonaws.com/');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261126\/us-east-2\/monitoring\/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-security-token, Signature=[0-9a-f]{64}$/);
    expect(headers['x-amz-security-token']).toBe('token');
    expect(String(calls[0].init.body)).toContain('Namespace=GamesDrawer2&');
    status = 403;
    await expect(cw.put([{ name: 'People', value: 1 }], new Date())).rejects.toThrow('CloudWatch 403 AccessDenied');
  });

  it('uses the namespace the box’s role is allowed to write to (and the old one stays allowed)', () => {
    const stack = fs.readFileSync(path.resolve(__dirname, '../../../infra/lib/stack.ts'), 'utf8');
    expect(METRICS_NAMESPACE).toBe('GamesDrawer2');
    expect(stack).toContain(`export const METRICS_NAMESPACE = '${METRICS_NAMESPACE}';`);
    expect(stack).toContain(`export const OLD_METRICS_NAMESPACE = '${OLD_METRICS_NAMESPACE}';`);
  });
});

describe('different devices each day (Pacific days)', () => {
  it('starts again at midnight Pacific, handing over the day that ended once', () => {
    // 2026-11-26 23:58 in Los Angeles is 07:58 UTC on the 27th.
    const clock = { now: Date.parse('2026-11-27T07:58:00Z') };
    const d = new DayDevices(() => clock.now);
    d.add('a');
    d.add('b');
    d.add('a');
    expect(d.count()).toBe(2);
    // Midnight UTC came and went hours ago: still the same day.
    expect(d.takeFinishedDay()).toBeNull();
    clock.now = Date.parse('2026-11-27T08:00:02Z');
    expect(d.takeFinishedDay()).toEqual({ day: '2026-11-26', count: 2 });
    expect(d.takeFinishedDay()).toBeNull();
    expect(d.count()).toBe(0);
    // A seed read from yesterday's logs that finishes after midnight is dropped.
    d.addFromDay('2026-11-26', ['x', 'y']);
    expect(d.count()).toBe(0);
    d.addFromDay('2026-11-27', ['x', 'y']);
    expect(d.count()).toBe(2);
  });

  it('gets both clock changes right: a 23-hour day in March and a 25-hour one in November', () => {
    // March 8, 2026: midnight is 08:00 UTC (still standard time); the next midnight is 07:00 UTC.
    const clock = { now: Date.parse('2026-03-08T08:00:00Z') };
    const d = new DayDevices(() => clock.now);
    d.add('a');
    clock.now = Date.parse('2026-03-09T06:59:59Z');
    d.add('b');
    expect(d.takeFinishedDay()).toBeNull();
    clock.now = Date.parse('2026-03-09T07:00:00Z');
    expect(d.takeFinishedDay()).toEqual({ day: '2026-03-08', count: 2 });

    // November 1, 2026: midnight is 07:00 UTC (daylight time); the next midnight is 08:00 UTC.
    clock.now = Date.parse('2026-11-01T07:00:00Z');
    d.takeFinishedDay();
    d.add('c');
    clock.now = Date.parse('2026-11-02T07:59:59Z'); // 11:59 pm Pacific, 25 hours in
    d.add('d');
    expect(d.takeFinishedDay()).toBeNull();
    clock.now = Date.parse('2026-11-02T08:00:00Z');
    expect(d.takeFinishedDay()).toEqual({ day: '2026-11-01', count: 2 });
  });

  it('picks up the day so far from every box’s join lines, in both UTC files the day spans, skipping tests and other days', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-metrics-'));
    try {
      fs.mkdirSync(path.join(dir, 'box1'));
      fs.mkdirSync(path.join(dir, 'box2'));
      const line = (at: string, o: object) => JSON.stringify({ id: 'x', at, ...o });
      // Pacific November 26 runs from 08:00 UTC on the 26th to 08:00 UTC on the 27th.
      const in26 = '2026-11-26T10:00:00.000Z';
      fs.writeFileSync(
        path.join(dir, 'box1', 'events-2026-11-26.jsonl'),
        [
          line(in26, { type: 'join', pid: 'p1', did: 'd1' }),
          line(in26, { type: 'join', pid: 'p2' }),
          line(in26, { type: 'join', pid: 'p3', did: 'd9', test: true }),
          line(in26, { type: 'game_session', pid: 'p4' }),
          line('2026-11-26T07:59:00.000Z', { type: 'join', pid: 'p7', did: 'd7' }), // the 25th, Pacific
          '{"type":"join","pi',
        ].join('\n'),
      );
      // The evening of the 26th, Pacific, is in the 27th's file.
      fs.writeFileSync(
        path.join(dir, 'box2', 'events-2026-11-27.jsonl'),
        [line('2026-11-27T05:00:00.000Z', { type: 'join', pid: 'p5', did: 'd1' }), line('2026-11-27T06:00:00.000Z', { type: 'join', pid: 'p8', did: 'd8' }), line('2026-11-27T09:00:00.000Z', { type: 'join', pid: 'p6', did: 'd6' })].join('\n') + '\n',
      );
      expect([...(await devicesInLogs([dir], '2026-11-26'))].sort()).toEqual(['d1', 'd8', 'p:p2']);
      expect(await devicesInLogs([path.join(dir, 'missing')], '2026-11-26')).toEqual(new Set());
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('only the live site sends', () => {
  it('a box the fleet sends new tables to, even a canary’s share; not staging, nor a new box before the fleet says', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-fleet-'));
    try {
      const file = path.join(dir, 'fleet-map.json');
      expect(takesNewTables(file, 'b')).toBe(false); // no map yet
      const map = (newTables: [string, number][]) => fs.writeFileSync(file, JSON.stringify({ boxes: { a: '10.0.0.1', b: '10.0.0.2' }, newTables, staging: 'b' }));
      map([['a', 90], ['b', 10]]);
      expect(takesNewTables(file, 'b')).toBe(true);
      map([['a', 100]]);
      expect(takesNewTables(file, 'a')).toBe(true);
      expect(takesNewTables(file, 'b')).toBe(false); // staging shows b, but the site's tables go to a
      fs.writeFileSync(file, '{"newTa');
      expect(takesNewTables(file, 'a')).toBe(false);
      expect(takesNewTables(undefined, undefined)).toBe(true); // a server on its own
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the minute timer', () => {
  afterEach(() => vi.useRealTimers());

  const person = (key: string, game: CensusEntry['game'] = 'jigsaw'): CensusEntry => ({ key, table: 'BCDFGH', game, kind: 'computer', inVoice: false, relayed: false });
  const cpu: MetricDatum = { name: 'CPU', value: 3, unit: 'Percent', dims: { Box: 'a' } };

  function run(start: string, census: () => CensusEntry[], o: { live?: () => boolean; health?: () => Promise<MetricDatum[]> } = {}) {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(start));
    const sent: { data: readonly MetricDatum[]; at: Date }[] = [];
    let fail = false;
    const log = new MemoryLog();
    const devices = new DayDevices();
    const stop = startMinuteMetrics({
      publisher: {
        put: async (data, at) => {
          sent.push({ data, at });
          if (fail) throw new Error('CloudWatch 403 AccessDenied');
        },
      },
      census,
      devices,
      log,
      live: o.live,
      health: o.health,
    });
    return { sent, log, devices, stop, failing: (f: boolean) => (fail = f) };
  }

  it('sends once a minute, stamped with the minute’s start, and nothing while nobody’s there', async () => {
    let people: CensusEntry[] = [];
    const r = run('2026-11-26T15:04:30Z', () => people);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.sent).toEqual([]);
    people = [person('a')];
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0].at.toISOString()).toBe('2026-11-26T15:06:00.000Z');
    expect(r.sent[0].data).toContainEqual({ name: 'People', value: 1, dims: { Game: 'jigsaw' } });
    expect(r.sent[0].data).toContainEqual({ name: 'Tables', value: 1 });
    expect(r.sent[0].data.find((d) => d.name === 'DevicesToday')).toBeUndefined();
    expect(r.devices.count()).toBe(1);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(r.sent.map((s) => s.at.getUTCMinutes())).toEqual([6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    r.stop();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(r.sent).toHaveLength(11);
  });

  it('sends the box’s health every minute, with nobody there too, in the same one request', async () => {
    let people: CensusEntry[] = [];
    const r = run('2026-11-26T15:04:30Z', () => people, { health: async () => [cpu] });
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(r.sent.map((s) => s.data)).toEqual([[cpu], [cpu], [cpu]]);
    people = [person('a')];
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.sent).toHaveLength(4);
    expect(r.sent[3].data).toContainEqual({ name: 'People', value: 1 });
    expect(r.sent[3].data).toContainEqual(cpu);
    r.stop();
  });

  it('still sends the counts if the health numbers can’t be had', async () => {
    const r = run('2026-11-26T15:04:30Z', () => [person('a')], { health: async () => Promise.reject(new Error('no /proc')) });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0].data).toContainEqual({ name: 'People', value: 1 });
    spy.mockRestore();
    r.stop();
  });

  it('sends nothing at all from a box that isn’t live (staging), not even health, and starts once it is', async () => {
    let live = false;
    const health = vi.fn(async () => [cpu]);
    const r = run('2026-11-26T15:04:30Z', () => [person('a')], { live: () => live, health });
    await vi.advanceTimersByTimeAsync(20 * 60_000);
    expect(r.sent).toEqual([]);
    expect(health).not.toHaveBeenCalled();
    expect(r.devices.count()).toBe(0);
    live = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.sent).toHaveLength(1);
    expect(r.sent[0].at.toISOString()).toBe('2026-11-26T15:25:00.000Z');
    expect(r.sent[0].data).toContainEqual(cpu);
    r.stop();
  });

  it('sends the Pacific day that ended just after midnight Pacific, stamped at its noon, even with nobody there', async () => {
    // 11:58 pm on November 26 in Los Angeles.
    let people: CensusEntry[] = [person('a', 'hearts')];
    const r = run('2026-11-27T07:58:30Z', () => people);
    r.devices.add('b');
    await vi.advanceTimersByTimeAsync(60_000);
    people = [];
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    const perDay = r.sent.flatMap((s) => s.data.filter((d) => d.name === 'DevicesPerDay'));
    // Noon Pacific (standard time) is 20:00 UTC.
    expect(perDay).toEqual([{ name: 'DevicesPerDay', value: 2, at: new Date('2026-11-26T20:00:00Z') }]);
    expect(r.sent.at(-1)!.data).toEqual(perDay);
    expect(r.sent.at(-1)!.at.toISOString()).toBe('2026-11-27T08:00:00.000Z');
    r.stop();
  });

  it('logs a failing send at most once an hour, and carries on', async () => {
    const r = run('2026-11-26T15:04:30Z', () => [person('a', 'lobby')]);
    r.failing(true);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(r.sent).toHaveLength(30);
    expect(r.log.events.filter((e) => e.type === 'metrics_failed')).toHaveLength(1);
    spy.mockRestore();
    r.stop();
  });
});

describe('automated tests and the staging site', () => {
  it('a browser run by a program says so when it joins', () => {
    const hello = { t: 'hello', v: PROTOCOL_VERSION, session: null, name: 'x', room: { kind: 'create-private' }, device: 'desktop' };
    expect(parseClientMessage(JSON.stringify({ ...hello, auto: true }))).toMatchObject({ auto: true });
    expect(parseClientMessage(JSON.stringify({ ...hello, auto: 'yes' }))).not.toHaveProperty('auto');
  });

  it('are left out of the counts on a real server; everyone else is counted with their kind of device', async () => {
    const server = await startGameServer({
      port: 0,
      host: '127.0.0.1',
      production: false,
      clientDist: '',
      log: new MemoryLog(),
      emptyRoomMs: 60_000,
      maxPrivateRooms: 10,
      sessionSecret: 'test-secret',
      allowedOrigins: ['https://example.com', 'https://staging.example.com'],
      trustProxy: false,
      autoTick: false,
      metrics: { put: async () => {} },
    });
    const sockets: WebSocket[] = [];
    try {
      const join = async (origin: string, extra: object = {}) => {
        const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { headers: { origin } });
        sockets.push(ws);
        await new Promise((resolve, reject) => {
          ws.once('open', resolve);
          ws.once('error', reject);
        });
        const welcomed = new Promise((resolve) => ws.on('message', (d) => JSON.parse(d.toString()).t === 'welcome' && resolve(null)));
        ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, session: null, name: 'Tester', room: { kind: 'create-private' }, device: 'desktop', ...extra }));
        await welcomed;
      };
      await join('https://example.com', { deviceId: DEV_A, kind: 'tablet' });
      await join('https://staging.example.com', { deviceId: DEV_B, kind: 'phone' });
      await join('https://example.com', { deviceId: 'c'.repeat(32), auto: true, kind: 'phone' });
      expect(server.manager.rooms.size).toBe(3);
      expect(server.manager.census()).toEqual([expect.objectContaining({ kind: 'tablet', game: 'lobby' })]);
    } finally {
      for (const ws of sockets) ws.close();
      await server.close();
    }
  });
});

describe('local runs and the browser tests (METRICS unset)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('have nowhere to send anything; METRICS=cloudwatch sends counts and problems to the box’s region', () => {
    expect(cloudSenders({})).toEqual({});
    expect(cloudSenders({ METRICS: 'off' })).toEqual({});
    expect(() => cloudSenders({ METRICS: 'yes' })).toThrow('METRICS must be cloudwatch or off.');
    const on = cloudSenders({ METRICS: 'cloudwatch', METRICS_REGION: 'us-east-2' }, { slot: 'a', release: 'abcdef1234567' });
    expect(on.metrics).toBeInstanceOf(CloudWatchPublisher);
    expect(on.problems).toBeInstanceOf(CloudWatchLogsSink);
  });

  it('never try to reach AWS: a whole visit, a problem report and a crash on a real server make no request at all', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const senders = cloudSenders({});
    const server = await startGameServer({
      port: 0,
      host: '127.0.0.1',
      production: false,
      clientDist: '',
      log: new MemoryLog(),
      emptyRoomMs: 60_000,
      maxPrivateRooms: 10,
      sessionSecret: 'test-secret',
      allowedOrigins: null,
      trustProxy: false,
      autoTick: false,
      metrics: senders.metrics,
      problems: senders.problems,
      metricsLive: () => true,
    });
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { headers: { 'user-agent': 'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) Version/17.4 Mobile/15E148 Safari/604.1' } });
    try {
      await new Promise((resolve, reject) => {
        ws.once('open', resolve);
        ws.once('error', reject);
      });
      const welcomed = new Promise((resolve) => ws.on('message', (d) => JSON.parse(d.toString()).t === 'welcome' && resolve(null)));
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, session: null, name: 'Mom', room: { kind: 'create-private' }, device: 'phone', kind: 'tablet', deviceId: DEV_A }));
      await welcomed;
      ws.send(JSON.stringify({ t: 'problem', what: 'page-error', detail: 'TypeError: x is undefined', where: 'index-abc.js:1:200' }));
      await new Promise((r) => setTimeout(r, 50));
      server.problems.server('crash', { detail: new Error('boom') });
      await server.problems.flush();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      ws.close();
      await server.close();
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
