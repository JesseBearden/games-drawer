/**
 * End-to-end attack tests against a real server on a random port, using real WebSockets
 * and HTTP requests.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { GAMES, maxPeople, PROTOCOL_VERSION, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, slotOfCode, type RoomRequest, type ServerMessage } from '@tank/shared';
import { MemoryLog } from '../src/eventlog';
import { startGameServer, type GameServer, type Limits, type ServerOptions } from '../src/server';

/** What our own page sends with a table lookup (another website can't add a custom header). */
const OURS = { headers: { 'x-gd': '1' } };

type Welcome = Extract<ServerMessage, { t: 'welcome' }>;

function baseOptions(over: Partial<ServerOptions> = {}): ServerOptions {
  return {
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
    ...over,
  };
}

interface Client {
  ws: WebSocket;
  messages: ServerMessage[];
  opened: Promise<void>;
  closed: Promise<number>;
  send(m: unknown): void;
  waitFor<T extends ServerMessage['t']>(t: T, ms?: number): Promise<Extract<ServerMessage, { t: T }>>;
}

function connect(port: number, origin?: string): Client {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: origin ? { origin } : {} });
  const messages: ServerMessage[] = [];
  ws.on('message', (d) => messages.push(JSON.parse(d.toString())));
  const opened = new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('unexpected-response', (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
    ws.once('error', reject);
  });
  opened.catch(() => {});
  const closed = new Promise<number>((resolve) => ws.once('close', (code) => resolve(code)));
  return {
    ws,
    messages,
    opened,
    closed,
    send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
    waitFor: async (t, ms = 3000) => {
      const start = Date.now();
      while (Date.now() - start < ms) {
        const found = messages.find((m) => m.t === t);
        if (found) return found as never;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(`timed out waiting for ${t}; got ${messages.map((m) => m.t).join(',')}`);
    },
  };
}

function hello(c: Client, room: RoomRequest = { kind: 'create-private' }, session: string | null = null, v = PROTOCOL_VERSION) {
  c.send({ t: 'hello', v, session, name: 'Tester', room, device: 'desktop' });
}

/** Join a table. With none named, start a new one playing Tanks. */
async function joined(port: number, room: RoomRequest = { kind: 'create-private', game: 'tanks' }, session: string | null = null) {
  const c = connect(port);
  await c.opened;
  hello(c, room, session);
  const w = (await c.waitFor('welcome')) as Welcome;
  // A new Tanks table opens on Game Choice and Play Tanks starts it (Tanks has no Game Setup); the
  // tank game's start-up message follows.
  const tanks = w.game === 'tanks' || (room.kind === 'create-private' && room.game === 'tanks');
  if (!w.game && tanks) c.send({ t: 'pick', game: 'tanks' });
  let tankId = -1;
  if (tanks) {
    const start = Date.now();
    while (Date.now() - start < 3000) {
      const init = c.messages.find((m) => m.t === 'g' && m.m.t === 'init');
      if (init && init.t === 'g' && init.m.t === 'init') {
        tankId = init.m.tankId;
        break;
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    if (tankId < 0) throw new Error(`no tank after 3 seconds; got ${[...new Set(c.messages.map((m) => m.t))].join(',')}`);
  }
  return { c, w, tankId };
}

async function startWith(limits: Partial<Limits> = {}, over: Partial<ServerOptions> = {}) {
  return startGameServer(baseOptions({ limits, ...over }));
}

describe('live server: sessions and joining', () => {
  let s: GameServer;
  beforeAll(async () => {
    // Each test here opens a table of its own, all from this one machine.
    s = await startWith({ privateRoomsPer10Min: 50 }, { maxPrivateRooms: 50 });
  });
  afterAll(() => s.close());

  it('replaces a client-invented session with a signed one', async () => {
    const { c, w } = await joined(s.port, undefined, 'session-i-made-up-1234');
    expect(w.session).not.toBe('session-i-made-up-1234');
    expect(w.session).toMatch(/^[0-9a-f-]{36}\.[0-9a-f]{32}$/);
    c.ws.close();
  });

  it('a signed session reclaims the same tank after reconnecting', async () => {
    const first = await joined(s.port);
    first.c.ws.close();
    await first.c.closed;
    await new Promise((r) => setTimeout(r, 50));
    const again = await joined(s.port, { kind: 'private', code: first.w.room.code }, first.w.session);
    expect(again.tankId).toBeGreaterThanOrEqual(0);
    expect(again.tankId).toBe(first.tankId);
    expect(again.w.reclaimed).toBe(true);
    again.c.ws.close();
  });

  it('a tab replaced by a newer one can no longer act: its "leave" does not take the new tab off the table', async () => {
    const a = await joined(s.port, { kind: 'create-private' });
    const code = a.w.room.code;
    // What the old tab's page does the moment it's told: leave, before its socket has closed.
    a.c.ws.on('message', (d) => {
      const m = JSON.parse(d.toString()) as ServerMessage;
      if (m.t === 'error' && m.code === 'replaced') a.c.send({ t: 'leave' });
    });
    const b = await joined(s.port, { kind: 'private', code }, a.w.session);
    expect(b.w.session).toBe(a.w.session);
    expect((await a.c.waitFor('error')).code).toBe('replaced');
    await a.c.closed;
    await new Promise((r) => setTimeout(r, 100));
    // The new tab is still there and still answered.
    expect(b.c.ws.readyState).toBe(WebSocket.OPEN);
    b.c.messages.length = 0;
    b.c.send({ t: 'ping', at: 1 });
    expect((await b.c.waitFor('pong')).at).toBe(1);
    b.c.ws.close();
  });

  it('rejects an old protocol version', async () => {
    const c = connect(s.port);
    await c.opened;
    hello(c, { kind: 'create-private' }, null, PROTOCOL_VERSION + 99);
    const err = await c.waitFor('error');
    expect(err.code).toBe('version');
    await c.closed;
  });

  it('ignores game messages sent before hello', async () => {
    const c = connect(s.port);
    await c.opened;
    c.send({ t: 'g', m: { t: 'fire', angle: 45, power: 50 } });
    c.send({ t: 'chat', text: 'hi' });
    hello(c);
    const w = await c.waitFor('welcome');
    expect(w.chat.some((m) => m.text === 'hi')).toBe(false);
    c.ws.close();
  });

  it('one shot at a time, even when fire is spammed over the wire', async () => {
    const { c, w, tankId } = await joined(s.port);
    const world = s.manager.rooms.get(w.room.code)!.tanks!.world;
    const tank = world.tanks.get(tankId)!;
    // Put the tank on the ground so it is allowed to fire.
    world.helis = world.helis.filter((h) => h.tankId !== tank.id);
    tank.phase = 'ground';
    tank.x = 300;
    tank.y = world.terrain.groundBelow(300, 0);
    tank.awaitingProtection = false;
    for (let i = 0; i < 50; i++) c.send({ t: 'g', m: { t: 'fire', angle: 80, power: 100 } });
    // Messages are taken in order, so once this is answered the server has seen every one of them.
    c.send({ t: 'ping', at: 1 });
    await c.waitFor('pong');
    expect(world.shells.filter((sh) => sh.owner === tank.id).length).toBeLessThanOrEqual(1);
    expect(tank.shotsFired).toBe(1);
    c.ws.close();
  });

  it('shrugs off garbage, binary frames and unknown message types', async () => {
    const { c } = await joined(s.port);
    c.send('not json');
    c.send('{"t":"nuke"}');
    c.send('{"t":"fire","angle":"lots","power":{}}');
    c.ws.send(Buffer.from([0, 1, 2, 3, 255]));
    c.send({ t: 'ping', at: 1 });
    const pong = await c.waitFor('pong');
    expect(pong.at).toBe(1);
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
    c.ws.close();
  });
});

describe('live server: winding down after a deploy', () => {
  it('warns the tables still here before the cutoff, then closes them with a clear reason', async () => {
    const s = await startWith();
    try {
      const a = await joined(s.port, { kind: 'create-private' });
      const done = s.drain(1500);
      const chat = await a.c.waitFor('chat', 3000);
      expect(chat.msg.text).toMatch(/^Games Drawer was updated\. This table closes in 1 minute: start a new table/);
      await done;
      const err = await a.c.waitFor('error', 3000);
      expect(err.code).toBe('room-closed');
      expect(err.message).toMatch(/closed for an update/);
      expect(s.manager.rooms.size).toBe(0);
    } finally {
      await s.close();
    }
  });
});

describe('live server: clearing out old saved puzzles', () => {
  /** A saves folder with a puzzle nobody has played in 31 days, and three newer ones. */
  function saves() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-sweep-'));
    const pieces = (joined: boolean) => Array.from({ length: 6 }, (_, i) => ({ x: i, y: 0, g: joined ? 0 : i }));
    const save = (id: string, daysAgo: number, over: object = {}) => {
      const file = path.join(dir, `${id}.json`);
      const state = { id, image: 'dog', imageFile: '/art/puzzles/dog.jpg', title: 'Dog', width: 600, height: 400, cols: 3, rows: 2, seed: 1, pieces: pieces(false), locked: [], createdAt: 1, updatedAt: 1, doneAt: null, moved: true, ...over };
      fs.writeFileSync(file, JSON.stringify(state));
      const at = new Date(Date.now() - daysAgo * 86_400_000);
      fs.utimesSync(file, at, at);
    };
    save('oldoldoldoldold1', 31);
    save('playedlastmonth1', 29);
    // What a build's rules call untouched or finished: a wrong rule mustn't be able to delete them all.
    save('nothingmovedyet1', 1, { moved: undefined });
    save('allofitjoinedup1', 1, { pieces: pieces(true), doneAt: 5 });
    return { dir, left: () => fs.readdirSync(dir).map((f) => f.split('.')[0]).sort() };
  }
  const all = ['allofitjoinedup1', 'nothingmovedyet1', 'oldoldoldoldold1', 'playedlastmonth1'];
  const newer = all.filter((id) => id !== 'oldoldoldoldold1');

  it('a box that isn’t part of the live site deletes none; once it is, those nobody has played in 30 days go', async () => {
    const { dir, left } = saves();
    let live = false;
    let asked = 0;
    const s = await startWith({}, { puzzleDir: dir, metricsLive: () => (asked++, live) });
    try {
      // (Asked about once a second: two times round, nothing has gone.)
      await vi.waitFor(() => expect(asked).toBeGreaterThanOrEqual(2), { timeout: 10_000 });
      expect(left()).toEqual(all);
      live = true;
      await vi.waitFor(() => expect(left()).toEqual(newer), { timeout: 10_000 });
    } finally {
      await s.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a server on its own clears them out soon after it starts', async () => {
    const { dir, left } = saves();
    const s = await startWith({}, { puzzleDir: dir });
    try {
      await vi.waitFor(() => expect(left()).not.toContain('oldoldoldoldold1'), { timeout: 10_000 });
      expect(left()).toEqual(newer);
    } finally {
      await s.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('live server: abuse limits', () => {
  it('blocks sockets from other websites (cross-site WebSocket hijacking)', async () => {
    const s = await startWith();
    try {
      const evil = connect(s.port, 'https://evil.example');
      await expect(evil.opened).rejects.toThrow('HTTP 403');
      const same = connect(s.port, `http://127.0.0.1:${s.port}`);
      await same.opened;
      same.ws.close();
    } finally {
      await s.close();
    }
  });

  it('caps simultaneous connections per IP', async () => {
    const s = await startWith({ maxConnectionsPerIp: 3 });
    try {
      const clients = [connect(s.port), connect(s.port), connect(s.port)];
      await Promise.all(clients.map((c) => c.opened));
      const fourth = connect(s.port);
      await expect(fourth.opened).rejects.toThrow('HTTP 429');
      clients[0].ws.close();
      await clients[0].closed;
      await new Promise((r) => setTimeout(r, 30));
      const fifth = connect(s.port);
      await fifth.opened;
      for (const c of [...clients, fifth]) c.ws.close();
    } finally {
      await s.close();
    }
  });

  it('two full tables’ worth of devices get in from one home, all at once', async () => {
    // A family shares one address: twelve devices, at two tables of six.
    const devices = 2 * Math.max(...GAMES.map((g) => maxPeople(g.id)));
    expect(devices).toBeGreaterThanOrEqual(12);
    const s = await startWith(); // the limits everyone gets
    try {
      const all = Array.from({ length: devices }, () => connect(s.port));
      await Promise.all(all.map((c) => c.opened));
      // Every one drops and comes back within the minute, before its old connection is noticed gone.
      const back = Array.from({ length: devices }, () => connect(s.port));
      await Promise.all(back.map((c) => c.opened));
      expect(s.counters.rejectedIpLimit).toBe(0);
      for (const c of [...all, ...back]) c.ws.close();
    } finally {
      await s.close();
    }
  });

  it('disconnects a client that floods messages', async () => {
    const s = await startWith({ messageRate: 10, messageBurst: 10, maxStrikes: 20 });
    try {
      const { c } = await joined(s.port);
      for (let i = 0; i < 300; i++) c.send({ t: 'ping', at: i });
      const err = await c.waitFor('error');
      expect(err.code).toBe('rate-limited');
      await c.closed;
      expect(s.counters.rateLimitedClosures).toBe(1);
      // Only the burst got answered.
      expect(c.messages.filter((m) => m.t === 'pong').length).toBeLessThanOrEqual(12);
    } finally {
      await s.close();
    }
  });

  it('cuts off a steady flood too, not just one big burst', async () => {
    // A few messages a second still get through, so a guard that forgot every dropped message
    // each time one was accepted never tripped on a flood that simply kept going.
    const s = await startWith({ messageRate: 50, messageBurst: 10, maxStrikes: 60 });
    try {
      const { c } = await joined(s.port);
      let closed = false;
      void c.closed.then(() => (closed = true));
      // About 400 a second for up to 5 seconds: never more than a handful dropped in a row. By
      // the clock, as timers on a busy computer come late and would send too slowly to be a flood.
      const from = performance.now();
      let sent = 0;
      while (!closed && performance.now() - from < 5000) {
        const due = ((performance.now() - from) / 1000) * 400;
        for (; sent < due && c.ws.readyState === c.ws.OPEN; sent++) c.send({ t: 'ping', at: sent });
        await new Promise((r) => setTimeout(r, 10));
      }
      expect(closed).toBe(true);
      expect(s.counters.rateLimitedClosures).toBe(1);
    } finally {
      await s.close();
    }
  });

  it('leaves someone alone who just sends a little faster than the limit now and then', async () => {
    const s = await startWith({ messageRate: 50, messageBurst: 10, maxStrikes: 60 });
    try {
      const { c } = await joined(s.port);
      for (let round = 0; round < 5; round++) {
        for (let k = 0; k < 20; k++) c.send({ t: 'ping', at: k });
        await new Promise((r) => setTimeout(r, 300));
      }
      expect(c.ws.readyState).toBe(c.ws.OPEN);
      expect(s.counters.rateLimitedClosures).toBe(0);
    } finally {
      await s.close();
    }
  });

  it('a replaced connection that never answers gives its place back in a few seconds', async () => {
    const s = await startWith({ maxConnectionsPerIp: 2 });
    try {
      const old = await joined(s.port, { kind: 'create-private' });
      // The phone changed networks: that socket hears nothing more, and answers nothing.
      (old.c.ws as unknown as { _socket: { pause(): void } })._socket.pause();
      const back = await joined(s.port, { kind: 'private', code: old.w.room.code }, old.w.session);
      await new Promise((r) => setTimeout(r, 2500));
      const next = connect(s.port);
      await next.opened;
      next.ws.close();
      back.c.ws.close();
      old.c.ws.terminate();
    } finally {
      await s.close();
    }
  });

  it('closes on oversized frames', async () => {
    const s = await startWith();
    try {
      const { c } = await joined(s.port);
      c.send({ t: 'chat', text: 'x'.repeat(20_000) });
      expect(await c.closed).toBe(1009);
    } finally {
      await s.close();
    }
  });

  it('drops a connection that never says hello', async () => {
    const s = await startWith({ helloTimeoutMs: 150 });
    try {
      const c = connect(s.port);
      await c.opened;
      expect(await c.closed).toBe(4002);
    } finally {
      await s.close();
    }
  });

  it('throttles room-code guessing', async () => {
    const s = await startWith({ failedJoinsPer5Min: 3 });
    try {
      const host = await joined(s.port, { kind: 'create-private' });
      const realCode = host.w.room.code;
      for (const guess of ['BBBBB', 'CCCCC', 'DDDDD']) {
        const c = connect(s.port);
        await c.opened;
        hello(c, { kind: 'private', code: guess });
        expect((await c.waitFor('error')).code).toBe('not-found');
      }
      // Now even the right code is refused for a while from this IP.
      const c = connect(s.port);
      await c.opened;
      hello(c, { kind: 'private', code: realCode });
      expect((await c.waitFor('error')).code).toBe('rate-limited');
      host.c.ws.close();
    } finally {
      await s.close();
    }
  });

  it('wrong codes from the same address never keep someone out of the table they are already at', async () => {
    const s = await startWith({ failedJoinsPer5Min: 2 });
    try {
      const host = await joined(s.port, { kind: 'create-private' });
      const code = host.w.room.code;
      for (const guess of ['BBBBB', 'CCCCC']) await fetch(`http://127.0.0.1:${s.port}/api/table?code=${guess}`, OURS);
      // A newcomer is refused for now…
      const stranger = connect(s.port);
      await stranger.opened;
      hello(stranger, { kind: 'private', code });
      expect((await stranger.waitFor('error')).code).toBe('rate-limited');
      // …but the host's phone reconnecting with its own session gets its seat back.
      host.c.ws.close();
      await host.c.closed;
      const back = connect(s.port);
      await back.opened;
      hello(back, { kind: 'private', code }, host.w.session);
      expect((await back.waitFor('welcome')).room.code).toBe(code);
      back.ws.close();
    } finally {
      await s.close();
    }
  });

  it("another website can't use up a household's wrong tries through the table lookup", async () => {
    const s = await startWith({ failedJoinsPer5Min: 2 });
    try {
      const host = await joined(s.port, { kind: 'create-private' });
      const url = (code: string) => `http://127.0.0.1:${s.port}/api/table?code=${code}`;
      // What ten hidden pictures on someone else's page would send.
      for (let i = 0; i < 10; i++) {
        const res = await fetch(url('BBBBB'), { headers: { 'sec-fetch-site': 'cross-site' } });
        expect(await res.json()).toEqual({ ok: false, reason: 'busy' });
      }
      // It tells that website nothing about a real table either.
      expect(await (await fetch(url(host.w.room.code), { headers: { 'sec-fetch-site': 'cross-site' } })).json()).toEqual({ ok: false, reason: 'busy' });
      // Nor an iPhone before iOS 16.4, which doesn't say where a request comes from: our own page
      // always sends x-gd, which another website can't add.
      for (let i = 0; i < 10; i++) expect(await (await fetch(url('BBBBB'))).json()).toEqual({ ok: false, reason: 'busy' });
      // The family's own page still works.
      expect(await (await fetch(url(host.w.room.code), { headers: { 'sec-fetch-site': 'same-origin', 'x-gd': '1' } })).json()).toMatchObject({ ok: true });
      expect(await (await fetch(url(host.w.room.code), OURS)).json()).toMatchObject({ ok: true });
      host.c.ws.close();
    } finally {
      await s.close();
    }
  });

  it('the join page looks up a table: who started it, the game, who is there', async () => {
    const s = await startWith();
    try {
      const host = await joined(s.port, { kind: 'create-private', game: 'jigsaw' });
      const code = host.w.room.code;
      const info = await (await fetch(`http://127.0.0.1:${s.port}/api/table?code=${code}`, OURS)).json();
      expect(info).toEqual({ ok: true, from: 'Tester', for: null, game: 'jigsaw', people: ['Tester'], away: [], full: false, back: null, here: false, v: PROTOCOL_VERSION });
      const gone = await (await fetch(`http://127.0.0.1:${s.port}/api/table?code=BBBBB`, OURS)).json();
      expect(gone).toEqual({ ok: false, reason: 'closed' });
      host.c.ws.close();
    } finally {
      await s.close();
    }
  });

  it('Jigsaw’s page asks how the puzzles saved in this browser are going, before any table opens', async () => {
    // (User, 2026-12-14: the puzzle picker is part of Jigsaw's page.)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tank-saves-'));
    const kept = 'abcdefgh01234567';
    fs.writeFileSync(
      path.join(dir, `${kept}.json`),
      JSON.stringify({ id: kept, image: 'dog', imageFile: '/puzzles/dog.jpg', title: 'Penny Pickles', width: 1600, height: 1067, cols: 3, rows: 2, seed: 1, pieces: Array.from({ length: 6 }, (_, i) => ({ x: -900, y: -900, g: i })), locked: [0], moved: true, createdAt: 1, updatedAt: Date.now(), doneAt: null }),
    );
    const s = await startWith({}, { puzzleDir: dir });
    try {
      const ask = (ids: string) => fetch(`http://127.0.0.1:${s.port}/api/puzzles?ids=${ids}`, OURS);
      const res = await ask(`${kept},zzzzzzzzzzzzzzzz,../../etc/passwd`);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const out = (await res.json()) as { saves: { id: string; pieces: number }[]; gone: string[] };
      expect(out.saves.map((x) => [x.id, x.pieces])).toEqual([[kept, 6]]);
      // Not a save's id at all: neither kept nor gone, just not looked at.
      expect(out.gone).toEqual(['zzzzzzzzzzzzzzzz']);
      // Each is a read of the disk: one address asks a few times a minute.
      let last = 200;
      for (let i = 0; i < 25 && last === 200; i++) last = (await ask(kept)).status;
      expect(last).toBe(429);
    } finally {
      await s.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('only our own page asks how saved puzzles are going: another website’s asks are turned away and use none up (review 2026-12-15)', async () => {
    const s = await startWith();
    try {
      const url = `http://127.0.0.1:${s.port}/api/puzzles?ids=abcdefgh01234567`;
      // What hidden pictures on someone else's page would send: no x-gd, or a browser saying so.
      for (let i = 0; i < 25; i++) {
        expect((await fetch(url)).status).toBe(403);
        expect((await fetch(url, { headers: { 'x-gd': '1', 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
      }
      // The household's own Jigsaw page still gets its answer.
      const res = await fetch(url, { headers: { 'x-gd': '1', 'sec-fetch-site': 'same-origin' } });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ saves: [], gone: ['abcdefgh01234567'] });
    } finally {
      await s.close();
    }
  });

  it('a table’s link previews with the game it’s on, and made-up codes count as wrong tries', async () => {
    // (User, 2026-12-10: invites in Messages always showed the general picture.)
    const dist = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tank-preview-')), 'dist');
    fs.mkdirSync(dist);
    fs.writeFileSync(path.join(dist, 'index.html'), '<title>x</title><meta property="og:description" content="x" /><meta property="og:image" content="/art/og.jpg" />');
    const s = await startGameServer(baseOptions({ production: true, clientDist: dist, limits: { failedJoinsPer5Min: 3 } }));
    const page = async (p: string, headers: Record<string, string> = {}) => (await fetch(`http://127.0.0.1:${s.port}${p}`, { headers })).text();
    try {
      const host = await joined(s.port, { kind: 'create-private', game: 'jigsaw' });
      const code = host.w.room.code;
      let html = await page(`/r/${code}`);
      expect(html).toContain(`content="http://127.0.0.1:${s.port}/art/og/jigsaw.jpg"`);
      expect(html).toContain('Come play Jigsaw with us. Tap to join.');
      // A picture another website loads gets the general one (and uses up no tries).
      for (let i = 0; i < 5; i++) expect(await page('/r/BBBBBB', { 'sec-fetch-dest': 'image' })).toContain('/art/og.jpg"');
      expect(await page(`/r/${code}`, { 'sec-fetch-dest': 'image' })).toContain('/art/og.jpg"');
      expect(await page(`/r/${code}`, { 'sec-fetch-dest': 'document' })).toContain('/art/og/jigsaw.jpg"');
      // Three made-up codes, and then even a real table's link gets the general picture.
      for (const c of ['BBBBBB', 'CCCCCC', 'DDDDDD']) expect(await page(`/r/${c}`)).toContain('Come play a game with us.');
      html = await page(`/r/${code}`);
      expect(html).toContain('/art/og.jpg"');
      expect(html).toContain('Come play a game with us.');
      host.c.ws.close();
    } finally {
      await s.close();
      fs.rmSync(path.dirname(dist), { recursive: true, force: true });
    }
  });

  it('the join page, asked with your device’s number, knows a seat you left is yours', async () => {
    const s = await startWith();
    try {
      const host = await joined(s.port, { kind: 'create-private', game: 'jigsaw' });
      const code = host.w.room.code;
      const device = '0123456789abcdef0123456789abcdef';
      const c = connect(s.port);
      await c.opened;
      c.send({ t: 'hello', v: PROTOCOL_VERSION, session: null, name: 'Jesse', room: { kind: 'private', code }, device: 'desktop', deviceId: device });
      await c.waitFor('welcome');
      const look = async (headers: Record<string, string>) => (await (await fetch(`http://127.0.0.1:${s.port}/api/table?code=${code}`, { headers })).json()) as { back?: string | null };
      expect(await look({ 'x-gd-device': device })).toMatchObject({ people: ['Tester', 'Jesse'], back: null, here: true });
      // The tab is closed: the seat waits for this device, and only this device.
      c.ws.close();
      await expect.poll(async () => (await look({ 'x-gd-device': device })).back, { timeout: 5000 }).toBe('Jesse');
      expect(await look({ 'x-gd-device': device })).toMatchObject({ people: ['Tester'], away: ['Jesse'], here: false });
      expect(await look({ 'x-gd-device': 'fedcba9876543210fedcba9876543210' })).toMatchObject({ back: null, here: false });
      // Anything that isn't a device number is ignored.
      expect(await look({ 'x-gd-device': device.toUpperCase() })).toMatchObject({ back: null, here: false });
      host.c.ws.close();
    } finally {
      await s.close();
    }
  });

  it('invite links name who sent them and who they are for, as the server knows them', async () => {
    const s = await startWith();
    try {
      const host = await joined(s.port, { kind: 'create-private' });
      const code = host.w.room.code;
      host.c.send({ t: 'invite', for: '  Liz  ' });
      const inv = await host.c.waitFor('invite');
      expect(inv.for).toBe('Liz');
      expect(inv.token).toMatch(/^[a-z2-9]{8}$/);
      const info = await (await fetch(`http://127.0.0.1:${s.port}/api/table?code=${code}&i=${inv.token}`, OURS)).json();
      expect(info).toMatchObject({ ok: true, from: 'Tester', for: 'Liz', game: null });
      // Asking again for the same person gives the same link.
      host.c.messages.length = 0;
      host.c.send({ t: 'invite', for: 'Liz' });
      expect((await host.c.waitFor('invite')).token).toBe(inv.token);
      // A made-up token is ignored: the page just names whoever started the table.
      const fake = await (await fetch(`http://127.0.0.1:${s.port}/api/table?code=${code}&i=zzzzzzzz`, OURS)).json();
      expect(fake).toMatchObject({ ok: true, from: 'Tester', for: null });
      host.c.ws.close();
    } finally {
      await s.close();
    }
  });

  it('table lookups with wrong codes count as code guessing', async () => {
    const s = await startWith({ failedJoinsPer5Min: 2 });
    try {
      const host = await joined(s.port, { kind: 'create-private' });
      for (const guess of ['BBBBB', 'CCCCC']) await fetch(`http://127.0.0.1:${s.port}/api/table?code=${guess}`, OURS);
      const info = await (await fetch(`http://127.0.0.1:${s.port}/api/table?code=${host.w.room.code}`, OURS)).json();
      expect(info).toEqual({ ok: false, reason: 'busy' });
      host.c.ws.close();
    } finally {
      await s.close();
    }
  });

  it('limits how many private rooms one IP can create', async () => {
    const s = await startWith({ privateRoomsPer10Min: 2 });
    try {
      const a = await joined(s.port, { kind: 'create-private' });
      const b = await joined(s.port, { kind: 'create-private' });
      const c = connect(s.port);
      await c.opened;
      hello(c, { kind: 'create-private' });
      expect((await c.waitFor('error')).code).toBe('rate-limited');
      expect(s.manager.rooms.size).toBe(2);
      a.c.ws.close();
      b.c.ws.close();
    } finally {
      await s.close();
    }
  });

  it('private room codes are 6 random consonants', async () => {
    const s = await startWith();
    try {
      const codes = new Set<string>();
      for (let i = 0; i < 4; i++) {
        const r = s.manager.create();
        if (r.ok) codes.add(r.room.code);
      }
      for (const code of codes) expect(code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{6}$/);
      expect(codes.size).toBe(4);
    } finally {
      await s.close();
    }
  });
});

describe('live server: HTTP in production mode', () => {
  let s: GameServer;
  let dist: string;
  let base: string;
  beforeAll(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tank-http-'));
    dist = path.join(tmp, 'dist');
    fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>game</title><meta property="og:image" content="/art/og.jpg" />');
    fs.writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1)');
    fs.mkdirSync(path.join(dist, 'sfx'), { recursive: true });
    fs.writeFileSync(path.join(dist, 'sfx', 'boom.wav'), 'RIFF');
    fs.mkdirSync(path.join(dist, 'art', 'felt'), { recursive: true });
    fs.writeFileSync(path.join(dist, 'art', 'felt', 'sky.webp'), 'RIFF felt WEBP');
    fs.writeFileSync(path.join(tmp, 'secret.txt'), 'TOP SECRET');
    // The site's real robots.txt.
    fs.copyFileSync(path.join(__dirname, '..', '..', 'client', 'public', 'robots.txt'), path.join(dist, 'robots.txt'));
    s = await startGameServer(baseOptions({ production: true, clientDist: dist, statsToken: 'stats-token' }));
    base = `http://127.0.0.1:${s.port}`;
  });
  afterAll(async () => {
    await s.close();
    fs.rmSync(path.dirname(dist), { recursive: true, force: true });
  });

  it('serves the game with security headers', async () => {
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<title>game</title>');
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('answers a missing build file with 404, but invite links with the page', async () => {
    const missing = await fetch(`${base}/assets/app-OLDHASH.js`);
    expect(missing.status).toBe(404);
    expect(await missing.text()).not.toContain('<title>');
    expect((await fetch(`${base}/sfx/nope.wav`)).status).toBe(404);
    const invite = await fetch(`${base}/r/BCDFG`);
    expect(invite.status).toBe(200);
    expect(await invite.text()).toContain('<title>Join my table · Games Drawer</title>');
  });

  it('gives each game page its own title, so a shared link previews as that game', async () => {
    const hearts = await (await fetch(`${base}/hearts`)).text();
    expect(hearts).toContain('<title>Hearts · Games Drawer</title>');
    const alias = await (await fetch(`${base}/tankyouforbeingafriend`)).text();
    expect(alias).toContain('<title>Tank You for Being a Friend · Games Drawer</title>');
    expect(await (await fetch(`${base}/`)).text()).toContain('<title>game</title>');
    expect(await (await fetch(`${base}/no-such-game`)).text()).toContain('<title>game</title>');
  });

  it('tells search engines to leave tables, the table lookup and the admin page alone', async () => {
    const res = await fetch(`${base}/robots.txt`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    const text = await res.text();
    const groups = text.split(/\n\s*\n/).filter((g) => /^User-agent:/m.test(g));
    const everyone = groups.find((g) => /^User-agent: \*$/m.test(g))!;
    for (const p of ['/r/', '/api/', '/admin']) expect(everyone).toContain(`Disallow: ${p}`);
    expect(text).not.toMatch(/^Disallow: \/$/m);
    // Link previewers may read a table's link for its card, and are kept out of the rest.
    const previewers = groups.find((g) => /^User-agent: facebookexternalhit$/m.test(g))!;
    expect(previewers).toContain('Allow: /r/');
    for (const p of ['/api/', '/admin']) expect(previewers).toContain(`Disallow: ${p}`);
    for (const g of groups.filter((g) => g !== previewers)) expect(g).not.toContain('Allow: /r/');
  });

  it('serves sounds as audio, cached for a day', async () => {
    const res = await fetch(`${base}/sfx/boom.wav`);
    expect(res.headers.get('content-type')).toBe('audio/wav');
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
  });

  it('lets a browser keep the felt for ten minutes, then answers "still the same?" without sending it again', async () => {
    const url = `${base}/art/felt/sky.webp`;
    const first = await fetch(url);
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('image/webp');
    expect(first.headers.get('cache-control')).toBe('public, max-age=600');
    expect(first.headers.get('content-length')).toBe('14');
    expect(await first.text()).toBe('RIFF felt WEBP');

    // The fingerprint is worked out while the file is first sent, so it's there from then on.
    const again = await fetch(url);
    const etag = again.headers.get('etag');
    expect(etag).toMatch(/^"[\w-]+"$/);
    await again.text();

    const same = await fetch(url, { headers: { 'if-none-match': etag! } });
    expect(same.status).toBe(304);
    expect(same.headers.get('cache-control')).toBe('public, max-age=600');
    expect(await same.text()).toBe('');
    // A proxy that compresses on the way out may hand the fingerprint back marked weak.
    expect((await fetch(url, { headers: { 'if-none-match': `"other", W/${etag}` } })).status).toBe(304);
    expect((await fetch(url, { headers: { 'if-none-match': '"other"' } })).status).toBe(200);
  });

  it('sends a changed picture again, with a new fingerprint', async () => {
    const file = path.join(dist, 'art', 'felt', 'moss.webp');
    const url = `${base}/art/felt/moss.webp`;
    fs.writeFileSync(file, 'old felt');
    await (await fetch(url)).text();
    const old = (await fetch(url)).headers.get('etag')!;
    fs.writeFileSync(file, 'new felt, a little longer');
    const changed = await fetch(url, { headers: { 'if-none-match': old } });
    expect(changed.status).toBe(200);
    expect(await changed.text()).toBe('new felt, a little longer');
    const now = (await fetch(url)).headers.get('etag');
    expect(now).toBeTruthy();
    expect(now).not.toBe(old);
  });

  it('a picture asked for again the moment it arrives has its fingerprint, even with the server busy', async () => {
    // File reads wait their turn on Node's thread pool, so the read that finds a file's end can
    // come after the browser already has every byte and asks again.
    let busy = true;
    const churn = () => {
      if (busy) crypto.pbkdf2('x', 'y', 20_000, 32, 'sha1', churn);
    };
    for (let i = 0; i < 8; i++) churn();
    try {
      const missing: number[] = [];
      for (let i = 0; i < 20; i++) {
        fs.writeFileSync(path.join(dist, 'art', 'felt', `busy-${i}.webp`), `felt ${i} `.repeat(1 + (i % 5)));
        const url = `${base}/art/felt/busy-${i}.webp`;
        await (await fetch(url)).text();
        if (!(await fetch(url)).headers.get('etag')) missing.push(i);
      }
      expect(missing).toEqual([]);
    } finally {
      busy = false;
    }
    // (Busy on purpose, 40 fetches: 2 seconds on AWS, and 16 on a slow, crowded computer, 2026-12-28.)
  }, 60_000);

  it('never tells a browser to keep the page itself, or a build file for less than forever', async () => {
    expect((await fetch(`${base}/`)).headers.get('cache-control')).toBe('no-cache');
    expect((await fetch(`${base}/robots.txt`)).headers.get('cache-control')).toBe('no-cache');
    expect((await fetch(`${base}/assets/app.js`)).headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });

  it('fills in an absolute link-preview image address', async () => {
    const html = await (await fetch(`${base}/r/BCDFG`)).text();
    expect(html).toContain(`content="http://127.0.0.1:${s.port}/art/og.jpg"`);
  });

  it('a game’s page gets its own link-preview picture, its address in full', async () => {
    const html = await (await fetch(`${base}/hearts`)).text();
    expect(html).toContain(`content="http://127.0.0.1:${s.port}/art/og/hearts.jpg"`);
  });

  it('never echoes a hostile Host header into the page', async () => {
    const html = await new Promise<string>((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: s.port, path: '/', headers: { host: 'evil.example"><script>alert(1)</script>' } }, (res) => {
        let body = '';
        res.on('data', (d) => (body += d));
        res.on('end', () => resolve(body));
      });
      req.on('error', reject);
      req.end();
    });
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('content="/art/og.jpg"');
  });

  it('never serves files outside the client folder', async () => {
    for (const p of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/..\\secret.txt', '/%5c..%5csecret.txt']) {
      const res = await fetch(`${base}${p}`);
      const body = await res.text();
      expect(body, p).not.toContain('TOP SECRET');
    }
  });

  it('answers malformed URLs with 400 instead of crashing', async () => {
    const res = await fetch(`${base}/%E0%A4%A`);
    expect(res.status).toBe(400);
    const nul = await fetch(`${base}/index.html%00.png`);
    expect(nul.status).toBe(400);
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
  });

  it('refuses non-GET methods', async () => {
    const res = await fetch(`${base}/`, { method: 'POST', body: 'x' });
    expect(res.status).toBe(405);
  });

  it('hides /stats without the token', async () => {
    expect((await fetch(`${base}/stats`)).status).toBe(404);
    expect((await fetch(`${base}/stats?token=wrong`)).status).toBe(404);
    const ok = await fetch(`${base}/stats?token=stats-token`);
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body).toHaveProperty('rooms');
    expect(JSON.stringify(body)).not.toMatch(/session|127\.0\.0\.1/);
  });
});

describe('live server: deploy slots and draining', () => {
  it('reports its release and slot on /healthz', async () => {
    const s = await startWith({}, { slot: 'b', release: 'abc123' });
    try {
      const res = await fetch(`http://127.0.0.1:${s.port}/healthz`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, release: 'abc123', slot: 'b', draining: false });
    } finally {
      await s.close();
    }
  });

  it('only makes room codes for its own slot', async () => {
    const s = await startWith({ privateRoomsPer10Min: 100, maxConnectionsPerIp: 100, connectsPerMinute: 1000 }, { slot: 'a', maxPrivateRooms: 30 });
    try {
      for (let i = 0; i < 12; i++) {
        const { c, w } = await joined(s.port, { kind: 'create-private' });
        expect(slotOfCode(w.room.code)).toBe('a');
        c.ws.close();
      }
      const { c, w } = await joined(s.port);
      expect(slotOfCode(w.room.code)).toBe('a');
      c.ws.close();
    } finally {
      await s.close();
    }
  });

  it('while draining, keeps games going but starts no new ones, then finishes', async () => {
    const s = await startWith({}, { slot: 'a', emptyRoomMs: 300 });
    try {
      const host = await joined(s.port, { kind: 'create-private' });
      const code = host.w.room.code;
      const drained = s.drain(60_000);
      expect(((await (await fetch(`http://127.0.0.1:${s.port}/healthz`)).json()) as { draining: boolean }).draining).toBe(true);

      // A friend can still join the room in progress...
      const friend = await joined(s.port, { kind: 'private', code });
      expect(friend.w.room.code).toBe(code);
      // ...but nobody can start a new table here.
      const c = connect(s.port);
      await c.opened;
      hello(c, { kind: 'create-private' });
      expect((await c.waitFor('error')).code).toBe('capacity');
      c.ws.close();

      // Once everyone leaves, the room closes and the drain finishes.
      host.c.ws.close();
      friend.c.ws.close();
      await drained;
      expect(s.manager.rooms.size).toBe(0);
    } finally {
      await s.close();
    }
  });
});

describe('deploy slots', () => {
  it('splits room codes evenly between the four box slots', () => {
    const counts = { a: 0, b: 0, c: 0, d: 0 };
    const alphabet = ROOM_CODE_ALPHABET;
    for (let i = 0; i < 4000; i++) {
      let code = '';
      for (let j = 0; j < ROOM_CODE_LENGTH; j++) code += alphabet[(i * 7 + j * 13 + ((i * j) % 17)) % alphabet.length];
      counts[slotOfCode(code)]++;
    }
    for (const n of Object.values(counts)) expect(n / 4000).toBeGreaterThan(0.2);
  });
});
