/** Tanks on the server: what a person's input does to their tank. */
import { describe, expect, it } from 'vitest';
import type { GameInput } from '@tank/shared';
import { TanksGame } from '../src/games/tanks';
import type { GameHost, Member } from '../src/games/types';

/** Mom alone at a Tanks table, her tank just picked up by the helicopter. */
function carried() {
  let now = 1_000_000;
  const mom: Member = { session: 's1', pid: 'p1', alias: 'a1', name: 'Mom', color: 1, device: 'phone', conn: { send() {}, close() {} }, awaySince: null };
  const host: GameHost = {
    code: 'ABCDEF',
    now: () => now,
    members: () => [mom],
    member: (s) => (s === mom.session ? mom : undefined),
    send() {},
    broadcast() {},
    broadcastTogether() {},
    systemChat() {},
    log() {},
    randomInt: (n) => Math.floor(Math.random() * n),
    mayStartPuzzle: () => false,
    puzzleStarted() {},
  };
  const game = new TanksGame(host, { seed: 5 });
  game.addPlayer(mom);
  const tank = game.world.tanks.get(game.tankIdOf(mom.session)!)!;
  // (Its helicopter comes after a short delay of its own: config heliStaggerTicks.)
  for (let i = 0; i < 120 && tank.phase !== 'carried'; i++) {
    now += 16;
    game.step();
  }
  expect(tank.phase).toBe('carried');
  return { tank, send: (input: GameInput) => game.handle(mom, input) };
}

describe('a tank hanging under the helicopter', () => {
  it('stays on when a move key, a touch arrow or a pad bumper is let go, or the page loses focus', () => {
    const { tank, send } = carried();
    send({ t: 'move', dir: 0 });
    expect(tank.phase).toBe('carried');
  });

  it('stays on for anything else that isn’t the drop (a fire or move sent before the page knew)', () => {
    const { tank, send } = carried();
    send({ t: 'move', dir: 1 });
    send({ t: 'move', dir: -1 });
    send({ t: 'fire', angle: 45, power: 50 });
    send({ t: 'aim', angle: 30, power: 40 });
    expect(tank.phase).toBe('carried');
    // Aiming still turns the barrel while it rides.
    expect(tank.angle).toBe(30);
  });

  it('drops on the drop itself (any press while the page sees it carried)', () => {
    const { tank, send } = carried();
    send({ t: 'drop' });
    expect(tank.phase).not.toBe('carried');
  });
});

describe('coming back in a new tab (user, 2026-12-07: "give them back their old tank")', () => {
  /** A Tanks table whose people come and go as the room says (Room.join, removeForGood). */
  function table() {
    let now = 1_000_000;
    const person = (session: string, name: string, color: number): Member => ({ session, pid: `p-${session}`, alias: `a-${session}`, name, color, device: 'phone', conn: { send() {}, close() {} }, awaySince: null });
    const members: Member[] = [person('jesse', 'Jesse', 0), person('mom-1', 'Mom', 1)];
    const host: GameHost = {
      code: 'ABCDEF',
      now: () => now,
      members: () => members,
      member: (s) => members.find((m) => m.session === s),
      send() {},
      broadcast() {},
      broadcastTogether() {},
      systemChat() {},
      log() {},
      randomInt: (n) => Math.floor(Math.random() * n),
      mayStartPuzzle: () => false,
      puzzleStarted() {},
    };
    const game = new TanksGame(host, { seed: 9 });
    for (const m of members) game.addPlayer(m);
    const step = (n: number) => {
      for (let i = 0; i < n; i++) {
        now += 16;
        game.step();
      }
    };
    /** Mom's page drops (a bot drives her tank meanwhile) and she opens the link again in a new tab. */
    const newTab = () => {
      const old = members[1];
      game.disconnect(old, 'disconnect');
      step(30);
      const t = game.world.tanks.get(game.tankIdOf(old.session)!)!;
      const where = { x: t.x, y: t.y, phase: t.phase };
      members.splice(1, 1);
      game.removePlayer(old, { comingBack: true });
      const back = person('mom-2', 'Mom', old.color);
      members.push(back);
      expect(game.addPlayer(back, undefined, old.session)).toBe(true);
      return { back, where };
    };
    return { game, members, step, newTab, person };
  }

  it('gets back the tank she had, where it was, at its level, kills, lives and shield', () => {
    const { game, step, newTab } = table();
    step(10);
    const id = game.tankIdOf('mom-1')!;
    const tank = game.world.tanks.get(id)!;
    // Her tank on the ground with a run going: level 3, 2 knock-outs, a life lost, shielded.
    // (A bot drives it while she's away, so where it ends up is where it is when she's back.)
    tank.phase = 'ground';
    tank.x = 700;
    tank.y = game.world.terrain.groundBelow(700, 0);
    game.world.helis = game.world.helis.filter((h) => h.tankId !== id);
    Object.assign(tank, { level: 3, kills: 2, deaths: 1, protectedUntil: game.world.tick + 600, angle: 120 });
    const run = tank.runId;
    const { back, where } = newTab();
    expect(game.tankIdOf('mom-2')).toBe(id);
    expect(game.tankIdOf('mom-1')).toBeNull();
    const t = game.world.tanks.get(id)!;
    expect(t).toBe(tank);
    expect(t).toMatchObject({ level: 3, kills: 2, deaths: 1, runId: run, ...where, name: 'Mom', color: back.color, controller: 'human' });
    expect(game.world.isProtected(t)).toBe(true);
    expect(game.world.bots.has(id)).toBe(false);
    // Still four tanks: nobody was given a fresh one.
    expect(game.world.tanks.size).toBe(4);
    const info = game.snapshot().tanks.find((i) => i.id === id)!;
    expect(info).toMatchObject({ name: 'Mom', level: 3, kills: 2, away: false, ownerAlias: back.alias });
  });

  it('a tank under the helicopter is still there, and drops when she says (not at the bot’s spot)', () => {
    const { game, step, newTab } = table();
    step(2);
    const id = game.tankIdOf('mom-1')!;
    const carried = () => game.world.helis.find((h) => h.tankId === id && h.carrying);
    for (let i = 0; i < 120 && !carried(); i++) step(1);
    newTab();
    expect(game.tankIdOf('mom-2')).toBe(id);
    expect(game.world.tanks.get(id)!.phase).toBe('carried');
    expect(carried()!.dropX).toBeNull();
  });

  it('a knocked-out tank keeps its level and comes back on the helicopter as usual', () => {
    const { game, step, newTab } = table();
    const id = game.tankIdOf('mom-1')!;
    const tank = game.world.tanks.get(id)!;
    // In play: her helicopter has come (each waits its own short delay at the start).
    for (let i = 0; i < 120 && tank.phase === 'dead'; i++) step(1);
    tank.level = 5;
    tank.kills = 4;
    game.world.killTank(tank, 'environment', null, null);
    expect(tank.phase).toBe('dead');
    newTab();
    expect(game.tankIdOf('mom-2')).toBe(id);
    expect(tank).toMatchObject({ level: 5, kills: 4, deaths: 1 });
    step(game.world.cfg.respawnDelayTicks + 120);
    expect(tank.phase).not.toBe('dead');
    expect(tank.level).toBe(5);
  });

  it('nobody claiming it: the kept tank is an ordinary bot again, and a stranger starts from level 0', () => {
    const { game, members, step, person } = table();
    step(10);
    const old = members[1];
    const id = game.tankIdOf(old.session)!;
    game.world.tanks.get(id)!.level = 6;
    game.disconnect(old, 'disconnect');
    members.splice(1, 1);
    game.removePlayer(old, { comingBack: true });
    // Not claimed before the next step: let go, as anyone leaving.
    step(1);
    expect(game.world.tanks.get(id)?.name ?? 'gone').not.toBe('Mom');
    const sam = person('sam', 'Sam', 5);
    members.push(sam);
    game.addPlayer(sam, undefined, old.session);
    expect(game.world.tanks.get(game.tankIdOf('sam')!)!.level).toBe(0);
  });

  it('leaving for good (Leave table, or making way) still gives the tank up', () => {
    const { game, members, step, person } = table();
    step(10);
    const old = members[1];
    const id = game.tankIdOf(old.session)!;
    game.world.tanks.get(id)!.level = 4;
    members.splice(1, 1);
    game.removePlayer(old);
    expect(game.world.tanks.get(id)?.name ?? 'gone').not.toBe('Mom');
    const back = person('mom-2', 'Mom', old.color);
    members.push(back);
    game.addPlayer(back, undefined, old.session);
    expect(game.world.tanks.get(game.tankIdOf('mom-2')!)!.level).toBe(0);
  });

  it('a reload on the same page keeps everything, as before', () => {
    const { game, members, step } = table();
    step(10);
    const mom = members[1];
    const id = game.tankIdOf(mom.session)!;
    game.world.tanks.get(id)!.level = 2;
    game.disconnect(mom, 'disconnect');
    step(30);
    game.reconnect(mom);
    expect(game.tankIdOf(mom.session)).toBe(id);
    expect(game.world.tanks.get(id)).toMatchObject({ level: 2, controller: 'human', name: 'Mom' });
  });
});
