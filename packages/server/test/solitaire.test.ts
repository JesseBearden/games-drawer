import { describe, expect, it } from 'vitest';
import { CARD_BACK_COUNT, Rng, SOL_KEEP_LEFT_MS, type SolBoard, type ServerMessage, type SolitaireView } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import { RoomManager } from '../src/manager';
import type { Conn, Room } from '../src/room';
import { SOL_DEAL_GAP_MS, SOL_UNDO_STEPS, SolitaireGame } from '../src/games/solitaire';

class FakeConn implements Conn {
  sent: ServerMessage[] = [];
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {}
  views(): SolitaireView[] {
    return this.sent.flatMap((m) => (m.t === 'g' && m.m.t === 'solitaire' ? [m.m.view] : []));
  }
  last() {
    return this.views().at(-1)!;
  }
  notes() {
    return this.sent.flatMap((m) => (m.t === 'g' && m.m.t === 'sol-note' ? [m.m.note] : []));
  }
}

function setup() {
  const clock = { now: 1_000_000 };
  const rng = new Rng(5);
  const mgr = new RoomManager({
    now: () => clock.now,
    log: new MemoryLog(),
    moderator: new ChatModerator(),
    emptyRoomMs: 60_000,
    maxPrivateRooms: 10,
    chatHistorySize: 10,
    randomInt: (n) => rng.int(0, n - 1),
  });
  return { clock, mgr };
}

/** Someone opens a table from a game's page (as /solitaire does), and a friend joins it. */
function table(game: 'klondike' | 'spider' | 'freecell' | 'pyramid' = 'klondike') {
  const { mgr, clock } = setup();
  const join = (session: string, code?: string, device?: string) => {
    const lookup = mgr.resolve(code ? { kind: 'private', code } : { kind: 'create-private', game }, session);
    if (!lookup.ok) throw new Error(lookup.code);
    const conn = new FakeConn();
    const r = lookup.room.join(conn, session, session.replace('session-', ''), 'desktop', device);
    if (!r.ok) throw new Error(r.code);
    lookup.room.sendWelcome(session, r);
    return { room: lookup.room, conn, session };
  };
  const a = join('session-aaaa');
  const b = join('session-bbbb', a.room.code);
  return { mgr, clock, join, a, b, room: a.room, game: a.room.game as SolitaireGame };
}

const send = (room: Room, session: string, m: object) => room.handle(session, { t: 'g', m } as never);
const boardOf = (game: SolitaireGame, session: string) => (game as unknown as { deals: Map<string, { board: SolBoard }> }).deals.get(session)!.board;
const suitUpTo = (s: string, to: number) => 'A23456789TJQK'.slice(0, to).split('').map((r) => `${r}${s}0`);

describe('solitaire at a table', () => {
  it('starts straight away from the game’s page, and everyone who comes gets a deal of their own', () => {
    const { a, b, game } = table();
    expect(game).toBeInstanceOf(SolitaireGame);
    const va = a.conn.last();
    const vb = b.conn.last();
    expect(va.mine && vb.mine).toBe(true);
    expect(va.owner).not.toBe(vb.owner);
    expect(boardOf(game, a.session)).not.toBe(boardOf(game, b.session));
    expect(va.back).toBeGreaterThanOrEqual(1);
    expect(va.back).toBeLessThanOrEqual(CARD_BACK_COUNT);
    expect(va.stock).toBe(24);
    expect(va.tableau.map((c) => c.down)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('never sends a face-down card or the pile', () => {
    const { a, game } = table();
    const board = boardOf(game, a.session);
    const raw = JSON.stringify(a.conn.sent);
    for (const c of [...board.stock, ...board.tableau.flatMap((c) => c.down)]) expect(raw.includes(`"${c}"`)).toBe(false);
  });

  it('turns cards from the pile and makes a move; one that isn’t allowed just shows the deal again', () => {
    const { a, room, game } = table();
    send(room, a.session, { t: 'sol-draw' });
    expect(a.conn.last().waste).toHaveLength(3);
    const board = boardOf(game, a.session);
    // A move that can't be made: the 1-card column onto itself... or anywhere it doesn't fit.
    const before = a.conn.views().length;
    send(room, a.session, { t: 'sol-move', from: 't0', at: 0, to: 't0' });
    expect(a.conn.views().length).toBe(before + 1);
    expect(boardOf(game, a.session)).toBe(board);
  });

  it('Deal again deals only you a new game', () => {
    const { a, b, room, game } = table();
    const theirs = JSON.stringify(boardOf(game, b.session));
    const seen = b.conn.views().length;
    send(room, a.session, { t: 'sol-new' });
    expect(a.conn.last().deal).toBe(2);
    expect(JSON.stringify(boardOf(game, b.session))).toBe(theirs);
    expect(b.conn.views().length).toBe(seen);
  });

  it('Deal again twice within a second deals once', () => {
    const { a, room, clock } = table();
    send(room, a.session, { t: 'sol-new' });
    send(room, a.session, { t: 'sol-new' });
    expect(a.conn.last().deal).toBe(2);
    clock.now += SOL_DEAL_GAP_MS;
    send(room, a.session, { t: 'sol-new' });
    expect(a.conn.last().deal).toBe(3);
  });

  it('watching someone shows their deal as it changes, until you go back to your own', () => {
    const { a, b, room } = table();
    const aAlias = a.conn.last().owner;
    send(room, b.session, { t: 'sol-watch', who: aAlias });
    expect(b.conn.last()).toMatchObject({ owner: aAlias, mine: false });
    send(room, a.session, { t: 'sol-draw' });
    expect(b.conn.last().waste).toEqual(a.conn.last().waste);
    send(room, b.session, { t: 'sol-watch', who: null });
    expect(b.conn.last().mine).toBe(true);
    // Watching yourself, or nobody here, is just your own game.
    send(room, b.session, { t: 'sol-watch', who: 'nobody' });
    expect(b.conn.last().mine).toBe(true);
  });

  it('someone you’re watching leaves: you’re back at your own game', () => {
    const { a, b, room } = table();
    send(room, b.session, { t: 'sol-watch', who: a.conn.last().owner });
    room.handle(a.session, { t: 'leave' } as never);
    expect(b.conn.last().mine).toBe(true);
  });

  it('a win goes in Messages', () => {
    const { a, room, game } = table();
    const board = boardOf(game, a.session);
    board.stock = [];
    board.waste = [];
    board.foundations = [suitUpTo('S', 13), suitUpTo('H', 13), suitUpTo('D', 13), suitUpTo('C', 12)];
    board.tableau = [{ down: [], up: ['KC0'] }, ...Array.from({ length: 6 }, () => ({ down: [], up: [] }))];
    send(room, a.session, { t: 'sol-move', from: 't0', at: 0, to: 'f3' });
    expect(a.conn.last().won).toBe(true);
    expect(room.chatHistory.some((c) => c.text === 'aaaa won Solitaire!')).toBe(true);
    // Nothing more moves in a won game, but Deal again does.
    send(room, a.session, { t: 'sol-draw' });
    expect(a.conn.last().won).toBe(true);
    send(room, a.session, { t: 'sol-new' });
    expect(a.conn.last().won).toBe(false);
  });

  it('with every card face up and the pile used up, it finishes by itself, a card a step', () => {
    const { a, room, game } = table();
    const board = boardOf(game, a.session);
    board.stock = [];
    board.waste = [];
    board.foundations = [suitUpTo('S', 10), suitUpTo('H', 13), suitUpTo('D', 13), suitUpTo('C', 12)];
    board.tableau = [{ down: [], up: ['KC0', 'QS0'] }, { down: [], up: ['KS0'] }, ...Array.from({ length: 4 }, () => ({ down: [], up: [] })), { down: [], up: ['JS0'] }];
    send(room, a.session, { t: 'sol-move', from: 't6', at: 0, to: 'f0' });
    expect(a.conn.last().finishing).toBe(true);
    for (let i = 0; i < 5 && !a.conn.last().won; i++) game.step();
    expect(a.conn.last().won).toBe(true);
    expect(room.chatHistory.some((c) => c.text === 'aaaa won Solitaire!')).toBe(true);
  });

  it('Spider: the table picks how many suits, and the pile won’t deal onto an empty column', () => {
    const { mgr } = setup();
    const lookup = mgr.resolve({ kind: 'create-private' }, 'session-aaaa');
    if (!lookup.ok) throw new Error();
    const conn = new FakeConn();
    const room = lookup.room;
    const r = room.join(conn, 'session-aaaa', 'aaaa', 'desktop');
    if (!r.ok) throw new Error();
    room.sendWelcome('session-aaaa', r);
    room.handle('session-aaaa', { t: 'pick', game: 'spider' });
    room.handle('session-aaaa', { t: 'sp-rules', suits: 2 });
    expect(room.chatHistory.some((c) => c.text === 'aaaa chose Spider with 2 suits.')).toBe(true);
    room.handle('session-aaaa', { t: 'ready', ready: true });
    const game = room.game as SolitaireGame;
    expect(conn.last()).toMatchObject({ variant: 'spider', suits: 2, stock: 50 });
    boardOf(game, 'session-aaaa').tableau[3] = { down: [], up: [] };
    send(room, 'session-aaaa', { t: 'sol-draw' });
    expect(conn.notes()).toEqual(['gap']);
  });

  /** On your own at a table, pressing Start on a game's page with these choices. */
  function startAlone(game: 'klondike' | 'spider' | 'freecell' | 'pyramid', choices: object) {
    const { mgr } = setup();
    const lookup = mgr.resolve({ kind: 'create-private' }, 'session-aaaa');
    if (!lookup.ok) throw new Error();
    const conn = new FakeConn();
    const room = lookup.room;
    const r = room.join(conn, 'session-aaaa', 'aaaa', 'desktop');
    if (!r.ok) throw new Error();
    room.sendWelcome('session-aaaa', r);
    room.handle('session-aaaa', { t: 'start', game, choices } as never);
    return { room, conn, game: room.game as SolitaireGame };
  }

  it('Solitaire with its page’s rules: Draw 1, once through the pile, Undo off', () => {
    const { room, conn, game } = startAlone('klondike', { sol: { draw: 1, trips: 1, undo: false } });
    expect(game.rules).toEqual({ draw: 1, trips: 1, undo: false });
    expect(conn.last()).toMatchObject({ variant: 'klondike', draw: 1, trips: 1, undo: false, canUndo: false });
    send(room, 'session-aaaa', { t: 'sol-draw' });
    expect(conn.last().waste).toHaveLength(1);
    // Undo is off: nothing comes back.
    const before = conn.views().length;
    send(room, 'session-aaaa', { t: 'sol-undo' });
    expect(conn.views().length).toBe(before);
    // Once through: the pile used up, the empty spot does nothing.
    for (let i = 0; i < 30; i++) send(room, 'session-aaaa', { t: 'sol-draw' });
    expect(conn.last()).toMatchObject({ stock: 0, turned: 0 });
    expect(conn.last().waste.length).toBeGreaterThan(0);
  });

  it('Pyramid once through; a game keeps only the rules it has', () => {
    const { conn, game } = startAlone('pyramid', { sol: { draw: 3, trips: 1, undo: true } });
    expect(game.rules).toEqual({ draw: 1, trips: 1, undo: true });
    expect(conn.last()).toMatchObject({ variant: 'pyramid', trips: 1, undo: true });
    expect(new SolitaireGame({} as never, 'freecell', 4, { draw: 3, trips: 1, undo: false }).rules).toEqual({ draw: 1, trips: 0, undo: false });
    expect(new SolitaireGame({} as never, 'klondike').rules).toEqual({ draw: 3, trips: 0, undo: true });
  });

  it('while Spider is picked, anyone can turn Undo off, and Messages says so', () => {
    const { mgr } = setup();
    const lookup = mgr.resolve({ kind: 'create-private' }, 'session-aaaa');
    if (!lookup.ok) throw new Error();
    const conn = new FakeConn();
    const room = lookup.room;
    const r = room.join(conn, 'session-aaaa', 'aaaa', 'desktop');
    if (!r.ok) throw new Error();
    room.sendWelcome('session-aaaa', r);
    room.handle('session-aaaa', { t: 'pick', game: 'spider' });
    room.handle('session-aaaa', { t: 'sol-rules', rules: { draw: 3, trips: 1, undo: false } });
    expect(room.chatHistory.map((c) => c.text)).toContain('aaaa turned Undo off.');
    expect(room.tableSetup().sol).toEqual({ draw: 1, trips: 0, undo: false });
    room.handle('session-aaaa', { t: 'ready', ready: true });
    expect(conn.last()).toMatchObject({ variant: 'spider', undo: false });
  });

  it('Undo takes back your own last move or turn of the pile, one at a time, back to the deal', () => {
    const { a, b, room, game } = table();
    expect(a.conn.last()).toMatchObject({ undo: true, canUndo: false });
    const dealt = JSON.stringify(boardOf(game, a.session));
    send(room, a.session, { t: 'sol-draw' });
    send(room, a.session, { t: 'sol-draw' });
    expect(a.conn.last()).toMatchObject({ stock: 18, canUndo: true });
    send(room, a.session, { t: 'sol-undo' });
    expect(a.conn.last()).toMatchObject({ stock: 21, canUndo: true });
    send(room, a.session, { t: 'sol-undo' });
    expect(a.conn.last()).toMatchObject({ stock: 24, canUndo: false });
    expect(JSON.stringify(boardOf(game, a.session))).toBe(dealt);
    // Nothing left to take back: nothing happens. And someone else's game is left alone.
    const seen = a.conn.views().length;
    send(room, a.session, { t: 'sol-undo' });
    expect(a.conn.views().length).toBe(seen);
    send(room, b.session, { t: 'sol-draw' });
    send(room, a.session, { t: 'sol-undo' });
    expect(b.conn.last().stock).toBe(21);
  });

  it('Undo keeps only its last SOL_UNDO_STEPS moves, and none past a win', () => {
    const { a, room, game } = table();
    for (let i = 0; i < SOL_UNDO_STEPS + 10; i++) send(room, a.session, { t: 'sol-draw' });
    const deal = (game as unknown as { deals: Map<string, { history: unknown[]; won: boolean }> }).deals.get(a.session)!;
    expect(deal.history).toHaveLength(SOL_UNDO_STEPS);
    deal.won = true;
    const seen = a.conn.views().length;
    send(room, a.session, { t: 'sol-undo' });
    expect(a.conn.views().length).toBe(seen);
  });

  it('Spider from its page is one suit', () => {
    const { a } = table('spider');
    expect(a.conn.last()).toMatchObject({ variant: 'spider', suits: 1 });
  });

  it('someone who leaves gets their own game back if they come back within ten minutes', () => {
    const { clock, join, a, room, game } = table();
    send(room, a.session, { t: 'sol-draw' });
    const mine = JSON.stringify(boardOf(game, a.session));
    room.handle(a.session, { t: 'leave' } as never);
    clock.now += SOL_KEEP_LEFT_MS - 1000;
    const back = join(a.session, room.code);
    expect(JSON.stringify(boardOf(game, back.session))).toBe(mine);
    expect(back.conn.last().waste).toHaveLength(3);
  });

  it('later than that, or a different person, gets a new deal', () => {
    const { clock, join, a, room, game } = table();
    send(room, a.session, { t: 'sol-draw' });
    room.handle(a.session, { t: 'leave' } as never);
    expect(join('session-cccc', room.code).conn.last().waste).toHaveLength(0);
    clock.now += SOL_KEEP_LEFT_MS;
    const back = join(a.session, room.code);
    expect(back.conn.last().waste).toHaveLength(0);
    expect(boardOf(game, back.session)).toBeDefined();
  });

  it('back from the same phone in a new tab: the same game', () => {
    const { join, room, game } = table();
    const a = join('session-dddd', room.code, 'phone-1');
    send(room, a.session, { t: 'sol-draw' });
    const mine = JSON.stringify(boardOf(game, a.session));
    room.handle(a.session, { t: 'leave' } as never);
    const back = join('session-eeee', room.code, 'phone-1');
    expect(JSON.stringify(boardOf(game, back.session))).toBe(mine);
  });

  it('an empty table stays open as long as it keeps someone’s game, then closes', () => {
    const { clock, a, b, room } = table();
    room.handle(a.session, { t: 'leave' } as never);
    room.handle(b.session, { t: 'leave' } as never);
    clock.now += 61_000;
    expect(room.housekeeping()).toBe(false);
    clock.now += SOL_KEEP_LEFT_MS;
    expect(room.housekeeping()).toBe('empty');
  });

  it('FreeCell deals every card face up, with four empty free cells', () => {
    const { a } = table('freecell');
    const v = a.conn.last();
    expect(v.cells).toEqual([null, null, null, null]);
    expect(v.tableau.every((c) => c.down === 0)).toBe(true);
    expect(v.tableau.flatMap((c) => c.up)).toHaveLength(52);
  });

  it('Pyramid deals 28 face up in the pyramid and 24 in the pile; a pair that makes 13 comes off', () => {
    const { a, game, room } = table('pyramid');
    const v = a.conn.last();
    expect(v.variant).toBe('pyramid');
    expect(v.pyramid.filter(Boolean)).toHaveLength(28);
    expect(v.stock).toBe(24);
    expect(v.foundations).toEqual([[]]);
    // The pile's cards aren't sent.
    const pile = boardOf(game, a.session).stock;
    expect(pile.some((c) => JSON.stringify(a.conn.sent).includes(`"${c}"`))).toBe(false);
    // Make two cards on the foot row a 6 and a 7: tapping one then the other takes both off.
    const b = boardOf(game, a.session);
    b.pyramid[21] = '6H0';
    b.pyramid[22] = '7S0';
    send(room, a.session, { t: 'sol-move', from: 'p21', at: 0, to: 'p22' });
    const after = a.conn.last();
    expect(after.pyramid[21]).toBeNull();
    expect(after.pyramid[22]).toBeNull();
    expect(after.foundations[0]).toEqual(['6H0', '7S0']);
    // Two that don't make 13, or one covered: nothing happens.
    b.pyramid[23] = '5H0';
    b.pyramid[24] = '5S0';
    send(room, a.session, { t: 'sol-move', from: 'p23', at: 0, to: 'p24' });
    expect(a.conn.last().pyramid[23]).toBe('5H0');
  });

  it('Pyramid: the pile goes round three times, then the empty spot does nothing', () => {
    const { a, room } = table('pyramid');
    let turns = 0;
    for (let i = 0; i < 24 * 3 + 5; i++) {
      const before = a.conn.views().length;
      send(room, a.session, { t: 'sol-draw' });
      if (a.conn.views().length === before) break;
      if (a.conn.last().stock === 24) turns++;
    }
    expect(turns).toBe(2);
    expect(a.conn.last().turned).toBe(2);
    expect(a.conn.last().stock).toBe(0);
    expect(a.conn.last().waste).toHaveLength(24);
  });
});
