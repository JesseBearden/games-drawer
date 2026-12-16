import { describe, expect, it } from 'vitest';
import { dockedAt } from '../src/dockTabs';

// A game's page: the tabs down in the page at its top, rising as tabs as it scrolls (user,
// 2026-12-15: "it'd need to blend together when you scroll").
describe('a tab rising from the page into its corner', () => {
  it('sits in the page at the top, and hangs as a tab once scrolled past its span', () => {
    expect(dockedAt(160, 12, 10, 0, 58)).toEqual({ dx: 150, dy: 12, k: 0 });
    expect(dockedAt(160, 12, 10, 58, 58)).toEqual({ dx: 0, dy: 0, k: 1 });
    expect(dockedAt(160, 12, 10, 400, 58)).toEqual({ dx: 0, dy: 0, k: 1 });
  });

  it('moves with the page in between, not on a timer', () => {
    const half = dockedAt(160, 12, 10, 29, 58);
    expect(half.k).toBeCloseTo(0.5);
    expect(half.dx).toBeCloseTo(75);
    expect(half.dy).toBeCloseTo(6);
  });

  it('‹ beside the name rides up with the page exactly when its span is how far down it sits', () => {
    for (const s of [0, 10, 35, 69]) expect(dockedAt(16, 70, 10, s, 70).dy).toBeCloseTo(70 - s);
  });

  it('the mic steps aside sooner than it rises (its own span across)', () => {
    const mic = dockedAt(16, 12, 64, 18, 70, false, 18);
    expect(mic.dx).toBeCloseTo(0);
    expect(mic.k).toBeCloseTo(18 / 70);
  });

  it('with reduced motion: in the page, or a tab, nothing in between', () => {
    expect(dockedAt(160, 12, 10, 40, 58, true)).toEqual({ dx: 150, dy: 12, k: 0 });
    expect(dockedAt(160, 12, 10, 58, 58, true)).toEqual({ dx: 0, dy: 0, k: 1 });
  });

  it('a page that never scrolls keeps them down in it', () => {
    expect(dockedAt(160, 12, 10, 0, 58).k).toBe(0);
  });
});
