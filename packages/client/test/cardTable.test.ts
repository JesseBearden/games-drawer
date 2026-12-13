import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/dom', () => ({ patchHtml: () => false, syncKeyed: () => {} }));
const { barHtml, brokenHtml, CARD_DESIGNS, CARD_MAX_SCALE, CARD_MIDDLE_MAX_SCALE, CardStage, CardTable, cardDesignFor, sheetZoom, cardTableHtml, designPoint, handSlot, handSpacing, lineHtml, moveCard, oneLineName, seatPos, stepCursor, tagSkeleton, TRICK_HTML } = await import('../src/cardTable');

/**
 * The room a phone's window gives the card table: the bar's 48 px come off the top, except on its
 * side (500 px tall or less, and wider than tall), where the game runs to the top (table.css). A
 * short window held upright keeps the bar (user, 2026-12-03).
 */
const room = (w: number, h: number) => [w, h <= 500 && w > h ? h : h - 48] as const;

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
    // (Upright, so under the bar: 432 px of its 480.)
    expect(pick(320, 480)).toEqual({ name: 'small-upright', s: 0.864 });
    expect(pick(360, 500)).toEqual({ name: 'small-upright', s: 0.904 });
    expect(pick(568, 320)).toEqual({ name: 'small-sideways', s: 0.888 });
    expect(pick(300, 300)).toMatchObject({ name: 'small-upright' });
  });

  it('past the most on a big monitor, grows only the middle, as the table would have, up to its own most', () => {
    const at = (w: number, h: number) => {
      const { d, s, grow } = cardDesignFor(...room(w, h));
      return { name: d.name, s: Math.round(s * 1000) / 1000, grow: Math.round(grow * 1000) / 1000 };
    };
    // (User, 2026-12-12.) A 1080p monitor, Chrome maximized: on its side (it was upright, a narrow
    // middle), the table at its most and the middle as tall as the room.
    expect(at(1920, 947)).toEqual({ name: 'large-sideways', s: CARD_MAX_SCALE, grow: 1.284 });
    // An ultrawide: the middle at its own most.
    expect(at(3440, 1307)).toEqual({ name: 'large-sideways', s: CARD_MAX_SCALE, grow: Math.round((CARD_MIDDLE_MAX_SCALE / CARD_MAX_SCALE) * 1000) / 1000 });
    // An iPad on its side in Safari, a touch past the most: a touch bigger.
    expect(at(1194, 790)).toEqual({ name: 'large-sideways', s: CARD_MAX_SCALE, grow: 1.06 });
    // Under the most nothing grows: a laptop, an iPad upright, and phones.
    expect(at(1366, 657).grow).toBe(1);
    expect(at(820, 1106).grow).toBe(1);
    expect(at(932, 430).grow).toBe(1);
    // A phone's designs never grow their middle, even in a window that would let them.
    expect(at(1000, 530)).toMatchObject({ name: 'small-sideways', grow: 1 });
  });

  it('draws the score sheet as big as the table on a tablet or computer, but never so big it scrolls', () => {
    // (User, 2026-12-12.) A short sheet on a big monitor: the table's size.
    expect(sheetZoom(true, 1.4, 867, 373)).toBe(1.4);
    // Three Thirteen between rounds on a 1080p monitor: as big as fits, 867 of 710.
    expect(sheetZoom(true, 1.4, 867, 710)).toBeCloseTo(1.221, 3);
    // Already too tall for a laptop: as it was, never smaller.
    expect(sheetZoom(true, 1.218, 577, 710)).toBe(1);
    // A phone's, and a table drawn smaller than its design, stay their own size.
    expect(sheetZoom(false, 1.4, 900, 300)).toBe(1);
    expect(sheetZoom(true, 0.9, 900, 300)).toBe(1);
    // Nothing measured yet (hidden): its own size.
    expect(sheetZoom(true, 1.4, 900, 0)).toBe(1);
  });

  it('never draws a design bigger than the most, or wider or taller than the room', () => {
    for (let w = 280; w <= 2600; w += 37) {
      for (let h = 260; h <= 1500; h += 41) {
        const { d, s, grow } = cardDesignFor(w, h);
        expect(s).toBeLessThanOrEqual(CARD_MAX_SCALE);
        expect(d.w * s).toBeLessThanOrEqual(w + 1e-9);
        expect(d.h * s).toBeLessThanOrEqual(h + 1e-9);
        // (Nor the middle bigger than its own most, or than the table would have been.)
        expect(grow).toBeGreaterThanOrEqual(1);
        expect(s * grow).toBeLessThanOrEqual(CARD_MIDDLE_MAX_SCALE + 1e-9);
        expect(d.h * s * grow).toBeLessThanOrEqual(h + 1e-9);
      }
    }
  });

  it('has one design for each of the four layouts, upright ones taller than wide', () => {
    expect(CARD_DESIGNS.map((d) => d.name).sort()).toEqual(['large-sideways', 'large-upright', 'small-sideways', 'small-upright']);
    for (const d of CARD_DESIGNS) expect(d.h > d.w).toBe(d.name.endsWith('upright'));
  });
});

describe('the table every card game shares', () => {
  it('puts you at the bottom and the others round the table in seat order', () => {
    // You in seat 2: seat 3 on your left, 0 across, 1 on your right.
    expect([0, 1, 2, 3].map((seat) => seatPos(seat, 2))).toEqual([2, 3, 0, 1]);
    // Someone watching sees the table from seat 0.
    expect([0, 1, 2, 3].map((seat) => seatPos(seat, null))).toEqual([0, 1, 2, 3]);
  });

  it('has a place for each tag, the middle, the line, Scores and your hand, and the game’s own pieces', () => {
    const html = cardTableHtml({ middle: TRICK_HTML, under: '<i class="mine"></i>', pieces: '<b class="own"></b>' });
    for (const p of [0, 1, 2, 3]) expect(html).toContain(`ct-seat ct-pos-${p}`);
    for (const p of [0, 1, 2, 3]) expect(html).toContain(`ct-slot ct-slot-${p}`);
    // The game's control comes under the line, inside the middle; its own pieces lie on the stage.
    expect(html.indexOf('ct-status')).toBeLessThan(html.indexOf('class="mine"'));
    expect(html.indexOf('class="mine"')).toBeLessThan(html.indexOf('ct-pos-0'));
    expect(html.indexOf('class="own"')).toBeLessThan(html.indexOf('ct-mid'));
    // The score sheet is outside the stage, so it's never scaled.
    expect(html.indexOf('ht-overlay')).toBeGreaterThan(html.indexOf('ct-hand'));
    expect(html).toContain('>Dealing…<');
    expect(cardTableHtml({ middle: '', status: 'Shuffling…' })).toContain('>Shuffling…<');
  });

  it('builds a table without the bar (Hearts, Dominoes) exactly as before the bar', () => {
    const parts = { middle: TRICK_HTML, under: '<i class="mine"></i>', pieces: '<b class="own"></b>', status: 'Shuffling…' };
    expect(cardTableHtml(parts)).toBe(`
      <div class="ct-stage">
        ${tagSkeleton(2)}${tagSkeleton(1)}${tagSkeleton(3)}<b class="own"></b>
        <div class="ct-mid">
          ${TRICK_HTML}
          <div class="ct-status" aria-live="polite">Shuffling…</div>
          <i class="mine"></i>
        </div>
        ${tagSkeleton(0)}
        <button class="ct-scores pc-btn pc-btn-plain" type="button">Scores</button>
        <div class="ct-hand"></div>
      </div>
      <div class="ht-overlay" hidden></div>
      <div class="ct-safe" aria-hidden="true"></div>`);
  });

  it('gives a game with cells the bar, with the one Scores button at its right end, and marks its stage', () => {
    const cells = '<div class="ct-cell ct-us"></div><div class="ct-cell ct-them"></div>';
    const html = cardTableHtml({ middle: TRICK_HTML, bar: cells });
    expect(html).toContain('<div class="ct-stage ct-has-bar">');
    // One Scores button, and it's the bar's last piece, after the cells.
    expect(html.match(/ct-scores/g)).toHaveLength(1);
    expect(html).toContain(barHtml(cells));
    expect(barHtml(cells)).toBe(`<div class="ct-bar ct-chip">${cells}<button class="ct-scores pc-btn pc-btn-plain" type="button">Scores</button></div>`);
    // The bar lies after your tag and before your hand.
    expect(html.indexOf('ct-pos-0')).toBeLessThan(html.indexOf('ct-bar'));
    expect(html.indexOf('ct-bar')).toBeLessThan(html.indexOf('ct-hand'));
    // An empty bar is still a bar.
    expect(cardTableHtml({ middle: '', bar: '' })).toContain('ct-has-bar');
    expect(cardTableHtml({ middle: '' })).not.toContain('ct-bar');
  });

  it('keeps a name to one line where it has what the line leaves, and fits it everywhere else', () => {
    // A phone held upright: every name, bar or not.
    for (const bar of [false, true]) for (const yours of [false, true]) expect(oneLineName('small-upright', bar, yours)).toBe(true);
    // A phone on its side: only your own, and only at a table with the bar (it's a slim line there).
    expect(oneLineName('small-sideways', true, true)).toBe(true);
    expect(oneLineName('small-sideways', false, true)).toBe(false);
    expect(oneLineName('small-sideways', true, false)).toBe(false);
    // Tablets and computers fit every name, yours too at a table with the bar (Text, then Note,
    // then two lines), as before the bar.
    for (const d of ['large-upright', 'large-sideways'] as const) for (const bar of [false, true]) for (const yours of [false, true]) expect(oneLineName(d, bar, yours)).toBe(false);
    expect(oneLineName(undefined, true, true)).toBe(false);
  });

  it('gives a mark about the hand a line of its own under the words, and leaves a line without one as it was', () => {
    const mark = brokenHtml('H');
    expect(mark).toMatch(/^<span class="ct-broken"><svg class="suit"[^>]*aria-hidden="true"[^>]*>.*<\/svg> broken<\/span>$/);
    expect(brokenHtml('S')).not.toBe(mark);
    // The words are wrapped so cardTable.css can keep them to one line; a screen reader still
    // hears them, then "broken".
    const line = lineHtml('<span class="pc-nw">Bartholomew Fox</span> takes the trick', mark);
    expect(line).toBe(`<span class="ct-say"><span class="pc-nw">Bartholomew Fox</span> takes the trick</span> ${mark}`);
    // Without a mark (Three Thirteen and Dominoes always, Hearts and Spades till a suit is
    // broken): just the words, and nothing for nothing.
    expect(lineHtml('Your turn')).toBe('Your turn');
    expect(lineHtml('', '')).toBe('');
  });

  it('moves a controller’s highlight through the hand, round the ends', () => {
    const cards = ['2C', '5D', 'KH', 'AS'];
    // Nothing highlighted yet: the first card you can play.
    expect(stepCursor(cards, ['KH', 'AS'], null, 1)).toBe('KH');
    expect(stepCursor(cards, [], null, 0)).toBe('2C');
    expect(stepCursor(cards, [], '5D', 1)).toBe('KH');
    expect(stepCursor(cards, [], 'AS', 1)).toBe('2C');
    expect(stepCursor(cards, [], '2C', -1)).toBe('AS');
    // The card it was on has been played.
    expect(stepCursor(cards, ['AS'], 'QS', 1)).toBe('AS');
    expect(stepCursor([], [], null, 1)).toBe(null);
  });
});

describe('your hand', () => {
  /** A hand `width` px wide (in the design's px) holding cards `cw` wide. */
  const hand = (width: number, cw: number) => ({ clientWidth: width, querySelector: () => ({ offsetWidth: cw }) }) as unknown as HTMLElement;

  it('holds a Three Thirteen hand of 13 and the card drawn in every design, each card showing a strip wide enough for its corner', () => {
    // Each design's hand and card width, from cardTable.css. (Three Thirteen has the bar: on a phone
    // held sideways that makes its hand 12 narrower, 364.)
    const designs = { 'small-upright': [352, 70], 'small-sideways': [376, 60], 'small-sideways with the bar': [364, 60], 'large-sideways': [676, 80], 'large-upright': [576, 88] } as const;
    for (const [name, [width, cw]] of Object.entries(designs)) {
      const { step, left0 } = handSpacing(hand(width, cw), 14);
      expect(left0, name).toBeGreaterThanOrEqual(0);
      expect(left0 + 13 * step + cw, name).toBeLessThanOrEqual(width + 1e-9);
      // (The corner's rank and suit, and a sticker up the strip, need about 20 px.)
      expect(step, name).toBeGreaterThanOrEqual(21);
    }
  });

  it('finds the place a dragged card would land, never past either end', () => {
    const spacing = { step: 20, left0: 10 };
    expect(handSlot(10, spacing, 5)).toBe(0);
    expect(handSlot(38, spacing, 5)).toBe(1);
    expect(handSlot(52, spacing, 5)).toBe(2);
    expect(handSlot(-200, spacing, 5)).toBe(0);
    expect(handSlot(900, spacing, 5)).toBe(4);
    expect(handSlot(40, { step: 0, left0: 0 }, 1)).toBe(0);
  });

  it('moves a card to its new place, the others keeping their order', () => {
    const cards = ['A', 'B', 'C', 'D'];
    expect(moveCard(cards, 'A', 3)).toEqual(['B', 'C', 'D', 'A']);
    expect(moveCard(cards, 'D', 0)).toEqual(['D', 'A', 'B', 'C']);
    expect(moveCard(cards, 'B', 1)).toEqual(cards);
    expect(moveCard(cards, 'C', 9)).toEqual(['A', 'B', 'D', 'C']);
    // (A new array: the hand it came from is left as it was.)
    expect(cards).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('a pointer on a scaled table', () => {
  it('is in the design’s px: a finger 14 px across a table drawn 1.4 times its size has moved 10', () => {
    expect(designPoint({ left: 100, top: 50 }, 240, 120, 1.4)).toEqual({ x: 100, y: 50 });
    const moved = designPoint({ left: 100, top: 50 }, 254, 134, 1.4);
    expect(moved.x).toBeCloseTo(110, 9);
    expect(moved.y).toBeCloseTo(60, 9);
    // A table shrunk to fit a small screen: the finger moves less than the design's px.
    expect(designPoint({ left: 0, top: 0 }, 45, 9, 0.9)).toEqual({ x: 50, y: 10 });
    expect(designPoint({ left: 20, top: 30 }, 20, 30, 1)).toEqual({ x: 0, y: 0 });
  });

  it('is measured from the piece it’s on, at the stage’s scale now', () => {
    const stage = new CardStage({} as HTMLElement, {} as HTMLElement, {} as HTMLElement);
    const board = { getBoundingClientRect: () => ({ left: 388, top: 154 }) } as unknown as Element;
    stage.scale = 1.4;
    expect(stage.point(board, 388 + 70, 154 + 28)).toEqual({ x: 50, y: 20 });
    stage.scale = 1;
    expect(stage.point(board, 388 + 70, 154 + 28)).toEqual({ x: 70, y: 28 });
  });
});

describe('the one Scores button', () => {
  it('is Scores, or the cobalt Back to scores while you look at the table after a hand', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('document', {});
    const classes = new Set(['pc-btn', 'pc-btn-plain']);
    const button = { textContent: 'Scores', classList: { toggle: (c: string, on: boolean) => void (on ? classes.add(c) : classes.delete(c)) } };
    const el = {
      hidden: true,
      innerHTML: '',
      clientWidth: 0,
      clientHeight: 0,
      // (The score sheet's box is hidden while you play.)
      querySelector: (sel: string) => (sel === '.ct-scores' ? button : { style: { setProperty() {} }, dataset: {}, hidden: true }),
    } as unknown as HTMLElement;
    const table = new CardTable(el, { middle: '' });
    table.scoresButton(true);
    expect(button.textContent).toBe('Back to scores');
    expect([...classes].sort()).toEqual(['ct-scores-back', 'pc-btn', 'pc-btn-main']);
    table.scoresButton(false);
    expect(button.textContent).toBe('Scores');
    expect([...classes].sort()).toEqual(['pc-btn', 'pc-btn-plain']);
    table.dispose();
    vi.unstubAllGlobals();
  });
});
