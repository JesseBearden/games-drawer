import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

let html = '';
let draws = 0;
vi.mock('../src/dom', () => ({ patchHtml: (_el: unknown, next: string) => void ((html = next), draws++), changedByHand: () => {} }));

import { CLIP_LEAD, gameCardHtml, hereHtml, LobbyView, otherGameStripHtml, pickedStripHtml, proposeStripHtml } from '../src/lobby';

afterEach(() => vi.unstubAllGlobals());

describe('Game Choice’s clip', () => {
  it('sits in a place of its own that the redraw leaves to the switch, filled the first time', () => {
    expect(gameCardHtml('jigsaw')).toContain('<div class="gc-clips" data-key="clip" data-own data-clip="jigsaw"><video class="gc-clip" data-key="clip-jigsaw" src="/clips/jigsaw.mp4"');
  });

  it('has no poster on a new card: its place is the card’s white until the clip fades up (the still comes only if it won’t play)', () => {
    expect(gameCardHtml('jigsaw')).not.toContain('poster');
  });

  it('is filmed with its opening over before CLIP_LEAD, where a switch starts it: the filming script reads it', () => {
    const script = createRequire(import.meta.url)('../../../scripts/clips/lead.cjs') as { clipLead(): number };
    expect(script.clipLead()).toBe(CLIP_LEAD);
  });
});

describe('how many players, at the table', () => {
  it('doesn’t count someone who has gone, so the two people here can choose 2', () => {
    // (Enough of a page for the tabs' room by the scroll bar and the room for the wide pages to
    // find nothing.)
    const el = { hidden: true, addEventListener() {}, removeEventListener() {}, contains: () => false, querySelector: () => null, querySelectorAll: () => [], closest: () => null, getClientRects: () => [], children: [], innerHTML: '', dataset: {}, classList: { toggle() {}, remove() {} }, toggleAttribute() {}, removeAttribute() {} };
    vi.stubGlobal('document', { getElementById: () => el, activeElement: null });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const table = { pick: 'threethirteen', seats: [null, null, null, null], ready: [], players: 2 };
    // (On Three Thirteen's page, where it's picked: the page is the table's pick.)
    const view = new LobbyView({ alias: 'jesse', page: 'threethirteen', table: () => table, voice: { available: false, micOf: () => null } } as never);
    view.onMembers([
      { id: 'jesse', name: 'Jesse', color: 0, connected: true },
      { id: 'mom', name: 'Mom', color: 1, connected: true },
      { id: 'gone', name: 'Sam', color: 2, connected: false, gone: true },
    ]);
    expect(html).toMatch(/data-players="2" role="radio" aria-checked="true" type="button">2</);
    expect(html).toContain('2 players: just the people here, no computers.');
    view.dispose();
  });

  /** A game's page, picked for the table, with `members` here (review 2026-12-15). */
  function pageWith(page: string, table: object, members: object[]) {
    const el = { hidden: true, addEventListener() {}, removeEventListener() {}, contains: () => false, querySelector: () => null, querySelectorAll: () => [], closest: () => null, getClientRects: () => [], children: [], innerHTML: '', dataset: {}, classList: { toggle() {}, remove() {} }, toggleAttribute() {}, removeAttribute() {} };
    vi.stubGlobal('document', { getElementById: () => el, activeElement: null });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const view = new LobbyView({ alias: 'jesse', page, table: () => table, choices: () => ({}), voice: { available: false, micOf: () => null } } as never);
    view.onMembers(members as never);
    view.dispose();
    return html;
  }

  it('counts someone only just gone, as the server deals them in (River Game: a boat for her)', () => {
    const table = { pick: 'river', seats: [null, null, null, null], ready: [], players: 1, river: { minutes: 5 } };
    const jesse = { id: 'jesse', name: 'Jesse', color: 0, connected: true };
    expect(pageWith('river', table, [jesse, { id: 'samantha', name: 'Samantha', color: 1, connected: false }])).toContain('2 players: just the people here, no computers.');
    expect(pageWith('river', table, [jesse, { id: 'samantha', name: 'Samantha', color: 1, connected: false, gone: true }])).toContain('1 player: just you.');
  });

  it('the table’s seats in play leave out someone gone a while, as the server deals (Dominoes for two)', () => {
    // Jesse in seat 0, Penny (gone a while) in seat 1: the game is Jesse and a computer across
    // from him, and Penny's seat isn't played.
    const table = { pick: 'dominoes', seats: ['jesse', 'penny', null, null], ready: [], players: 2 };
    const seat = (i: number) => html.match(new RegExp(`data-seat="${i}"[^>]*>(?:<span class="pc-talk"></span>)?<span class="tb-seat-nm"><span class="pc-nm">([^<]*)<`))?.[1];
    pageWith('dominoes', table, [
      { id: 'jesse', name: 'Jesse', color: 0, connected: true },
      { id: 'penny', name: 'Penny', color: 1, connected: false, gone: true },
    ]);
    expect([seat(0), seat(1), seat(2), seat(3)]).toEqual(['Jesse', 'Penny', 'Computer', 'Empty']);
  });

  it('Additional Settings starts closed, and says under it what the table has changed (user, 2026-12-28)', () => {
    const table = { pick: 'hearts', seats: ['jesse', null, null, null], ready: [], players: 4 };
    const jesse = [{ id: 'jesse', name: 'Jesse', color: 0, connected: true }];
    const usual = pageWith('hearts', { ...table, rules: { target: 100, passing: true, moon: 'others' } }, jesse);
    expect(usual).toContain('data-fold="more" aria-expanded="false"><span>Additional Settings</span>');
    expect(usual).not.toContain('Changed:');
    expect(usual).not.toContain('data-rule');
    // (The computers' level stays in view, above it.)
    expect(usual.indexOf('data-level')).toBeGreaterThan(0);
    expect(usual.indexOf('data-level')).toBeLessThan(usual.indexOf('Additional Settings'));
    const changed = pageWith('hearts', { ...table, rules: { target: 50, passing: false, moon: 'others' } }, jesse);
    expect(changed).toContain('>Changed: 50 points, no passing.</p>');
    // The solitaire games have Undo and Hints in one (user, 2026-12-28), after the choices that stay in view.
    for (const game of ['klondike', 'spider', 'freecell', 'pyramid']) {
      const page = pageWith(game, { ...table, pick: null }, jesse);
      expect(page, game).toContain('data-fold="more" aria-expanded="false"><span>Additional Settings</span>');
      expect(page, game).not.toMatch(/data-sol-(undo|hint)|Changed:/);
      const inView = page.search(/data-sol-(draw|trips)|data-sp-suits/);
      if (game === 'freecell') expect(inView).toBe(-1);
      else expect(inView > 0 && inView < page.indexOf('Additional Settings'), game).toBe(true);
    }
    for (const game of ['jigsaw', 'mahjong', 'river', 'tanks']) expect(pageWith(game, { ...table, pick: game, mahjong: {} }, jesse), game).not.toContain('Additional Settings');
  });
});

describe('the countdown', () => {
  it('on another game’s page, says so over the strip’s buttons, only that line drawn again as its seconds go (review 2026-12-15)', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] });
    try {
      const line = { innerHTML: '' };
      const el = { hidden: true, addEventListener() {}, removeEventListener() {}, contains: () => false, querySelector: (sel: string) => (sel === '.tb-go .tb-status' ? line : null), querySelectorAll: () => [], closest: () => null, getClientRects: () => [], children: [], innerHTML: '', dataset: {}, classList: { toggle() {}, remove() {} }, toggleAttribute() {}, removeAttribute() {} };
      vi.stubGlobal('document', { getElementById: () => el, activeElement: null });
      vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
      // Hearts picked and counting down; this page is Spades'.
      const table = { pick: 'hearts', seats: ['jesse', null, null, null], ready: ['samantha'], players: 4, startsInMs: 10_000 };
      const view = new LobbyView({ alias: 'jesse', page: 'spades', table: () => table, choices: () => ({}), voice: { available: false, micOf: () => null } } as never);
      view.onMembers([
        { id: 'jesse', name: 'Jesse', color: 0, connected: true },
        { id: 'samantha', name: 'Samantha', color: 1, connected: true },
      ]);
      expect(html).toContain('<span class="tb-status"><b class="pc-nw">Samantha</b> is ready for Hearts. It starts in 10 seconds.</span>');
      // Not ready yourself: Back to Hearts beside Play Spades with everyone, as before.
      expect(html).not.toContain('data-act="unready"');
      const drawn = draws;
      vi.advanceTimersByTime(3000);
      expect(draws).toBe(drawn);
      expect(line.innerHTML).toBe('<b class="pc-nw">Samantha</b> is ready for Hearts. It starts in 7 seconds.');
      view.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('once you’re ready, the landing and another game’s page say so, with no Not ready (user, 2026-12-15)', () => {
    const landing = pickedStripHtml('hearts', 'You’re ready. Starting in 9 seconds.');
    expect(landing).toContain('<span class="tb-status">You’re ready. Starting in 9 seconds.</span>');
    expect(landing).toMatch(/<button class="pc-btn pc-btn-main[^"]*" data-act="to-pick"[^>]*>Back to Hearts</);
    const other = otherGameStripHtml('hearts', 'spades', false, 'You’re ready for Hearts. It starts in 9 seconds.');
    expect(other).toContain('<span class="tb-status">You’re ready for Hearts. It starts in 9 seconds.</span>');
    expect(other).toMatch(/data-act="to-pick"[^>]*>Back to Hearts<\/button><button class="pc-btn pc-btn-main[^"]*" data-act="play"/);
    for (const strip of [landing, other]) expect(strip).not.toContain('unready');
  });
});

describe('the seats’ lines on your own', () => {
  it('say what you can do, and Spades counts its computers (review 2026-12-15)', () => {
    const el = { hidden: true, addEventListener() {}, removeEventListener() {}, contains: () => false, querySelector: () => null, querySelectorAll: () => [], closest: () => null, getClientRects: () => [], children: [], innerHTML: '', dataset: {}, classList: { toggle() {}, remove() {} }, toggleAttribute() {}, removeAttribute() {} };
    vi.stubGlobal('document', { getElementById: () => el, activeElement: null });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const table = { pick: null, seats: ['jesse', null, null, null], ready: [], players: 4 };
    const view = new LobbyView({ alias: 'jesse', page: 'spades', running: null, swap: null, table: () => table, choices: () => ({}), voice: { available: false, micOf: () => null } } as never);
    view.onMembers([{ id: 'jesse', name: 'Jesse', color: 0, connected: true }]);
    expect(html).toContain('<p class="tb-sub">Tap an empty seat to move there; the computer plays the rest.</p>');
    expect(html).toContain('<b class="pc-nw">Jesse</b> and a computer partner play against two computers.');
    expect(html).not.toContain('Everyone has a seat');
    view.dispose();
  });
});

describe('someone gone a minute', () => {
  const members = [
    { id: 'jesse', name: 'Jesse', color: 0, connected: true },
    { id: 'sam', name: 'Samantha', color: 1, connected: false, gone: true as const, hidden: true as const },
    { id: 'penny', name: 'Penny', color: 2, connected: false, gone: true as const },
  ];

  it('isn’t in who’s here, and their seat shows as open; someone only just gone still shows (user, 2026-12-15)', () => {
    const here = hereHtml(members, 'jesse', new Set(), () => null);
    expect(here).not.toContain('Samantha');
    expect(here).toContain('Penny');
    const el = { hidden: true, addEventListener() {}, removeEventListener() {}, contains: () => false, querySelector: () => null, querySelectorAll: () => [], closest: () => null, getClientRects: () => [], children: [], innerHTML: '', dataset: {}, classList: { toggle() {}, remove() {} }, toggleAttribute() {}, removeAttribute() {} };
    vi.stubGlobal('document', { getElementById: () => el, activeElement: null });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const table = { pick: null, seats: ['jesse', 'sam', null, 'penny'], ready: [], players: 4 };
    const view = new LobbyView({ alias: 'jesse', page: 'hearts', running: null, swap: null, table: () => table, choices: () => ({}), voice: { available: false, micOf: () => null } } as never);
    view.onMembers(members);
    expect(html).not.toContain('Samantha');
    expect(html).toMatch(/data-seat="1" type="button"><span class="tb-seat-nm"><span class="pc-nm">Computer</);
    expect(html).toMatch(/data-seat="3" data-alias="penny"[^>]*><span class="pc-talk"><\/span><span class="tb-seat-nm"><span class="pc-nm">Penny</);
    view.dispose();
  });
});

describe('Propose, while you wait to propose again', () => {
  it('says why after a vote of yours kept the game, and only when after one turned down as too many (review 2026-12-15)', () => {
    expect(proposeStripHtml('hearts', 'spades', true, 48)).toContain('>Most want to keep playing Hearts. You can propose again in 48 seconds.</p>');
    expect(proposeStripHtml('hearts', 'spades', true, 1, false)).toContain('>You can propose again in 1 second.</p>');
  });
});
