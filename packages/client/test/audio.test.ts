import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARD_SOUNDS, SHARED_SOUNDS, Sfx, SOUND_NAMES, SPADES_SOUNDS, THREE_THIRTEEN_SOUNDS, type SoundName } from '../src/audio';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('sounds', () => {
  it('one that failed to download is tried again a little later', async () => {
    vi.useFakeTimers();
    let asked = 0;
    vi.stubGlobal('fetch', async () => {
      asked++;
      return { ok: false, status: 503 };
    });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
    vi.stubGlobal('document', { addEventListener: () => {} });
    const sfx = new Sfx();
    Object.assign(sfx, { ctx: {} });
    expect(await sfx.load('sfx/a.wav')).toBeNull();
    await sfx.load('sfx/a.wav');
    expect(asked).toBe(1);
    await vi.advanceTimersByTimeAsync(10_000);
    await sfx.load('sfx/a.wav');
    expect(asked).toBe(2);
  });
});

describe('the Game sounds slider', () => {
  const sfxWith = (saved: object | null) => {
    const kept: string[] = [];
    vi.stubGlobal('localStorage', { getItem: () => (saved ? JSON.stringify(saved) : null), setItem: (_: string, v: string) => kept.push(v) });
    vi.stubGlobal('document', { addEventListener: () => {} });
    return { sfx: new Sfx(), kept };
  };

  it('is off all the way left, keeping the level for M to bring back', () => {
    const { sfx, kept } = sfxWith(null);
    expect(sfx.level).toBe(0.8);
    sfx.setLevel(0.6);
    sfx.setLevel(0);
    expect(sfx.muted).toBe(true);
    expect(sfx.level).toBe(0);
    expect(JSON.parse(kept.at(-1)!)).toEqual({ volume: 0.6, muted: true });
    sfx.toggleMute();
    expect(sfx.level).toBe(0.6);
    // Moved anywhere else, it's on at that level.
    sfx.toggleMute();
    sfx.setLevel(0.35);
    expect(sfx.muted).toBe(false);
    expect(sfx.level).toBe(0.35);
  });

  it('comes back at the usual level after a slide all the way down', () => {
    const { sfx } = sfxWith(null);
    // (A slide down passes every step on its way to off.)
    for (let v = 0.8; v > 0.001; v -= 0.05) sfx.setLevel(v);
    sfx.setLevel(0);
    sfx.toggleMute();
    expect(sfx.level).toBe(0.8);
  });

  it('reads an old "on at nothing" as off', () => {
    const { sfx } = sfxWith({ volume: 0, muted: false });
    expect(sfx.muted).toBe(true);
    sfx.toggleMute();
    expect(sfx.level).toBe(0.8);
  });
});

describe('what a card table fetches when it opens', () => {
  /** Every sound a view's code plays by name (the ones always loaded aside). */
  const played = (view: string) => {
    const src = readFileSync(new URL(`../src/${view}`, import.meta.url), 'utf8');
    const names = new Set<string>();
    for (const call of src.matchAll(/play\(([^;]*)\);/g)) for (const q of call[1].matchAll(/'(\w+)'/g)) names.add(q[1]);
    return [...names].filter((n) => SOUND_NAMES.includes(n as SoundName) && !SHARED_SOUNDS.includes(n as SoundName)).sort();
  };
  // (Plus the knock when someone arrives, which the table itself plays in any game.)
  const fetched = (list: SoundName[]) => list.filter((n) => n !== 'lobbyJoin').sort();

  it('is what that game plays: Spades never passes or plays the queen of spades sound', () => {
    expect(fetched(SPADES_SOUNDS)).toEqual(played('spadesView.ts'));
    expect(SPADES_SOUNDS).not.toContain('cardPass');
    expect(SPADES_SOUNDS).not.toContain('queenSpades');
  });

  it('is what that game plays: Three Thirteen breaks nothing, passes nothing and has no queen of spades sound', () => {
    expect(fetched(THREE_THIRTEEN_SOUNDS)).toEqual(played('threeThirteenView.ts'));
    for (const n of ['heartsBroken', 'cardPass', 'queenSpades'] as const) expect(THREE_THIRTEEN_SOUNDS).not.toContain(n);
  });

  it('Hearts plays every card sound', () => {
    expect(fetched(CARD_SOUNDS)).toEqual(played('heartsView.ts'));
  });

  it('each includes the knock when someone arrives', () => {
    for (const list of [CARD_SOUNDS, SPADES_SOUNDS, THREE_THIRTEEN_SOUNDS]) expect(list).toContain('lobbyJoin');
  });
});