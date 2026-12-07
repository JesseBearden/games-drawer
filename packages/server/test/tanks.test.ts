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
  for (let i = 0; i < 10 && tank.phase !== 'carried'; i++) {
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
