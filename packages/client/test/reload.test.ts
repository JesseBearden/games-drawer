import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boxPage, reloadIfSiteAnswers } from '../src/reload';

let reloads: number;

beforeEach(() => {
  reloads = 0;
  const kept = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  vi.stubGlobal('location', { reload: () => void reloads++ });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a game screen that won’t download', () => {
  it('reloads the page when the site answers', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: true }));
    expect(await reloadIfSiteAnswers(() => true)).toBe(true);
    expect(reloads).toBe(1);
  });

  it('never reloads into a dead network', async () => {
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')));
    expect(await reloadIfSiteAnswers(() => true)).toBe(false);
    vi.stubGlobal('fetch', async () => ({ ok: false }));
    expect(await reloadIfSiteAnswers(() => true)).toBe(false);
    expect(reloads).toBe(0);
  });

  it('counts no answer in 5 seconds as no network', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const tried = reloadIfSiteAnswers(() => true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await tried).toBe(false);
    expect(reloads).toBe(0);
  });

  it('doesn’t reload if the table has moved on meanwhile', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: true }));
    expect(await reloadIfSiteAnswers(() => false)).toBe(false);
    expect(reloads).toBe(0);
  });
});

/**
 * An update that changes how pages talk to tables, with a table still going on the box from before
 * it (its code says which: a, here). Pages come from the newest box unless their address names one.
 */
describe('a page from after an update, at a table from before it', () => {
  /** This page was loaded from `loaded`, and its address has been tidied to `now` since. */
  async function refusedAt(loaded: string, now = new URL(loaded, 'https://games.example').pathname) {
    const at = (path: string) => new URL(path, 'https://games.example');
    const page = { pathname: at(loaded).pathname, search: at(loaded).search, reload: () => void reloads++ };
    vi.stubGlobal('location', page);
    const state = { gdTable: true };
    const steps: [unknown, string][] = [];
    vi.stubGlobal('history', { state, replaceState: (s: unknown, _: string, url: string) => void steps.push([s, url]) });
    vi.resetModules();
    const { loadFromBox } = await import('../src/reload');
    Object.assign(page, { pathname: at(now).pathname, search: at(now).search });
    const goes = loadFromBox('BBBBBB');
    return { goes, to: steps[0]?.[1] ?? null, keepsStep: steps[0]?.[0] === state, reloads };
  }

  it('loads itself from the table’s own box, on the same step of the browser’s history', async () => {
    expect(await refusedAt('/hearts')).toEqual({ goes: true, to: '/hearts?page=a', keepsStep: true, reloads: 1 });
  });

  it('keeps what an invite link says', async () => {
    expect((await refusedAt('/r/BBBBBB?i=abc', '/r/BBBBBB?i=abc')).to).toBe('/r/BBBBBB?i=abc&page=a');
  });

  it('works however often you reload, and with the browser’s storage off (nothing is kept)', async () => {
    vi.stubGlobal('sessionStorage', undefined);
    for (let i = 1; i <= 3; i++) expect(await refusedAt('/hearts')).toMatchObject({ goes: true, to: '/hearts?page=a', reloads: i });
  });

  it('refused by the same table again, tries the name every box’s routes know, then stops: never round and round', async () => {
    expect(await refusedAt('/hearts?page=a')).toMatchObject({ goes: true, to: '/hearts?slot=a' });
    expect(await refusedAt('/hearts?slot=a')).toMatchObject({ goes: false, to: null, reloads: 1 });
  });

  it('a page that came from another table’s box goes to this one’s', () => {
    expect(boxPage('b', '/', '', '?page=a')).toBe('/?page=b');
    expect(boxPage('b', '/', '', '?slot=a')).toBe('/?page=b');
  });
});
