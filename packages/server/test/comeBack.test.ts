import { describe, expect, it } from 'vitest';
import { EMPTY_TABLE_MS, GAMES, isSolVariant, Rng, SOL_KEEP_LEFT_MS, solNewGame, solShownOf, type GameId, type ServerMessage } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import { RoomManager } from '../src/manager';
import { AUTOMATED_EMPTY_MS, type Conn, type Room } from '../src/room';
import { readSettings } from '../src/settings';

/**
 * Coming back to a table after a phone dies or a tab closes (user, 2026-12-28): once everyone has
 * left, a table waits 5 minutes, or 10 for the solitaire games, and whoever comes back on the same
 * device gets their own seat or hand, in every game. (A solitaire game is on their own device: what
 * the table keeps is how it last looked, for anyone watching.)
 */

class FakeConn implements Conn {
  sent: ServerMessage[] = [];
  auto?: boolean;
  test?: boolean;
  onStaging = true;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {}
}

const MIN = 60_000;
const SOLITAIRES: GameId[] = ['klondike', 'spider', 'freecell', 'pyramid'];
const ids = GAMES.map((g) => g.id);
const stays = (game: GameId) => (SOLITAIRES.includes(game) ? SOL_KEEP_LEFT_MS : EMPTY_TABLE_MS);

/** A server with its usual times (settings.ts), and a clock to move. */
function setup() {
  const clock = { now: 1_000_000 };
  const rng = new Rng(7);
  const mgr = new RoomManager({
    now: () => clock.now,
    log: new MemoryLog(),
    moderator: new ChatModerator(),
    emptyRoomMs: readSettings({}).emptyRoomMs,
    maxPrivateRooms: 10,
    chatHistorySize: 10,
    randomInt: (n) => rng.int(0, n - 1),
  });
  /** Time goes by as on the server: games step, and empty tables close. */
  const pass = (ms: number) => {
    for (let t = 0; t < ms; t += 100) {
      clock.now += 100;
      mgr.stepAll();
      if (t % 1000 === 0) mgr.housekeeping();
    }
  };
  const open = (session: string, device: string, game: GameId, over: Partial<FakeConn> = {}, madeUp = true) => {
    const lookup = mgr.resolve({ kind: 'create-private', game, start: {} }, session);
    if (!lookup.ok) throw new Error(lookup.code);
    const conn = Object.assign(new FakeConn(), over);
    const r = lookup.room.join(conn, session, 'Ace Pancake', 'phone', device, madeUp);
    if (!r.ok) throw new Error(r.code);
    lookup.room.startAlone(session, game, {});
    lookup.room.sendWelcome(session, r);
    return { room: lookup.room, conn };
  };
  const come = (code: string, session: string, device: string, name = 'Ace Pancake', madeUp = true) => {
    const lookup = mgr.resolve({ kind: 'private', code }, session);
    if (!lookup.ok) return { ok: false as const, code: lookup.code };
    const conn = new FakeConn();
    const r = lookup.room.join(conn, session, name, 'phone', device, madeUp);
    if (r.ok) lookup.room.sendWelcome(session, r);
    return { ...r, conn };
  };
  const drop = (room: Room, session: string) => room.disconnect(session, room.players.get(session)!.conn, 'disconnect');
  return { clock, mgr, pass, open, come, drop };
}

/** What `session` has in the game being played: their seat and hand, tank, boat, puzzle or deal, as it stands. */
function placeOf(room: Room, session: string): unknown {
  // (Reaching in: each game keeps it its own way.)
  const g = room.game as unknown as Record<string, any>;
  const seat = g.seatOf?.(session);
  switch (g.id as GameId) {
    case 'tanks': {
      const t = g.world.tanks.get(g.seats.get(session));
      return { id: t.id, x: t.x, y: t.y, kills: t.kills, level: t.level };
    }
    case 'river':
      return { boat: g.boats.get(session), score: g.scores.get(g.boats.get(session)) };
    case 'jigsaw':
      return { seed: g.state.seed, pieces: g.state.pieces };
    case 'mahjong':
      return { seat, hand: g.hand };
    case 'klondike':
    case 'spider':
    case 'freecell':
    case 'pyramid':
      return { playing: g.games.has(session), shown: g.games.get(session) };
    default:
      return { seat, round: g.round };
  }
}
const now = (x: unknown) => JSON.stringify(x);

/** Someone's page says how their solitaire game looks (nothing in any other game). */
function showDeal(room: Room, session: string, seed = 3) {
  const game = room.game!.id;
  if (!isSolVariant(game)) return;
  const g = solNewGame(game, 4, { draw: 1, trips: 0, undo: true, hint: true }, { seed, swap: 0, id: seed, back: 1, n: 1 });
  room.handle(session, { t: 'g', m: { t: 'sol-show', view: solShownOf(g) } });
}

describe('a table waits for people to come back', () => {
  it('five minutes, or ten for the solitaire games', () => {
    expect(EMPTY_TABLE_MS).toBe(5 * MIN);
    expect(SOL_KEEP_LEFT_MS).toBe(10 * MIN);
    for (const game of ids) {
      const { mgr, clock, open, drop } = setup();
      const { room } = open('me', 'my-phone', game);
      drop(room, 'me');
      clock.now += stays(game) - 1000;
      mgr.housekeeping();
      expect(mgr.rooms.size, `${game}, a second before`).toBe(1);
      clock.now += 1000;
      mgr.housekeeping();
      expect(mgr.rooms.size, `${game}, once it's up`).toBe(0);
    }
  });

  it.each(ids)('%s: back in a new tab at the last minute, it’s all where you left it', (game) => {
    const { pass, open, come, drop } = setup();
    const { room } = open('tab-1', 'my-phone', game);
    pass(5000);
    // (A tank or a boat with something to its name: a new one has none.)
    const g = room.game as unknown as Record<string, any>;
    if (game === 'tanks') g.world.tanks.get(g.seats.get('tab-1')).kills = 3;
    if (game === 'river') g.scores.get(g.boats.get('tab-1')).score = 12;
    showDeal(room, 'tab-1');
    drop(room, 'tab-1');
    const left = now(placeOf(room, 'tab-1'));
    pass(stays(game) - 10_000);
    const back = come(room.code, 'tab-2', 'my-phone');
    expect(back.ok).toBe(true);
    expect(room.players.size).toBe(1);
    expect(now(placeOf(room, 'tab-2'))).toBe(left);
    // It carries on from there, and doesn't rush to make up the time.
    pass(1000);
    expect(room.game?.id).toBe(game);
  });

  it.each(ids)('%s: the same tab reconnecting finds it all there too', (game) => {
    const { pass, open, come, drop } = setup();
    const { room } = open('tab-1', 'my-phone', game);
    pass(5000);
    showDeal(room, 'tab-1');
    drop(room, 'tab-1');
    const left = now(placeOf(room, 'tab-1'));
    pass(stays(game) - 10_000);
    expect(come(room.code, 'tab-1', 'my-phone').ok).toBe(true);
    expect(now(placeOf(room, 'tab-1'))).toBe(left);
  });

  it('with two of you gone, each gets their own back, whoever is first', () => {
    for (const game of ['hearts', 'klondike', 'tanks', 'river'] as const) {
      const { pass, open, come, drop } = setup();
      const { room } = open('liz-1', 'liz-phone', game, {}, false);
      expect(come(room.code, 'mia-1', 'mia-phone', 'Mia', false).ok).toBe(true);
      pass(2000);
      showDeal(room, 'mia-1');
      drop(room, 'mia-1');
      drop(room, 'liz-1');
      const mias = now(placeOf(room, 'mia-1'));
      const seatOf = (s: string) => room.game!.seatOf?.(s);
      const lizs = seatOf('liz-1');
      pass(4 * MIN);
      expect(come(room.code, 'mia-2', 'mia-phone', 'Mia', false).ok).toBe(true);
      expect(now(placeOf(room, 'mia-2')), game).toBe(mias);
      expect(come(room.code, 'liz-2', 'liz-phone', 'Liz', false).ok).toBe(true);
      expect(seatOf('liz-2')).toBe(lizs);
      expect(room.players.size).toBe(2);
    }
  });

  it('a stranger turned away doesn’t set an empty table going', () => {
    const { pass, open, come, drop } = setup();
    const { room } = open('me', 'my-phone', 'hearts');
    drop(room, 'me');
    const left = now(placeOf(room, 'me'));
    pass(1 * MIN);
    // (Nobody here chose a name, so nobody else may come in.)
    expect(come(room.code, 'x', 'someone-else', 'Gus', false)).toMatchObject({ ok: false, code: 'room-closed' });
    pass(2 * MIN);
    expect(now(placeOf(room, 'me'))).toBe(left);
  });

  it('while friends play on, a solitaire player whose tab closed has their place as long as they need', () => {
    const { pass, open, come, drop } = setup();
    const { room } = open('liz-1', 'liz-phone', 'klondike', {}, false);
    come(room.code, 'mia-1', 'mia-phone', 'Mia', false);
    showDeal(room, 'mia-1');
    drop(room, 'mia-1');
    const mias = now(placeOf(room, 'mia-1'));
    pass(9 * MIN);
    come(room.code, 'mia-2', 'mia-phone', 'Mia', false);
    expect(now(placeOf(room, 'mia-2'))).toBe(mias);
  });

  it('one only automated tests were at closes within a minute, as many are opened at every deploy', () => {
    for (const game of ['hearts', 'klondike'] as const) {
      const { mgr, clock, open, come, drop } = setup();
      const a = open('smoke', 'smoke-1', game, { auto: true, test: true });
      // Someone looking at the staging site is a person, though left out of the counts.
      const b = open('visitor', 'their-phone', game, { test: true });
      drop(a.room, 'smoke');
      drop(b.room, 'visitor');
      clock.now += AUTOMATED_EMPTY_MS;
      mgr.housekeeping();
      expect([...mgr.rooms.values()]).toEqual([b.room]);
      expect(come(b.room.code, 'visitor-2', 'their-phone').ok).toBe(true);
    }
  });
});

describe('what the home page is told about the table you were at (/api/table)', () => {
  it('on your own, with no name chosen: open to your device, closed to everyone else', () => {
    const { open, drop, come } = setup();
    const { room } = open('me', 'my-phone', 'spider');
    expect(room.tableInfo(null, 'my-phone')).toMatchObject({ ok: true, game: 'spider', here: true, back: null, people: [], away: [] });
    drop(room, 'me');
    expect(room.tableInfo(null, 'my-phone')).toMatchObject({ ok: true, game: 'spider', here: false, back: 'Ace Pancake', people: [], away: [] });
    // Nobody else learns there's a table, or the made-up name.
    expect(room.tableInfo(null, 'someone-else')).toEqual({ ok: false, reason: 'closed' });
    expect(room.tableInfo(null)).toEqual({ ok: false, reason: 'closed' });
    // As it says, joining gives the place back.
    expect(come(room.code, 'me-2', 'my-phone').ok).toBe(true);
    expect(room.players.size).toBe(1);
  });

  it('after Leave table there’s no place to come back to', () => {
    const { open, come } = setup();
    const { room } = open('liz', 'liz-phone', 'hearts', {}, false);
    come(room.code, 'mia', 'mia-phone', 'Mia', false);
    room.handle('mia', { t: 'leave' });
    expect(room.tableInfo(null, 'mia-phone')).toMatchObject({ ok: true, back: null, here: false });
  });
});
