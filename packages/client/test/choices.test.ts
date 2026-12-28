import { describe, expect, it } from 'vitest';
import { GAMES, type GameChoices, type GameId, type TableSetup } from '@tank/shared';
import { defaultChoices, keepTableChoices } from '../src/choices';

/** (Picking a game and changing it at a real table: server tableRules.test.ts and levels.test.ts.) */
describe('the table’s choices become this page’s', () => {
  const table = (over: Partial<TableSetup>): TableSetup => ({ pick: null, seats: [null, null, null, null], ready: [], players: 4, mahjong: { points: true, full: false, learning: false }, ...over });

  it('for the game picked, and no other', () => {
    const spades: GameChoices = { ...defaultChoices('spades'), level: 'hard' };
    const yours = new Map<GameId, GameChoices>([['spades', spades]]);
    keepTableChoices(yours, table({ pick: 'hearts', level: 'easy', rules: { target: 50, passing: true, moon: 'others' } }));
    expect(yours.get('hearts')).toEqual({ level: 'easy', rules: { target: 50, passing: true, moon: 'others' } });
    expect(yours.get('spades')).toBe(spades);
    keepTableChoices(yours, table({}));
    expect([...yours.keys()].sort()).toEqual(['hearts', 'spades']);
  });

  it('not Jigsaw’s picture, nor a solitaire game’s rules: each person’s own', () => {
    const yours = new Map<GameId, GameChoices>();
    keepTableChoices(yours, table({ pick: 'jigsaw', jigsaw: { image: 'surprise', pieces: 200 } }));
    for (const g of GAMES) if (['klondike', 'spider', 'freecell', 'pyramid'].includes(g.id)) keepTableChoices(yours, table({ pick: g.id }));
    expect(yours.size).toBe(0);
  });
});
