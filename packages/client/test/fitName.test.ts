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

/** A mark on a name's line, by its class. */
const mark = (cls: string) => ({ getAttribute: () => cls });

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
  parentElement: { room: number; children: unknown[]; getBoundingClientRect: () => { width: number } };
  /** Someone else's name has nothing after it ("· You" is yours alone: YourName). */
  firstChild: { nodeType: number; data: string } | null = null;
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
    // The line: the talking rings, the name, its mic mark.
    const line = { room, children: [mark('pc-talk'), this, mark('pc-mic is-on')], getBoundingClientRect: () => (read(), { width: line.room }) };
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
  /** What the page says the words take up: a piece a line. */
  rects(): { left: number; right: number; top: number; bottom: number; width: number; height: number }[] {
    return this.lines().map((width, i) => ({ width, height: 20, left: 0, right: width, top: 20 * i, bottom: 20 * i + 20 }));
  }
  querySelector(): unknown {
    return null;
  }
  getBoundingClientRect() {
    read();
    const lines = this.classList.contains('is-two') ? 2 : 1;
    return { width: Math.min(this.textWidth(), this.parentElement.room), height: 20 * lines, bottom: 20 * lines };
  }
  get offsetWidth() {
    read();
    return Math.min(this.textWidth(), this.parentElement.room);
  }
}

/**
 * Your own name: its words, then " · You" (lobby.ts). On two lines the words run on from line to
 * line, a line holding the room's width; past two lines they're hidden, "· You" too.
 */
class YourName extends Name {
  constructor(name: string, room: number) {
    super(`${name} · You`, room);
    let data = name;
    const self = this;
    this.firstChild = {
      nodeType: 3,
      get data() {
        return data;
      },
      set data(v: string) {
        if (v !== data) change();
        data = v;
        self.textContent = `${v} · You`;
      },
    };
  }
  override querySelector() {
    // (" · You", 6 characters wide, at the end of the words.)
    const width = 6 * (this.classList.contains('is-note') ? 7 : 8);
    return { getBoundingClientRect: () => (read(), { width, height: 20, bottom: 20 * Math.ceil(this.textWidth() / this.parentElement.room) }) };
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
        getClientRects: () => (read(), el.rects()),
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
    // Away: the zzz in the mic's place, a touch wider, leaves less room: measured again.
    names[0].parentElement.children[2] = mark('pc-zzz');
    measured = [];
    fitHereNames(root);
    expect(new Set(measured)).toEqual(new Set(['Maximilian Ross']));
    // The site's font arrived: all of them.
    measured = [];
    fontsArrived!();
    expect(new Set(measured)).toEqual(new Set(['Maximilian Ross', 'Penelope Ann Smith', 'Bartholomew Jones']));
  });

  it('your own keeps its "· You": a name too long for two lines with it ends in "…" a little sooner', () => {
    // A room of 100: 14 letters a line at Note, so two lines hold 28, "· You" and its space taking 6.
    const mine = new YourName('Bartholomew Montgomery-Smith', 100);
    names = [mine, new Name('Bo', 100)];
    fitHereNames(root);
    expect(mine.cls).toBe('is-note is-two');
    expect(mine.textContent).toBe('Bartholomew Montgomer… · You');
    // A redraw puts the whole name back in the html: it's cut again as before, without measuring.
    mine.redrawn();
    mine.firstChild!.data = 'Bartholomew Montgomery-Smith';
    measured = [];
    fitHereNames(root);
    expect(measured).toEqual([]);
    expect(mine.textContent).toBe('Bartholomew Montgomer… · You');
    // More room (a phone turned): measured again from the whole name, which now fits.
    mine.parentElement.room = 130;
    fitHereNames(root);
    expect(mine.textContent).toBe('Bartholomew Montgomery-Smith · You');
    expect(mine.cls).toBe('is-note is-two');
  });

  it('your own one-word name that fits one line at Note without "· You" stays on one line, ending in "…" sooner', () => {
    // "Bartholomew" is 77 at Note, 119 with "· You": "· You" would have had a line of its own.
    const mine = new YourName('Bartholomew', 100);
    names = [mine, new Name('Bo', 100)];
    fitHereNames(root);
    expect(mine.cls).toBe('is-note');
    expect(mine.textContent).toBe('Barthol… · You');
    // A redraw: cut again as before, without measuring.
    mine.redrawn();
    mine.firstChild!.data = 'Bartholomew';
    measured = [];
    fitHereNames(root);
    expect(measured).toEqual([]);
    expect(mine.cls).toBe('is-note');
    expect(mine.textContent).toBe('Barthol… · You');
  });

  it('your own name of more words takes its second line instead, breaking between them, uncut', () => {
    // "Samantha Rose" fits at Note on its own, but not with "· You": "Samantha" / "Rose · You".
    const mine = new YourName('Samantha Rose', 100);
    names = [mine];
    fitHereNames(root);
    expect(mine.cls).toBe('is-note is-two');
    expect(mine.textContent).toBe('Samantha Rose · You');
  });

  it('your own name that fits two lines with "· You" is never cut', () => {
    const mine = new YourName('Bartholomew Lee', 100);
    names = [mine];
    fitHereNames(root);
    expect(mine.cls).toBe('is-note is-two');
    expect(mine.textContent).toBe('Bartholomew Lee · You');
  });

  it('a two-line name hugs its longer line, even when that line comes in pieces (a name, then "· You")', () => {
    class InPieces extends YourName {
      override rects() {
        const at = (left: number, right: number, top: number) => ({ left, right, top, bottom: top + 20, width: right - left, height: 20 });
        // "Bartholo" 56 wide, then "mew Lee" and " · You" side by side: 49 + 42, 91 in all.
        return [at(0, 56, 0), at(0, 49, 20), at(49, 91, 20)];
      }
    }
    const mine = new InPieces('Bartholomew Lee', 100);
    names = [mine];
    fitHereNames(root);
    expect(mine.cls).toBe('is-note is-two');
    expect(mine.inlineWidth).toBe('91px');
  });
});
