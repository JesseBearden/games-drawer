import { describe, expect, it } from 'vitest';
import { MAX_NAME_LENGTH, ROBOT_NAMES, type ServerMessage } from '@tank/shared';
import {
  allCuts,
  arrange,
  cellFit,
  CORNERS,
  cutKey,
  FollowerFeed,
  fitOne,
  FRAME_PREFIX,
  frameName,
  identityAttrs,
  isConnectionMessage,
  LOG_CAP,
  LONG_NAMES,
  longRobotNames,
  mahjongWords,
  MEDIA_FALSE,
  MEDIA_TRUE,
  pickStep,
  readFrameName,
  rewriteMedia,
  routeSend,
  scaleOf,
  scaleWords,
  ServerLog,
  stepScore,
  stepWords,
  type Box,
  type Cut,
  type LabelRoom,
  type Size,
  type StepInfo,
} from '../src/layoutsShared';

// The four-layouts test page (layouts.html, dev only): its plain logic.

const welcome = (game: string | null = null) => ({ t: 'welcome', game, room: { code: 'ABCDEF' } }) as unknown as Extract<ServerMessage, { t: 'welcome' }>;
const g = (t: string, n: number) => ({ t: 'g', m: { t, n } }) as unknown as ServerMessage;
const msg = (m: object) => m as ServerMessage;

describe('the frames’ settings', () => {
  it('go through window.name and come back the same', () => {
    const c = { ch: 'gd-layouts-abc', corner: 'small-upright' as const, leader: false, touch: true };
    expect(frameName(c).startsWith(FRAME_PREFIX)).toBe(true);
    expect(readFrameName(frameName(c))).toEqual(c);
  });

  it('are nothing for an ordinary tab, or a name that isn’t ours', () => {
    expect(readFrameName('')).toBeNull();
    expect(readFrameName('some-other-window')).toBeNull();
    expect(readFrameName(`${FRAME_PREFIX}not json`)).toBeNull();
    expect(readFrameName(`${FRAME_PREFIX}{"ch":"x","corner":"huge"}`)).toBeNull();
  });

  it('give each corner its default size: the card table review pictures’ sizes', () => {
    expect(Object.fromEntries(CORNERS.map((c) => [c.id, `${c.sizes[0].w}x${c.sizes[0].h}`]))).toEqual({
      'small-upright': '360x560',
      'small-sideways': '700x360',
      'large-upright': '834x1112',
      'large-sideways': '1280x800',
    });
    // Phones are touch devices; the computer and the tablet start as mouse ones.
    expect(CORNERS.map((c) => c.touch)).toEqual([true, true, false, false]);
  });
});

describe('answering as a phone or as a mouse-only computer', () => {
  it('turns pointer and hover tests into always true or always false', () => {
    expect(rewriteMedia('(pointer: coarse)', true)).toBe(MEDIA_TRUE);
    expect(rewriteMedia('(pointer: coarse)', false)).toBe(MEDIA_FALSE);
    expect(rewriteMedia('(pointer: fine)', true)).toBe(MEDIA_FALSE);
    expect(rewriteMedia('(hover: hover)', true)).toBe(MEDIA_FALSE);
    expect(rewriteMedia('(hover: hover)', false)).toBe(MEDIA_TRUE);
    expect(rewriteMedia('(hover: none)', true)).toBe(MEDIA_TRUE);
    expect(rewriteMedia('(any-pointer: coarse)', true)).toBe(MEDIA_TRUE);
    expect(rewriteMedia('(any-hover:hover)', false)).toBe(MEDIA_TRUE);
    // As a bare test: there is a pointer either way; hover only with a mouse.
    expect(rewriteMedia('(pointer)', true)).toBe(MEDIA_TRUE);
    expect(rewriteMedia('(hover)', true)).toBe(MEDIA_FALSE);
  });

  it('leaves the rest of the query as it is', () => {
    expect(rewriteMedia('(orientation: portrait) and (pointer: coarse)', true)).toBe(`(orientation: portrait) and ${MEDIA_TRUE}`);
    expect(rewriteMedia('(max-width: 639px), (hover: hover)', true)).toBe(`(max-width: 639px), ${MEDIA_FALSE}`);
    expect(rewriteMedia('(prefers-reduced-motion: reduce)', true)).toBe('(prefers-reduced-motion: reduce)');
    // Done once, it stays done (the stylesheets are rewritten again whenever one changes).
    expect(rewriteMedia(rewriteMedia('(pointer: coarse)', true), false)).toBe(MEDIA_TRUE);
  });
});

describe('what reaches the server', () => {
  const leader = { leader: true, replaying: false, realInput: false };
  const follower = { leader: false, replaying: false, realInput: false };

  it('only the leader sends what’s about the connection', () => {
    for (const t of ['hello', 'ping', 'leave', 'voice', 'rtc', 'voice-route'] as const) {
      expect(isConnectionMessage(t)).toBe(true);
      expect(routeSend(t, leader)).toBe('send');
      // (Even while repeating a tap: the mic turned on from another frame is the leader's to turn on.)
      expect(routeSend(t, { ...leader, replaying: true })).toBe('send');
      expect(routeSend(t, { ...follower, realInput: true })).toBe('drop');
    }
  });

  it('an action goes from the frame it was made in, once', () => {
    // Made in the leader: sent; the followers repeating it drop theirs.
    expect(routeSend('g', leader)).toBe('send');
    expect(routeSend('g', { ...follower, replaying: true })).toBe('drop');
    // Made in a follower: handed to the leader; the leader repeating it drops its own.
    expect(routeSend('chat', { ...follower, realInput: true })).toBe('forward');
    expect(routeSend('chat', { ...leader, replaying: true })).toBe('drop');
  });

  it('what the site sends by itself comes from the leader alone', () => {
    expect(routeSend('active', leader)).toBe('send');
    expect(routeSend('active', follower)).toBe('drop');
  });
});

describe('the computers’ long names', () => {
  it('has one 15-letter name for each robot name, none alike', () => {
    expect(LONG_NAMES).toHaveLength(ROBOT_NAMES.length);
    for (const n of LONG_NAMES) expect(n).toHaveLength(MAX_NAME_LENGTH);
    expect(new Set(LONG_NAMES).size).toBe(LONG_NAMES.length);
  });

  it('makes every computer’s name long wherever it’s written, and leaves people’s names alone', () => {
    const m = msg({ t: 'g', m: { t: 'hearts', seats: [{ name: 'Jesse' }, { name: 'Beep Boop', bot: true }, { name: 'Sparky 3000', bot: true }], said: 'Beep Boop took the trick' } });
    expect(longRobotNames(m)).toEqual({ t: 'g', m: { t: 'hearts', seats: [{ name: 'Jesse' }, { name: 'Maximilian Ward', bot: true }, { name: 'Clementine Shaw', bot: true }], said: 'Maximilian Ward took the trick' } });
  });

  it('hands back the same message when no computer is named in it', () => {
    const m = msg({ t: 'chat', msg: { id: 'a', name: 'Jesse' } });
    expect(longRobotNames(m)).toBe(m);
  });
});

describe('the leader’s log, for a frame that starts late', () => {
  it('starts at the welcome and keeps what a late frame needs, in order', () => {
    const log = new ServerLog();
    log.reset(welcome());
    log.add(1, msg({ t: 'chat', msg: { id: 'a' } }));
    log.add(2, msg({ t: 'pong', at: 1 }));
    log.add(3, msg({ t: 'members', members: [1] }));
    log.add(4, msg({ t: 'chat', msg: { id: 'b' } }));
    log.add(5, msg({ t: 'members', members: [1, 2] }));
    expect(log.entries.map((e) => e.seq)).toEqual([0, 1, 4, 5]);
  });

  it('keeps only the latest whole table of a card game, and nothing from a game since left', () => {
    const log = new ServerLog();
    log.reset(welcome());
    log.add(1, msg({ t: 'game', game: 'hearts' }));
    log.add(2, g('hearts', 1));
    log.add(3, g('hearts', 2));
    expect(log.entries.map((e) => e.seq)).toEqual([0, 1, 3]);
    log.add(4, msg({ t: 'game', game: null }));
    log.add(5, msg({ t: 'game', game: 'jigsaw' }));
    // Jigsaw's messages are pieces of its state: all kept.
    log.add(6, g('pz-state', 1));
    log.add(7, g('pz-moved', 2));
    log.add(8, g('pz-moved', 3));
    expect(log.entries.map((e) => e.seq)).toEqual([0, 5, 6, 7, 8]);
  });

  it('gives up past its cap (a late frame then gets a fresh connection)', () => {
    const log = new ServerLog();
    log.reset(welcome('tanks'));
    for (let i = 1; i <= LOG_CAP + 1; i++) log.add(i, g('tk-state', i));
    expect(log.overflow).toBe(true);
    log.reset(welcome());
    expect(log.overflow).toBe(false);
  });
});

describe('a follower’s place in what the leader heard', () => {
  it('starts at a welcome and takes each message once, in order', () => {
    const f = new FollowerFeed();
    // Before any welcome, nothing (it has asked for the log).
    expect(f.live('e1', 3, g('hearts', 3))).toEqual({ deliver: [], ask: false });
    const w = welcome();
    expect(f.live('e1', 0, w).deliver).toEqual([w]);
    expect(f.live('e1', 1, g('hearts', 1)).deliver).toHaveLength(1);
    expect(f.live('e1', 1, g('hearts', 1)).deliver).toHaveLength(0);
    // A gap, or another connection's message without its welcome: ask for the log.
    expect(f.live('e1', 3, g('hearts', 3))).toEqual({ deliver: [], ask: true });
    expect(f.live('e2', 1, g('hearts', 1))).toEqual({ deliver: [], ask: true });
  });

  it('catches up from the log, then carries on live', () => {
    const f = new FollowerFeed();
    const entries = [
      { seq: 0, msg: welcome() },
      { seq: 2, msg: g('hearts', 2) },
    ];
    expect(f.log('e1', 3, entries)).toHaveLength(2);
    // What came live before the log is in it already; what comes after follows on.
    expect(f.live('e1', 3, g('hearts', 3)).deliver).toHaveLength(0);
    expect(f.live('e1', 4, g('hearts', 4)).deliver).toHaveLength(1);
    // A second answer to the same ask adds nothing.
    expect(f.log('e1', 3, entries)).toEqual([]);
  });

  it('takes a new connection (a resync) from its welcome', () => {
    const f = new FollowerFeed();
    f.log('e1', 5, [{ seq: 0, msg: welcome() }]);
    expect(f.live('e2', 0, welcome()).deliver).toHaveLength(1);
    expect(f.epoch).toBe('e2');
    expect(f.live('e2', 1, g('hearts', 1)).deliver).toHaveLength(1);
  });
});

describe('finding the same element in another frame', () => {
  const step = (s: Partial<StepInfo>): StepInfo => ({ tag: 'button', id: null, attrs: {}, classes: [], text: null, index: 0, ...s });

  it('names an element by its data attributes, role, name and label, not by how it looks', () => {
    expect(identityAttrs('span', [['class', 'card'], ['data-card', 'QS'], ['data-felt', 'sky'], ['style', 'left: 4px']], null)).toEqual({ 'data-card': 'QS' });
    expect(identityAttrs('button', [['type', 'submit'], ['value', 'off']], 'submit')).toEqual({ value: 'off' });
    // A box's value is what's typed in it, not its name.
    expect(identityAttrs('input', [['value', 'Jesse'], ['name', 'name']], 'text')).toEqual({ name: 'name' });
    expect(identityAttrs('button', [['role', 'radio'], ['aria-checked', 'true'], ['aria-label', 'Mute']], null)).toEqual({ role: 'radio', 'aria-label': 'Mute' });
  });

  it('picks the card with the same name, whatever state it’s in here', () => {
    const want = step({ tag: 'span', attrs: { 'data-card': 'QS' }, classes: ['card', 's-S', 'raised'], index: 5 });
    const cands = [
      step({ tag: 'span', attrs: { 'data-card': '2C' }, classes: ['card', 's-C'], index: 0 }),
      step({ tag: 'span', attrs: { 'data-card': 'QS' }, classes: ['card', 's-S', 'legal'], index: 6 }),
    ];
    expect(pickStep(want, cands)).toBe(1);
  });

  it('tells apart buttons by their words and place, and never takes another tag or name', () => {
    const want = step({ classes: ['pc-btn', 'pc-btn-plain'], text: 'Start with mic off', attrs: { value: 'off' }, index: 1 });
    const on = step({ classes: ['pc-btn', 'pc-btn-main'], text: 'Start with mic on', attrs: { value: 'on' }, index: 0 });
    const off = step({ classes: ['pc-btn', 'pc-btn-plain'], text: 'Start with mic off', attrs: { value: 'off' }, index: 1 });
    expect(pickStep(want, [on, off])).toBe(1);
    expect(stepScore(want, step({ tag: 'a', classes: ['pc-btn'], attrs: { value: 'off' } }))).toBeNull();
    expect(pickStep(step({ classes: ['ct-scores'] }), [step({ classes: ['ct-action'] })])).toBe(-1);
  });

  it('prefers the same place when nothing else tells them apart', () => {
    const want = step({ tag: 'li', classes: ['system'], index: 2 });
    const cands = [0, 1, 2, 3].map((index) => step({ tag: 'li', classes: ['system'], index }));
    expect(pickStep(want, cands)).toBe(2);
  });

  it('says what it couldn’t find', () => {
    expect(stepWords(step({ attrs: { 'data-act': 'pass' }, text: 'Pass 3/3' }))).toBe('button data-act="pass" “Pass 3/3”');
    expect(stepWords(step({ tag: 'div', id: 'menu' }))).toBe('div#menu');
  });
});

describe('laying out the four', () => {
  const sizes = CORNERS.map((c) => c.sizes[0]);
  // Labels as the page measures them: above a frame, beside it.
  const label: LabelRoom = { head: 51, side: 196, sideH: 140 };
  const opts = { labels: label, gap: 16 };
  const logSum = (xs: number[]) => xs.reduce((a, s) => a + Math.log(s), 0);
  const overlap = (a: Box, b: Box) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

  /** What a frame and its label need at the scale it got. */
  const need = (i: number, s: number, side: boolean, ss = sizes, l = label) =>
    side ? { w: ss[i].w * s + l.side, h: Math.max(ss[i].h * s, l.sideH) } : { w: ss[i].w * s, h: ss[i].h * s + l.head };

  it('knows every way of cutting a box into four with straight cuts, once each', () => {
    const cuts = allCuts(4).map(cutKey);
    expect(cuts).toHaveLength(52);
    expect(new Set(cuts).size).toBe(52);
    // Four in a row, the old two rows and two columns, a pair stacked beside two, one beside a group.
    for (const k of ['row(0,1,2,3)', 'col(row(0,1),row(2,3))', 'row(col(0,2),col(1,3))', 'row(col(0,1),2,3)', 'row(0,col(1,row(2,3)))']) expect(cuts).toContain(k);
    // Each frame once; a row's boxes are never rows (that's just a longer row), nor a column's columns.
    for (const c of allCuts(4)) {
      const frames: number[] = [];
      const walk = (x: Cut, parent: string | null) => {
        if (typeof x === 'number') return void frames.push(x);
        expect(x.dir).not.toBe(parent);
        expect(x.kids.length).toBeGreaterThan(1);
        x.kids.forEach((k) => walk(k, x.dir));
      };
      walk(c, null);
      expect(frames.sort()).toEqual([0, 1, 2, 3]);
    }
    expect(allCuts(1)).toEqual([0]);
    expect(allCuts(2).map(cutKey)).toEqual(['row(0,1)', 'col(0,1)']);
    expect(allCuts(3)).toHaveLength(8);
  });

  it('puts a label beside its frame where that leaves the frame bigger, and where the label fits', () => {
    // A wide box: the label beside.
    expect(cellFit({ w: 900, h: 400 }, { w: 360, h: 560 }, { head: 56, side: 236 })).toEqual({ s: 400 / 560, side: true });
    // A tall one: the label above.
    expect(cellFit({ w: 400, h: 900 }, { w: 360, h: 560 }, { head: 56, side: 236 })).toEqual({ s: 1, side: false });
    // Too short for the label beside it: above.
    expect(cellFit({ w: 900, h: 120 }, { w: 700, h: 360 }, { head: 30, side: 200, sideH: 140 }).side).toBe(false);
  });

  it('shares a line out exactly: each frame not held back the other way gets the same length', () => {
    const two = [
      { w: 400, h: 100 },
      { w: 200, h: 100 },
    ];
    const bare: LabelRoom = { head: 0, side: 0, sideH: 0 };
    // Side by side in 450: 225 each would make the second bigger than life, so it takes 200 and the first 250.
    const row = arrange(two, { w: 450, h: 100 }, { labels: bare, gap: 0 });
    expect(row.key).toBe('row(0,1)');
    expect(row.scales[0]).toBeCloseTo(250 / 400, 9);
    expect(row.scales[1]).toBe(1);
    // In a narrow, tall box: one over the other.
    const col = arrange(two, { w: 300, h: 1000 }, { labels: bare, gap: 0 });
    expect(col.key).toBe('col(0,1)');
    expect(col.scales).toEqual([0.75, 1]);
  });

  it('on the owner’s wide window, has both phones and the computer life size and the tablet nearly', () => {
    // 3072 × 1146, less the bar and margins.
    const fit = arrange(sizes, { w: 3040, h: 1070 }, opts);
    // The phones one over the other, then the tablet, then the computer.
    expect(fit.key).toBe('row(col(0,1),2,3)');
    expect(fit.scales[0]).toBe(1);
    expect(fit.scales[1]).toBe(1);
    expect(fit.scales[3]).toBe(1);
    expect(fit.scales[2]).toBeGreaterThan(0.95);
    // The tablet's label beside it (it's height that holds the tablet back).
    expect(fit.sides[2]).toBe(true);
  });

  it('keeps every frame and label on the page, none on another, at any window from 1280 × 720 up', () => {
    for (const [W, H] of [
      [1280, 720],
      [1366, 768],
      [1440, 900],
      [1920, 1080],
      [2560, 1300],
      [3072, 1146],
      [3440, 1300],
      [1280, 1024],
      [3840, 2160],
    ]) {
      for (const pick of [0, 1, 2]) {
        const ss = CORNERS.map((c) => c.sizes[Math.min(pick, c.sizes.length - 1)]);
        const area = { w: W - 32, h: H - 76 };
        const fit = arrange(ss, area, opts);
        fit.cells.forEach((c, i) => {
          expect(c.x).toBeGreaterThanOrEqual(-1e-6);
          expect(c.y).toBeGreaterThanOrEqual(-1e-6);
          expect(c.x + c.w).toBeLessThanOrEqual(area.w + 1e-6);
          expect(c.y + c.h).toBeLessThanOrEqual(area.h + 1e-6);
          expect(fit.scales[i]).toBeGreaterThan(0.2);
          expect(fit.scales[i]).toBeLessThanOrEqual(1);
          const n = need(i, fit.scales[i], fit.sides[i], ss);
          expect(n.w).toBeLessThanOrEqual(c.w + 1e-6);
          expect(n.h).toBeLessThanOrEqual(c.h + 1e-6);
          for (let j = i + 1; j < 4; j++) expect(overlap(c, fit.cells[j])).toBe(false);
        });
        expect(fit.score).toBeCloseTo(logSum(fit.scales), 9);
      }
    }
  });

  it('never does worse than the old two rows or two columns', () => {
    // Same labels as the old fit had (no least height for a label beside its frame).
    const old: LabelRoom = { ...label, sideH: 0 };
    for (const W of [1280, 1920, 3072])
      for (const H of [720, 1080, 1440])
        for (const pick of [0, 2]) {
          const ss = CORNERS.map((c) => c.sizes[Math.min(pick, c.sizes.length - 1)]);
          const area = { w: W - 32, h: H - 76 };
          const now = arrange(ss, area, { labels: old, gap: 16 });
          const before = oldFitFour(ss, area, { head: old.head, side: old.side, gap: 16 });
          expect(now.score).toBeGreaterThanOrEqual(logSum(before) - 1e-9);
        }
  }, 20000);

  it('comes out as well as trying every pixel (on a small page, where that’s quick enough)', () => {
    // The default sizes and labels a quarter as big, on a quarter of 1440 × 900 and of 3072 × 1146.
    const q = sizes.map((s) => ({ w: s.w / 4, h: s.h / 4 }));
    const ql: LabelRoom = { head: 13, side: 49, sideH: 35 };
    for (const area of [
      { w: 352, h: 206 },
      { w: 760, h: 268 },
    ]) {
      const quick = arrange(q, area, { labels: ql, gap: 4 });
      const every = arrange(q, area, { labels: ql, gap: 4, exact: true });
      expect(quick.score).toBeGreaterThanOrEqual(every.score - 0.005);
    }
  });

  it('keeps the arrangement on the page unless another is clearly better', () => {
    const area = { w: 3040, h: 1070 };
    const best = arrange(sizes, area, opts);
    // Four in a row is worse here: kept only while within `keepWithin`.
    const row = arrange(sizes, area, { ...opts, prev: 'row(0,1,2,3)', keepWithin: 10 });
    expect(row.key).toBe('row(0,1,2,3)');
    expect(row.score).toBeLessThan(best.score);
    expect(arrange(sizes, area, { ...opts, prev: 'row(0,1,2,3)' }).key).toBe(best.key);
    // Dragging the window's edge a little: the same arrangement.
    let prev: string | null = null;
    const keys = new Set<string>();
    for (let w = 3040; w >= 2900; w -= 4) {
      const fit = arrange(sizes, { w, h: 1070 }, { ...opts, prev });
      prev = fit.key;
      keys.add(fit.key);
    }
    expect(keys.size).toBeLessThanOrEqual(2);
  });

  it('is quick enough to run on every resize', () => {
    const t0 = performance.now();
    for (const area of [
      { w: 3040, h: 1070 },
      { w: 1888, h: 1004 },
      { w: 1248, h: 644 },
    ])
      arrange(sizes, area, opts);
    // (About 10 ms each on a desktop; generous, against a slip back to trying every pixel.)
    expect(performance.now() - t0).toBeLessThan(1500);
  });

  it('blows one frame up to fill the page, bigger than life if there’s room', () => {
    expect(fitOne({ w: 360, h: 560 }, { w: 1888, h: 1000 })).toBeCloseTo(1000 / 560, 5);
  });
});

/** The old fit (before the frames could go anywhere): two rows, or two columns, each split where it suits it. */
function oldFitFour(ss: readonly Size[], area: Size, o: { head: number; side: number; gap: number }): number[] {
  const step = 4;
  const cell = (box: Size, size: Size) => cellFit(box, size, { head: o.head, side: o.side }).s;
  const pair = (length: number, breadth: number, a: Size, b: Size, across: boolean) => {
    let best = { score: -Infinity, sa: 0, sb: 0 };
    const box = (len: number): Size => (across ? { w: len, h: breadth } : { w: breadth, h: len });
    for (let at = step; at <= length - o.gap - step; at += step) {
      const sa = cell(box(at), a);
      const sb = cell(box(length - o.gap - at), b);
      if (sa <= 0 || sb <= 0) continue;
      const score = Math.log(sa) + Math.log(sb);
      if (score > best.score + 1e-9) best = { score, sa, sb };
    }
    return best;
  };
  const [tl, tr, bl, br] = ss;
  let best = { score: -Infinity, scales: [0, 0, 0, 0] };
  for (let y = step; y <= area.h - o.gap - step; y += step) {
    const top = pair(area.w, y, tl, tr, true);
    const bottom = pair(area.w, area.h - o.gap - y, bl, br, true);
    if (top.score + bottom.score > best.score + 1e-9) best = { score: top.score + bottom.score, scales: [top.sa, top.sb, bottom.sa, bottom.sb] };
  }
  for (let x = step; x <= area.w - o.gap - step; x += step) {
    const left = pair(area.h, x, tl, bl, false);
    const right = pair(area.h, area.w - o.gap - x, tr, br, false);
    if (left.score + right.score > best.score + 1e-9) best = { score: left.score + right.score, scales: [left.sa, right.sa, left.sb, right.sb] };
  }
  return best.scales;
}

describe('the labels', () => {
  it('say how big a frame is drawn', () => {
    expect(scaleWords(1)).toBe('drawn life size');
    expect(scaleWords(0.643)).toBe('drawn at 64%');
    expect(scaleWords(1.79)).toBe('drawn at 179%');
  });

  it('read the scale a stage is drawn at', () => {
    expect(scaleOf('translate(12px, 0px) scale(1.345)')).toBe(1.345);
    expect(scaleOf('none')).toBeNull();
  });

  it('put Mahjong’s own designs in the four layouts’ words', () => {
    expect(mahjongWords('tall', false, 390, 660)).toBe('tall (390 × 660), small upright');
    expect(mahjongWords('wide', false, 760, 350)).toBe('wide (760 × 350), small sideways');
    expect(mahjongWords('roomy', false, 900, 640)).toBe('roomy (900 × 640), large sideways');
    expect(mahjongWords('roomy', false, 780, 980)).toBe('roomy (780 × 980), large upright');
  });
});
