/** The problem feed (problems.ts): what goes in a line, what never does, and how few a browser sends. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { parseClientMessage, PROBLEM_REPORTS_PER_DAY, PROTOCOL_VERSION, scrubProblemText, withoutKnown } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import type { JigsawGame } from '../src/games/jigsaw';
import { RoomManager } from '../src/manager';
import { PuzzleStore } from '../src/puzzleStore';
import { browserOf, CloudWatchLogsSink, PROBLEM_LIMITS, PROBLEM_LOG_GROUP, ProblemFeed, problemStreamName, whereIn, type ProblemSink } from '../src/problems';
import { personKey } from '../src/metrics';
import { devicePseudonym, type Conn } from '../src/room';
import { startGameServer } from '../src/server';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

type Sent = { at: number; line: string };

function feed(o: { live?: () => boolean; now?: () => number; failing?: boolean } = {}) {
  const sent: Sent[] = [];
  let fail = !!o.failing;
  const sink: ProblemSink = {
    put: async (lines) => {
      if (fail) throw new Error('CloudWatch Logs 400 AccessDeniedException');
      sent.push(...lines);
    },
  };
  const log = new MemoryLog();
  const f = new ProblemFeed({ sink, live: o.live ?? (() => true), release: 'abcdef1234567890', box: 'a', log, now: o.now });
  const lines = () => sent.map((s) => JSON.parse(s.line) as Record<string, unknown>);
  return { f, sent, lines, log, failing: (v: boolean) => (fail = v) };
}

const conn = (over: Partial<Conn> = {}): Conn => ({ send() {}, close() {}, kind: 'phone', browser: 'Safari 17.4', ...over });

afterEach(() => vi.useRealTimers());

describe('an error’s words, made safe to send', () => {
  it('takes out anything quoted, addresses, codes, device numbers and long numbers', () => {
    expect(scrubProblemText(`Cannot read properties of undefined (reading 'name')`)).toBe('Cannot read properties of undefined (reading …)');
    expect(scrubProblemText('Unexpected token "Mom said hi" in JSON')).toBe('Unexpected token … in JSON');
    expect(scrubProblemText('Failed to fetch https://gamesdrawer.com/r/BCDFGH?i=abc123')).toBe('Failed to fetch …');
    expect(scrubProblemText('Table BCDFGH is gone')).toBe('Table … is gone');
    expect(scrubProblemText('device aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa failed')).toBe('device … failed');
    expect(scrubProblemText('from 203.0.113.7 and 2001:db8::1 refused')).toBe('from … and … refused');
    expect(scrubProblemText('mail liz@example.com now')).toBe('mail … now');
    expect(scrubProblemText('order 1234567 lost')).toBe('order … lost');
    expect(scrubProblemText('token a1b2c3d4e5f6g7h8i9 bad')).toBe('token … bad');
    expect(scrubProblemText('The words "were cut off here and')).toBe('The words …');
    // Ordinary words with apostrophes stay.
    expect(scrubProblemText("Can't play: it's not your turn")).toBe("Can't play: it's not your turn");
    expect(scrubProblemText('x'.repeat(500)).length).toBeLessThanOrEqual(160);
    expect(scrubProblemText('a\u0000b\nc')).toBe('a b c');
  });

  it('takes out the names at the table and what was said there, whole words, any capitals', () => {
    expect(withoutKnown('Cannot find Mom in seat; mommy is fine', ['Mom'])).toBe('Cannot find … in seat; mommy is fine');
    expect(withoutKnown('LIZ left', ['Liz'])).toBe('… left');
    expect(withoutKnown('Zoë (2) went', ['Zoë (2)'])).toBe('… went');
    expect(withoutKnown('a b', ['a'])).toBe('a b'); // one letter: too short to be sure it's a name
  });

  it('names the browser and its version only, nothing else of its user agent', () => {
    expect(browserOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1')).toBe('Safari 17.4');
    expect(browserOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('Chrome 131');
    expect(browserOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge 131');
    expect(browserOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1')).toBe('Chrome for iOS 131');
    expect(browserOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15')).toBe('Firefox for iOS 133');
    expect(browserOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 EdgiOS/131.0 Mobile/15E148 Safari/605.1.15')).toBe('Edge for iOS 131');
    expect(browserOf('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0')).toBe('Edge 131');
    expect(browserOf('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36')).toBe('Samsung Internet 25');
    expect(browserOf('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox 133');
    expect(browserOf('Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS]')).toBe('iOS app 17.4');
    expect(browserOf('curl/8.0')).toBe('Other');
    expect(browserOf(undefined)).toBeNull();
  });

  it('notes which of our files an error came from, not where it is on the disk', () => {
    const err = new Error('boom');
    err.stack = 'Error: boom\n    at Room.handle (/opt/games-drawer/releases/abc/server.mjs:1234:56)\n    at other (node:internal/x:1:1)';
    expect(whereIn(err)).toBe('server.mjs:1234:56');
    expect(whereIn('just words')).toBeUndefined();
  });
});

describe('the feed', () => {
  it('sends one JSON line a problem: what, which game, the kind of device, browser, release and box, and nothing personal', async () => {
    const { f, lines } = feed();
    f.server('table-full', { conn: conn(), game: 'hearts' });
    f.server('server-error', { conn: conn({ kind: 'computer', browser: 'Chrome 131' }), game: 'lobby', detail: new Error('Cannot read "Mom" from BCDFGH') });
    await f.flush();
    expect(lines()).toEqual([
      { what: 'table-full', from: 'server', game: 'hearts', kind: 'phone', browser: 'Safari 17.4', release: 'abcdef123456', box: 'a' },
      expect.objectContaining({ what: 'server-error', game: 'lobby', kind: 'computer', browser: 'Chrome 131', detail: 'Error: Cannot read … from …' }),
    ]);
    f.stop();
  });

  it('sends nothing from automated tests or the staging site, nor from a box that isn’t live', async () => {
    let live = true;
    const { f, sent } = feed({ live: () => live });
    f.server('dropped', { conn: conn({ test: true }) });
    f.server('table-crash', { test: true });
    f.browser({ t: 'problem', what: 'page-error' }, { conn: conn({ test: true }), key: 'd1', game: 'lobby' });
    live = false;
    f.server('site-full');
    f.browser({ t: 'problem', what: 'mic-blocked' }, { conn: conn(), key: 'd2', game: 'lobby' });
    await f.flush();
    expect(sent).toEqual([]);
    f.stop();
  });

  it('keeps nothing at all without somewhere to send it (local runs, the browser tests)', async () => {
    const f = new ProblemFeed({ live: () => true });
    f.server('crash', { detail: new Error('x') });
    f.browser({ t: 'problem', what: 'page-error' }, { conn: conn(), key: 'd1', game: 'lobby' });
    await f.flush();
    expect((f as unknown as { waiting: unknown[] }).waiting).toEqual([]);
    f.stop();
  });

  it('takes a browser’s reports only so many a day from each device, and from each connection', async () => {
    const clock = { now: Date.parse('2026-12-07T18:00:00Z') };
    const { f, lines } = feed({ now: () => clock.now });
    const tab1 = conn();
    for (let i = 0; i < PROBLEM_REPORTS_PER_DAY + 5; i++) f.browser({ t: 'problem', what: 'page-error', detail: `error ${i}` }, { conn: tab1, key: 'd1', game: 'jigsaw' });
    // Another tab on the same device: still the device's few.
    f.browser({ t: 'problem', what: 'page-error' }, { conn: conn(), key: 'd1', game: 'jigsaw' });
    // Another device: its own few.
    f.browser({ t: 'problem', what: 'mic-missing' }, { conn: conn(), key: 'd2', game: 'jigsaw' });
    await f.flush();
    expect(lines().filter((l) => l.what === 'page-error')).toHaveLength(PROBLEM_REPORTS_PER_DAY);
    expect(lines().filter((l) => l.what === 'mic-missing')).toHaveLength(1);
    // A new Pacific day (midnight in Los Angeles is 08:00 UTC): the device may report again.
    clock.now = Date.parse('2026-12-08T08:00:01Z');
    f.browser({ t: 'problem', what: 'page-error', detail: 'again' }, { conn: conn(), key: 'd1', game: 'jigsaw' });
    // But not on a connection that has used its own few.
    f.browser({ t: 'problem', what: 'page-error', detail: 'again' }, { conn: tab1, key: 'd9', game: 'jigsaw' });
    await f.flush();
    expect(lines().filter((l) => l.detail === 'again')).toHaveLength(1);
    expect(PROBLEM_LIMITS.perConnection).toBe(PROBLEM_REPORTS_PER_DAY);
    // The day's device numbers are let go of when it ends, even with no report the next day.
    const held = () => (f as unknown as { perDevice: Map<string, number> }).perDevice;
    expect([...held().keys()]).toEqual(['d1']);
    clock.now = Date.parse('2026-12-09T08:00:05Z');
    await f.flush();
    expect(held().size).toBe(0);
    f.stop();
  });

  it('cleans a browser’s words again, taking out the names at the table and what was said', async () => {
    const { f, lines } = feed();
    f.browser(
      { t: 'problem', what: 'page-error', detail: 'Mom: cannot draw Liz at https://x.example/a', where: 'index-abc.js:1:200', game: 'hearts' },
      { conn: conn(), key: 'd1', game: 'lobby', known: () => ['Mom', 'Liz', 'good game everyone'] },
    );
    await f.flush();
    expect(lines()).toEqual([
      { what: 'page-error', from: 'browser', game: 'hearts', kind: 'phone', browser: 'Safari 17.4', release: 'abcdef123456', box: 'a', detail: '…: cannot draw … at …', where: 'index-abc.js:1:200' },
    ]);
    f.stop();
  });

  it('takes the names at the table out of the server’s own errors too', async () => {
    const { f, lines } = feed();
    f.server('table-crash', { game: 'spades', detail: new Error('No seat for Mom after Liz bid'), known: () => ['Mom', 'Liz'] });
    await f.flush();
    expect(lines()[0]).toMatchObject({ what: 'table-crash', detail: 'Error: No seat for … after … bid' });
    f.stop();
  });

  it('takes no more than its share a minute, and says how many it left out', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T18:00:10Z'));
    const { f, lines } = feed();
    for (let i = 0; i < PROBLEM_LIMITS.perMinute + 25; i++) f.server('dropped', { conn: conn() });
    await f.flush();
    expect(lines().filter((l) => l.what === 'dropped')).toHaveLength(PROBLEM_LIMITS.perMinute);
    expect(lines().find((l) => l.what === 'too-many')).toMatchObject({ n: 25 });
    f.stop();
  });

  it('keeps part of each minute for the server’s own lines: browsers’ reports can’t crowd out a table’s crash', async () => {
    const clock = { now: Date.parse('2026-12-07T18:00:10Z') };
    const { f, lines } = feed({ now: () => clock.now });
    // Many people's pages, each from its own address and device, all reporting at once.
    for (let i = 0; i < 100; i++) f.browser({ t: 'problem', what: 'page-error' }, { conn: conn({ net: `net${i}` }), key: `d${i}`, game: 'hearts' });
    for (let i = 0; i < 5; i++) f.server('table-crash', { game: 'hearts', detail: new Error(`real ${i}`) });
    await f.flush();
    expect(lines().filter((l) => l.what === 'page-error')).toHaveLength(PROBLEM_LIMITS.browsersPerMinute);
    expect(lines().filter((l) => l.what === 'table-crash')).toHaveLength(5);
    expect(lines().find((l) => l.what === 'too-many')).toMatchObject({ n: 100 - PROBLEM_LIMITS.browsersPerMinute });
    expect(PROBLEM_LIMITS.browsersPerMinute).toBeLessThan(PROBLEM_LIMITS.perMinute);
    f.stop();
  });

  it('takes only so many from one address an hour, whatever device numbers its pages make up, and looks no further at the rest', async () => {
    const clock = { now: Date.parse('2026-12-07T18:00:10Z') };
    let liveAsked = 0;
    const { f, lines } = feed({ now: () => clock.now, live: () => (liveAsked++, true) });
    // One person: a new connection and a made-up device number each time, every one from home.
    for (let c = 0; c < 30; c++) {
      const tab = conn({ net: 'home1234' });
      for (let i = 0; i < 50; i++) f.browser({ t: 'problem', what: 'page-error', detail: `junk ${c} ${i}` }, { conn: tab, key: `forged-${c}`, game: 'hearts' });
      clock.now += 1000;
    }
    f.server('table-crash', { game: 'hearts', detail: new Error('real') });
    await f.flush();
    expect(lines().filter((l) => l.what === 'page-error')).toHaveLength(PROBLEM_LIMITS.perAddressPerHour);
    expect(lines().filter((l) => l.what === 'table-crash')).toHaveLength(1);
    // Past the limits, nothing more is done for a report: not even asking if the box is live (a file read on a box).
    expect(liveAsked).toBe(PROBLEM_LIMITS.perAddressPerHour + 1);
    // Someone else in the same minute, from elsewhere, is still heard.
    f.browser({ t: 'problem', what: 'mic-blocked' }, { conn: conn({ net: 'away5678' }), key: 'd-real', game: 'hearts' });
    // The address is never sent, and is let go of when the hour's out.
    const held = () => (f as unknown as { perAddress: Map<string, number> }).perAddress;
    expect([...held().keys()].sort()).toEqual(['away5678', 'home1234']);
    clock.now = Date.parse('2026-12-07T19:00:01Z');
    await f.flush();
    expect(held().size).toBe(0);
    expect(lines().filter((l) => l.what === 'mic-blocked')).toHaveLength(1);
    expect(JSON.stringify(lines())).not.toMatch(/home1234|away5678|forged/);
    expect(PROBLEM_LIMITS.perAddressPerHour).toBeGreaterThanOrEqual(PROBLEM_LIMITS.perDevicePerDay);
    f.stop();
  });

  it('a send under way is waited for, then the rest goes: a crash’s line isn’t left behind', async () => {
    const sent: string[] = [];
    let release!: () => void;
    let slow = true;
    const f = new ProblemFeed({
      live: () => true,
      sink: {
        put: async (l) => {
          sent.push(...l.map((x) => JSON.parse(x.line).what));
          if (slow) await new Promise<void>((r) => (release = r));
        },
      },
    });
    f.server('table-full');
    const timers = f.flush(); // the timer's send, slow (CloudWatch taking its time)
    f.server('crash', { detail: new Error('boom') });
    const crashed = f.flush(); // the crash handler's
    let done = false;
    void crashed.then(() => (done = true));
    await new Promise((r) => setTimeout(r, 10));
    expect(sent).toEqual(['table-full']);
    expect(done).toBe(false);
    slow = false;
    release();
    await crashed;
    expect(sent).toEqual(['table-full', 'crash']);
    await timers;
    // Two at once with nothing under way: one send, then nothing left for the other.
    f.server('site-full');
    await Promise.all([f.flush(), f.flush()]);
    expect(sent).toEqual(['table-full', 'crash', 'site-full']);
    f.stop();
  });

  it('never stops the games: a failed send is dropped, written down once an hour, and nothing throws', async () => {
    const { f, sent, log, failing } = feed({ failing: true });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    f.server('crash', { detail: new Error('x') });
    await expect(f.flush()).resolves.toBeUndefined();
    f.server('crash', { detail: new Error('y') });
    await f.flush();
    expect(log.events.filter((e) => e.type === 'problems_failed')).toHaveLength(1);
    failing(false);
    f.server('site-full');
    await f.flush();
    expect(sent.map((s) => JSON.parse(s.line).what)).toEqual(['site-full']);
    // A feed whose idea of "live" itself breaks just sends nothing.
    const broken = new ProblemFeed({ sink: { put: async () => {} }, live: () => { throw new Error('no fleet map'); } });
    expect(() => broken.server('crash')).not.toThrow();
    broken.stop();
    spy.mockRestore();
    f.stop();
  });
});

describe('CloudWatch Logs', () => {
  it('makes the box’s stream once, then puts the lines, signed with the box’s role', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const target = (init.headers as Record<string, string>)['x-amz-target'];
      if (target.endsWith('CreateLogStream') && calls.length > 1) return new Response(JSON.stringify({ __type: 'ResourceAlreadyExistsException' }), { status: 400 });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const sink = new CloudWatchLogsSink({
      region: 'us-east-2',
      stream: problemStreamName('b', 'abcdef1234567', new Date('2026-12-07T18:30:00Z')),
      fetch: fetchFn,
      credentials: async () => ({ accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret' }),
      now: () => new Date('2026-12-07T18:30:05Z'),
    });
    await sink.put([{ at: 1, line: '{"what":"crash"}' }]);
    await sink.put([{ at: 2, line: '{"what":"site-full"}' }]);
    expect(calls.map((c) => (c.init.headers as Record<string, string>)['x-amz-target'])).toEqual(['Logs_20140328.CreateLogStream', 'Logs_20140328.PutLogEvents', 'Logs_20140328.PutLogEvents']);
    expect(calls[0].url).toBe('https://logs.us-east-2.amazonaws.com/');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ logGroupName: PROBLEM_LOG_GROUP, logStreamName: 'b-abcdef1-20261207T1830' });
    expect(JSON.parse(String(calls[1].init.body)).logEvents).toEqual([{ timestamp: 1, message: '{"what":"crash"}' }]);
    expect((calls[1].init.headers as Record<string, string>).authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261207\/us-east-2\/logs\/aws4_request, /);
  });

  it('uses the log group the stack makes and keeps 30 days', () => {
    const stack = fs.readFileSync(path.resolve(__dirname, '../../../infra/lib/stack.ts'), 'utf8');
    expect(stack).toContain(`export const PROBLEM_LOG_GROUP = '${PROBLEM_LOG_GROUP}';`);
    expect(stack).toContain('retention: logs.RetentionDays.ONE_MONTH');
  });
});

describe('problems at a table', () => {
  function table(problems: ProblemFeed) {
    const clock = { now: Date.parse('2026-12-07T18:00:00Z') };
    const log = new MemoryLog();
    const mgr = new RoomManager({ now: () => clock.now, log, moderator: new ChatModerator(), emptyRoomMs: 3_600_000, idleRoomMs: 3_600_000, maxPrivateRooms: 10, chatHistorySize: 10, problems });
    const made = mgr.resolve({ kind: 'create-private' }, 'starter');
    if (!made.ok) throw new Error(made.code);
    return { clock, log, mgr, room: made.room };
  }

  it('notes someone whose connection dropped and who never came back, not someone who left or came back', async () => {
    const { f, lines } = feed();
    const { room } = table(f);
    const mom = conn();
    const liz = conn({ kind: 'tablet', browser: 'Chrome 131' });
    const dad = conn();
    room.join(mom, 's1', 'Mom', 'phone', 'a'.repeat(32));
    room.join(liz, 's2', 'Liz', 'phone', 'b'.repeat(32));
    room.join(dad, 's3', 'Dad', 'phone', 'c'.repeat(32));
    room.disconnect('s1', mom, 'disconnect', true); // dropped...
    room.join(conn(), 's1', 'Mom', 'phone', 'a'.repeat(32)); // ...and back
    room.disconnect('s2', liz, 'disconnect', true); // dropped, never back
    room.disconnect('s3', dad, 'left'); // pressed Leave table
    room.close('idle');
    await f.flush();
    expect(lines()).toEqual([expect.objectContaining({ what: 'dropped', kind: 'tablet', browser: 'Chrome 131', game: 'lobby' })]);
    expect(JSON.stringify(lines())).not.toMatch(/Liz|Mom|Dad/);
  });

  it('passes a page’s own report on, counted against its device', async () => {
    const { f, lines } = feed();
    const { room } = table(f);
    room.join(conn(), 's1', 'Mom', 'phone', 'a'.repeat(32));
    for (let i = 0; i < PROBLEM_REPORTS_PER_DAY + 3; i++) room.handle('s1', { t: 'problem', what: 'game-load', game: 'jigsaw', detail: `Failed to load Mom’s game ${i}` });
    await f.flush();
    expect(lines()).toHaveLength(PROBLEM_REPORTS_PER_DAY);
    expect(lines()[0]).toMatchObject({ what: 'game-load', game: 'jigsaw', from: 'browser' });
    expect(JSON.stringify(lines())).not.toContain('Mom');
    // The device's few are kept by its scrambled number, as the counts are.
    expect(personKey(devicePseudonym('a'.repeat(32)), 'x')).toMatch(/^[0-9a-f]{16}$/);
  });

  it('notes a puzzle that couldn’t be saved, but not a test table’s (automated tests, the staging site)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-problems-'));
    const { f, lines } = feed();
    // As server.ts has it.
    const puzzles = new PuzzleStore(dir, (err, { test }) => f.server('puzzle-save-failed', { test, game: 'jigsaw', detail: err }));
    fs.rmSync(dir, { recursive: true, force: true }); // the disk can't be written
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      for (const test of [true, false]) {
        const mgr = new RoomManager({ now: () => Date.now(), log: new MemoryLog(), moderator: new ChatModerator(), emptyRoomMs: 60_000, maxPrivateRooms: 10, chatHistorySize: 10, puzzles });
        const made = mgr.resolve({ kind: 'create-private' }, 's1');
        if (!made.ok) throw new Error(made.code);
        const room = made.room;
        const joined = room.join(conn({ test }), 's1', 'Mom', 'phone', 'a'.repeat(32));
        if (!joined.ok) throw new Error(joined.code);
        room.sendWelcome('s1', joined);
        // (A set picture: with none picked it's a random one, another every run.)
        room.handle('s1', { t: 'pick', game: 'jigsaw', choices: { jigsaw: { image: 'dog', pieces: 50 } } });
        room.handle('s1', { t: 'ready', ready: true });
        const play = (m: object) => room.handle('s1', { t: 'g', m } as never);
        const s = (room.game as JigsawGame).state!;
        expect(s.image).toBe('dog');
        play({ t: 'pz-grab', piece: 1 });
        play({ t: 'pz-drop', x: s.pieces[0].x + s.width / s.cols, y: s.pieces[0].y });
        play({ t: 'pz-setup' }); // saves it
        await puzzles.flush();
      }
      await f.flush();
      expect(lines().map((l) => l.what)).toEqual(['puzzle-save-failed']);
    } finally {
      spy.mockRestore();
      f.stop();
    }
  });

  it('notes an error in the server’s own clock, but not while every table open is a test’s', async () => {
    const sent: Sent[] = [];
    const server = await startGameServer({
      port: 0,
      host: '127.0.0.1',
      production: false,
      clientDist: '',
      log: new MemoryLog(),
      emptyRoomMs: 60_000,
      maxPrivateRooms: 5,
      sessionSecret: 'test-secret',
      allowedOrigins: null,
      trustProxy: false,
      problems: { put: async (lines) => void sent.push(...lines) },
      metricsLive: () => true,
    });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const clockErrors = () => sent.filter((s) => JSON.parse(s.line).what === 'server-error').length;
    try {
      const robot = server.manager.resolve({ kind: 'create-private' }, 'robot');
      if (!robot.ok) throw new Error(robot.code);
      robot.room.join(conn({ test: true }), 'robot', 'Robot', 'phone', 'r'.repeat(32));
      expect(server.manager.onlyTests).toBe(true);
      // The clock's once-a-second work goes wrong.
      let failures = 0;
      vi.spyOn(server.manager, 'housekeeping').mockImplementation(() => {
        failures++;
        throw new Error('housekeeping broke');
      });
      await vi.waitFor(() => expect(failures).toBeGreaterThan(0), { timeout: 3000 });
      await server.problems.flush();
      expect(clockErrors()).toBe(0);
      // Someone real at a table: it's noted.
      const real = server.manager.resolve({ kind: 'create-private' }, 'mom');
      if (!real.ok) throw new Error(real.code);
      real.room.join(conn(), 'mom', 'Mom', 'phone', 'm'.repeat(32));
      expect(server.manager.onlyTests).toBe(false);
      const before = failures;
      await vi.waitFor(() => expect(failures).toBeGreaterThan(before), { timeout: 3000 });
      await server.problems.flush();
      expect(clockErrors()).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
      vi.restoreAllMocks();
      await server.close();
    }
  });

  it('a problem message is checked before it’s believed', () => {
    expect(parseClientMessage(JSON.stringify({ t: 'problem', what: 'page-error', where: 'index.js:1:2', n: 3 }))).toEqual({ t: 'problem', what: 'page-error', where: 'index.js:1:2', n: 3 });
    expect(parseClientMessage(JSON.stringify({ t: 'problem', what: 'something-else' }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'problem', what: 'page-error', where: '/home/me/x.js:1' }))).toBeNull();
    // Only a script's file: never a page's address (a table's code), as an inline script's place is.
    expect(parseClientMessage(JSON.stringify({ t: 'problem', what: 'page-error', where: 'BCDFGH:3:5' }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'problem', what: 'page-error', where: 'hearts:3:5' }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'problem', what: 'page-error', where: 'index.css:3:5' }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'problem', what: 'page-error', where: `${'a'.repeat(78)}.js:3` }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'problem', what: 'page-error', where: 'jigsaw-a1.mjs:7:89' }))).toMatchObject({ where: 'jigsaw-a1.mjs:7:89' });
    expect(parseClientMessage(JSON.stringify({ t: 'problem', what: 'page-error', detail: 'x'.repeat(301) }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'problem', what: 'page-error', game: 'chess' }))).toBeNull();
  });

  it('on a real server: a full table, a table turned away for room, and the browser’s own report', async () => {
    const sent: Sent[] = [];
    const server = await startGameServer({
      port: 0,
      host: '127.0.0.1',
      production: false,
      clientDist: '',
      log: new MemoryLog(),
      emptyRoomMs: 60_000,
      maxPrivateRooms: 1,
      sessionSecret: 'test-secret',
      allowedOrigins: null,
      trustProxy: false,
      autoTick: false,
      problems: { put: async (lines) => void sent.push(...lines) },
      metricsLive: () => true,
    });
    const sockets: WebSocket[] = [];
    const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';
    const hello = async (room: object, extra: object = {}) => {
      const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, { headers: { 'user-agent': ua } });
      sockets.push(ws);
      await new Promise((resolve, reject) => {
        ws.once('open', resolve);
        ws.once('error', reject);
      });
      const answer = new Promise<{ t: string; code?: string; room?: { code: string } }>((resolve) =>
        ws.on('message', (d) => {
          const m = JSON.parse(d.toString());
          if (m.t === 'welcome' || m.t === 'error') resolve(m);
        }),
      );
      ws.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, session: null, name: 'Mom', room, device: 'phone', kind: 'tablet', ...extra }));
      return { ws, answer: await answer };
    };
    try {
      const first = await hello({ kind: 'create-private' });
      expect(first.answer.t).toBe('welcome');
      first.ws.send(JSON.stringify({ t: 'problem', what: 'mic-blocked', detail: 'NotAllowedError' }));
      const full = await hello({ kind: 'create-private' });
      expect(full.answer).toMatchObject({ t: 'error', code: 'capacity' });
      await new Promise((r) => setTimeout(r, 50));
      await server.problems.flush();
      const lines = sent.map((s) => JSON.parse(s.line));
      expect(lines).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ what: 'mic-blocked', from: 'browser', kind: 'tablet', browser: 'Safari 17.4', game: 'lobby', detail: 'NotAllowedError' }),
          expect.objectContaining({ what: 'site-full', from: 'server', kind: 'tablet' }),
        ]),
      );
      // An automated test's are never sent.
      const robot = await hello({ kind: 'create-private' }, { auto: true });
      expect(robot.answer).toMatchObject({ t: 'error', code: 'capacity' });
      await new Promise((r) => setTimeout(r, 50));
      await server.problems.flush();
      expect(sent).toHaveLength(2);
    } finally {
      for (const ws of sockets) ws.close();
      await server.close();
    }
  });
});
