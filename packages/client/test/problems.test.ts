/** The page's problem reports (problems.ts) and the kind of device it says it is (deviceKind.ts). */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROBLEM_REPORTS_PER_DAY, type ClientMessage } from '@tank/shared';
import { kindOf } from '../src/deviceKind';
import { ProblemReporter, whereOf, type ReporterEnv } from '../src/problems';

describe('phone, tablet or computer', () => {
  const ua = {
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    ipad: 'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
    mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
    androidPhone: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    androidTablet: 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  };
  const kind = (u: string, o: Partial<{ touchPoints: number; coarse: boolean; shortSide: number }> = {}) => kindOf({ ua: u, touchPoints: 0, coarse: false, shortSide: 800, ...o });

  it('an iPhone is a phone; an iPad is a tablet, even when it says it’s a Mac', () => {
    expect(kind(ua.iphone, { touchPoints: 5, coarse: true, shortSide: 390 })).toBe('phone');
    expect(kind(ua.ipad, { touchPoints: 5, coarse: true, shortSide: 820 })).toBe('tablet');
    // iPads ask for computer pages by default and say Macintosh: only they have a touch screen.
    expect(kind(ua.mac, { touchPoints: 5, coarse: true, shortSide: 820 })).toBe('tablet');
    expect(kind(ua.mac, { touchPoints: 0 })).toBe('computer');
    // The smallest iPad (the mini) is 744 across.
    expect(kind(ua.mac, { touchPoints: 5, coarse: true, shortSide: 744 })).toBe('tablet');
  });

  it('an iPhone asking for the computer site (it says it’s a Mac then) is still a phone, by its screen', () => {
    expect(kind(ua.mac, { touchPoints: 5, coarse: true, shortSide: 390 })).toBe('phone');
    expect(kind(ua.mac, { touchPoints: 5, coarse: true, shortSide: 320 })).toBe('phone');
    // No screen size to go by: a tablet, as before.
    expect(kind(ua.mac, { touchPoints: 5, coarse: true, shortSide: 0 })).toBe('tablet');
  });

  it('Android says Mobile on a phone and not on a tablet', () => {
    expect(kind(ua.androidPhone, { touchPoints: 5, coarse: true, shortSide: 412 })).toBe('phone');
    expect(kind(ua.androidTablet, { touchPoints: 10, coarse: true, shortSide: 800 })).toBe('tablet');
  });

  it('anything else goes by its main pointer and its screen; a laptop with a touch screen is a computer', () => {
    expect(kind(ua.windows, { touchPoints: 10, coarse: false, shortSide: 1080 })).toBe('computer');
    expect(kind(ua.windows, { touchPoints: 10, coarse: true, shortSide: 800 })).toBe('tablet'); // in tablet mode
    expect(kind(ua.linux, { touchPoints: 5, coarse: true, shortSide: 360 })).toBe('phone');
    expect(kind(ua.linux)).toBe('computer');
  });
});

function env(o: Partial<ReporterEnv> & { store?: Map<string, string>; clock?: { now: number } } = {}) {
  const store = o.store ?? new Map<string, string>();
  const clock = o.clock ?? { now: Date.parse('2026-12-07T18:00:00Z') };
  const e: ReporterEnv = {
    now: () => clock.now,
    load: (k) => store.get(k) ?? null,
    save: (k, v) => void (v === null ? store.delete(k) : store.set(k, v)),
    automated: () => false,
    ownName: () => 'Grandma Jo',
    ...o,
  };
  return { e, store, clock };
}

describe('a page’s problem reports', () => {
  it('go straight away at a table, cleaned of names, addresses, codes and anything quoted', () => {
    const { e } = env();
    const r = new ProblemReporter(e);
    const sent: ClientMessage[] = [];
    r.connected((m) => sent.push(m));
    r.report('page-error', { detail: `TypeError: Grandma Jo can't read 'seat' of BCDFGH at https://gamesdrawer.com/r/BCDFGH`, where: 'index-abc.js:1:200', game: 'hearts' });
    expect(sent).toEqual([{ t: 'problem', what: 'page-error', game: 'hearts', detail: "TypeError: … can't read … of … at …", where: 'index-abc.js:1:200' }]);
    // A place that isn't just a file's name and line isn't sent.
    r.report('game-load', { where: '/Users/jo/x.js:1' });
    expect(sent[1]).toEqual({ t: 'problem', what: 'game-load' });
  });

  it('say the same thing once a page, and only so many a day from a browser, whichever tab', () => {
    const { e, store, clock } = env();
    const first = new ProblemReporter(e);
    const sent: ClientMessage[] = [];
    first.connected((m) => sent.push(m));
    first.report('mic-blocked');
    first.report('mic-blocked');
    expect(sent).toHaveLength(1);
    for (let i = 0; i < 20; i++) first.report('page-error', { detail: `oops ${String.fromCharCode(97 + i)}` });
    expect(sent).toHaveLength(PROBLEM_REPORTS_PER_DAY);
    // Another tab in the same browser shares the count.
    const second = new ProblemReporter(env({ store, clock }).e);
    second.connected((m) => sent.push(m));
    second.report('connect-failed');
    expect(sent).toHaveLength(PROBLEM_REPORTS_PER_DAY);
    // A day later, it may say more.
    clock.now += 24 * 3_600_000 + 1;
    second.report('connect-failed');
    expect(sent).toHaveLength(PROBLEM_REPORTS_PER_DAY + 1);
  });

  it('keep count even with storage off', () => {
    const { e } = env({ load: () => null, save: () => {} });
    const r = new ProblemReporter(e);
    const sent: ClientMessage[] = [];
    r.connected((m) => sent.push(m));
    for (let i = 0; i < 20; i++) r.report('page-error', { detail: `oops ${String.fromCharCode(97 + i)}` });
    expect(sent).toHaveLength(PROBLEM_REPORTS_PER_DAY);
  });

  it('wait, when the site couldn’t be reached, until the next time the browser gets to a table (a few, for a day)', () => {
    const { e, store, clock } = env();
    const lost = new ProblemReporter(e);
    lost.report('connect-failed', { game: 'jigsaw' });
    for (let i = 0; i < 5; i++) lost.report('page-error', { detail: `oops ${String.fromCharCode(97 + i)}` });
    expect(store.get('gd.problemsWaiting')).toBeDefined();
    // The next visit gets in: the last few waiting go, once.
    const next = new ProblemReporter(env({ store, clock }).e);
    const sent: ClientMessage[] = [];
    next.connected((m) => sent.push(m));
    expect(sent).toHaveLength(3);
    expect(store.has('gd.problemsWaiting')).toBe(false);
    next.disconnected();
    next.connected((m) => sent.push(m));
    expect(sent).toHaveLength(3);
    // One waiting more than a day is dropped.
    lost.report('reconnecting');
    clock.now += 25 * 3_600_000;
    new ProblemReporter(env({ store, clock }).e).connected((m) => sent.push(m));
    expect(sent).toHaveLength(3);
  });

  it('are never sent by automated tests', () => {
    const { e, store } = env({ automated: () => true });
    const r = new ProblemReporter(e);
    const sent: ClientMessage[] = [];
    r.connected((m) => sent.push(m));
    r.report('page-error', { detail: 'x' });
    expect(sent).toEqual([]);
    expect(store.size).toBe(0);
  });

  it('an old connection going doesn’t stop a newer one’s reports', () => {
    const r = new ProblemReporter(env().e);
    const sent: ClientMessage[] = [];
    const [oldNet, newNet] = [{}, {}];
    r.connected((m) => sent.push(m), newNet);
    r.disconnected(oldNet);
    r.report('mic-missing');
    expect(sent).toHaveLength(1);
    r.disconnected(newNet);
    r.report('mic-blocked');
    expect(sent).toHaveLength(1);
  });

  it('say where in our own scripts an error was, never a folder or anyone else’s script', () => {
    const origin = 'https://gamesdrawer.com';
    expect(whereOf(origin, 'https://gamesdrawer.com/assets/index-Dx1.js', 1, 2345, undefined)).toBe('index-Dx1.js:1:2345');
    expect(whereOf(origin, 'https://gamesdrawer.com/assets/index-Dx1.js?v=2', 3, 0, undefined)).toBe('index-Dx1.js:3');
    expect(whereOf(origin, 'chrome-extension://abc/content.js', 1, 2, undefined)).toBeNull();
    expect(whereOf(origin, '', 0, 0, 'TypeError: x\n    at f (chrome-extension://abc/c.js:1:2)\n    at g (https://gamesdrawer.com/assets/jigsaw-a1.js:7:89)')).toBe('jigsaw-a1.js:7:89');
    expect(whereOf(origin, null, null, null, 'Error\n    at https://elsewhere.example/x.js:1:1')).toBeNull();
  });

  it('never takes a page’s own address for a script’s place: a table’s code, or a browser add-on’s inline script', () => {
    const origin = 'https://gamesdrawer.com';
    // An inline script's error has the page's address for its file.
    expect(whereOf(origin, 'https://gamesdrawer.com/r/BCDFGH', 3, 5, undefined)).toBeNull();
    expect(whereOf(origin, 'https://gamesdrawer.com/hearts?join=BCDFGH', 3, 5, undefined)).toBeNull();
    expect(whereOf(origin, '', 0, 0, 'Error\n    at x (https://gamesdrawer.com/r/BCDFGH:3:5)')).toBeNull();
    expect(whereOf(origin, '', 0, 0, 'Error\n    at x (https://gamesdrawer.com/Grandma:3:5)')).toBeNull();
    // Past an inline line, the first of our own scripts' lines.
    expect(whereOf(origin, '', 0, 0, 'Error\n    at x (https://gamesdrawer.com/r/BCDFGH:3:5)\n    at y (https://gamesdrawer.com/assets/index-Dx1.js:1:9)')).toBe('index-Dx1.js:1:9');
    expect(whereOf(origin, '', 0, 0, 'f@https://gamesdrawer.com/assets/hearts-abc.mjs:1:2345')).toBe('hearts-abc.mjs:1:2345');
    // And a report given one anyway leaves it out.
    const r = new ProblemReporter(env().e);
    const sent: ClientMessage[] = [];
    r.connected((m) => sent.push(m));
    r.report('page-error', { detail: 'x', where: 'BCDFGH:3:5' });
    expect(sent).toEqual([{ t: 'problem', what: 'page-error', detail: 'x' }]);
  });

  it('let go of report times older than a day, and reports waiting that long, when the page loads', () => {
    const { e, store, clock } = env();
    const day = 24 * 3_600_000;
    const old = clock.now - 30 * day;
    store.set('gd.problems', JSON.stringify([old, old + 1]));
    store.set('gd.problemsWaiting', JSON.stringify([{ at: old, r: { what: 'connect-failed' } }]));
    new ProblemReporter(e);
    expect(store.has('gd.problems')).toBe(false);
    expect(store.has('gd.problemsWaiting')).toBe(false);
    // Only the old ones go.
    store.set('gd.problems', JSON.stringify([old, clock.now - 60_000]));
    store.set('gd.problemsWaiting', JSON.stringify([{ at: old, r: { what: 'connect-failed' } }, { at: clock.now - 60_000, r: { what: 'reconnecting' } }]));
    new ProblemReporter(e);
    expect(JSON.parse(store.get('gd.problems')!)).toEqual([clock.now - 60_000]);
    expect(JSON.parse(store.get('gd.problemsWaiting')!)).toEqual([{ at: clock.now - 60_000, r: { what: 'reconnecting' } }]);
    // Nothing there: nothing written.
    const writes: string[] = [];
    new ProblemReporter(env({ save: (k) => void writes.push(k) }).e);
    expect(writes).toEqual([]);
  });
});

describe('code the page loads', () => {
  it('has no regex lookbehind (iPhones before iOS 16.4 can’t load a page with one)', () => {
    const roots = ['packages/client/src', 'packages/shared/src'].map((p) => path.resolve(__dirname, '../../..', p));
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, d.name);
        if (d.isDirectory()) walk(full);
        else if (/\.(ts|js)$/.test(d.name)) files.push(full);
      }
    };
    roots.forEach(walk);
    expect(files.length).toBeGreaterThan(20);
    const lookbehind = ['(?', '<='].join(''); // (spelled in two, so this file passes its own check)
    const negative = ['(?', '<!'].join('');
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      expect(text.includes(lookbehind) || text.includes(negative), f).toBe(false);
    }
  });
});
