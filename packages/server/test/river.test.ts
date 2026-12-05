import { describe, expect, it } from 'vitest';
import { RIVER, Rng, type GameServerMessage, type RiverServerMessage } from '@tank/shared';
import { RiverGame } from '../src/games/river';
import type { GameHost, Member } from '../src/games/types';

/** A table with these people, a clock the test moves, and every message kept. */
function table(names: string[]) {
  let now = 1_000_000;
  const rng = new Rng(3);
  const members: Member[] = names.map((name, i) => ({
    session: `session-${i}`,
    pid: `pid-${i}`,
    alias: `a${i}`,
    name,
    color: i,
    device: 'desktop',
    conn: { send() {}, close() {} },
    awaySince: null,
  }));
  const sent: { to: string; msg: GameServerMessage }[] = [];
  const broadcasts: GameServerMessage[] = [];
  const logs: { type: string; fields: Record<string, unknown> }[] = [];
  const host: GameHost = {
    code: 'ABCDEF',
    now: () => now,
    members: () => members,
    member: (s) => members.find((m) => m.session === s),
    send: (to, msg) => sent.push({ to: to.session, msg }),
    broadcast: (msg) => broadcasts.push(msg),
    broadcastTogether: (out) => out.forEach((o) => broadcasts.push(o.msg)),
    systemChat: () => {},
    log: (type, fields) => logs.push({ type, fields }),
    randomInt: (n) => rng.int(0, n - 1),
    mayStartPuzzle: () => false,
    puzzleStarted: () => {},
  };
  const game = new RiverGame(host);
  for (const m of members) game.addPlayer(m);
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      now += 1000 / RIVER.stepsPerSecond;
      game.step();
    }
  };
  const lastState = () => broadcasts.filter((b): b is Extract<RiverServerMessage, { t: 'rv-state' }> => b.t === 'rv-state').at(-1)!;
  return { game, members, sent, broadcasts, logs, step, lastState };
}

describe('River Game on the server', () => {
  it('gives everyone a boat and sends the whole river to each', () => {
    const t = table(['Liz', 'Sam']);
    for (const m of t.members) t.game.sendInit(m);
    const inits = t.sent.map((s) => s.msg).filter((m) => m.t === 'rv-init');
    expect(inits).toHaveLength(2);
    const first = inits[0] as Extract<RiverServerMessage, { t: 'rv-init' }>;
    expect(first.boat).toBe(0);
    expect(first.boats).toHaveLength(2);
    expect(first.players.map((p) => p.name)).toEqual(['Liz', 'Sam']);
    expect(first.objs.length).toBe(RIVER.minObjects);
  });

  it('tells everyone where everything is 20 times a second', () => {
    const t = table(['Liz']);
    t.step(60);
    expect(t.broadcasts.filter((b) => b.t === 'rv-state')).toHaveLength(60 / RIVER.stateEvery);
  });

  it('paddling after a piece picks it up and scores it', () => {
    const t = table(['Liz']);
    const boat = t.game.world.boats.get(0)!;
    const o = t.game.world.objects.reduce((best, p) => (Math.hypot(p.x - boat.x, p.y - boat.y) < Math.hypot(best.x - boat.x, best.y - boat.y) ? p : best));
    t.game.handle(t.members[0], { t: 'rv-go', x: o.x, y: o.y, obj: o.id });
    let got = null;
    for (let i = 0; i < 60 * 15 && !got; i++) {
      t.step();
      got = t.broadcasts.flatMap((b) => (b.t === 'rv-state' ? b.events : [])).find((e) => e.type === 'pickup') ?? null;
    }
    expect(got).toMatchObject({ type: 'pickup', boat: 0, kind: o.kind, points: 1, clash: null });
    t.step(RIVER.stateEvery);
    expect(t.lastState().players[0]).toMatchObject({ score: 1, best: 1, last: o.kind });
  });

  it('someone who drops out keeps their boat; someone who leaves gives it up', () => {
    const t = table(['Liz', 'Sam']);
    expect(t.game.disconnect(t.members[1])).toBe('Their boat waits for them.');
    expect(t.game.world.boats.size).toBe(2);
    expect(t.game.reconnect(t.members[1])).toBe(true);
    t.game.removePlayer(t.members[1]);
    expect(t.game.world.boats.size).toBe(1);
  });

  it('a fifth person watches until a boat frees up', () => {
    const t = table(['A', 'B', 'C', 'D']);
    const extra: Member = { session: 'session-x', pid: 'pid-x', alias: 'ax', name: 'E', color: 4, device: 'phone', conn: { send() {}, close() {} }, awaySince: null };
    t.members.push(extra);
    expect(t.game.addPlayer(extra)).toBe(true);
    t.game.sendInit(extra);
    expect((t.sent.at(-1)!.msg as Extract<RiverServerMessage, { t: 'rv-init' }>).boat).toBe(-1);
    t.game.removePlayer(t.members[0]);
    t.game.seatWatchers();
    expect((t.sent.at(-1)!.msg as Extract<RiverServerMessage, { t: 'rv-init' }>).boat).toBe(0);
  });
});
