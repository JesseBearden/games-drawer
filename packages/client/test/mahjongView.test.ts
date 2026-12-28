/** Small parts of the Mahjong screen: the "You" on your tag, its winds at a hand's end, and the sounds it loads. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { CARD_SOUNDS, SHARED_SOUNDS, SOUND_NAMES } from '../src/audio';

vi.mock('../src/dom', () => ({ patchHtml: () => false, syncKeyed: () => {} }));
const { MJ_SOUNDS, windsAsPlayed, youMarkHtml } = await import('../src/mahjongView');

type View = Parameters<typeof windsAsPlayed>[0];
/** Just what windsAsPlayed looks at: the phase, the hand, the dealer, the round and each seat's wind. */
const view = (phase: View['phase'], hand: number, dealer: number, prevailing = 0) =>
  ({ phase, hand, dealer, prevailing, seats: [0, 1, 2, 3].map((i) => ({ name: `P${i}`, wind: (i - dealer + 4) % 4 })) }) as unknown as View;
const winds = (v: View) => v.seats.map((s) => s.wind);

describe('the Mahjong screen', () => {
  it('marks the bottom tag "You" for someone playing, and not for someone watching (whose bottom tag is seat 0’s)', () => {
    expect(youMarkHtml(0, 0)).toContain('You');
    expect(youMarkHtml(0, 3)).toContain('You');
    expect(youMarkHtml(1, 0)).toBe('');
    expect(youMarkHtml(0, null)).toBe('');
  });

  it('keeps the winds of the hand just played on the tags while its result is up', () => {
    // Hand 3 was dealt by seat 1 in the East round: seat 1 East, seat 2 South…
    const played = { hand: 3, dealer: 1, prevailing: 0 };
    // It ends, and the server has already passed the deal to seat 2 (and, here, into the South round).
    const end = windsAsPlayed(view('handEnd', 3, 2, 1), played);
    expect(winds(end)).toEqual([3, 0, 1, 2]);
    expect(end.dealer).toBe(1);
    expect(end.prevailing).toBe(0);
    // The same at the end of the game.
    expect(winds(windsAsPlayed(view('gameOver', 3, 2, 1), played))).toEqual([3, 0, 1, 2]);
    // The next hand starts: its own winds.
    expect(winds(windsAsPlayed(view('opening', 4, 2, 1), played))).toEqual([2, 3, 0, 1]);
    expect(winds(windsAsPlayed(view('playing', 4, 2, 1), played))).toEqual([2, 3, 0, 1]);
    // A page that never saw hand 3 played has nothing to go on.
    expect(winds(windsAsPlayed(view('handEnd', 3, 2), null))).toEqual([2, 3, 0, 1]);
    expect(winds(windsAsPlayed(view('handEnd', 3, 2), { hand: 2, dealer: 1, prevailing: 0 }))).toEqual([2, 3, 0, 1]);
  });

  it('loads the sounds it plays, and none of the card games’ own', () => {
    const source = fs.readFileSync(fileURLToPath(new URL('../src/mahjongView.ts', import.meta.url)), 'utf8');
    // The sounds in its calls to play(…), as audio.test.ts reads the card games' (a word elsewhere may just be a game's word).
    const calls = [...source.matchAll(/play\(([^;]*)\);/g)].map((m) => m[1]);
    const named = new Set(calls.flatMap((c) => [...c.matchAll(/'(\w+)'/g)].map((m) => m[1])).filter((w) => (SOUND_NAMES as string[]).includes(w)));
    // Everything it plays is loaded with the table (or for every table).
    for (const s of named) expect([...MJ_SOUNDS, ...SHARED_SOUNDS]).toContain(s);
    // And all it loads is played: by the table, or (someone arriving) by the shell at any table.
    for (const s of MJ_SOUNDS) expect(s === 'lobbyJoin' || named.has(s)).toBe(true);
    for (const s of CARD_SOUNDS) if (!['yourTurn', 'handEnd', 'lobbyJoin'].includes(s)) expect(MJ_SOUNDS).not.toContain(s);
  });
});
