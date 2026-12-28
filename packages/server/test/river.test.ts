import { describe, expect, it } from 'vitest';
import { RIVER, Rng, ROBOT_NAMES, riverClash, type ComputerLevel, type GameServerMessage, type RiverEvent, type RiverScore, type RiverServerMessage } from '@tank/shared';
import { RiverGame } from '../src/games/river';
import { riverRound } from './levelGames';
import { chooseBotPiece, RIVER_BOTS } from '../src/games/riverBots';
import type { GameHost, Member } from '../src/games/types';

/** A table with these people, a clock the test moves, and every message kept. */
function table(names: string[], opts: { players?: number; seed?: number } = {}) {
  let now = 1_000_000;
  const rng = new Rng(opts.seed ?? 3);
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
  const game = new RiverGame(host, { players: opts.players });
  for (const m of members) game.addPlayer(m);
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      now += 1000 / RIVER.stepsPerSecond;
      game.step();
    }
  };
  const states = () => broadcasts.filter((b): b is Extract<RiverServerMessage, { t: 'rv-state' }> => b.t === 'rv-state');
  /** The newest update, with the players' list and the round as last sent (they go only when they change). */
  const lastState = () => {
    const all = states();
    const newest = [...all].reverse();
    return { ...all.at(-1)!, players: newest.find((s) => s.players)!.players!, round: newest.find((s) => s.round)!.round! };
  };
  return { game, members, sent, broadcasts, logs, step, states, lastState };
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

  it('sends the scoreboards only when they change (and every 5 seconds), clocks to the second', () => {
    const t = table(['Liz', 'Sam']);
    t.step(60 * 4);
    // Nobody has scored: only the first update had them.
    expect(t.states().filter((s) => s.players)).toHaveLength(1);
    t.step(60);
    expect(t.states().filter((s) => s.players)).toHaveLength(2);
    // Liz's run starts: her clock goes out once a second, in whole seconds.
    const liz = (t.game as unknown as { scores: Map<number, RiverScore> }).scores.get(0)!;
    liz.score = 1;
    liz.runStart = 1_000_000;
    liz.lastScoredAt = 1_000_000;
    const before = t.states().length;
    t.step(60 * 3);
    const sent = t.states().slice(before).filter((s) => s.players);
    expect(sent.length).toBeGreaterThanOrEqual(3);
    expect(sent.length).toBeLessThanOrEqual(5);
    for (const s of sent) expect(s.players![0].clockMs % 1000).toBe(0);
  });

  it('sends the round only when it changes (and every 5 seconds): the page counts its time down', () => {
    const t = table(['Liz', 'Sam']);
    t.step(60 * 4);
    const first = t.states().filter((s) => s.round);
    expect(first).toHaveLength(1);
    expect(first[0].round).toMatchObject({ mode: 'round', over: false });
    t.step(60);
    // Every 5 seconds anyway, with its time left right at that update's tick.
    const again = t.states().filter((s) => s.round);
    expect(again).toHaveLength(2);
    const ticks = again[1].tick - again[0].tick;
    expect(again[0].round!.leftMs - again[1].round!.leftMs).toBeCloseTo((ticks * 1000) / RIVER.stepsPerSecond, -1);
    // Its end goes out with the next update.
    let before = 0;
    while (!t.game.round().over) {
      before = t.states().length;
      t.step(1);
    }
    t.step(RIVER.stateEvery);
    expect(t.states().slice(before).some((s) => s.round?.over)).toBe(true);
  });

  it('logs a round’s start once everyone has a boat', () => {
    const t = table(['Liz'], { players: 3 });
    t.step();
    expect(t.logs.filter((l) => l.type === 'river_round_start').map((l) => l.fields)).toEqual([{ minutes: 3, boats: 1, computers: 2, round: 1 }]);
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

  it('one person plays on their own; two or more play a timed round', () => {
    expect(table(['Liz']).game.round()).toEqual({ mode: 'solo', minutes: 3, leftMs: 0, over: false });
    const t = table(['Liz', 'Sam']);
    expect(t.game.round()).toMatchObject({ mode: 'round', minutes: 3, leftMs: 180_000, over: false });
  });

  it('two people race even if one’s phone has just dropped as it starts (they get a boat)', () => {
    const t = table(['Liz', 'Sam']);
    const host = (t.game as unknown as { host: GameHost }).host;
    t.members[1] = { ...t.members[1], conn: null, awaySince: host.now() };
    expect(new RiverGame(host, { players: 2 }).round().mode).toBe('round');
  });

  it('a timed round ends on time, stops everyone, names the winner, and can be played again', () => {
    const t = table(['Liz', 'Sam']);
    const chat: string[] = [];
    (t.game as unknown as { host: GameHost }).host.systemChat = (text) => chat.push(text);
    // Liz scores 1 point (her own clock starts); nobody's points drain in a round.
    const liz = (t.game as unknown as { scores: Map<number, RiverScore> }).scores.get(0)!;
    liz.score = 1;
    liz.best = 1;
    liz.runStart = 1_000_000;
    liz.lastScoredAt = 1_000_000;
    t.step(60 * 30);
    expect(liz.score).toBe(1);
    expect(liz.clockMs).toBeGreaterThan(29_000);
    t.step(60 * 151);
    expect(t.game.round().over).toBe(true);
    expect(chat.at(-1)).toBe('River Game: Liz won with 1 point.');
    // Paddling is over until the next round.
    t.game.handle(t.members[0], { t: 'rv-go', x: 800, y: 400, obj: null });
    expect(t.game.world.boats.get(0)!.holding).toBe(true);
    t.game.handle(t.members[1], { t: 'rv-again' });
    expect(t.game.round()).toMatchObject({ over: false, leftMs: 180_000 });
    expect(liz.score).toBe(1); // (the old scoreboard object)
    t.step(RIVER.stateEvery);
    expect(t.lastState().players.map((p) => p.score)).toEqual([0, 0]);
    expect(t.lastState().round.over).toBe(false);
  });

  it('the round length comes from the table', () => {
    const t = table(['Liz', 'Sam']);
    const g = new RiverGame((t.game as unknown as { host: GameHost }).host, { minutes: 5 });
    expect(g.round()).toMatchObject({ mode: 'round', minutes: 5, leftMs: 300_000 });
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

describe('River Game against the computer (user, 2026-12-06)', () => {
  const events = (t: ReturnType<typeof table>) => t.broadcasts.flatMap((b) => (b.t === 'rv-state' ? b.events : []));
  const pickups = (t: ReturnType<typeof table>, boat: number) => events(t).filter((e): e is Extract<RiverEvent, { type: 'pickup' }> => e.type === 'pickup' && e.boat === boat);

  it('makes up the number the table picked with computers, so one person races', () => {
    const t = table(['Liz'], { players: 3 });
    t.step(RIVER.stateEvery);
    const players = t.lastState().players;
    expect(players.map((p) => p.name)).toEqual(['Liz', expect.any(String), expect.any(String)]);
    const computers = players.filter((p) => p.bot);
    expect(computers).toHaveLength(2);
    for (const c of computers) expect(ROBOT_NAMES).toContain(c.name);
    expect(new Set(players.map((p) => p.color)).size).toBe(3);
    expect(new Set(players.map((p) => p.craft)).size).toBe(3);
    expect(t.game.round()).toMatchObject({ mode: 'round', minutes: 3, over: false });
    // How good they are goes with the round, for Game Rules, while there are any.
    expect(t.game.round().level).toBe('medium');
    expect(table(['Liz', 'Sam'], { players: 2 }).game.round()).not.toHaveProperty('level');
  });

  it('one picked, or as many as there are people: no computers', () => {
    expect(table(['Liz'], { players: 1 }).game.round().mode).toBe('solo');
    const t = table(['Liz', 'Sam'], { players: 1 });
    t.step(RIVER.stateEvery);
    expect(t.lastState().players.some((p) => p.bot)).toBe(false);
  });

  it('the computers go after litter on their own and score it', () => {
    const t = table(['Liz'], { players: 2 });
    t.step(60 * 60);
    const got = pickups(t, 0);
    // About one piece every 3 to 4 seconds: a minute is plenty for 10.
    expect(got.length).toBeGreaterThan(10);
    expect(got.some((e) => e.points > 0)).toBe(true);
  });

  it('isn’t too good: someone choosing within a second beats every computer, round after round', () => {
    for (const seed of [1, 2, 3, 4]) {
      const t = table(['Liz'], { players: 4, seed });
      // (The computers took boats 0 to 2 as the game started.)
      const liz = 3;
      let wantAt = 0;
      let now = 0;
      while (!t.game.round().over) {
        t.step();
        now += 1000 / RIVER.stepsPerSecond;
        const b = t.game.world.boats.get(liz)!;
        if (b.target !== null) {
          wantAt = Infinity;
          continue;
        }
        if (wantAt === Infinity) wantAt = now + 800;
        if (now < wantAt) continue;
        // The nearest piece she may take.
        const last = (t.game as unknown as { scores: Map<number, RiverScore> }).scores.get(liz)!.last;
        const near = t.game.world.objects
          .filter((o) => o.rise >= RIVER.pickableRise && o.x > 0 && o.x < RIVER.width - 70 && !riverClash(last, o.kind))
          .sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y))[0];
        if (near) t.game.handle(t.members[0], { t: 'rv-go', x: near.x, y: near.y, obj: near.id });
      }
      t.step(RIVER.stateEvery);
      const [her, ...computers] = t.lastState().players;
      expect(her.name).toBe('Liz');
      for (const c of computers) expect(her.score).toBeGreaterThan(c.score);
    }
  });

  it('Hard beats Medium and Medium beats Easy, and someone quick can still beat Hard', () => {
    const wins = (one: Parameters<typeof riverRound>[0][number], others: ComputerLevel, rounds: number) => {
      const rng = new Rng(2028);
      let won = 0;
      for (let i = 0; i < rounds; i++) won += riverRound([0, 1, 2, 3].map((s) => (s === i % 4 ? one : others)), rng).won[i % 4];
      return won / rounds;
    };
    // (A quarter each would be even.)
    expect(wins('hard', 'medium', 40)).toBeGreaterThan(0.5);
    expect(wins('medium', 'easy', 40)).toBeGreaterThan(0.4);
    expect(wins([800, 1300], 'hard', 24)).toBeGreaterThan(0.75);
  }, 60_000);

  it('a computer slips now and then: about one piece in sixteen ends its run', () => {
    const t = table(['Liz'], { players: 4 });
    t.step(60 * 60 * 3);
    const got = [0, 1, 2].flatMap((b) => pickups(t, b));
    const slips = got.filter((e) => e.clash).length;
    expect(got.length).toBeGreaterThan(90);
    expect(slips).toBeGreaterThan(0);
    expect(slips / got.length).toBeLessThan(RIVER_BOTS.medium.slip * 2);
  });

  it('chooses a piece it may take, leaving one another boat is closer to and after', () => {
    const t = table(['Liz'], { players: 2 });
    const w = t.game.world;
    const me = w.boats.get(0)!;
    const liz = w.boats.get(1)!;
    w.objects = [];
    me.x = 400;
    me.y = 450;
    liz.x = 640;
    liz.y = 450;
    const piece = (id: number, kind: number, x: number) => ({ id, kind, x, y: 450, vx: 0, vy: 0, rise: 1 });
    // Its last piece was a red can (0): a yellow can (1) clashes; Liz is after the near shoe.
    w.objects.push(piece(1, 1, 450), piece(2, 7, 600), piece(3, 13, 900));
    liz.target = 2;
    for (let i = 0; i < 20; i++) expect(chooseBotPiece(w, 0, 0, () => 0.99)?.id).toBe(3);
    // With nothing it may take, it waits.
    w.objects = [piece(1, 1, 450)];
    expect(chooseBotPiece(w, 0, 0, () => 0.5)).toBeNull();
  });

  it('someone arriving takes over a computer’s boat where it is, with their own scoreboard', () => {
    const t = table(['Liz'], { players: 4 });
    t.step(60 * 30);
    const before = t.game.world.boats.size;
    const sam: Member = { session: 'session-x', pid: 'pid-x', alias: 'ax', name: 'Sam', color: 7, device: 'phone', conn: { send() {}, close() {} }, awaySince: null };
    t.members.push(sam);
    t.game.addPlayer(sam);
    t.game.sendInit(sam);
    const init = t.sent.at(-1)!.msg as Extract<RiverServerMessage, { t: 'rv-init' }>;
    expect(init.boat).toBe(2);
    expect(t.game.world.boats.size).toBe(before);
    const mine = init.players.find((p) => p.boat === 2)!;
    expect(mine).toMatchObject({ name: 'Sam', score: 0, best: 0 });
    expect(mine.bot).toBeUndefined();
    expect(init.players.filter((p) => p.bot)).toHaveLength(2);
  });

  it('someone arriving takes over a computer even with boats free, so the table keeps the number it picked', () => {
    const t = table(['Liz'], { players: 2 });
    t.step(60 * 5);
    const sam: Member = { session: 'session-x', pid: 'pid-x', alias: 'ax', name: 'Sam', color: 7, device: 'phone', conn: { send() {}, close() {} }, awaySince: null };
    t.members.push(sam);
    t.game.addPlayer(sam);
    t.game.sendInit(sam);
    const init = t.sent.at(-1)!.msg as Extract<RiverServerMessage, { t: 'rv-init' }>;
    expect(init.boat).toBe(0);
    expect(t.game.world.boats.size).toBe(2);
    expect(init.players.map((p) => [p.name, !!p.bot])).toEqual([
      ['Liz', false],
      ['Sam', false],
    ]);
    // A third person, with no computer left to take over: a boat of their own.
    const ann: Member = { ...sam, session: 'session-y', alias: 'ay', name: 'Ann', color: 6 };
    t.members.push(ann);
    t.game.addPlayer(ann);
    expect(t.game.world.boats.size).toBe(3);
  });

  it('a computer with someone’s name, or colour, takes another', () => {
    const t = table(['Liz'], { players: 2 });
    t.step(RIVER.stateEvery);
    const computer = t.lastState().players.find((p) => p.bot)!;
    t.members[0] = { ...t.members[0], name: computer.name };
    t.game.renamed(t.members[0]);
    t.step(RIVER.stateEvery);
    const now = t.lastState().players.find((p) => p.bot)!;
    expect(now.name).not.toBe(computer.name);
    expect(ROBOT_NAMES).toContain(now.name);
  });
});

describe('River Game: coming back in a new tab (user, 2026-12-07)', () => {
  /** Sam's page drops and he opens the link again in a new tab: the room takes him off and adds him again. */
  function newTab(t: ReturnType<typeof table>) {
    const old = t.members[1];
    t.game.disconnect(old);
    t.step(30);
    t.members.splice(1, 1);
    t.game.removePlayer(old, { comingBack: true });
    const back: Member = { ...old, session: 'session-sam-2', pid: 'pid-sam-2', alias: 'a-sam-2' };
    t.members.push(back);
    expect(t.game.addPlayer(back, undefined, old.session)).toBe(true);
    return back;
  }
  const scoreOf = (t: ReturnType<typeof table>, boat: number) => (t.game as unknown as { scores: Map<number, RiverScore> }).scores.get(boat)!;

  it('keeps his boat, where it is, and his score, best, clock and run', () => {
    const t = table(['Liz', 'Sam']);
    t.step(60);
    const s = scoreOf(t, 1);
    Object.assign(s, { score: 7, best: 12, clockMs: 21_000, bestClockMs: 40_000, last: 3, streak: 2, runStart: 1_000_500, lastScoredAt: 1_000_900, runs: 2 });
    const boat = t.game.world.boats.get(1)!;
    const back = newTab(t);
    const where = { x: boat.x, y: boat.y };
    t.game.sendInit(back);
    const init = t.sent.at(-1)!.msg as Extract<RiverServerMessage, { t: 'rv-init' }>;
    expect(init.boat).toBe(1);
    expect(t.game.world.boats.size).toBe(2);
    expect(t.game.world.boats.get(1)).toBe(boat);
    expect(init.boats.find((b) => b[0] === 1)).toBeDefined();
    expect(boat).toMatchObject(where);
    expect(scoreOf(t, 1)).toBe(s);
    expect(s).toMatchObject({ score: 7, best: 12, last: 3, streak: 2, runs: 2 });
    expect(init.players.find((p) => p.boat === 1)).toMatchObject({ name: 'Sam', alias: 'a-sam-2', score: 7, best: 12, away: false });
    // He paddles it from his new tab.
    t.game.handle(back, { t: 'rv-go', x: 900, y: 300, obj: null });
    expect(t.game.world.boats.get(1)!.holding).toBe(false);
  });

  it('a boat taken over from a computer comes back too, and no computer takes his place meanwhile', () => {
    const t = table(['Liz'], { players: 3 });
    t.step(60);
    const sam: Member = { session: 'session-sam', pid: 'pid-sam', alias: 'a-sam', name: 'Sam', color: 7, device: 'phone', conn: { send() {}, close() {} }, awaySince: null };
    t.members.push(sam);
    t.game.addPlayer(sam);
    const boatOf = (s: string) => (t.game as unknown as { boats: Map<string, number> }).boats.get(s);
    const boat = boatOf('session-sam')!;
    scoreOf(t, boat).score = 4;
    const computers = () => (t.game as unknown as { bots: Map<number, unknown> }).bots.size;
    const before = computers();
    newTab(t);
    expect(boatOf('session-sam-2')).toBe(boat);
    expect(scoreOf(t, boat).score).toBe(4);
    expect(computers()).toBe(before);
    expect(t.game.world.boats.size).toBe(3);
  });

  it('nobody claiming it, or leaving for good: the boat and its score go', () => {
    const t = table(['Liz', 'Sam']);
    t.step(10);
    const old = t.members[1];
    t.members.splice(1, 1);
    t.game.removePlayer(old, { comingBack: true });
    t.step(1);
    expect(t.game.world.boats.has(1)).toBe(false);
    // Someone joining afterwards starts from zero, as before.
    const back: Member = { ...old, session: 'session-sam-2' };
    t.members.push(back);
    t.game.addPlayer(back, undefined, old.session);
    t.game.sendInit(back);
    const init = t.sent.at(-1)!.msg as Extract<RiverServerMessage, { t: 'rv-init' }>;
    expect(init.players.find((p) => p.boat === init.boat)).toMatchObject({ score: 0, best: 0 });
  });
});
