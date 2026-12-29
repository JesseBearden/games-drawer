import { describe, expect, it } from 'vitest';
import { LEVEL_GAMES, ROBOT_NAMES, READY_COUNTDOWN_MS, Rng, type ComputerLevel, type GameChoices, type GameId, type ServerMessage } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import { UNCLE_MATT_ONE_IN, type DominoesGame } from '../src/games/dominoes';
import { RoomManager } from '../src/manager';
import type { Conn } from '../src/room';
import { Page } from './page';

/** Choosing how good the computers are at the table: Easy, Medium or Hard (user, 2026-12-28). */
class FakeConn implements Conn {
  sent: ServerMessage[] = [];
  onStaging = true;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {}
}

function table(...people: string[]) {
  const clock = { now: 1_000_000 };
  const rng = new Rng(7);
  const mgr = new RoomManager({ now: () => clock.now, log: new MemoryLog(), moderator: new ChatModerator(), emptyRoomMs: 60_000, maxPrivateRooms: 10, chatHistorySize: 50, randomInt: (n) => rng.int(0, n - 1) });
  const lookup = mgr.resolve({ kind: 'create-private' }, people[0]);
  if (!lookup.ok) throw new Error(lookup.code);
  const { room } = lookup;
  const conns: Record<string, FakeConn> = {};
  for (const name of people) {
    const r = room.join((conns[name] = new FakeConn()), name, name, 'desktop');
    if (!r.ok) throw new Error(r.code);
    room.sendWelcome(name, r);
  }
  return { room, clock, conns, lines: () => room.chatHistory.map((m) => m.text) };
}
/** How good the computers are in the game being played. */
const level = (room: { game: unknown }) => (room.game as { level: ComputerLevel }).level;
const start = (t: ReturnType<typeof table>, who: string, game: GameId, choices: GameChoices = {}) => t.room.handle(who, { t: 'start', game, choices });

describe('how good the computers are', () => {
  for (const game of LEVEL_GAMES) {
    it(`${game}: the level picked reaches the game, and nothing picked is today’s play`, () => {
      const t = table('jesse');
      const players = game === 'river' ? { players: 3 } : {};
      start(t, 'jesse', game, players);
      expect(level(t.room)).toBe(game === 'tanks' ? 'hard' : 'medium');
      for (const l of ['easy', 'hard', 'medium'] as const) {
        const u = table('jesse');
        start(u, 'jesse', game, { ...players, level: l });
        expect(level(u.room)).toBe(l);
      }
    });
  }

  it('anyone can change it at the table: Messages says who, and the countdown starts again', () => {
    const t = table('jesse', 'mom', 'sam');
    t.room.handle('jesse', { t: 'pick', game: 'hearts' });
    expect(t.room.tableSetup().level).toBe('medium');
    t.room.handle('jesse', { t: 'ready', ready: true });
    t.clock.now += 10_000;
    t.room.handle('mom', { t: 'level', level: 'hard' });
    expect(t.room.tableSetup().level).toBe('hard');
    expect(t.lines().at(-1)).toBe('mom chose Hard computer players.');
    expect(t.room.tableSetup().startsInMs).toBe(READY_COUNTDOWN_MS);
    // (The one it already is says nothing, and doesn't start the countdown again.)
    const said = t.lines().length;
    t.clock.now += 5000;
    t.room.handle('sam', { t: 'level', level: 'hard' });
    expect(t.lines()).toHaveLength(said);
    expect(t.room.tableSetup().startsInMs).toBe(READY_COUNTDOWN_MS - 5000);
    for (const s of ['mom', 'sam']) t.room.handle(s, { t: 'ready', ready: true });
    expect(level(t.room)).toBe('hard');
  });

  it('is each game’s own, and kept for the next one, whoever changed it and whoever picks it', () => {
    const t = table('mia', 'liz');
    const [mia, liz] = ['mia', 'liz'].map((who) => new Page(t.room, who, t.conns[who].sent));
    mia.pick('hearts');
    t.room.handle('liz', { t: 'level', level: 'easy' });
    expect(t.room.tableSetup().level).toBe('easy');
    mia.pick('jigsaw');
    expect(t.room.tableSetup().level).toBeUndefined();
    t.room.handle('mia', { t: 'level', level: 'hard' });
    mia.pick('spades');
    expect(t.room.tableSetup().level).toBe('medium');
    for (const page of [mia, liz]) {
      page.pick('hearts');
      expect(t.room.tableSetup().level).toBe('easy');
      page.pick('jigsaw');
    }
  });

  it('Tanks is played at the level on the page of whoever presses Play, not the one it was last played at', () => {
    const t = table('mia', 'liz');
    const [mia, liz] = ['mia', 'liz'].map((who) => new Page(t.room, who, t.conns[who].sent));
    mia.choose('tanks', { level: 'easy' });
    mia.pick('tanks');
    expect(level(t.room)).toBe('easy');
    t.room.handle('mia', { t: 'lobby' });
    // (There's no countdown to see it in: Liz's page says Hard, so Hard it is.)
    expect(liz.shows('tanks').level).toBe('hard');
    liz.pick('tanks');
    expect(level(t.room)).toBe('hard');
  });

  it('Tanks starts at once, so the level comes with it, and Messages says when it isn’t the usual one', () => {
    const play = (choices: GameChoices, ...people: string[]) => {
      const t = table(...people);
      t.room.handle(people[0], { t: 'pick', game: 'tanks', choices });
      return { level: level(t.room), said: t.lines().at(-1) };
    };
    expect(play({ level: 'easy' }, 'jesse', 'mom')).toEqual({ level: 'easy', said: 'jesse started Tanks with Easy computer players.' });
    expect(play({ level: 'hard' }, 'jesse', 'mom')).toEqual({ level: 'hard', said: 'jesse started Tanks.' });
    // (Four people: no computers.)
    expect(play({ level: 'easy' }, 'jesse', 'mom', 'sam', 'liz').said).toBe('jesse started Tanks.');
  });

  it('can’t change under a game being played', () => {
    const t = table('jesse');
    start(t, 'jesse', 'hearts', { level: 'easy' });
    t.room.handle('jesse', { t: 'level', level: 'hard' });
    expect(level(t.room)).toBe('easy');
  });
});

describe('Uncle Matt (user, 2026-12-28: Dominoes on Hard, 1 game in 10)', () => {
  /** A table whose dice always give 0, so he comes to every game he may; or, with `luck`, never does. */
  const hard = (people: string[], opts: { level?: ComputerLevel; players?: number; luck?: number } = {}) => {
    const clock = { now: 1_000_000 };
    const rng = new Rng(7);
    const luck = { now: opts.luck ?? 0 };
    const randomInt = (n: number) => (n === UNCLE_MATT_ONE_IN ? luck.now : rng.int(0, n - 1));
    const mgr = new RoomManager({ now: () => clock.now, log: new MemoryLog(), moderator: new ChatModerator(), emptyRoomMs: 60_000, maxPrivateRooms: 10, chatHistorySize: 50, randomInt });
    const lookup = mgr.resolve({ kind: 'create-private' }, people[0]);
    if (!lookup.ok) throw new Error(lookup.code);
    const { room } = lookup;
    const join = (name: string) => {
      const conn = new FakeConn();
      const r = room.join(conn, `s-${name}`, name, 'desktop');
      if (!r.ok) throw new Error(r.code);
      room.sendWelcome(`s-${name}`, r);
      return conn;
    };
    people.forEach(join);
    room.handle(`s-${people[0]}`, { t: 'pick', game: 'dominoes', choices: { level: opts.level ?? 'hard', players: opts.players ?? 4 } });
    for (const p of people) room.handle(`s-${p}`, { t: 'ready', ready: true });
    const game = room.game as DominoesGame;
    return { room, clock, game, join, luck, names: () => game.viewFor(null).seats.filter((s) => s.playing).map((s) => s.name) };
  };

  it('takes one computer’s seat, by name and by skill', () => {
    const t = hard(['jesse']);
    expect(t.names().filter((n) => n === 'Uncle Matt')).toHaveLength(1);
    expect(t.game.seats[t.game.uncleMatt!]).toMatchObject({ session: null, botName: 'Uncle Matt' });
    // Nothing says he's come.
    expect(t.room.chatHistory.map((m) => m.text).join(' ')).not.toContain('Matt');
  });

  it('about one game in ten, only on Hard, and only with a computer playing', () => {
    expect(hard(['jesse'], { luck: 3 }).game.uncleMatt).toBeNull();
    for (const level of ['easy', 'medium'] as const) {
      expect(hard(['jesse'], { level }).game.uncleMatt).toBeNull();
    }
    const full = hard(['jesse', 'mom'], { players: 2 });
    expect(full.game.uncleMatt).toBeNull();
    expect(full.names()).not.toContain('Uncle Matt');
  });

  it('is asked again at Play again, and goes home in between', () => {
    const t = hard(['jesse']);
    const again = (luck: number) => {
      t.luck.now = luck;
      t.game.phase = 'gameOver';
      t.room.handle('s-jesse', { t: 'g', m: { t: 'again' } });
      return t.names().filter((n) => n === 'Uncle Matt').length;
    };
    expect(again(4)).toBe(0);
    expect(t.game.uncleMatt).toBeNull();
    expect(again(0)).toBe(1);
    expect(again(0)).toBe(1);
  });

  it('stays away when someone here goes by his name, however it’s written', () => {
    for (const name of ['Uncle Matt', 'uncle  matt']) {
      const t = hard([name]);
      expect(t.game.uncleMatt).toBeNull();
      expect(t.names().filter((n) => n.toLowerCase().startsWith('uncle'))).toHaveLength(1);
    }
  });

  it('leaves when someone takes his name mid-game, or sits down in his seat', () => {
    const t = hard(['jesse']);
    const seat = t.game.uncleMatt!;
    t.room.handle('s-jesse', { t: 'name', name: 'Uncle Matt' });
    expect(t.game.uncleMatt).toBeNull();
    expect(ROBOT_NAMES).toContain(t.game.seats[seat].botName);

    // Three more people: one of them is sure to sit in his.
    const u = hard(['jesse']);
    const his = u.game.uncleMatt!;
    for (const p of ['mom', 'sam', 'liz']) u.join(p);
    expect(u.game.seats[his].session).not.toBeNull();
    expect(u.game.uncleMatt).toBeNull();
    // They leave: an ordinary computer has the seat, and it isn't him.
    const who = u.game.seats[his].session!;
    u.room.handle(who, { t: 'leave' });
    expect(u.game.seats[his].session).toBeNull();
    expect(ROBOT_NAMES).toContain(u.game.seats[his].botName);
  });

  it('a computer covering for someone never plays as him', () => {
    const t = hard(['jesse', 'mom', 'sam']);
    const his = t.game.uncleMatt!;
    expect(t.game.seats[his].session).toBeNull();
    expect(['s-jesse', 's-mom', 's-sam'].map((s) => t.game.seatOf(s))).not.toContain(his);
  });
});
