import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sfx } from '../src/audio';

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
