/** Fitting the who's-here names: measured only when something they depend on changed, and a step at a time. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitHereNames } from '../src/fitName';

// A pretend page. A character is 8 px wide at Text and 7 at Note; a name on two lines splits in
// half. Every read of the layout and every change to it goes in `log`, so a read straight after a
// change is a layout the page had to do there and then.
let log: ('read' | 'change')[];
let measured: string[];
const read = () => log.push('read');
const change = () => log.push('change');
/** Layouts forced: reads that come straight after a change. */
const layouts = () => log.filter((e, i) => e === 'read' && log[i - 1] === 'change').length;

class Name {
  private classes = new Set(['pc-nm']);
  private width = '';
  classList = {
    add: (...cs: string[]) => cs.forEach((c) => (this.classes.has(c) ? null : (change(), this.classes.add(c)))),
    remove: (...cs: string[]) => cs.forEach((c) => (this.classes.delete(c) ? change() : null)),
    toggle: (c: string, on: boolean) => (on ? this.classList.add(c) : this.classList.remove(c)),
    contains: (c: string) => this.classes.has(c),
  };
  style: { inlineSize: string };
  parentElement: { room: number; childElementCount: number; getBoundingClientRect: () => { width: number } };
  constructor(
    public textContent: string,
    room: number,
  ) {
    const set = (v: string) => {
      if (v !== this.width) change();
      this.width = v;
    };
    const get = () => this.width;
    this.style = {
      get inlineSize() {
        return get();
      },
      set inlineSize(v: string) {
        set(v);
      },
    };
    const line = { room, childElementCount: 3, getBoundingClientRect: () => (read(), { width: line.room }) };
    this.parentElement = line;
  }
  /** What the html puts back at a redraw: the class, not the fit. */
  redrawn() {
    if (this.classes.size > 1) change();
    this.classes = new Set(['pc-nm']);
  }
  get cls() {
    return [...this.classes].filter((c) => c !== 'pc-nm').join(' ');
  }
  get inlineWidth() {
    return this.width;
  }
  textWidth() {
    return this.textContent.length * (this.classes.has('is-note') ? 7 : 8);
  }
  lines() {
    const half = Math.ceil(this.textContent.length / 2);
    return [half, this.textContent.length - half].map((n) => n * 7);
  }
  getBoundingClientRect() {
    read();
    return { width: Math.min(this.textWidth(), this.parentElement.room), height: 20 };
  }
  get offsetWidth() {
    read();
    return Math.min(this.textWidth(), this.parentElement.room);
  }
}

let names: Name[];
const list = {
  get clientWidth() {
    read();
    return 300;
  },
  querySelectorAll: () => names,
  isConnected: true,
};
const root = { querySelectorAll: () => [list] } as unknown as ParentNode;
let fontsArrived: (() => void) | undefined;

beforeEach(() => {
  log = [];
  measured = [];
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
  });
  vi.stubGlobal('document', {
    fonts: { addEventListener: (_: string, f: () => void) => (fontsArrived = f) },
    querySelectorAll: () => [list],
    createRange: () => {
      let el: Name;
      return {
        selectNodeContents: (n: Name) => {
          el = n;
          measured.push(n.textContent);
        },
        getBoundingClientRect: () => (read(), { width: el.textWidth(), height: 20 }),
        getClientRects: () => (read(), el.lines().map((width) => ({ width, height: 20 }))),
      };
    },
  });
  vi.stubGlobal('getComputedStyle', () => (read(), { writingMode: 'horizontal-tb' }));
});

afterEach(() => vi.unstubAllGlobals());

describe("who's-here names", () => {
  const fit = () => names.map((n) => [n.textContent, n.cls, n.inlineWidth]);

  it('are fitted a step at a time: the page lays out once a step, not once a step per name', () => {
    // A room of 100: 12 letters fit at Text, 14 at Note.
    names = ['Bo', 'Maximilian', 'Maximilian R', 'Maximilian Ross', 'Bartholomew Jones'].map((t) => new Name(t, 100));
    fitHereNames(root);
    expect(fit()).toEqual([
      ['Bo', '', ''],
      ['Maximilian', '', ''],
      ['Maximilian R', '', ''],
      ['Maximilian Ross', 'is-note is-two', '56px'],
      ['Bartholomew Jones', 'is-note is-two', '63px'],
    ]);
    expect(layouts()).toBeLessThanOrEqual(3);
  });

  it('a redraw that changed nothing they depend on gets them back as they were, without measuring', () => {
    names = ['Maximilian Ross', 'Penelope Ann', 'Bo'].map((t) => new Name(t, 100));
    fitHereNames(root);
    const before = fit();
    // Game Setup counting down: a redraw a second puts every name's class back as the html has it.
    for (let s = 0; s < 3; s++) {
      for (const n of names) n.redrawn();
      log = [];
      measured = [];
      fitHereNames(root);
      expect(fit()).toEqual(before);
      expect(measured).toEqual([]);
      expect(layouts()).toBeLessThanOrEqual(1);
    }
  });

  it('a name is measured again when its words, its room or the font changed', () => {
    names = ['Maximilian Ross', 'Penelope Ann Smith', 'Bo'].map((t) => new Name(t, 100));
    fitHereNames(root);
    // Someone changed their name: only theirs is measured.
    names[2].textContent = 'Bartholomew Jones';
    names[2].redrawn();
    measured = [];
    fitHereNames(root);
    expect(measured.filter((t) => t !== 'Bartholomew Jones')).toEqual([]);
    expect(names[2].cls).toBe('is-note is-two');
    // More room (a phone turned): every name, and one now fits at Note on one line.
    for (const n of names) n.parentElement.room = 110;
    measured = [];
    fitHereNames(root);
    expect(new Set(measured)).toEqual(new Set(['Maximilian Ross', 'Penelope Ann Smith', 'Bartholomew Jones']));
    expect(names[0].cls).toBe('is-note');
    expect(names[0].inlineWidth).toBe('');
    // A mark beside the name (the mic) leaves less room: measured again.
    names[0].parentElement.childElementCount = 4;
    measured = [];
    fitHereNames(root);
    expect(new Set(measured)).toEqual(new Set(['Maximilian Ross']));
    // The site's font arrived: all of them.
    measured = [];
    fontsArrived!();
    expect(new Set(measured)).toEqual(new Set(['Maximilian Ross', 'Penelope Ann Smith', 'Bartholomew Jones']));
  });
});
