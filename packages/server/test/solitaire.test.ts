import { describe, expect, it } from 'vitest';
import { parseGameInput, Rng, SOL_KEEP_LEFT_MS, solNewGame, solPlayDraw, solShownOf, type ServerMessage, type SolGame, type SolitaireView, type SolRules, type SolVariant } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import { RoomManager } from '../src/manager';
import type { Conn, Room } from '../src/room';
import { SOL_TALLY, SolitaireGame } from '../src/games/solitaire';

/**
 * The table's side of the solitaire games. Each person's page deals, plays and saves their game
 * (user, 2026-12-28; packages/client/test/solPlayer.test.ts): the server passes on how it looks to
 * whoever's watching, and counts deals and wins.
 */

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
    return this.views().at(-1);
  }
}

function setup() {
  const clock = { now: 1_000_000 };
  const rng = new Rng(5);
  const log = new MemoryLog();
  const mgr = new RoomManager({
    now: () => clock.now,
    log,
    moderator: new ChatModerator(),
    emptyRoomMs: 60_000,
    maxPrivateRooms: 10,
    chatHistorySize: 10,
    randomInt: (n) => rng.int(0, n - 1),
  });
  return { clock, mgr, log };
}

/** Someone opens a table from a game's page (as /solitaire does), and a friend joins it. */
function table(game: SolVariant = 'klondike') {
  const { mgr, clock, log } = setup();
  const join = (session: string, code?: string, device?: string) => {
    const lookup = mgr.resolve(code ? { kind: 'private', code } : { kind: 'create-private', game }, session);
    if (!lookup.ok) throw new Error(lookup.code);
    const conn = new FakeConn();
    const r = lookup.room.join(conn, session, session.replace('session-', ''), 'desktop', device);
    if (!r.ok) throw new Error(r.code);
    lookup.room.sendWelcome(session, r);
    return { room: lookup.room, conn, session, alias: lookup.room.players.get(session)!.alias };
  };
  const a = join('session-aaaa');
  const b = join('session-bbbb', a.room.code);
  return { mgr, clock, log, join, a, b, room: a.room, game: a.room.game as SolitaireGame };
}

const send = (room: Room, session: string, m: object) => room.handle(session, { t: 'g', m } as never);
const RULES: SolRules = { draw: 3, trips: 0, undo: true, hint: true };
let ids = 0;
const deal = (variant: SolVariant = 'klondike', suits: 1 | 2 | 4 = 4): SolGame => solNewGame(variant, suits, RULES, { seed: 11, swap: 0, id: ++ids, back: 3, n: 1 });
const show = (room: Room, session: string, g: SolGame) => send(room, session, { t: 'sol-show', view: solShownOf(g) });

describe('solitaire at a table', () => {
  it('starts straight away from the game’s page, with nothing dealt here: each page deals its own', () => {
    const { a, b, game, room } = table();
    expect(game).toBeInstanceOf(SolitaireGame);
    expect(room.game?.id).toBe('klondike');
    expect(a.conn.views()).toEqual([]);
    expect(b.conn.views()).toEqual([]);
  });

  it('watching someone shows their game as their page has it, at the table’s pace, until you go back', () => {
    const { a, b, room, game } = table();
    const mine = deal();
    show(room, a.session, mine);
    send(room, b.session, { t: 'sol-watch', who: a.alias });
    expect(b.conn.last()).toEqual({ ...solShownOf(mine), owner: a.alias, mine: false });
    // However many moves come between two looks, one picture goes on, of how it stands.
    const seen = b.conn.views().length;
    for (let i = 0; i < 5; i++) {
      solPlayDraw(mine);
      show(room, a.session, mine);
    }
    expect(b.conn.views().length).toBe(seen);
    game.step();
    expect(b.conn.views().length).toBe(seen + 1);
    expect(b.conn.last()!.waste).toEqual(solShownOf(mine).waste);
    // Nothing new, nothing sent; and nobody sees their own come back.
    game.step();
    expect(b.conn.views().length).toBe(seen + 1);
    expect(a.conn.views()).toEqual([]);
    send(room, b.session, { t: 'sol-watch', who: null });
    show(room, a.session, mine);
    game.step();
    expect(b.conn.views().length).toBe(seen + 1);
  });

  it('watching someone whose page hasn’t shown its game yet shows it once it has', () => {
    const { a, b, room, game } = table();
    send(room, b.session, { t: 'sol-watch', who: a.alias });
    expect(b.conn.views()).toEqual([]);
    show(room, a.session, deal());
    game.step();
    expect(b.conn.last()).toMatchObject({ owner: a.alias, mine: false });
    // Watching yourself, or nobody here, is just your own game.
    const seen = b.conn.views().length;
    send(room, b.session, { t: 'sol-watch', who: 'nobody' });
    show(room, a.session, deal());
    game.step();
    expect(b.conn.views().length).toBe(seen);
  });

  it('someone you’re watching leaves: nothing more of theirs comes', () => {
    const { a, b, room, game } = table();
    show(room, a.session, deal());
    send(room, b.session, { t: 'sol-watch', who: a.alias });
    const seen = b.conn.views().length;
    room.handle(a.session, { t: 'leave' } as never);
    game.step();
    expect(b.conn.views().length).toBe(seen);
    expect(game.viewOf(a.session)).toBeNull();
  });

  it('never passes on a face-down card: they’re only counted', () => {
    const { a, b, room, game } = table();
    const mine = deal();
    show(room, a.session, mine);
    send(room, b.session, { t: 'sol-watch', who: a.alias });
    game.step();
    const raw = JSON.stringify(b.conn.sent);
    for (const c of [...mine.board.stock, ...mine.board.tableau.flatMap((c) => c.down)]) expect(raw.includes(`"${c}"`)).toBe(false);
  });

  it('a win goes in Messages, and deals and wins in the log', () => {
    const { a, room, log } = table();
    send(room, a.session, { t: 'sol-dealt', game: 'klondike', suits: 4, n: 3 });
    send(room, a.session, { t: 'sol-won', game: 'klondike', suits: 4, n: 3 });
    expect(room.chatHistory.some((c) => c.text === 'aaaa won Solitaire!')).toBe(true);
    const lines = log.events.filter((e) => String(e.type).startsWith('solitaire_'));
    expect(lines.map((e) => e.type)).toEqual(['solitaire_deal', 'solitaire_won']);
    expect(lines[0]).toMatchObject({ game: 'klondike', suits: 4, deal: 3 });
  });

  it('a Spider win says how many suits', () => {
    const { a, room } = table('spider');
    send(room, a.session, { t: 'sol-won', game: 'spider', suits: 1, n: 1 });
    send(room, a.session, { t: 'sol-won', game: 'spider', suits: 2, n: 2 });
    expect(room.chatHistory.map((c) => c.text)).toEqual(expect.arrayContaining(['aaaa won Spider (1 suit)!', 'aaaa won Spider (2 suits)!']));
  });

  it('a flood of claimed wins and deals fills neither Messages nor the log', () => {
    const { a, b, room, log, clock } = table();
    const wins = () => room.chatHistory.filter((c) => /won Solitaire/.test(c.text)).length;
    const logged = (type: string) => log.events.filter((e) => e.type === type).length;
    for (let i = 1; i <= 500; i++) {
      send(room, a.session, { t: 'sol-won', game: 'klondike', suits: 4, n: i });
      send(room, a.session, { t: 'sol-dealt', game: 'klondike', suits: 4, n: i });
    }
    expect(logged('solitaire_won')).toBe(SOL_TALLY.won.each[0]);
    expect(logged('solitaire_deal')).toBe(SOL_TALLY.dealt.each[0]);
    expect(wins()).toBeLessThanOrEqual(SOL_TALLY.won.each[0]);
    // Someone else's still count, and theirs do again in a while.
    send(room, b.session, { t: 'sol-won', game: 'klondike', suits: 4, n: 1 });
    expect(logged('solitaire_won')).toBe(SOL_TALLY.won.each[0] + 1);
    clock.now += SOL_TALLY.won.each[1] * 1000;
    send(room, a.session, { t: 'sol-won', game: 'klondike', suits: 4, n: 501 });
    expect(logged('solitaire_won')).toBe(SOL_TALLY.won.each[0] + 2);
  });

  it('the table’s own limit holds however many come and go to claim wins', () => {
    const { room, join, log } = table();
    for (let i = 0; i < 40; i++) {
      const p = join(`session-c${String(i).padStart(3, '0')}`, room.code);
      for (let n = 1; n <= 5; n++) send(room, p.session, { t: 'sol-won', game: 'klondike', suits: 4, n });
      room.handle(p.session, { t: 'leave' } as never);
    }
    expect(log.events.filter((e) => e.type === 'solitaire_won')).toHaveLength(SOL_TALLY.won.table[0]);
  });

  it('back from the same phone in a new tab: the table has them playing, and what they were showing', () => {
    const { join, room, game } = table();
    const a = join('session-dddd', room.code, 'phone-1');
    show(room, a.session, deal());
    const shown = game.viewOf(a.session)!;
    room.disconnect(a.session, room.players.get(a.session)!.conn, 'disconnect');
    const back = join('session-eeee', room.code, 'phone-1');
    expect(room.players.size).toBe(3);
    expect(game.viewOf(back.session)).toEqual({ ...shown, owner: back.alias });
  });

  it('an empty table waits ten minutes, then closes', () => {
    const { clock, a, b, room } = table();
    room.handle(a.session, { t: 'leave' } as never);
    room.handle(b.session, { t: 'leave' } as never);
    clock.now += 61_000;
    expect(room.housekeeping()).toBe(false);
    clock.now += SOL_KEEP_LEFT_MS;
    expect(room.housekeeping()).toBe('empty');
  });
});

describe('people at one table playing different solitaire games (user, 2026-12-28)', () => {
  const playing = (room: Room) => room.members().map((m) => m.playing);
  const members = (c: FakeConn) => c.sent.filter((m) => m.t === 'members');
  const votes = (c: FakeConn) => c.sent.filter((m) => m.t === 'vote');

  it('going to another moves only you: everyone hears which, and nothing else changes', () => {
    const { a, b, room, game } = table();
    expect(playing(room)).toEqual(['klondike', 'klondike']);
    const heard = { a: a.conn.sent.length, chat: room.chatHistory.length };
    room.handle(b.session, { t: 'step-out' });
    send(room, b.session, { t: 'sol-game', game: 'spider' });
    room.handle(b.session, { t: 'step-in' });
    game.step();
    expect(playing(room)).toEqual(['klondike', 'spider']);
    // What the other person hears: who's playing what, once.
    expect(a.conn.sent.slice(heard.a).map((m) => m.t)).toEqual(['members']);
    expect(members(a.conn).at(-1)).toMatchObject({ members: [{ playing: 'klondike' }, { id: b.alias, playing: 'spider' }] });
    // And you're in it, as the table has it.
    expect(b.conn.sent.filter((m) => m.t === 'game').at(-1)).toEqual({ t: 'game', game: 'spider' });
    expect(room.chatHistory.length).toBe(heard.chat);
    expect(room.game).toBe(game);
  });

  it('each can be watched, as the game they’re playing', () => {
    const { a, b, room, game } = table();
    send(room, b.session, { t: 'sol-game', game: 'pyramid' });
    show(room, a.session, deal());
    show(room, b.session, deal('pyramid'));
    send(room, a.session, { t: 'sol-watch', who: b.alias });
    send(room, b.session, { t: 'sol-watch', who: a.alias });
    expect(a.conn.last()).toMatchObject({ owner: b.alias, variant: 'pyramid' });
    expect(b.conn.last()).toMatchObject({ owner: a.alias, variant: 'klondike' });
    // They go to another while you're watching: that one shows, once their page has.
    send(room, b.session, { t: 'sol-game', game: 'freecell' });
    game.step();
    expect(game.viewOf(b.session)).toBeNull();
    show(room, b.session, deal('freecell'));
    game.step();
    expect(a.conn.last()).toMatchObject({ owner: b.alias, variant: 'freecell' });
  });

  it('a page only shows the game it says it’s playing', () => {
    const { b, room, game } = table();
    show(room, b.session, deal('spider', 1));
    expect(game.viewOf(b.session)).toBeNull();
  });

  it('asking again and again to change tells the others at the table’s own pace', () => {
    const { a, b, room, game } = table();
    const before = members(a.conn).length;
    for (let i = 0; i < 100; i++) send(room, b.session, { t: 'sol-game', game: i % 2 ? 'spider' : 'pyramid' });
    expect(members(a.conn).length).toBe(before);
    game.step();
    expect(members(a.conn).length).toBe(before + 1);
    game.step();
    expect(members(a.conn).length).toBe(before + 1);
  });

  it('whoever comes next starts in the game picked for the table; whoever comes back, in their own', () => {
    const { b, join, room } = table();
    const d = join('session-dddd', room.code, 'phone-1');
    for (const s of [b.session, d.session]) send(room, s, { t: 'sol-game', game: 'freecell' });
    const c = join('session-cccc', room.code);
    expect(c.conn.sent.find((m) => m.t === 'welcome')).toMatchObject({ game: 'klondike' });
    // A phone back in a new tab, and what the home page's Rejoin and the join page are told before.
    room.disconnect(d.session, room.players.get(d.session)!.conn, 'disconnect');
    expect(room.tableInfo(null)).toMatchObject({ game: 'klondike' });
    expect(room.tableInfo(null, 'phone-1')).toMatchObject({ back: 'dddd', game: 'freecell' });
    const again = join('session-eeee', room.code, 'phone-1');
    expect(again.conn.sent.find((m) => m.t === 'welcome')).toMatchObject({ game: 'freecell' });
    expect(room.members().find((m) => m.id === again.alias)?.playing).toBe('freecell');
  });

  it('proposing another solitaire game asks nobody; any other game is a vote, and everyone goes', () => {
    const { a, b, room } = table();
    room.handle(b.session, { t: 'step-out' });
    send(room, b.session, { t: 'sol-game', game: 'spider' });
    room.handle(b.session, { t: 'propose', game: 'pyramid' });
    room.handle(b.session, { t: 'propose', game: 'spider' });
    expect(votes(a.conn)).toHaveLength(0);
    room.handle(b.session, { t: 'propose', game: 'hearts' });
    expect(votes(a.conn)).toHaveLength(1);
    room.handle(a.session, { t: 'answer', okay: true } as never);
    expect(room.game).toBeNull();
    expect(room.tableSetup().pick).toBe('hearts');
    expect(playing(room)).toEqual([undefined, undefined]);
  });

  it('deals and wins count for whichever game they were, and the time played for each', () => {
    const { a, b, room, log, clock } = table();
    clock.now += 60_000;
    send(room, b.session, { t: 'sol-game', game: 'spider' });
    clock.now += 120_000;
    send(room, b.session, { t: 'sol-won', game: 'spider', suits: 1, n: 1 });
    // (One from before they changed, told late.)
    send(room, b.session, { t: 'sol-won', game: 'klondike', suits: 4, n: 2 });
    expect(room.chatHistory.map((c) => c.text)).toEqual(expect.arrayContaining(['bbbb won Spider (1 suit)!', 'bbbb won Solitaire!']));
    room.handle(b.session, { t: 'chat', text: 'Got it!' });
    expect(room.census().map((c) => c.game)).toEqual(['klondike', 'spider']);
    room.handle(a.session, { t: 'lobby' });
    const lines = log.events.filter((e) => e.type === 'game_session');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ game: 'klondike', activeMs: 180_000, groupMs: 60_000, personMs: 240_000, peak: 2, players: 2, chats: 0 });
    expect(lines[1]).toMatchObject({ game: 'spider', activeMs: 120_000, groupMs: 0, personMs: 120_000, peak: 1, players: 1, chats: 1 });
  });

  it('only one of the four can be asked for', () => {
    expect(parseGameInput({ t: 'sol-game', game: 'spider' })).toEqual({ t: 'sol-game', game: 'spider' });
    for (const game of ['hearts', 'constructor', '', null, 4, undefined]) expect(parseGameInput({ t: 'sol-game', game })).toBeNull();
  });
});

describe('what a page says about its game, before anyone else sees it', () => {
  const good = () => JSON.parse(JSON.stringify({ t: 'sol-show', view: solShownOf(deal()) })) as { t: string; view: Record<string, any> };

  it('a real one is let through as it is', () => {
    for (const v of ['klondike', 'spider', 'freecell', 'pyramid'] as const) {
      const view = solShownOf(deal(v, v === 'spider' ? 2 : 4));
      expect(parseGameInput({ t: 'sol-show', view })).toEqual({ t: 'sol-show', view });
    }
  });

  it('and nothing with extra parts, wrong piles, cards that aren’t cards, or more cards than there are', () => {
    const spoil: ((v: Record<string, any>) => void)[] = [
      (v) => (v.variant = 'hearts'),
      (v) => (v.suits = 3),
      (v) => (v.back = 999),
      (v) => (v.back = '<img>'),
      (v) => (v.stock = -1),
      (v) => (v.stock = 1e9),
      (v) => (v.stock = 25),
      (v) => (v.deal = 'x'),
      (v) => (v.won = 'yes'),
      (v) => (v.waste = ['<b>hi</b>']),
      (v) => (v.waste = { length: 3 }),
      (v) => (v.wasteShown = 3),
      (v) => (v.waste = Array.from({ length: 500 }, () => 'AS0')),
      (v) => (v.tableau[6].up = [v.tableau[6].up[0], v.tableau[6].up[0]]),
      (v) => (v.tableau = v.tableau.slice(1)),
      (v) => (v.tableau = null),
      (v) => (v.tableau[0] = null),
      (v) => (v.tableau[0].down = 1.5),
      (v) => (v.foundations = [[], [], []]),
      (v) => (v.cells = [null, null, null, null]),
      (v) => (v.pyramid = [null]),
      (v) => delete v.draw,
      (v) => (v.trips = 2),
    ];
    for (const [i, f] of spoil.entries()) {
      const m = good();
      f(m.view);
      expect(parseGameInput(m), `spoiled ${i}`).toBeNull();
    }
    for (const view of [null, undefined, 7, 'x', [], {}]) expect(parseGameInput({ t: 'sol-show', view })).toBeNull();
    // Anything it doesn't know is left behind.
    const more = good();
    more.view.owner = 'someone';
    more.view.html = '<script>';
    more.view.tableau[0].note = 'x'.repeat(5000);
    const out = JSON.stringify(parseGameInput(more));
    expect(out).not.toMatch(/owner|html|script|note/);
  });

  it('deals and wins: a solitaire, its suits and a sensible count', () => {
    expect(parseGameInput({ t: 'sol-won', game: 'spider', suits: 2, n: 4 })).toEqual({ t: 'sol-won', game: 'spider', suits: 2, n: 4 });
    for (const bad of [{ game: 'hearts', suits: 4, n: 1 }, { game: 'spider', suits: 3, n: 1 }, { game: 'spider', suits: 2, n: 0 }, { game: 'spider', suits: 2, n: 1.5 }, { game: 'spider', suits: 2, n: 1e9 }, { suits: 2, n: 1 }]) {
      for (const t of ['sol-won', 'sol-dealt']) expect(parseGameInput({ t, ...bad })).toBeNull();
    }
    // The moves the server used to play: not a thing any more.
    for (const t of ['sol-move', 'sol-draw', 'sol-undo', 'sol-new']) expect(parseGameInput({ t, from: 't0', at: 0, to: 't1' })).toBeNull();
  });
});
