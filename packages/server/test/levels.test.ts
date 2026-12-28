import { describe, expect, it } from 'vitest';
import { LEVEL_GAMES, READY_COUNTDOWN_MS, Rng, type ComputerLevel, type GameChoices, type GameId, type ServerMessage } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import { RoomManager } from '../src/manager';
import type { Conn } from '../src/room';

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
  for (const name of people) {
    const r = room.join(new FakeConn(), name, name, 'desktop');
    if (!r.ok) throw new Error(r.code);
    room.sendWelcome(name, r);
  }
  return { room, clock, lines: () => room.chatHistory.map((m) => m.text) };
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

  it('is each game’s own, and kept for the next one', () => {
    const t = table('jesse', 'mom');
    t.room.handle('jesse', { t: 'pick', game: 'hearts', choices: { level: 'easy' } });
    expect(t.room.tableSetup().level).toBe('easy');
    t.room.handle('jesse', { t: 'pick', game: 'jigsaw' });
    expect(t.room.tableSetup().level).toBeUndefined();
    t.room.handle('jesse', { t: 'level', level: 'hard' });
    t.room.handle('jesse', { t: 'pick', game: 'hearts' });
    expect(t.room.tableSetup().level).toBe('easy');
  });

  it('can’t change under a game being played', () => {
    const t = table('jesse');
    start(t, 'jesse', 'hearts', { level: 'easy' });
    t.room.handle('jesse', { t: 'level', level: 'hard' });
    expect(level(t.room)).toBe('easy');
  });
});
