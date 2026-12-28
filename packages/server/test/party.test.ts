import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AWAY_SHOWN_MS, botPass, botPlay, DOMINOES_RULES, dominoesBotMove, gameInfo, GAMES, parseClientMessage, READY_COUNTDOWN_MS, Rng, rulesFor, spadesBotBid, spadesBotPlay, type DominoesView, type HeartsView, type ServerMessage, type SpadesView, type GameId } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import { HAND_END_MS, HeartsGame, TRICK_PAUSE_MS } from '../src/games/hearts';
import { SpadesGame } from '../src/games/spades';
import { DominoesGame } from '../src/games/dominoes';
import type { JigsawGame } from '../src/games/jigsaw';
import { BOT_TAKEOVER_MS } from '../src/games/types';
import { RoomManager, type ManagerOptions } from '../src/manager';
import { devicePseudonym, IDLE_ROOM_MS, IDLE_WARNING_MS, TABLE_ACTS, turnCredentials, type Conn, type Room } from '../src/room';
import { stunFromTurn } from '../src/server';

/** Pick a game at the table and have everyone here say they're ready, so it starts. */
function play(room: Room, game: GameId) {
  const here = [...room.players.entries()].filter(([, p]) => p.conn);
  if (here.length) room.handle(here[0][0], { t: 'pick', game });
  for (const [s] of here) room.handle(s, { t: 'ready', ready: true });
}


class FakeConn implements Conn {
  sent: ServerMessage[] = [];
  closed = false;
  onStaging?: boolean;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
  }
  of<T extends ServerMessage['t']>(t: T) {
    return this.sent.filter((m): m is Extract<ServerMessage, { t: T }> => m.t === t);
  }
  views(): HeartsView[] {
    return this.sent.flatMap((m) => (m.t === 'g' && m.m.t === 'hearts' ? [m.m.view] : []));
  }
  lastView() {
    return this.views().at(-1)!;
  }
}

function setup(over: Partial<ManagerOptions> = {}) {
  const clock = { now: 1_000_000 };
  const log = new MemoryLog();
  const rng = new Rng(7);
  const mgr = new RoomManager({
    now: () => clock.now,
    log,
    moderator: new ChatModerator(),
    emptyRoomMs: 60_000,
    maxPrivateRooms: 10,
    chatHistorySize: 10,
    randomInt: (n) => rng.int(0, n - 1),
    ...over,
  });
  return { clock, log, mgr };
}

function joinPrivate(mgr: RoomManager, session: string, code?: string) {
  const lookup = mgr.resolve(code ? { kind: 'private', code } : { kind: 'create-private' }, session);
  if (!lookup.ok) throw new Error(lookup.code);
  const conn = new FakeConn();
  const r = lookup.room.join(conn, session, session.replace('session-', ''), 'desktop');
  if (!r.ok) throw new Error(r.code);
  lookup.room.sendWelcome(session, r);
  return { room: lookup.room, conn, session };
}

/** Whether the join page would say the table is full. */
function full(room: Room) {
  const info = room.tableInfo(null);
  return info.ok && info.full;
}

/** Advance the clock and run the room until `until` holds (or a time limit). */
function run(mgr: RoomManager, clock: { now: number }, ms: number, until?: () => boolean) {
  for (let t = 0; t < ms; t += 50) {
    clock.now += 50;
    for (let i = 0; i < 3; i++) mgr.stepAll();
    if (until?.()) return;
  }
}

describe('private rooms are parties', () => {
  it('open on the lobby with no game running', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const welcome = a.conn.of('welcome')[0];
    expect(welcome.game).toBeNull();
    expect(welcome.members.map((m) => m.name)).toEqual(['aaaa']);
    expect(a.room.game).toBeNull();
    mgr.stepAll();
    expect(a.conn.sent.some((m) => m.t === 'g')).toBe(false);
  });

  it('tell everyone who is in the room as people come and go', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    expect(a.conn.of('members').at(-1)!.members.map((m) => m.name)).toEqual(['aaaa', 'bbbb']);
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    const after = a.conn.of('members').at(-1)!.members;
    expect(after.find((m) => m.name === 'bbbb')!.connected).toBe(false);
    // Each person gets a different colour.
    expect(new Set(after.map((m) => m.color)).size).toBe(2);
  });

  it('anyone can start a game, and anyone can take the room back to the lobby', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    // Play Tanks starts it for everyone at once: Tanks has no Game Setup.
    b.room.handle('session-bbbb', { t: 'pick', game: 'tanks' });
    expect(a.room.game?.id).toBe('tanks');
    expect(a.conn.of('game').at(-1)!.game).toBe('tanks');
    // Both get the tank game's start-up message after the switch.
    for (const c of [a.conn, b.conn]) expect(c.sent.some((m) => m.t === 'g' && m.m.t === 'init')).toBe(true);
    expect(a.room.tanks!.world.tanks.size).toBe(4);
    // A second pick while playing doesn't switch.
    play(a.room, 'hearts');
    expect(a.room.game?.id).toBe('tanks');
    a.room.handle('session-aaaa', { t: 'lobby' });
    expect(a.room.game).toBeNull();
    expect(b.conn.of('game').at(-1)!.game).toBeNull();
    play(a.room, 'hearts');
    expect(a.room.game?.id).toBe('hearts');
    const chat = a.room.chatHistory.map((m) => m.text);
    expect(chat).toContain('bbbb started Tanks.');
    expect(chat).not.toContain('bbbb picked Tanks.');
    expect(chat).toContain('aaaa ended Tanks. Pick a game to play next.');
    expect(chat).toContain('Everyone’s ready: Hearts is starting.');
  });

  it('a game starts only once everyone at the table is ready', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    a.room.handle('session-aaaa', { t: 'pick', game: 'dominoes' });
    expect(a.room.game).toBeNull();
    expect(b.conn.of('table').at(-1)!.table.pick).toBe('dominoes');
    a.room.handle('session-aaaa', { t: 'ready', ready: true });
    expect(a.room.game).toBeNull();
    expect(b.conn.of('table').at(-1)!.table.ready).toEqual([a.room.players.get('session-aaaa')!.alias]);
    // Changing your mind takes it back.
    b.room.handle('session-bbbb', { t: 'ready', ready: true });
    expect(a.room.game?.id).toBe('dominoes');
  });

  it('Play <another game> with everyone before the start moves the table there: ready starts over, seats stay (user, 2026-12-14)', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    const alias = (s: string) => a.room.players.get(s)!.alias;
    a.room.handle('session-aaaa', { t: 'pick', game: 'hearts' });
    clock.now += 5000;
    b.room.handle('session-bbbb', { t: 'pick', game: 'spades' });
    // No vote: Spades is picked, with bbbb ready (Play is their I'm ready) and the countdown from the top.
    expect(a.room.tableSetup()).toEqual({ pick: 'spades', seats: [alias('session-aaaa'), null, alias('session-bbbb'), null], ready: [alias('session-bbbb')], players: 4, level: 'medium', rules: rulesFor('spades'), mahjong: { points: false, full: false, learning: false }, startsInMs: READY_COUNTDOWN_MS });
    expect(a.room.chatHistory.at(-1)!.text).toBe('bbbb picked Spades.');
    expect(a.room.game).toBeNull();
    a.room.handle('session-aaaa', { t: 'ready', ready: true });
    expect(a.room.game?.id).toBe('spades');
  });

  it('Play <game> with everyone is your I’m ready: the countdown starts at once', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    a.room.handle('session-aaaa', { t: 'pick', game: 'dominoes' });
    expect(b.conn.of('table').at(-1)!.table).toMatchObject({ pick: 'dominoes', ready: [a.room.players.get('session-aaaa')!.alias], startsInMs: READY_COUNTDOWN_MS });
    // Pressing it again (or I'm ready) is the same.
    a.room.handle('session-aaaa', { t: 'pick', game: 'dominoes' });
    expect(a.room.tableSetup().ready).toHaveLength(1);
    b.room.handle('session-bbbb', { t: 'pick', game: 'dominoes' });
    expect(a.room.game?.id).toBe('dominoes');
    // On your own too: it counts down (Start, on your own, is its own message: start), and I'm
    // ready starts it.
    const solo = setup();
    const c = joinPrivate(solo.mgr, 'session-cccc');
    c.room.handle('session-cccc', { t: 'pick', game: 'hearts' });
    expect(c.room.game).toBeNull();
    expect(c.room.tableSetup().startsInMs).toBe(READY_COUNTDOWN_MS);
    c.room.handle('session-cccc', { t: 'ready', ready: true });
    expect(c.room.game?.id).toBe('hearts');
  });

  it('no one can say they are ready before a game is picked', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    joinPrivate(mgr, 'session-bbbb', a.room.code);
    a.room.handle('session-aaaa', { t: 'ready', ready: true });
    expect(a.room.tableSetup().ready).toEqual([]);
    expect(a.room.tableSetup().startsInMs).toBeUndefined();
  });

  it('a ready taken back doesn’t start the game', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    a.room.handle('session-aaaa', { t: 'pick', game: 'hearts' });
    a.room.handle('session-aaaa', { t: 'ready', ready: false });
    b.room.handle('session-bbbb', { t: 'ready', ready: true });
    expect(a.room.game).toBeNull();
    expect(a.room.tableSetup().ready).toEqual([b.room.players.get('session-bbbb')!.alias]);
  });

  describe('the countdown once a game is picked', () => {
    /** Three at a table with `game` picked (as an older page did: nobody ready yet); the clock, the manager and each person. */
    const three = (game: GameId) => {
      const env = setup();
      const a = joinPrivate(env.mgr, 'session-aaaa');
      const b = joinPrivate(env.mgr, 'session-bbbb', a.room.code);
      const c = joinPrivate(env.mgr, 'session-cccc', a.room.code);
      // (A game on trial, River Game, is picked by someone who came in on staging.)
      if (gameInfo(game).offered === 'staging') a.conn.onStaging = true;
      a.room.handle('session-aaaa', { t: 'pick', game });
      a.room.handle('session-aaaa', { t: 'ready', ready: false });
      /** A second of the server's clock, housekeeping included (where the countdown is checked). */
      const tick = (ms: number) => {
        env.clock.now += ms;
        env.mgr.housekeeping();
      };
      return { ...env, a, b, c, room: a.room, tick };
    };
    const left = (conn: FakeConn) => conn.of('table').at(-1)!.table.startsInMs;

    it('starts at the first I’m ready, and every page is told how long is left', () => {
      const t = three('hearts');
      expect(left(t.c.conn)).toBeUndefined();
      t.room.handle('session-aaaa', { t: 'ready', ready: true });
      expect(left(t.c.conn)).toBe(READY_COUNTDOWN_MS);
      t.tick(5000);
      // A second ready doesn't start it over; the page is told what's left now.
      t.room.handle('session-bbbb', { t: 'ready', ready: true });
      expect(left(t.c.conn)).toBe(READY_COUNTDOWN_MS - 5000);
      expect(t.room.game).toBeNull();
    });

    it('when it runs out the game starts, everyone in their seats at the table', () => {
      const t = three('hearts');
      t.room.handle('session-bbbb', { t: 'sit', seat: 3 });
      t.room.handle('session-aaaa', { t: 'ready', ready: true });
      t.tick(READY_COUNTDOWN_MS - 1000);
      expect(t.room.game).toBeNull();
      t.tick(1000);
      const hearts = t.room.game as HeartsGame;
      expect(hearts.id).toBe('hearts');
      expect(hearts.seatOf('session-aaaa')).toBe(0);
      expect(hearts.seatOf('session-bbbb')).toBe(3);
      expect(hearts.seatOf('session-cccc')).toBe(1);
      expect(t.c.conn.of('game').at(-1)!.game).toBe('hearts');
      expect(t.room.chatHistory.at(-1)!.text).toBe('Hearts is starting.');
      // The table is clear for next time, countdown and all.
      expect(t.room.tableSetup().startsInMs).toBeUndefined();
    });

    it('everyone ready sooner starts it at once', () => {
      const t = three('hearts');
      for (const s of ['session-aaaa', 'session-bbbb', 'session-cccc']) t.room.handle(s, { t: 'ready', ready: true });
      expect(t.room.game?.id).toBe('hearts');
      expect(t.room.chatHistory.at(-1)!.text).toBe('Everyone’s ready: Hearts is starting.');
    });

    it('a choice the whole table shares starts it again from the top, and who’s ready stays', () => {
      const t = three('dominoes');
      t.room.handle('session-aaaa', { t: 'ready', ready: true });
      t.tick(10_000);
      t.room.handle('session-bbbb', { t: 'players', n: 3 });
      expect(left(t.c.conn)).toBe(READY_COUNTDOWN_MS);
      expect(t.room.tableSetup().ready).toEqual([t.a.room.players.get('session-aaaa')!.alias]);
      t.tick(10_000);
      expect(t.room.game).toBeNull();
      t.tick(5000);
      expect(t.room.game?.id).toBe('dominoes');
    });

    it('Mahjong’s rules and River Game’s minutes start it again too', () => {
      const mj = three('mahjong');
      mj.room.handle('session-aaaa', { t: 'ready', ready: true });
      mj.tick(10_000);
      mj.room.handle('session-cccc', { t: 'mj-rules', points: true, full: false });
      expect(left(mj.c.conn)).toBe(READY_COUNTDOWN_MS);
      const rv = three('river');
      rv.room.handle('session-aaaa', { t: 'ready', ready: true });
      rv.tick(10_000);
      rv.room.handle('session-cccc', { t: 'rv-rules', minutes: rv.room.tableSetup().river!.minutes === 2 ? 3 : 2 });
      expect(left(rv.c.conn)).toBe(READY_COUNTDOWN_MS);
    });

    it('an older page’s Switch game ends it and lets the pick go; the seats stay', () => {
      const t = three('spades');
      t.room.handle('session-aaaa', { t: 'ready', ready: true });
      t.room.handle('session-bbbb', { t: 'pick', game: null });
      expect(t.c.conn.of('table').at(-1)!.table).toEqual({ pick: null, seats: t.room.tableSetup().seats, ready: [], players: 4, mahjong: { points: false, full: false, learning: false } });
      expect(t.room.tableSetup().seats.filter(Boolean)).toHaveLength(3);
      expect(t.room.chatHistory.at(-1)!.text).toBe('bbbb went back to pick another game.');
      t.tick(READY_COUNTDOWN_MS);
      expect(t.room.game).toBeNull();
    });

    it('stops when nobody is ready any more, and starts again from the top', () => {
      const t = three('hearts');
      t.room.handle('session-aaaa', { t: 'ready', ready: true });
      t.tick(10_000);
      t.room.handle('session-aaaa', { t: 'ready', ready: false });
      expect(left(t.c.conn)).toBeUndefined();
      t.tick(READY_COUNTDOWN_MS);
      expect(t.room.game).toBeNull();
      t.room.handle('session-bbbb', { t: 'ready', ready: true });
      expect(left(t.c.conn)).toBe(READY_COUNTDOWN_MS);
    });

    it('stops when the only one ready leaves the table', () => {
      const t = three('hearts');
      t.room.handle('session-aaaa', { t: 'ready', ready: true });
      t.room.handle('session-aaaa', { t: 'leave' });
      expect(t.room.tableSetup().startsInMs).toBeUndefined();
      t.tick(READY_COUNTDOWN_MS);
      expect(t.room.game).toBeNull();
    });

    it('can be shortened for the browser tests', () => {
      const env = setup({ readyCountdownMs: 3000 });
      const a = joinPrivate(env.mgr, 'session-aaaa');
      joinPrivate(env.mgr, 'session-bbbb', a.room.code);
      a.room.handle('session-aaaa', { t: 'pick', game: 'hearts' });
      expect(a.room.tableSetup().startsInMs).toBe(3000);
      env.clock.now += 3000;
      env.mgr.housekeeping();
      expect(a.room.game?.id).toBe('hearts');
    });

    it('an older page’s Switch game is understood, and does nothing with nothing picked', () => {
      expect(parseClientMessage(JSON.stringify({ t: 'pick', game: null }))).toEqual({ t: 'pick', game: null });
      expect(parseClientMessage(JSON.stringify({ t: 'pick', game: 'nope' }))).toBeNull();
      const { mgr } = setup();
      const a = joinPrivate(mgr, 'session-aaaa');
      const before = a.conn.sent.length;
      a.room.handle('session-aaaa', { t: 'pick', game: null });
      expect(a.conn.sent.length).toBe(before);
    });

    it('an older page still starts a game the old way: pick, then everyone ready', () => {
      const { mgr } = setup();
      const a = joinPrivate(mgr, 'session-aaaa');
      play(a.room, 'dominoes');
      expect(a.room.game?.id).toBe('dominoes');
    });
  });

  it('everyone gets a seat on arrival, across from each other first, whatever is picked', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const alias = (s: string) => a.room.players.get(s)!.alias;
    const seats = () => a.room.tableSetup().seats;
    expect(seats()).toEqual([alias('session-aaaa'), null, null, null]);
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    expect(seats()).toEqual([alias('session-aaaa'), null, alias('session-bbbb'), null]);
    // Everyone is told (the welcome has it for the new one).
    expect(a.conn.of('table').at(-1)!.table.seats).toEqual(seats());
    expect(b.conn.of('welcome')[0].table.seats).toEqual(seats());
    for (const x of ['cccc', 'dddd', 'eeee']) joinPrivate(mgr, `session-${x}`, a.room.code);
    expect(seats()).toEqual(['aaaa', 'cccc', 'bbbb', 'dddd'].map((x) => alias(`session-${x}`)));
    // A fifth has none until one frees up: then they take it.
    expect(seats()).not.toContain(alias('session-eeee'));
    a.room.handle('session-cccc', { t: 'leave' });
    expect(seats()[1]).toBe(alias('session-eeee'));
  });

  it('a fifth person whose phone dropped takes a seat that came free meanwhile, once back (review 2026-12-15)', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-jesse');
    for (const x of ['samantha', 'penny', 'judy']) joinPrivate(mgr, `session-${x}`, a.room.code);
    const fifth = joinPrivate(mgr, 'session-penny2', a.room.code);
    const alias = (s: string) => a.room.players.get(s)!.alias;
    const seats = () => a.room.tableSetup().seats;
    expect(seats()).not.toContain(alias('session-penny2'));
    a.room.disconnect('session-penny2', fifth.conn, 'disconnect');
    // Judy's seat frees up while they're away: seats go to people here first, and nobody here needs it.
    a.room.handle('session-judy', { t: 'leave' });
    expect(seats()[3]).toBeNull();
    // Back (a reload, the same session): the free seat is theirs, and everyone is told.
    const conn = new FakeConn();
    const r = a.room.join(conn, 'session-penny2', 'penny2', 'desktop');
    if (!r.ok) throw new Error(r.code);
    a.room.sendWelcome('session-penny2', r);
    expect(seats()[3]).toBe(alias('session-penny2'));
    expect(a.conn.of('table').at(-1)!.table.seats).toEqual(seats());
  });

  it('tells everyone when someone has been gone long enough that a game starting now leaves them out (review 2026-12-15)', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-jesse');
    const b = joinPrivate(mgr, 'session-samantha', a.room.code);
    const told = () => a.conn.of('members').at(-1)!.members.find((m) => m.name === 'samantha')!;
    a.room.disconnect('session-samantha', b.conn, 'disconnect');
    // Only just gone: still dealt in, so not `gone` (the page counts the seats in play from it).
    expect(told()).toEqual({ id: b.room.players.get('session-samantha')!.alias, name: 'samantha', color: expect.any(Number), connected: false });
    clock.now += BOT_TAKEOVER_MS - 1000;
    mgr.housekeeping();
    expect(told().gone).toBeUndefined();
    clock.now += 1000;
    mgr.housekeeping();
    expect(told().gone).toBe(true);
    // Said once.
    const count = a.conn.of('members').length;
    clock.now += 1000;
    mgr.housekeeping();
    expect(a.conn.of('members')).toHaveLength(count);
    // Back: here again.
    const r = a.room.join(new FakeConn(), 'session-samantha', 'samantha', 'desktop');
    if (!r.ok) throw new Error(r.code);
    expect(told()).toMatchObject({ connected: true });
    expect(told().gone).toBeUndefined();
  });

  it('someone gone a minute is hidden from the pages, and their seat is anyone’s here until they’re back (user, 2026-12-15)', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-jesse');
    const b = joinPrivate(mgr, 'session-samantha', a.room.code);
    const alias = (s: string) => a.room.players.get(s)!.alias;
    const sam = alias('session-samantha');
    const told = () => a.conn.of('members').at(-1)!.members.find((m) => m.id === sam)!;
    const seats = () => a.room.tableSetup().seats;
    const samSeat = seats().indexOf(sam);
    expect(samSeat).toBeGreaterThanOrEqual(0);
    a.room.disconnect('session-samantha', b.conn, 'disconnect');
    // Under a minute: shown, with her "zzz", and her seat is hers.
    clock.now += AWAY_SHOWN_MS - 1000;
    mgr.housekeeping();
    expect(told().gone).toBe(true);
    expect(told().hidden).toBeUndefined();
    a.room.handle('session-jesse', { t: 'sit', seat: samSeat });
    expect(a.conn.of('chat').at(-1)!.msg.text).toBe('samantha is sitting there.');
    expect(seats()[samSeat]).toBe(sam);
    // A minute: pages are told to leave her out, once.
    clock.now += 1000;
    mgr.housekeeping();
    expect(told().hidden).toBe(true);
    const count = a.conn.of('members').length;
    clock.now += 1000;
    mgr.housekeeping();
    expect(a.conn.of('members')).toHaveLength(count);
    // Her seat is kept for her, until someone here takes it.
    expect(seats()[samSeat]).toBe(sam);
    a.room.handle('session-jesse', { t: 'sit', seat: samSeat });
    expect(seats()[samSeat]).toBe(alias('session-jesse'));
    expect(seats()).not.toContain(sam);
    // Back: shown again, in a free seat.
    const r = a.room.join(new FakeConn(), 'session-samantha', 'samantha', 'desktop');
    if (!r.ok) throw new Error(r.code);
    expect(told().hidden).toBeUndefined();
    expect(told().connected).toBe(true);
    expect(seats()).toContain(sam);
  });

  it('back within a while, they keep their seat; a full table’s newcomer takes the seat of someone gone a minute', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-jesse');
    const others = ['samantha', 'penny', 'judy'].map((n) => joinPrivate(mgr, `session-${n}`, a.room.code));
    const alias = (s: string) => a.room.players.get(s)!.alias;
    const seats = () => a.room.tableSetup().seats;
    expect(seats().every(Boolean)).toBe(true);
    const judySeat = seats().indexOf(alias('session-judy'));
    // Judy closes the page; back before anyone needs the seat, it's still hers.
    a.room.disconnect('session-judy', others[2].conn, 'disconnect');
    clock.now += AWAY_SHOWN_MS * 3;
    mgr.housekeeping();
    let r = a.room.join(new FakeConn(), 'session-judy', 'judy', 'desktop');
    if (!r.ok) throw new Error(r.code);
    expect(seats()[judySeat]).toBe(alias('session-judy'));
    // Gone again: someone new, at a full table, takes her seat once she's been gone a minute.
    a.room.disconnect('session-judy', a.room.players.get('session-judy')!.conn!, 'disconnect');
    clock.now += AWAY_SHOWN_MS;
    mgr.housekeeping();
    const lookup = mgr.resolve({ kind: 'private', code: a.room.code }, 'session-liz');
    if (!lookup.ok) throw new Error(lookup.code);
    r = lookup.room.join(new FakeConn(), 'session-liz', 'liz', 'desktop');
    if (!r.ok) throw new Error(r.code);
    expect(seats()[judySeat]).toBe(alias('session-liz'));
  });

  it('tapping an empty seat moves you there; a taken one stays taken; picking a game keeps them all', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    const alias = (s: string) => a.room.players.get(s)!.alias;
    // (No game picked yet: seats are the table's.)
    b.room.handle('session-bbbb', { t: 'sit', seat: 0 });
    expect(b.conn.of('chat').at(-1)!.msg.text).toBe('aaaa is sitting there.');
    b.room.handle('session-bbbb', { t: 'sit', seat: 3 });
    expect(a.conn.of('table').at(-1)!.table.seats).toEqual([alias('session-aaaa'), null, null, alias('session-bbbb')]);
    a.room.handle('session-aaaa', { t: 'pick', game: 'spades' });
    expect(a.room.tableSetup().seats).toEqual([alias('session-aaaa'), null, null, alias('session-bbbb')]);
    // Another game picked before the start: the same seats.
    b.room.handle('session-bbbb', { t: 'pick', game: 'hearts' });
    expect(a.room.tableSetup().seats).toEqual([alias('session-aaaa'), null, null, alias('session-bbbb')]);
    a.room.handle('session-aaaa', { t: 'sit', seat: 1 });
    a.room.handle('session-aaaa', { t: 'ready', ready: true });
    const hearts = a.room.game as HeartsGame;
    expect(hearts.seatOf('session-aaaa')).toBe(1);
    expect(hearts.seatOf('session-bbbb')).toBe(3);
    // Moving mid-game does nothing; after it, the seats are as they were, ready for the next.
    a.room.handle('session-aaaa', { t: 'sit', seat: 2 });
    expect(hearts.seatOf('session-aaaa')).toBe(1);
    a.room.handle('session-aaaa', { t: 'lobby' });
    expect(a.room.tableSetup()).toEqual({ pick: null, seats: [null, alias('session-aaaa'), null, alias('session-bbbb')], ready: [], players: 4, mahjong: { points: false, full: false, learning: false } });
  });

  it('Jigsaw is picked like the rest: the puzzle with it, everyone brought to its page, then the countdown', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    a.room.handle('session-aaaa', { t: 'pick', game: 'jigsaw', choices: { jigsaw: { image: 'dog', pieces: 50 } } });
    expect(a.room.game).toBeNull();
    expect(b.conn.of('table').at(-1)!.table).toMatchObject({ pick: 'jigsaw', jigsaw: { image: 'dog', pieces: 50 }, startsInMs: READY_COUNTDOWN_MS });
    expect(a.room.chatHistory.at(-1)!.text).toBe('aaaa picked Jigsaw.');
    // Anyone changes the picture or the pieces; the countdown goes on.
    clock.now += 5000;
    b.room.handle('session-bbbb', { t: 'puzzle', pick: { image: 'tulips', pieces: 250 } });
    expect(a.conn.of('table').at(-1)!.table).toMatchObject({ jigsaw: { image: 'tulips', pieces: 250 }, startsInMs: READY_COUNTDOWN_MS - 5000 });
    // Not a picture on the list, or a size it doesn't come in: ignored.
    b.room.handle('session-bbbb', { t: 'puzzle', pick: { image: 'nope', pieces: 200 } });
    b.room.handle('session-bbbb', { t: 'puzzle', pick: { image: 'tulips', pieces: 7 } });
    expect(a.room.tableSetup().jigsaw).toEqual({ image: 'tulips', pieces: 250 });
    // I'm ready starts it sooner, with that puzzle.
    b.room.handle('session-bbbb', { t: 'ready', ready: true });
    const jigsaw = a.room.game as JigsawGame;
    expect(jigsaw.id).toBe('jigsaw');
    expect(jigsaw.phase).toBe('playing');
    expect(jigsaw.state).toMatchObject({ image: 'tulips' });
    expect(jigsaw.state!.cols * jigsaw.state!.rows).toBeGreaterThan(200);
    // (No seats in Jigsaw: the puzzle can't be changed once it's on.)
    b.room.handle('session-bbbb', { t: 'puzzle', pick: { image: 'dog', pieces: 20 } });
    expect(a.room.tableSetup().jigsaw).toBeUndefined();
  });

  it('Jigsaw picked without a puzzle (an older page) has one ready anyway', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    joinPrivate(mgr, 'session-bbbb', a.room.code);
    a.room.handle('session-aaaa', { t: 'pick', game: 'jigsaw' });
    const pick = a.room.tableSetup().jigsaw!;
    expect(pick.image).toBeTruthy();
    expect(pick.pieces).toBeGreaterThan(0);
  });

  it('New puzzle ends the game with nothing picked, and brings everyone to Jigsaw’s page with the last puzzle marked', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    a.room.handle('session-aaaa', { t: 'pick', game: 'jigsaw', choices: { jigsaw: { image: 'tulips', pieces: 20 } } });
    b.room.handle('session-bbbb', { t: 'ready', ready: true });
    expect(a.room.game?.id).toBe('jigsaw');
    b.room.handle('session-bbbb', { t: 'g', m: { t: 'pz-setup' } });
    expect(a.room.game).toBeNull();
    // (User, 2026-12-15: as leaving any game, so ‹ to another game's page doesn't say Back to Jigsaw.)
    expect(a.room.tableSetup()).toMatchObject({ pick: null, ready: [] });
    expect(a.room.tableSetup().jigsaw).toBeUndefined();
    expect(a.room.tableSetup().startsInMs).toBeUndefined();
    for (const c of [a.conn, b.conn]) expect(c.of('game').at(-1)).toEqual({ t: 'game', game: null, page: 'jigsaw', last: { image: 'tulips', pieces: 20 } });
    // From there it's like any game's page: Play Jigsaw with everyone picks it again, with a countdown.
    a.room.handle('session-aaaa', { t: 'pick', game: 'jigsaw', choices: { jigsaw: { image: 'tulips', pieces: 20 } } });
    expect(a.room.tableSetup()).toMatchObject({ pick: 'jigsaw', jigsaw: { image: 'tulips', pieces: 20 }, startsInMs: READY_COUNTDOWN_MS });
  });

  it('Tanks has no seats of its own: it starts at once, and the table’s seats stay for later', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    a.room.handle('session-aaaa', { t: 'pick', game: 'tanks' });
    a.room.handle('session-aaaa', { t: 'sit', seat: 1 });
    expect(a.room.game?.id).toBe('tanks');
    expect(a.room.tableSetup().seats).toEqual([a.room.players.get('session-aaaa')!.alias, null, null, null]);
  });

  it('someone who dropped out doesn’t hold up the start, and keeps their seat', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    b.room.handle('session-bbbb', { t: 'sit', seat: 1 });
    a.room.handle('session-aaaa', { t: 'pick', game: 'dominoes' });
    // bbbb's connection drops: everyone still here is ready, so it starts, with bbbb's seat kept.
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    expect(a.room.game?.id).toBe('dominoes');
    expect((a.room.game as DominoesGame).seatOf('session-bbbb')).toBe(1);
  });

  it('leaving the table on purpose gives up your seat', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    const c = joinPrivate(mgr, 'session-cccc', a.room.code);
    const alias = (s: string) => a.room.players.get(s)!.alias;
    b.room.handle('session-bbbb', { t: 'pick', game: 'hearts' });
    a.room.handle('session-aaaa', { t: 'ready', ready: false });
    b.room.disconnect('session-bbbb', b.conn, 'left');
    expect(a.room.tableSetup().seats).toEqual([alias('session-aaaa'), alias('session-cccc'), null, null]);
    expect(a.room.tableSetup().ready).toEqual([]);
    expect(c.conn.of('table').at(-1)!.table.seats[2]).toBeNull();
    expect(a.room.game).toBeNull();
  });

  it('people who leave on purpose don’t fill the table up', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    play(a.room, 'jigsaw');
    const code = a.room.code;
    // The same person leaving and coming back (each time in a new tab, so as someone new) under
    // the name already taken at the table: "aaaa 2" each time, never "aaaa 3", and never full.
    for (let i = 0; i < 6; i++) {
      const lookup = mgr.resolve({ kind: 'private', code }, `session-phone${i}`);
      if (!lookup.ok) throw new Error(lookup.code);
      const r = lookup.room.join(new FakeConn(), `session-phone${i}`, 'aaaa', 'phone');
      if (!r.ok) throw new Error(r.code);
      expect(r.name).toBe('aaaa 2');
      a.room.handle(`session-phone${i}`, { t: 'leave' });
    }
    expect(a.room.members().map((m) => m.name)).toEqual(['aaaa']);
    expect(full(a.room)).toBe(false);
  });

  it('someone gone a while makes way when the table is full and someone new comes', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    joinPrivate(mgr, 'session-cccc', a.room.code);
    joinPrivate(mgr, 'session-dddd', a.room.code);
    play(a.room, 'hearts');
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    // Just dropped (maybe a reload): their place is kept.
    expect(() => joinPrivate(mgr, 'session-eeee', a.room.code)).toThrow('room-full');
    expect(full(a.room)).toBe(true);
    // Still gone after QUIET_DROP_MS: the table has said they left, and someone new can have it.
    clock.now += 10_000;
    expect(full(a.room)).toBe(false);
    const e = joinPrivate(mgr, 'session-eeee', a.room.code);
    expect(a.room.members().map((m) => m.name)).toEqual(['aaaa', 'cccc', 'dddd', 'eeee']);
    expect(a.conn.of('chat').some((m) => m.msg.text.startsWith('bbbb left'))).toBe(true);
    // The new person gets the seat that was being played for them (bbbb's, across from aaaa).
    expect((a.room.game as HeartsGame).seatOf('session-eeee')).toBe(2);
    expect(e.conn.of('welcome').length).toBe(1);
    // bbbb coming back now is someone new, and the table is full.
    expect(() => joinPrivate(mgr, 'session-bbbb', a.room.code)).toThrow('room-full');
  });

  it('six at a table: picking a game or doing a puzzle, but four for the other games', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    for (const s of ['bbbb', 'cccc', 'dddd', 'eeee', 'ffff']) joinPrivate(mgr, `session-${s}`, a.room.code);
    // Six picking a game: the table holds no more.
    expect(a.room.members()).toHaveLength(6);
    expect(full(a.room)).toBe(true);
    expect(() => joinPrivate(mgr, 'session-gggg', a.room.code)).toThrow('room-full');
    // A four-person game can't be picked by six; Jigsaw can.
    a.room.handle('session-aaaa', { t: 'pick', game: 'mahjong' });
    expect(a.room.tableSetup().pick).toBeNull();
    expect(a.conn.of('chat').some((m) => m.msg.text === 'Mahjong is for up to 4, and there are 6 here.')).toBe(true);
    play(a.room, 'jigsaw');
    expect(a.room.game?.id).toBe('jigsaw');
    expect(a.room.capacity()).toBe(6);
  });

  it('a fifth person can come in only while the table is picking or doing a puzzle', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    for (const s of ['bbbb', 'cccc', 'dddd']) joinPrivate(mgr, `session-${s}`, a.room.code);
    play(a.room, 'hearts');
    // Four playing Hearts: full, and the join page says it's the game.
    expect(a.room.capacity()).toBe(4);
    expect(full(a.room)).toBe(true);
    expect(() => joinPrivate(mgr, 'session-eeee', a.room.code)).toThrow('room-full');
  });

  it('a fifth person arriving lets go of a four-person game the table had picked', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    for (const s of ['bbbb', 'cccc', 'dddd']) joinPrivate(mgr, `session-${s}`, a.room.code);
    a.room.handle('session-aaaa', { t: 'pick', game: 'spades' });
    expect(a.room.tableSetup().pick).toBe('spades');
    joinPrivate(mgr, 'session-eeee', a.room.code);
    expect(a.room.tableSetup().pick).toBeNull();
    expect(a.room.tableSetup().ready).toEqual([]);
    expect(a.conn.of('chat').some((m) => m.msg.text === 'Spades is for up to 4: pick a game for 5.')).toBe(true);
    // Even if all five say ready, nothing starts until a game for five is picked.
    expect(a.room.game).toBeNull();
  });

  it('a table opened from a game’s page has that game picked, waiting for people', () => {
    const { mgr } = setup();
    const lookup = mgr.resolve({ kind: 'create-private', game: 'hearts' }, 'session-aaaa');
    if (!lookup.ok) throw new Error();
    const conn = new FakeConn();
    const r = lookup.room.join(conn, 'session-aaaa', 'aaaa', 'desktop');
    if (!r.ok) throw new Error(r.code);
    lookup.room.sendWelcome('session-aaaa', r);
    expect(lookup.room.game).toBeNull();
    expect(conn.of('welcome')[0].table).toEqual({ pick: 'hearts', seats: [lookup.room.players.get('session-aaaa')!.alias, null, null, null], ready: [], players: 4, level: 'medium', rules: rulesFor('hearts'), mahjong: { points: false, full: false, learning: false } });
    lookup.room.handle('session-aaaa', { t: 'ready', ready: true });
    expect(lookup.room.game?.id).toBe('hearts');
  });

  it('a table opened from Jigsaw’s page has Jigsaw picked, with a puzzle', () => {
    const { mgr } = setup();
    const lookup = mgr.resolve({ kind: 'create-private', game: 'jigsaw' }, 'session-aaaa');
    if (!lookup.ok) throw new Error();
    const conn = new FakeConn();
    const r = lookup.room.join(conn, 'session-aaaa', 'aaaa', 'desktop');
    if (!r.ok) throw new Error(r.code);
    lookup.room.sendWelcome('session-aaaa', r);
    expect(conn.of('welcome')[0].game).toBeNull();
    expect(conn.of('welcome')[0].table.pick).toBe('jigsaw');
    expect(conn.of('welcome')[0].table.jigsaw?.image).toBeTruthy();
    // (Nobody started it: there's no line about it in Messages.)
    expect(lookup.room.chatHistory.some((c) => c.text.includes('Jigsaw'))).toBe(false);
  });

  it('every game that’s switched on can be picked when a table is made', () => {
    // (A table for each game: more than this test's usual cap on tables.)
    const { mgr } = setup({ maxPrivateRooms: 50 });
    for (const { id } of GAMES.filter((g) => g.offered === true)) expect(mgr.resolve({ kind: 'create-private', game: id }, `session-${id}`).ok).toBe(true);
    // And on staging, the games on trial there too (a fresh server: the first one's tables count).
    const staging = setup({ maxPrivateRooms: 50 }).mgr;
    for (const { id } of GAMES.filter((g) => g.offered)) expect(staging.resolve({ kind: 'create-private', game: id }, `session-s-${id}`, undefined, true).ok).toBe(true);
  });

  it('a game offered on staging only can be opened and picked from staging, not from the live site', () => {
    const { mgr } = setup();
    const info = gameInfo('river');
    const was = info.offered;
    info.offered = 'staging';
    try {
      // Opening a table from its page.
      expect(mgr.resolve({ kind: 'create-private', game: 'river' }, 'session-live')).toMatchObject({ ok: false, code: 'not-found' });
      expect(mgr.resolve({ kind: 'create-private', game: 'river' }, 'session-stag', undefined, true).ok).toBe(true);
      // Picking it at a table: someone on the live site can't...
      const live = joinPrivate(mgr, 'session-aaaa');
      live.room.handle('session-aaaa', { t: 'pick', game: 'river' });
      expect(live.room.tableSetup().pick).toBeNull();
      // ...someone who came in on staging can.
      const lookup = mgr.resolve({ kind: 'create-private' }, 'session-bbbb');
      if (!lookup.ok) throw new Error(lookup.code);
      const conn = new FakeConn();
      conn.onStaging = true;
      const r = lookup.room.join(conn, 'session-bbbb', 'bbbb', 'desktop');
      if (!r.ok) throw new Error(r.code);
      lookup.room.handle('session-bbbb', { t: 'pick', game: 'river' });
      expect(lookup.room.tableSetup().pick).toBe('river');
    } finally {
      info.offered = was;
    }
  });

  it('a table made from a game’s page opens with that game picked', () => {
    const { mgr } = setup();
    const lookup = mgr.resolve({ kind: 'create-private', game: 'hearts' }, 'session-aaaa');
    if (!lookup.ok) throw new Error();
    expect(lookup.room.game).toBeNull();
    expect(lookup.room.tableSetup().pick).toBe('hearts');
    // Without a game nothing is picked, as before.
    const plain = mgr.resolve({ kind: 'create-private' }, 'session-bbbb');
    expect(plain.ok && plain.room.tableSetup().pick).toBeNull();
  });

  it('respects each game’s on/off switch: a game that’s off can’t be picked or opened', () => {
    const { mgr } = setup();
    const info = gameInfo('hearts');
    const was = info.offered;
    try {
      const on = joinPrivate(mgr, 'session-bbbb');
      play(on.room, 'hearts');
      expect(on.room.game?.id).toBe('hearts');

      info.offered = false;
      const other = joinPrivate(mgr, 'session-cccc');
      play(other.room, 'hearts');
      expect(other.room.game).toBeNull();
      expect(mgr.resolve({ kind: 'create-private', game: 'hearts' }, 'session-dddd').ok).toBe(false);
    } finally {
      info.offered = was;
    }
  });

  it('logs one summary per game played: how long, how many at once, and how much chat', () => {
    const { mgr, clock, log } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    play(a.room, 'dominoes');
    clock.now += 60_000; // both play for a minute
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    clock.now += 30_000; // then one alone for half a minute
    a.room.handle('session-aaaa', { t: 'chat', text: 'good game' });
    a.room.handle('session-aaaa', { t: 'lobby' });
    const s = log.events.filter((e) => e.type === 'game_session');
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({
      game: 'dominoes',
      endedBy: 'lobby',
      ms: 90_000,
      activeMs: 90_000,
      groupMs: 60_000,
      personMs: 150_000,
      peak: 2,
      players: 2,
      chats: 1,
    });

    // A game still going when the room closes is logged too.
    play(a.room, 'jigsaw');
    clock.now += 10_000;
    a.room.close('empty');
    const last = log.events.filter((e) => e.type === 'game_session').at(-1)!;
    expect(last).toMatchObject({ game: 'jigsaw', endedBy: 'room_closed', activeMs: 10_000, groupMs: 0, peak: 1, players: 1 });
  });

  it('who’s muted shows to everyone: joining muted, muting and unmuting, and not after dropping out', () => {
    // User, 2026-12-13: "That will help me diagnose on the fly a little better."
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    const mutedNow = () => Object.fromEntries(b.conn.of('voice').at(-1)!.peers.map((p) => [p.name, !!p.muted]));
    a.room.handle('session-aaaa', { t: 'voice', join: true, muted: true });
    b.room.handle('session-bbbb', { t: 'voice', join: true, muted: false });
    expect(mutedNow()).toEqual({ aaaa: true, bbbb: false });
    a.room.handle('session-aaaa', { t: 'voice', join: true, muted: false });
    expect(mutedNow()).toEqual({ aaaa: false, bbbb: false });
    const sent = b.conn.of('voice').length;
    // The same again changes nothing, and tells nobody.
    a.room.handle('session-aaaa', { t: 'voice', join: true, muted: false });
    a.room.handle('session-aaaa', { t: 'voice', join: true });
    expect(b.conn.of('voice')).toHaveLength(sent);
    b.room.handle('session-bbbb', { t: 'voice', join: true, muted: true });
    expect(mutedNow()).toEqual({ aaaa: false, bbbb: true });
    // Leaving voice and coming back (a page from before mute was shared says nothing): not muted.
    b.room.handle('session-bbbb', { t: 'voice', join: false });
    b.room.handle('session-bbbb', { t: 'voice', join: true });
    expect(mutedNow()).toEqual({ aaaa: false, bbbb: false });
    // Tapping mute again and again never leaves the tag behind (or says "a lot of changes").
    for (let i = 0; i < 30; i++) a.room.handle('session-aaaa', { t: 'voice', join: true, muted: i % 2 === 0 });
    expect(mutedNow()).toEqual({ aaaa: false, bbbb: false });
    expect(a.conn.sent.some((m) => JSON.stringify(m).includes('a lot of changes'))).toBe(false);
    // Only a message's own field goes out: a muted peer is { id, name, muted: true }, nothing more.
    a.room.handle('session-aaaa', { t: 'voice', join: true, muted: true });
    expect(b.conn.of('voice').at(-1)!.peers.find((p) => p.name === 'aaaa')).toEqual({ id: expect.any(String), name: 'aaaa', muted: true });
  });

  it('voice carries on across game switches', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    a.room.handle('session-aaaa', { t: 'voice', join: true });
    b.room.handle('session-bbbb', { t: 'voice', join: true });
    const before = a.room.voicePeers();
    play(a.room, 'hearts');
    a.room.handle('session-aaaa', { t: 'lobby' });
    play(a.room, 'tanks');
    expect(a.room.voicePeers()).toEqual(before);
    // Nobody was told voice changed.
    expect(a.conn.of('voice').at(-1)!.peers).toHaveLength(2);
  });

  it('a person who joins mid-game takes a seat', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    play(a.room, 'hearts');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    expect(b.conn.of('welcome')[0].game).toBe('hearts');
    const view = b.conn.lastView();
    expect(view.seat).not.toBeNull();
    expect(view.seats[view.seat!].name).toBe('bbbb');
    expect(view.cards.length).toBeGreaterThan(0);
    // The newcomer's first game message comes after its welcome.
    const firstG = b.conn.sent.findIndex((m) => m.t === 'g');
    expect(firstG).toBeGreaterThan(b.conn.sent.findIndex((m) => m.t === 'welcome'));
  });

  it('people who join mid-game play in the seats the table gives them: in Spades, the first is a partner (review 2026-12-15)', () => {
    const { mgr } = setup();
    const a = joinPrivate(mgr, 'session-jesse');
    play(a.room, 'spades');
    const spades = a.room.game as SpadesGame;
    const tableSeat = (s: string) => a.room.tableSetup().seats.indexOf(a.room.players.get(s)!.alias);
    for (const [who, seat] of [['session-samantha', 2], ['session-penny', 1], ['session-judy', 3]] as const) {
      joinPrivate(mgr, who, a.room.code);
      expect(tableSeat(who), who).toBe(seat);
      expect(spades.seatOf(who), who).toBe(seat);
    }
  });
});

describe('hearts in a room', () => {
  function heartsRoom() {
    const env = setup();
    const a = joinPrivate(env.mgr, 'session-aaaa');
    const b = joinPrivate(env.mgr, 'session-bbbb', a.room.code);
    play(a.room, 'hearts');
    const game = a.room.game as HeartsGame;
    return { ...env, a, b, game };
  }

  it('bots wait for every person to pass, so a friend who joins mid-pass still chooses', () => {
    const env = setup();
    const host = joinPrivate(env.mgr, 'session-host');
    play(host.room, 'hearts');
    const game = host.room.game as HeartsGame;
    expect(game.phase).toBe('passing');

    // Long after a bot would normally pass, no bot has: the host hasn't passed yet.
    run(env.mgr, env.clock, 10_000);
    expect(game.round.passes.every((p) => p === null)).toBe(true);

    // The host passes; a friend arrives before the bots' delay is up and takes a bot's seat.
    host.room.handle('session-host', { t: 'g', m: { t: 'pass', cards: game.round.hands[game.seatOf('session-host')!].slice(0, 3) } });
    joinPrivate(env.mgr, 'session-friend', host.room.code);
    const friendSeat = game.seatOf('session-friend')!;
    expect(friendSeat).not.toBeNull();
    expect(game.round.passes[friendSeat]).toBeNull();

    // The bots keep waiting for the friend...
    run(env.mgr, env.clock, 10_000);
    expect(game.phase).toBe('passing');
    expect(game.round.passes.filter(Boolean)).toHaveLength(1);

    // ...and pass a moment after the friend does.
    host.room.handle('session-friend', { t: 'g', m: { t: 'pass', cards: game.round.hands[friendSeat].slice(0, 3) } });
    run(env.mgr, env.clock, 5_000, () => game.phase === 'playing');
    expect(game.phase).toBe('playing');
  });

  it('each player only ever sees their own cards', () => {
    const { a, b, game } = heartsRoom();
    const sa = game.seatOf('session-aaaa')!;
    const sb = game.seatOf('session-bbbb')!;
    expect(a.conn.lastView().cards).toEqual(game.round.hands[sa]);
    for (const v of a.conn.views()) {
      // Nothing in any view sent to A contains B's hand.
      for (const c of game.round.hands[sb]) expect(v.cards).not.toContain(c);
    }
    const raw = JSON.stringify(a.conn.sent);
    const others = game.round.hands.filter((_, i) => i !== sa).flat();
    // Cards only appear in A's messages if they're A's (or played on the table, none yet).
    for (const c of others) expect(raw.includes(`"${c}"`)).toBe(false);
    expect(b.conn.lastView().seats.map((s) => s.cards)).toEqual([13, 13, 13, 13]);
  });

  it('a dropped phone gets 20 seconds to come back before a computer plays for them', () => {
    const { a, b, game, mgr, clock } = heartsRoom();
    const sb = game.seatOf('session-bbbb')!;
    const sa = game.seatOf('session-aaaa')!;
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'pass', cards: botPass(game.round.hands[sa]) } });
    // B's screen locks during the pass: nothing is passed for them while they might come back.
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    run(mgr, clock, BOT_TAKEOVER_MS - 2000);
    expect(game.round.passes[sb]).toBeNull();
    // Back in time: still their own choice.
    const again = new FakeConn();
    expect(b.room.join(again, 'session-bbbb', 'bbbb', 'phone').ok).toBe(true);
    run(mgr, clock, 30_000);
    expect(game.round.passes[sb]).toBeNull();
    // Gone for good this time: after the wait, the computer passes for them.
    b.room.disconnect('session-bbbb', again, 'disconnect');
    run(mgr, clock, BOT_TAKEOVER_MS + 5000);
    expect(game.round.passes[sb]).not.toBeNull();
    expect(a.conn.sent.length).toBeGreaterThan(0);
  });

  it('rejects out-of-turn, illegal and invented plays', () => {
    const { a, b, game, mgr, clock } = heartsRoom();
    // B steps away; a bot covers their seat (once they've been gone a while).
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    clock.now += BOT_TAKEOVER_MS;
    const sa = game.seatOf('session-aaaa')!;
    const hand = [...game.round.hands[sa]];
    // Passing cards you don't hold, or the same card three times.
    const notMine = ['2C', '3C', '4C', '5C', 'AS', 'KS', 'QS'].filter((c) => !hand.includes(c)).slice(0, 3);
    if (notMine.length === 3) a.room.handle('session-aaaa', { t: 'g', m: { t: 'pass', cards: notMine } });
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'pass', cards: [hand[0], hand[0], hand[0]] } });
    expect(game.round.passes[sa]).toBeNull();
    // Playing during the pass.
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'play', card: hand[0] } });
    expect(game.round.hands[sa]).toHaveLength(13);
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'pass', cards: botPass(hand) } });
    expect(game.round.passes[sa]).not.toBeNull();
    run(mgr, clock, 10_000, () => game.phase === 'playing');
    expect(game.phase).toBe('playing');
    // Wait until it's someone else's turn, then try to play anyway.
    run(mgr, clock, 10_000, () => game.round.turn >= 0 && game.round.turn !== sa);
    const before = game.round.hands[sa].length;
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'play', card: game.round.hands[sa][0] } });
    expect(game.round.hands[sa]).toHaveLength(before);
  });

  it('plays a whole game to 100 with bots covering a disconnected player', () => {
    const { a, b, game, mgr, clock } = heartsRoom();
    // B drops out: a bot plays their seat. A plays like a person would.
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    const sa = game.seatOf('session-aaaa')!;
    let guard = 0;
    while (game.phase !== 'gameOver' && guard++ < 20_000) {
      const v = a.conn.lastView();
      if (v.phase === 'passing' && !v.passing && v.seat !== null && !v.seats[v.seat].passed) {
        a.room.handle('session-aaaa', { t: 'g', m: { t: 'pass', cards: botPass(v.cards) } });
      } else if (v.phase === 'playing' && v.turn === sa && v.legal.length && v.trickWinner === null) {
        a.room.handle('session-aaaa', { t: 'g', m: { t: 'play', card: botPlay(game.round, sa) } });
      }
      clock.now += 100;
      mgr.stepAll();
    }
    expect(game.phase).toBe('gameOver');
    expect(Math.max(...game.seats.map((s) => s.score))).toBeGreaterThanOrEqual(100);
    expect(game.history.length).toBe(game.handNumber);
    const v = a.conn.lastView();
    expect(v.winners.length).toBeGreaterThan(0);
    expect(a.room.chatHistory.some((m) => m.text.endsWith('won Hearts!'))).toBe(true);
    // Anyone seated can deal again.
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'again' } });
    expect(game.phase === 'passing' || game.phase === 'playing').toBe(true);
    expect(game.seats.every((s) => s.score === 0)).toBe(true);
  });

  it('pauses on a finished trick and between hands', () => {
    const { game, mgr, clock, a, b } = heartsRoom();
    // Both people step away; bots cover every seat. (Both still connected: with nobody here at
    // all, the game waits instead. comeBack.test.ts)
    a.room.handle('session-aaaa', { t: 'step-out' });
    b.room.handle('session-bbbb', { t: 'step-out' });
    run(mgr, clock, 30_000, () => game.round.trickComplete);
    expect(game.round.trickComplete).toBe(true);
    const at = clock.now;
    run(mgr, clock, 5000, () => !game.round.trickComplete);
    expect(clock.now - at).toBeGreaterThanOrEqual(TRICK_PAUSE_MS - 50);
    run(mgr, clock, 600_000, () => game.phase === 'handEnd');
    expect(game.phase).toBe('handEnd');
    const end = clock.now;
    run(mgr, clock, 20_000, () => game.phase !== 'handEnd');
    expect(clock.now - end).toBeGreaterThanOrEqual(HAND_END_MS - 50);
  });

  it('reconnecting gives your seat back with your cards', () => {
    const { a, game, mgr } = heartsRoom();
    const sa = game.seatOf('session-aaaa')!;
    a.room.disconnect('session-aaaa', a.conn, 'disconnect');
    const conn = new FakeConn();
    const r = a.room.join(conn, 'session-aaaa', 'aaaa', 'desktop');
    if (!r.ok) throw new Error();
    a.room.sendWelcome('session-aaaa', r);
    mgr.stepAll();
    expect(conn.of('welcome')[0].reclaimed).toBe(true);
    expect(conn.lastView().seat).toBe(sa);
    expect(conn.lastView().cards).toEqual(game.round.hands[sa]);
  });
});

describe('spades in a room', () => {
  const spadesViews = (c: FakeConn): SpadesView[] => c.sent.flatMap((m) => (m.t === 'g' && m.m.t === 'spades' ? [m.m.view] : []));

  function spadesRoom() {
    const env = setup();
    const a = joinPrivate(env.mgr, 'session-aaaa');
    const b = joinPrivate(env.mgr, 'session-bbbb', a.room.code);
    // (They'd sit across, as partners: bbbb moves beside aaaa, to play against them.)
    b.room.handle('session-bbbb', { t: 'sit', seat: 1 });
    play(a.room, 'spades');
    return { ...env, a, b, game: a.room.game as SpadesGame };
  }

  it('two people side by side are opponents; bids go in turn and bots wait theirs', () => {
    const { a, game, mgr, clock } = spadesRoom();
    expect(game.seatOf('session-aaaa')).toBe(0);
    expect(game.seatOf('session-bbbb')).toBe(1);
    expect(game.phase).toBe('bidding');
    // Seat 0 bids first: nothing happens until they do.
    run(mgr, clock, 5000);
    expect(game.round.bids).toEqual([null, null, null, null]);
    // Out of turn and out of range bids are ignored.
    a.room.handle('session-bbbb', { t: 'g', m: { t: 'bid', bid: 3 } });
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'bid', bid: 14 } });
    expect(game.round.bids).toEqual([null, null, null, null]);
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'bid', bid: 3 } });
    expect(game.round.bids[0]).toBe(3);
    // Seat 1 is a person: the bot partner (seat 2) waits for them.
    run(mgr, clock, 5000);
    expect(game.round.bids[2]).toBeNull();
    a.room.handle('session-bbbb', { t: 'g', m: { t: 'bid', bid: 0 } });
    run(mgr, clock, 10_000, () => game.phase === 'playing');
    expect(game.phase).toBe('playing');
    expect(spadesViews(a.conn).at(-1)!.seats[1].bid).toBe(0);
  });

  it('a team’s tricks toward its bid leave out a nil bidder’s (review 2026-12-07)', () => {
    const { game } = spadesRoom();
    Object.assign(game.round, { bids: [3, 4, 0, 4], tricks: [2, 5, 1, 5], phase: 'playing' });
    expect(game.viewFor('session-aaaa').teams.map((t) => [t.tricks, t.bid])).toEqual([
      [2, 3],
      [10, 8],
    ]);
  });

  it('each player only ever sees their own cards', () => {
    const { a, game } = spadesRoom();
    const raw = JSON.stringify(a.conn.sent);
    for (const c of game.round.hands.filter((_, i) => i !== 0).flat()) expect(raw.includes(`"${c}"`)).toBe(false);
    expect(spadesViews(a.conn).at(-1)!.cards).toEqual(game.round.hands[0]);
  });

  it('plays a whole game to 500 (or -200) with bots covering a disconnected player', () => {
    const { a, b, game, mgr, clock } = spadesRoom();
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    let guard = 0;
    while (game.phase !== 'gameOver' && guard++ < 60_000) {
      const v = spadesViews(a.conn).at(-1)!;
      if (v.phase === 'bidding' && v.turn === 0) a.room.handle('session-aaaa', { t: 'g', m: { t: 'bid', bid: spadesBotBid(game.round.hands[0], game.round.bids[2]) } });
      else if (v.phase === 'playing' && v.turn === 0 && v.legal.length && v.trickWinner === null) a.room.handle('session-aaaa', { t: 'g', m: { t: 'play', card: spadesBotPlay(game.round, 0) } });
      clock.now += 100;
      mgr.stepAll();
    }
    expect(game.phase).toBe('gameOver');
    expect(game.winners.length).toBeGreaterThan(0);
    expect(game.history.length).toBe(game.handNumber);
    expect(Math.max(...game.scores) >= 500 || Math.min(...game.scores) <= -200).toBe(true);
    expect(a.room.chatHistory.some((m) => m.text.endsWith('won Spades!'))).toBe(true);
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'again' } });
    expect(game.phase).toBe('bidding');
    expect(game.scores).toEqual([0, 0]);
  });
});

describe('dominoes in a room', () => {
  const domViews = (c: FakeConn): DominoesView[] => c.sent.flatMap((m) => (m.t === 'g' && m.m.t === 'dominoes' ? [m.m.view] : []));

  function dominoesRoom() {
    const env = setup();
    const a = joinPrivate(env.mgr, 'session-aaaa');
    const b = joinPrivate(env.mgr, 'session-bbbb', a.room.code);
    play(a.room, 'dominoes');
    return { ...env, a, b, game: a.room.game as DominoesGame };
  }

  it('deals seven each (no boneyard), and nobody sees anyone else’s tiles', () => {
    const { a, game } = dominoesRoom();
    const v = domViews(a.conn).at(-1)!;
    expect(v.tiles).toHaveLength(7);
    expect(v.boneyard).toBe(0);
    expect(v.seats.map((s) => s.tiles)).toEqual([7, 7, 7, 7]);
    const raw = JSON.stringify(a.conn.sent);
    const hidden = [...game.round.hands.filter((_, i) => i !== game.seatOf('session-aaaa')).flat(), ...game.round.boneyard];
    for (const t of hidden) expect(raw.includes(`"${t}"`)).toBe(false);
  });

  it('bots wait while it’s a person’s turn, and people can only draw when nothing fits', () => {
    const { a, b, game, mgr, clock } = dominoesRoom();
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    const sa = game.seatOf('session-aaaa')!;
    run(mgr, clock, 30_000, () => game.round.turn === sa || game.phase !== 'playing');
    if (game.phase !== 'playing') return; // the bots finished the hand first; nothing to check
    const before = JSON.stringify(game.round.layout);
    run(mgr, clock, 10_000);
    expect(JSON.stringify(game.round.layout)).toBe(before);
    expect(game.round.turn).toBe(sa);
    const tiles = game.round.hands[sa].length;
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'draw' } });
    expect(game.round.hands[sa].length).toBe(game.round.moves(sa).length || !game.round.boneyard.length ? tiles : tiles + 1);
  });

  it('plays a whole game to the target with bots covering a disconnected player', () => {
    const { a, b, game, mgr, clock } = dominoesRoom();
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    const sa = game.seatOf('session-aaaa')!;
    let guard = 0;
    while (game.phase !== 'gameOver' && guard++ < 80_000) {
      const r = game.round;
      if (game.phase === 'handEnd') a.room.handle('session-aaaa', { t: 'g', m: { t: 'ready' } });
      else if (game.phase === 'playing' && r.turn === sa) {
        const m = dominoesBotMove(r, sa);
        if (m) a.room.handle('session-aaaa', { t: 'g', m: { t: 'place', tile: m.tile, arm: m.arm } });
        else if (r.mustDraw(sa)) a.room.handle('session-aaaa', { t: 'g', m: { t: 'draw' } });
      }
      clock.now += 100;
      mgr.stepAll();
    }
    expect(game.phase).toBe('gameOver');
    expect(Math.max(...game.seats.map((s) => s.score))).toBeGreaterThanOrEqual(DOMINOES_RULES.target);
    expect(game.winners.length).toBeGreaterThan(0);
    expect(a.room.chatHistory.some((m) => m.text.endsWith('won Dominoes!'))).toBe(true);
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'again' } });
    expect(game.phase).toBe('playing');
    expect(game.seats.every((s) => s.score === 0)).toBe(true);
  });

  /** Play out the current hand, making the people's moves for them the way a bot would. */
  function playOutHand(env: ReturnType<typeof dominoesRoom>) {
    const { a, game, mgr, clock } = env;
    let guard = 0;
    while (game.phase === 'playing' && guard++ < 20_000) {
      const r = game.round;
      for (const session of ['session-aaaa', 'session-bbbb']) {
        const seat = game.seatOf(session);
        if (seat === null || r.turn !== seat || r.phase !== 'playing' || !a.room.players.get(session)?.conn) continue;
        const m = dominoesBotMove(r, seat);
        if (m) a.room.handle(session, { t: 'g', m: { t: 'place', tile: m.tile, arm: m.arm } });
        else if (r.mustDraw(seat)) a.room.handle(session, { t: 'g', m: { t: 'draw' } });
      }
      clock.now += 100;
      mgr.stepAll();
    }
  }

  it('after a hand, waits for every player to say they’re ready', () => {
    const env = dominoesRoom();
    const { a, b, game, mgr, clock } = env;
    const sa = game.seatOf('session-aaaa')!;
    // Saying you're ready in the middle of a hand does nothing.
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'ready' } });
    expect(game.ready.size).toBe(0);
    playOutHand(env);
    expect(game.phase).toBe('handEnd');
    // Nobody is rushed: the board and scores stay up as long as it takes.
    run(mgr, clock, 120_000);
    expect(game.phase).toBe('handEnd');
    expect(game.handNumber).toBe(1);
    // One of the two being ready isn't enough, and everyone sees who is.
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'ready' } });
    run(mgr, clock, 5000);
    expect(game.phase).toBe('handEnd');
    expect(domViews(b.conn).at(-1)!.ready).toEqual([sa]);
    a.room.handle('session-bbbb', { t: 'g', m: { t: 'ready' } });
    expect(game.phase).toBe('playing');
    expect(game.handNumber).toBe(2);
    expect(domViews(a.conn).at(-1)!.ready).toEqual([]);
    expect(domViews(a.conn).at(-1)!.tiles).toHaveLength(7);
    // Ready doesn't carry over into the next break.
    expect([...game.ready]).toEqual([]);
  });

  it('doesn’t wait for someone who dropped out, and a table of bots moves on by itself', () => {
    const env = dominoesRoom();
    const { a, b, game, mgr, clock } = env;
    playOutHand(env);
    expect(game.phase).toBe('handEnd');
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'ready' } });
    run(mgr, clock, 5000);
    expect(game.phase).toBe('handEnd');
    // The one we're waiting on loses their connection: give them a little while to come back
    // (a locked phone), then a bot plays for them, so go on.
    b.room.disconnect('session-bbbb', b.conn, 'disconnect');
    run(mgr, clock, BOT_TAKEOVER_MS - 1000);
    expect(game.phase).toBe('handEnd');
    run(mgr, clock, 2000);
    expect(game.phase).toBe('playing');
    expect(game.handNumber).toBe(2);

    // Now nobody's playing: the last one here has stepped out. The next break is a short pause.
    // (With nobody here at all, the game waits instead. comeBack.test.ts)
    a.room.handle('session-aaaa', { t: 'step-out' });
    run(mgr, clock, 600_000, () => game.phase !== 'playing');
    expect(game.phase).toBe('handEnd');
    const end = clock.now;
    run(mgr, clock, 20_000, () => game.phase !== 'handEnd');
    expect(game.phase).toBe('playing');
    expect(clock.now - end).toBeGreaterThanOrEqual(HAND_END_MS - 50);
  });
});

describe('chat filter', () => {
  const chats = (c: FakeConn) => c.of('chat').map((m) => m.msg);
  const rot13 = (x: string) => x.replace(/[a-z]/g, (ch) => String.fromCharCode(((ch.charCodeAt(0) - 97 + 13) % 26) + 97));

  function twoInARoom() {
    const env = setup();
    const a = joinPrivate(env.mgr, 'session-aaaa');
    const b = joinPrivate(env.mgr, 'session-bbbb', a.room.code);
    return { ...env, a, b, room: a.room };
  }

  it('private rooms start on Hide: swear words reach everyone as stars', () => {
    const { a, b, room } = twoInARoom();
    expect(room.chatFilter).toBe('hide');
    expect(a.conn.of('welcome')[0].chatFilter).toBe('hide');
    room.handle('session-aaaa', { t: 'chat', text: 'oh shit, nice shot' });
    const got = chats(b.conn).at(-1)!;
    expect(got.text).toBe('oh ****, nice shot');
    expect(got.hidden).toBeUndefined();
  });

  it('anyone can change the setting, and everyone is told', () => {
    const { a, b, room, clock } = twoInARoom();
    room.handle('session-bbbb', { t: 'filter', mode: 'none' });
    expect(room.chatFilter).toBe('none');
    expect(a.conn.of('filter').at(-1)!.mode).toBe('none');
    expect(room.chatHistory.at(-1)!.text).toMatch(/set the chat filter to None/);
    clock.now += 3000;
    room.handle('session-aaaa', { t: 'chat', text: 'oh shit' });
    expect(chats(b.conn).at(-1)!.text).toBe('oh shit');
  });

  it('Block keeps the message to the sender (marked, with a reminder) and nobody else', () => {
    const { a, b, room } = twoInARoom();
    room.handle('session-aaaa', { t: 'filter', mode: 'block' });
    const before = chats(b.conn).length;
    room.handle('session-aaaa', { t: 'chat', text: 'oh shit' });
    expect(chats(a.conn).filter((m) => m.hidden).at(-1)!.text).toBe('oh shit');
    expect(chats(a.conn).at(-1)!.text).toMatch(/family friendly/);
    expect(chats(b.conn).slice(before).some((m) => m.text.includes('shit'))).toBe(false);
    expect(room.chatHistory.some((m) => m.text.includes('shit'))).toBe(false);
  });

  it('slurs are blocked in every room, even with the filter off', () => {
    const { b, room } = twoInARoom();
    room.handle('session-aaaa', { t: 'filter', mode: 'none' });
    const slur = rot13('avttre');
    room.handle('session-aaaa', { t: 'chat', text: `you ${slur}` });
    expect(chats(b.conn).some((m) => m.text.includes(slur))).toBe(false);
  });

  it('three caught messages in a minute pause chat for 30 seconds', () => {
    const { a, b, room, clock } = twoInARoom();
    room.handle('session-aaaa', { t: 'filter', mode: 'block' });
    for (const w of ['shit one', 'shit two', 'shit three']) {
      clock.now += 3000;
      room.handle('session-aaaa', { t: 'chat', text: w });
    }
    expect(a.conn.of('chatPaused').at(-1)!.ms).toBe(30_000);
    // Even a clean message waits out the pause...
    clock.now += 3000;
    const before = chats(b.conn).length;
    room.handle('session-aaaa', { t: 'chat', text: 'sorry' });
    expect(chats(b.conn).length).toBe(before);
    // ...then chat works again.
    clock.now += 30_000;
    room.handle('session-aaaa', { t: 'chat', text: 'sorry everyone' });
    expect(chats(b.conn).at(-1)!.text).toBe('sorry everyone');
  });

  it('caught messages spread over more than a minute do not pause anyone', () => {
    const { a, room, clock } = twoInARoom();
    room.handle('session-aaaa', { t: 'filter', mode: 'block' });
    for (const w of ['shit one', 'shit two', 'shit three']) {
      clock.now += 40_000;
      room.handle('session-aaaa', { t: 'chat', text: w });
    }
    expect(a.conn.of('chatPaused')).toHaveLength(0);
  });

  it('a link, email address or phone number isn’t sent: the sender is told why, and it’s no strike', () => {
    const { a, b, room, clock } = twoInARoom();
    room.handle('session-aaaa', { t: 'filter', mode: 'none' });
    const before = chats(b.conn).length;
    for (const [text, note] of [
      ['come to example.com', 'Links can’t be sent in chat.'],
      ['jo@gmail.com', 'Email addresses can’t be sent in chat.'],
      ['555-123-4567', 'Phone numbers can’t be sent in chat.'],
      ['www.example.org', 'Links can’t be sent in chat.'],
    ]) {
      clock.now += 3000;
      room.handle('session-aaaa', { t: 'chat', text });
      expect(chats(a.conn).at(-1)!.text).toBe(note);
    }
    expect(chats(b.conn).length).toBe(before);
    expect(room.chatHistory.some((m) => /example|gmail|555/.test(m.text))).toBe(false);
    // Four in a minute, and no pause: nobody was being rude.
    expect(a.conn.of('chatPaused')).toHaveLength(0);
    clock.now += 3000;
    room.handle('session-aaaa', { t: 'chat', text: 'see you at 7:30' });
    expect(chats(b.conn).at(-1)!.text).toBe('see you at 7:30');
  });

  it('nothing of a phone number or email address is kept: the log has only the reason, and the repeat check lets go of it', () => {
    const { a, log, room, clock } = twoInARoom();
    for (const text of ['555-123-4567', '555-123-4567', 'jo@gmail.com']) {
      clock.now += 3000;
      room.handle('session-aaaa', { t: 'chat', text });
      // (Sent twice: told why both times, not "You just sent that", which would mean it was remembered.)
      expect(chats(a.conn).at(-1)!.text).toMatch(/can’t be sent in chat/);
    }
    expect(log.chats.filter((c) => c.outcome === 'blocked').map((c) => c.reason)).toEqual(['phone', 'phone', 'email']);
    const kept = JSON.stringify([log.chats, log.events, room.chatHistory, [...room.players.values()].map((p) => p.limiter)]);
    // The number as typed: a random seat id can hold "555" (one did, 2026-12-13).
    expect(kept).not.toMatch(/555-123|gmail/);
  });

  it('a name can’t be a link, email address or phone number', () => {
    const { a, room, clock } = twoInARoom();
    for (const name of ['example.com', 'jo@gmail.com', '5551234567']) {
      clock.now += 20_000;
      room.handle('session-aaaa', { t: 'name', name });
      expect(room.members().some((m) => m.name === name), name).toBe(false);
      expect(chats(a.conn).at(-1)!.text).toBe("That name isn't allowed.");
    }
    clock.now += 20_000;
    room.handle('session-aaaa', { t: 'name', name: 'Penny 2.0' });
    expect(room.members().some((m) => m.name === 'Penny 2.0')).toBe(true);
  });

  it('names are held to the strictest setting, even with the filter off', () => {
    const { room, clock } = twoInARoom();
    room.handle('session-aaaa', { t: 'filter', mode: 'none' });
    clock.now += 20_000;
    room.handle('session-aaaa', { t: 'name', name: 'Shithead' });
    expect(room.members().some((m) => m.name === 'Shithead')).toBe(false);
  });
});

describe('voice relay credentials', () => {
  it('are coturn shared-secret credentials that expire', () => {
    const turn = { urls: ['turn:turn.example.com:3478?transport=udp'], secret: 'shh', ttlSeconds: 3600 };
    const c = turnCredentials(turn, 'abcd1234', 1_700_000_000_000);
    expect(c.username).toBe(`${1_700_000_000 + 3600}:abcd1234`);
    expect(c.credential).toBe(createHmac('sha1', 'shh').update(c.username).digest('base64'));
    expect(c.urls).toEqual(turn.urls);
  });

  it('each player gets their own, alongside the STUN servers', () => {
    const { mgr } = setup({
      iceServers: [{ urls: 'stun:stun.example.com:3478' }],
      turn: { urls: ['turn:turn.example.com:3478'], secret: 'shh', ttlSeconds: 600 },
    });
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    const va = a.conn.of('welcome')[0].voice.iceServers;
    const vb = b.conn.of('welcome')[0].voice.iceServers;
    expect(va[0]).toEqual({ urls: 'stun:stun.example.com:3478' });
    expect(va[1].username).toMatch(/^\d+:[0-9a-f]{8}$/);
    expect(va[1].username).not.toBe(vb[1].username);
    // The secret itself never goes to a client.
    expect(JSON.stringify(a.conn.sent)).not.toContain('shh');
  });

  it('one household shares one name for the relay’s slot limit, however often it joins', () => {
    const { mgr } = setup({ turn: { urls: ['turn:turn.example.com:3478'], secret: 'shh', ttlSeconds: 600 } });
    const pass = (session: string, net: string) => {
      const lookup = mgr.resolve({ kind: 'create-private' }, session);
      if (!lookup.ok) throw new Error(lookup.code);
      const conn = Object.assign(new FakeConn(), { net });
      const joined = lookup.room.join(conn, session, session.slice(8), 'desktop');
      if (!joined.ok) throw new Error(joined.code);
      lookup.room.sendWelcome(session, joined);
      return conn.of('welcome')[0].voice.iceServers.at(-1)!.username!.split(':')[1];
    };
    expect(pass('session-aaaa', '0a1b2c3d')).toBe('0a1b2c3d');
    expect(pass('session-bbbb', '0a1b2c3d')).toBe('0a1b2c3d');
    expect(pass('session-cccc', 'ffffffff')).toBe('ffffffff');
  });

  it('logs a browser’s device number only scrambled, so the admin page can count devices', () => {
    const { mgr, log } = setup();
    const lookup = mgr.resolve({ kind: 'create-private' }, 'session-aaaa');
    if (!lookup.ok) throw new Error(lookup.code);
    const id = '0123456789abcdef0123456789abcdef';
    lookup.room.join(new FakeConn(), 'session-aaaa', 'Jesse', 'desktop', id);
    lookup.room.join(new FakeConn(), 'session-bbbb', 'Sam', 'phone');
    const joins = log.events.filter((e) => e.type === 'join');
    expect(joins[0].did).toBe(devicePseudonym(id));
    expect(joins[0].did).not.toContain(id.slice(0, 8));
    expect(joins[1]).not.toHaveProperty('did');
    expect(JSON.stringify(log.events)).not.toContain(id);
  });

  it('with our own relay, STUN goes to it too, not to Google', () => {
    expect(stunFromTurn(['turn:203.0.113.7:3478?transport=udp', 'turn:203.0.113.7:3478?transport=tcp'])).toEqual([{ urls: ['stun:203.0.113.7:3478'] }]);
    expect(stunFromTurn([])).toEqual([]);
  });
});

describe('tank resync', () => {
  it('sends a fresh snapshot on request, at most every couple of seconds', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    play(a.room, 'tanks');
    const inits = () => a.conn.sent.filter((m) => m.t === 'g' && m.m.t === 'init').length;
    const start = inits();
    for (let i = 0; i < 20; i++) a.room.handle('session-aaaa', { t: 'g', m: { t: 'resync' } });
    expect(inits()).toBe(start + 1);
    clock.now += 2500;
    a.room.handle('session-aaaa', { t: 'g', m: { t: 'resync' } });
    expect(inits()).toBe(start + 2);
  });
it('says how each voice link connected, once per link, for the admin page', () => {
    const { mgr, log } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    a.room.handle('session-aaaa', { t: 'voice', join: true });
    b.room.handle('session-bbbb', { t: 'voice', join: true });
    const to = a.room.voicePeers().find((p) => p.name === 'bbbb')!.id;
    const links = () => log.events.filter((e) => e.type === 'voice_link');
    a.room.handle('session-aaaa', { t: 'voice-route', to, route: 'relayed' });
    a.room.handle('session-aaaa', { t: 'voice-route', to, route: 'relayed' });
    // Someone who isn't there, or yourself: ignored.
    a.room.handle('session-aaaa', { t: 'voice-route', to: 'nobody', route: 'direct' });
    expect(links()).toHaveLength(1);
    expect(links()[0]).toMatchObject({ route: 'relayed' });
  });

  it('a table where nobody plays or talks closes after 10 minutes, with a warning first', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    const code = a.room.code;
    // Just before the warning: nothing yet.
    clock.now += IDLE_ROOM_MS - IDLE_WARNING_MS - 1000;
    mgr.housekeeping();
    expect(a.conn.of('idle')).toHaveLength(0);
    // A minute to go: everyone is warned.
    clock.now += 2000;
    mgr.housekeeping();
    expect(a.conn.of('idle').at(-1)!.closesInMs).toBeGreaterThan(IDLE_WARNING_MS - 2000);
    expect(b.conn.of('idle')).toHaveLength(1);
    // Someone taps (or talks): the warning goes away and the clock starts again.
    b.room.handle('session-bbbb', { t: 'active' });
    expect(a.conn.of('idle').at(-1)!.closesInMs).toBeNull();
    clock.now += IDLE_ROOM_MS - IDLE_WARNING_MS - 1000;
    mgr.housekeeping();
    expect(mgr.rooms.has(code)).toBe(true);
    // Playing counts too; the heartbeat doesn't.
    a.room.handle('session-aaaa', { t: 'ping', at: 1 });
    clock.now += IDLE_WARNING_MS + 2000;
    mgr.housekeeping();
    expect(mgr.rooms.has(code)).toBe(false);
    const closed = a.conn.of('error').at(-1)!;
    expect(closed.code).toBe('room-closed');
    expect(closed.message).toBe('This table closed after 10 minutes with nobody playing or talking.');
    expect(a.conn.closed && b.conn.closed).toBe(true);
  });

  it('someone joining takes the "closing soon" warning down, and the table warns again before it closes', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const code = a.room.code;
    clock.now += IDLE_ROOM_MS - IDLE_WARNING_MS + 1000;
    mgr.housekeeping();
    expect(a.conn.of('idle').at(-1)!.closesInMs).not.toBeNull();
    // A friend arrives: the quiet time starts again, so the warning is off for everyone.
    const b = joinPrivate(mgr, 'session-bbbb', code);
    expect(a.conn.of('idle').at(-1)!.closesInMs).toBeNull();
    // Ten more quiet minutes: both are warned first, the newcomer included.
    clock.now += IDLE_ROOM_MS - IDLE_WARNING_MS + 1000;
    mgr.housekeeping();
    expect(mgr.rooms.has(code)).toBe(true);
    expect(a.conn.of('idle').at(-1)!.closesInMs).not.toBeNull();
    expect(b.conn.of('idle').at(-1)!.closesInMs).not.toBeNull();
  });

  it('coming back on a new connection takes the warning down too', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    clock.now += IDLE_ROOM_MS - IDLE_WARNING_MS + 1000;
    mgr.housekeeping();
    expect(b.conn.of('idle').at(-1)!.closesInMs).not.toBeNull();
    joinPrivate(mgr, 'session-aaaa', a.room.code);
    expect(b.conn.of('idle').at(-1)!.closesInMs).toBeNull();
  });

  it('table changes are for fingers: a script flipping the game is cut off, and can go on a moment later', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    const b = joinPrivate(mgr, 'session-bbbb', a.room.code);
    const lines = () => b.conn.of('chat').length;
    const before = lines();
    for (let i = 0; i < 100; i++) a.room.handle('session-aaaa', { t: 'pick', game: i % 2 ? 'hearts' : 'spades' });
    expect(lines() - before).toBeLessThanOrEqual(TABLE_ACTS.max);
    expect(a.conn.of('chat').filter((m) => m.msg.text.includes('a lot of changes')).length).toBe(1);
    // Other people at the table aren't held up by it.
    b.room.handle('session-bbbb', { t: 'pick', game: 'dominoes' });
    expect(a.room.tableSetup().pick).toBe('dominoes');
    clock.now += TABLE_ACTS.windowMs + 1;
    a.room.handle('session-aaaa', { t: 'pick', game: 'hearts' });
    expect(a.room.tableSetup().pick).toBe('hearts');
  });
});

describe('coming back in a new tab', () => {
  /** A join as the server does it: a name, and maybe the device's number. */
  const come = (mgr: RoomManager, code: string, session: string, name: string, deviceId?: string) => {
    const lookup = mgr.resolve({ kind: 'private', code }, session);
    if (!lookup.ok) throw new Error(lookup.code);
    const conn = new FakeConn();
    const r = lookup.room.join(conn, session, name, 'phone', deviceId);
    if (!r.ok) throw new Error(r.code);
    lookup.room.sendWelcome(session, r);
    return { conn, name: r.name };
  };
  const seatOf = (room: Room, session: string) => (room.game as unknown as { seatOf(s: string): number | null }).seatOf(session);
  const names = (room: Room) => room.members().map((m) => m.name).sort();

  function spades() {
    const env = setup();
    const a = joinPrivate(env.mgr, 'session-aaaa');
    const code = a.room.code;
    come(env.mgr, code, 'session-mom1', 'Mom', 'device-moms-phone-1234');
    come(env.mgr, code, 'session-bro1', 'Bro', 'device-bros-phone-5678');
    play(a.room, 'spades');
    return { ...env, room: a.room, code };
  }

  it('the same name, once the table has heard they left, gets their own seat back', () => {
    const { mgr, clock, room, code } = spades();
    const seat = seatOf(room, 'session-mom1');
    expect(seat).not.toBeNull();
    room.disconnect('session-mom1', room.players.get('session-mom1')!.conn, 'disconnect');
    clock.now += 30_000;
    mgr.housekeeping();
    // A new tab (a new session), on another device even: still Mom, in Mom's seat.
    const back = come(mgr, code, 'session-mom2', 'Mom', 'device-moms-tablet-9999');
    expect(back.name).toBe('Mom');
    expect(seatOf(room, 'session-mom2')).toBe(seat);
    expect(seatOf(room, 'session-mom1')).toBeNull();
    expect(names(room)).toEqual(['Bro', 'Mom', 'aaaa']);
    expect((room.players.get('session-aaaa')!.conn as FakeConn).of('chat').at(-1)!.msg.text).toBe('Mom is back.');
  });

  it('the same device is known at once, before anyone was told they had gone', () => {
    const { mgr, room, code } = spades();
    const seat = seatOf(room, 'session-mom1');
    const host = room.players.get('session-aaaa')!.conn as FakeConn;
    const said = host.of('chat').length;
    room.disconnect('session-mom1', room.players.get('session-mom1')!.conn, 'disconnect');
    const back = come(mgr, code, 'session-mom2', 'Mom', 'device-moms-phone-1234');
    expect(back.name).toBe('Mom');
    expect(seatOf(room, 'session-mom2')).toBe(seat);
    expect(names(room)).toEqual(['Bro', 'Mom', 'aaaa']);
    // Nobody heard she left, so nobody hears she's back.
    expect(host.of('chat').length).toBe(said);
  });

  it('never takes the place of someone who is still here, and waits before trusting a name alone', () => {
    const { mgr, clock, room, code } = spades();
    // Two tabs side by side on one device stay two people.
    expect(come(mgr, code, 'session-mom2', 'Mom', 'device-moms-phone-1234').name).toBe('Mom 2');
    expect(seatOf(room, 'session-mom1')).not.toBeNull();
    // Bro blinks out for two seconds; a stranger calling themselves Bro doesn't get his cards.
    room.disconnect('session-bro1', room.players.get('session-bro1')!.conn, 'disconnect');
    clock.now += 2000;
    const seat = seatOf(room, 'session-bro1');
    // (The table is full at four, and Bro hasn't been gone long enough to make way.)
    expect(() => come(mgr, code, 'session-xxxx', 'Bro', 'device-someone-else-0000')).toThrow('room-full');
    expect(seatOf(room, 'session-bro1')).toBe(seat);
  });

  it('the join page knows the device: its own seat is waiting for it, or it is here already', () => {
    const { mgr, room, code } = spades();
    const moms = 'device-moms-phone-1234';
    const look = (deviceId: string | null) => room.tableInfo(null, deviceId);
    expect(look(moms)).toMatchObject({ back: null, here: true });
    room.disconnect('session-mom1', room.players.get('session-mom1')!.conn, 'disconnect');
    // Gone: her seat waits for her, under her name. Anyone else just sees that Mom stepped away.
    expect(look(moms)).toMatchObject({ back: 'Mom', here: false, away: ['Mom'] });
    expect(look('device-bros-phone-5678')).toMatchObject({ back: null, here: true });
    expect(look('device-someone-else-0000')).toMatchObject({ back: null, here: false });
    expect(look(null)).toMatchObject({ back: null, here: false });
    // Joining from her phone gives it back, as the page said.
    come(mgr, code, 'session-mom2', 'Mom', moms);
    expect(look(moms)).toMatchObject({ back: null, here: true, away: [] });
  });

  it('at the table before a game, the seat they picked comes with them', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-aaaa');
    come(mgr, a.room.code, 'session-mom1', 'Mom', 'device-moms-phone-1234');
    a.room.handle('session-aaaa', { t: 'pick', game: 'hearts' });
    a.room.handle('session-mom1', { t: 'sit', seat: 2 });
    const momAlias = () => a.room.members().find((m) => m.name === 'Mom')!.id;
    expect(a.room.tableSetup().seats[2]).toBe(momAlias());
    a.room.disconnect('session-mom1', a.room.players.get('session-mom1')!.conn, 'disconnect');
    clock.now += 1000;
    come(mgr, a.room.code, 'session-mom2', 'Mom', 'device-moms-phone-1234');
    expect(a.room.tableSetup().seats[2]).toBe(momAlias());
  });

  it('at the table before a game, everyone is told the seat is theirs again, not left empty (review 2026-12-15)', () => {
    const { mgr, clock } = setup();
    const a = joinPrivate(mgr, 'session-jesse');
    come(mgr, a.room.code, 'session-samantha1', 'Samantha', 'device-samanthas-phone-1234');
    a.room.handle('session-jesse', { t: 'pick', game: 'hearts' });
    a.room.disconnect('session-samantha1', a.room.players.get('session-samantha1')!.conn, 'disconnect');
    clock.now += 1000;
    come(mgr, a.room.code, 'session-samantha2', 'Samantha', 'device-samanthas-phone-1234');
    const seats = a.room.tableSetup().seats;
    expect(seats[2]).toBe(a.room.players.get('session-samantha2')!.alias);
    // Jesse's page was told so too (it had just been told the seat was empty): it doesn't offer
    // him a seat that's hers.
    expect(a.conn.of('table').at(-1)!.table.seats).toEqual(seats);
  });
});
