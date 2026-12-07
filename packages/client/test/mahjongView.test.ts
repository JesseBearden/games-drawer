/** Small parts of the Mahjong screen: the "You" on your tag, and the sounds it loads. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { CARD_SOUNDS, SHARED_SOUNDS, SOUND_NAMES } from '../src/audio';

vi.mock('../src/dom', () => ({ patchHtml: () => false, syncKeyed: () => {} }));
const { MJ_SOUNDS, youMarkHtml } = await import('../src/mahjongView');

describe('the Mahjong screen', () => {
  it('marks the bottom tag "You" for someone playing, and not for someone watching (whose bottom tag is seat 0’s)', () => {
    expect(youMarkHtml(0, 0)).toContain('You');
    expect(youMarkHtml(0, 3)).toContain('You');
    expect(youMarkHtml(1, 0)).toBe('');
    expect(youMarkHtml(0, null)).toBe('');
  });

  it('loads the sounds it plays, and none of the card games’ own', () => {
    const source = fs.readFileSync(fileURLToPath(new URL('../src/mahjongView.ts', import.meta.url)), 'utf8');
    const named = new Set([...source.matchAll(/'(\w+)'/g)].map((m) => m[1]).filter((w) => (SOUND_NAMES as string[]).includes(w)));
    // Everything it plays is loaded with the table (or for every table).
    for (const s of named) expect([...MJ_SOUNDS, ...SHARED_SOUNDS]).toContain(s);
    // And all it loads is played: by the table, or (someone arriving) by the shell at any table.
    for (const s of MJ_SOUNDS) expect(s === 'lobbyJoin' || named.has(s)).toBe(true);
    for (const s of CARD_SOUNDS) if (!['yourTurn', 'handEnd', 'lobbyJoin'].includes(s)) expect(MJ_SOUNDS).not.toContain(s);
  });
});
