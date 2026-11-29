import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/dom', () => ({ patchHtml: () => false, syncKeyed: () => {} }));
const { CARD_DESIGNS, CARD_MAX_SCALE, cardDesignFor } = await import('../src/cardTable');

/**
 * The room a window gives the card table: the bar's 48 px come off the top, except in a window
 * under 500 px tall (a phone on its side), where the game runs to the top (table.css).
 */
const room = (w: number, h: number) => [w, h < 500 ? h : h - 48] as const;

/** Which fixed design the card table gets in a window `w` × `h`, and how big. */
const pick = (w: number, h: number) => {
  const { d, s } = cardDesignFor(...room(w, h));
  return { name: d.name, s: Math.round(s * 1000) / 1000 };
};

describe('the card table’s design for the screen', () => {
  it('fits the smallest phones held upright at full size', () => {
    // An iPhone SE in Safari with its bars showing.
    expect(pick(375, 548)).toEqual({ name: 'small-upright', s: 1 });
    // A 360 px wide Android phone in Chrome, and the narrowest we design for.
    expect(pick(360, 548)).toEqual({ name: 'small-upright', s: 1 });
    expect(pick(360, 640)).toEqual({ name: 'small-upright', s: 1 });
  });

  it('draws bigger phones held upright bigger', () => {
    // A Pixel 7, an iPhone 15.
    expect(pick(393, 659)).toMatchObject({ name: 'small-upright' });
    expect(pick(393, 659).s).toBeCloseTo(393 / 360, 3);
    expect(pick(430, 740)).toMatchObject({ name: 'small-upright', s: 1.194 });
  });

  it('gives a phone on its side the sideways design', () => {
    expect(pick(640, 300)).toEqual({ name: 'small-sideways', s: 1 });
    expect(pick(640, 360)).toEqual({ name: 'small-sideways', s: 1 });
    // An iPhone 14 in Safari, and a Pro Max.
    expect(pick(844, 390)).toEqual({ name: 'small-sideways', s: 1.3 });
    expect(pick(932, 430)).toEqual({ name: 'small-sideways', s: 1.4 });
    // A 360 px wide Android phone in Chrome with its bars showing: 280 to 300 px tall.
    expect(pick(800, 300)).toEqual({ name: 'small-sideways', s: 1 });
    expect(pick(800, 280)).toEqual({ name: 'small-sideways', s: 0.933 });
  });

  it('gives tablets and computers the large designs, upright when the screen is', () => {
    expect(pick(900, 640)).toEqual({ name: 'large-sideways', s: 1.184 });
    expect(pick(1440, 900)).toEqual({ name: 'large-sideways', s: CARD_MAX_SCALE });
    // With Messages open beside the table (300 px).
    expect(pick(1140, 900)).toEqual({ name: 'large-sideways', s: CARD_MAX_SCALE });
    // An iPad mini on its side in Safari.
    expect(pick(1133, 744)).toMatchObject({ name: 'large-sideways' });
    // Upright: an iPad held upright is large upright.
    expect(pick(780, 980)).toEqual({ name: 'large-upright', s: 1.3 });
    expect(pick(1024, 1366)).toEqual({ name: 'large-upright', s: CARD_MAX_SCALE });
    expect(pick(820, 1106)).toEqual({ name: 'large-upright', s: 1.367 });
    expect(pick(744, 1062)).toMatchObject({ name: 'large-upright' });
  });

  it('only uses a large design at its full size or bigger: otherwise a small one, bigger', () => {
    // A short laptop window: the large sideways design would have to shrink.
    expect(pick(1000, 530)).toEqual({ name: 'small-sideways', s: CARD_MAX_SCALE });
    // A tall, narrow window (an iPad in Split View).
    expect(pick(507, 1106)).toEqual({ name: 'small-upright', s: CARD_MAX_SCALE });
    // A computer window with Messages open taking a third of it.
    expect(pick(600, 640)).toEqual({ name: 'small-upright', s: 1.184 });
  });

  it('shrinks to fit a screen smaller than every design, as little as it can', () => {
    expect(pick(320, 480)).toEqual({ name: 'small-upright', s: 0.889 });
    expect(pick(568, 320)).toEqual({ name: 'small-sideways', s: 0.888 });
    expect(pick(300, 300)).toMatchObject({ name: 'small-upright' });
  });

  it('never draws a design bigger than the most, or wider or taller than the room', () => {
    for (let w = 280; w <= 2600; w += 37) {
      for (let h = 260; h <= 1500; h += 41) {
        const { d, s } = cardDesignFor(w, h);
        expect(s).toBeLessThanOrEqual(CARD_MAX_SCALE);
        expect(d.w * s).toBeLessThanOrEqual(w + 1e-9);
        expect(d.h * s).toBeLessThanOrEqual(h + 1e-9);
      }
    }
  });

  it('has one design for each of the four layouts, upright ones taller than wide', () => {
    expect(CARD_DESIGNS.map((d) => d.name).sort()).toEqual(['large-sideways', 'large-upright', 'small-sideways', 'small-upright']);
    for (const d of CARD_DESIGNS) expect(d.h > d.w).toBe(d.name.endsWith('upright'));
  });
});
