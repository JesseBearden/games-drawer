import { describe, expect, it } from 'vitest';
import { parseClientMessage, PUZZLE_IMAGES, Rng, type ServerMessage } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import { RoomManager } from '../src/manager';
import { TABLE_ACTS, type Conn, type Room } from '../src/room';

/**
 * The way in (user, 2026-12-14): you look around and play on your own before anyone asks your
 * name. A table opens on the server only on Start or Invite; a made-up name never reaches anyone.
 */

class FakeConn implements Conn {
  sent: ServerMessage[] = [];
  closed = false;
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
  }
  of<T extends ServerMessage['t']>(t: T) {
    return this.sent.filter((m): m is Extract<ServerMessage, { t: T }> => m.t === t);
  }
}

function setup() {
  const clock = { now: 1_000_000 };
  const rng = new Rng(7);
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

/** Open a table as server.ts does: join, maybe start alone, then the welcome. */
function open(mgr: RoomManager, session: string, name: string, madeUp: boolean, start?: { game: 'hearts' | 'spider' | 'mahjong'; choices: Record<string, unknown> }) {
  const req = start ? { kind: 'create-private' as const, game: start.game, start: start.choices } : { kind: 'create-private' as const };
  const lookup = mgr.resolve(req, session);
  if (!lookup.ok) throw new Error(lookup.code);
  const conn = new FakeConn();
  const r = lookup.room.join(conn, session, name, 'phone', undefined, madeUp);
  if (!r.ok) throw new Error(r.code);
  if (start) lookup.room.startAlone(session, start.game, start.choices);
  lookup.room.sendWelcome(session, r);
  return { room: lookup.room, conn };
}

function join(room: Room, session: string, name: string) {
  const conn = new FakeConn();
  const r = room.join(conn, session, name, 'phone');
  if (r.ok) room.sendWelcome(session, r);
  return { r, conn };
}

const lines = (conn: FakeConn) => conn.of('chat').map((m) => m.msg.text);

describe('the way in: Start on a game’s page, on your own', () => {
  it('opens the table with the game already on, in the welcome, with computers in the empty seats', () => {
    const { mgr } = setup();
    const { conn } = open(mgr, 'me', 'Ace Pancake', true, { game: 'hearts', choices: {} });
    const welcome = conn.of('welcome')[0];
    expect(welcome.game).toBe('hearts');
    expect(welcome.table.pick).toBeNull();
    // The game's own start-up message follows the welcome.
    expect(conn.sent.findIndex((m) => m.t === 'g')).toBeGreaterThan(conn.sent.findIndex((m) => m.t === 'welcome'));
  });

  it('starts with the page’s choices: Spider’s suits, Mahjong’s type', () => {
    const { mgr } = setup();
    const spider = open(mgr, 'a', 'Jesse', false, { game: 'spider', choices: { spider: 4 } });
    expect(spider.room.game?.id).toBe('spider');
    expect(JSON.stringify(spider.conn.sent.filter((m) => m.t === 'g'))).toContain('"suits":4');
    const mahjong = open(mgr, 'b', 'Penny', false, { game: 'mahjong', choices: { mahjong: { points: true, full: true } } });
    expect(mahjong.room.game?.id).toBe('mahjong');
    expect(mahjong.room.tableSetup().mahjong).toEqual({ points: true, full: true, learning: false });
  });

  it('starts again from the table already open (after Invite), but only while you’re on your own', () => {
    const { mgr } = setup();
    const { room } = open(mgr, 'me', 'Jesse', false);
    expect(room.game).toBeNull();
    join(room, 'sam', 'Samantha');
    room.handle('me', { t: 'start', game: 'hearts', choices: {} });
    expect(room.game).toBeNull();
    room.handle('sam', { t: 'leave' });
    room.handle('me', { t: 'start', game: 'hearts', choices: {} });
    expect(room.game?.id).toBe('hearts');
  });

  it('Start is a table change too: a script looping it on a puzzle that won’t start is cut off (review 2026-12-15)', async () => {
    const { mgr } = setup();
    const { room, conn } = open(mgr, 'me', 'Jesse', false);
    const gone = { t: 'start' as const, game: 'jigsaw' as const, choices: { jigsaw: { image: PUZZLE_IMAGES[0].id, pieces: 6, resume: 'abcdefgh01234567' } } };
    // Each Start begins the game, finds the save gone and ends it at once: log lines every time.
    room.handle('me', gone);
    await new Promise((r) => setTimeout(r, 0));
    expect(room.game).toBeNull();
    for (let i = 0; i < 100; i++) room.handle('me', gone);
    expect(conn.of('game').filter((m) => m.game === 'jigsaw').length).toBeLessThanOrEqual(TABLE_ACTS.max);
    expect(lines(conn).filter((t) => t.includes('a lot of changes'))).toHaveLength(1);
  });

  it('reads start and its choices from a hello, and turns away choices that aren’t real', () => {
    const hello = (room: unknown) => parseClientMessage(JSON.stringify({ t: 'hello', v: 5, session: null, name: 'Jesse', device: 'phone', room, madeUp: true }));
    expect(hello({ kind: 'create-private', game: 'spider', start: { spider: 2 } })).toMatchObject({ madeUp: true, room: { kind: 'create-private', game: 'spider', start: { spider: 2 } } });
    expect(hello({ kind: 'create-private', game: 'spider', start: { spider: 3 } })).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'start', game: 'hearts', choices: { players: 9 } }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'pick', game: 'river', choices: { players: 2, river: 3 } }))).toEqual({ t: 'pick', game: 'river', choices: { players: 2, river: 3 } });
  });
});

describe('the way in: a made-up name never reaches anyone', () => {
  it('a table where nobody has chosen a name can’t be joined, and the join page says it has closed', () => {
    const { mgr } = setup();
    const { room } = open(mgr, 'me', 'Ace Pancake', true);
    expect(room.tableInfo(null)).toEqual({ ok: false, reason: 'closed' });
    const { r } = join(room, 'sam', 'Samantha');
    expect(r.ok).toBe(false);
  });

  it('names nobody: no lines with the made-up name, and no invite from it', () => {
    const { mgr } = setup();
    const { room, conn } = open(mgr, 'me', 'Ace Pancake', true);
    room.handle('me', { t: 'start', game: 'hearts', choices: {} });
    room.handle('me', { t: 'lobby' });
    room.handle('me', { t: 'invite', for: null });
    expect(lines(conn).join(' ')).not.toContain('Ace Pancake');
    expect(conn.of('invite')).toHaveLength(0);
  });

  it('choosing a name says nothing (nobody saw the other), and then the table can be joined', () => {
    const { mgr, clock } = setup();
    const { room, conn } = open(mgr, 'me', 'Ace Pancake', true);
    clock.now += 60_000;
    room.handle('me', { t: 'name', name: 'Jesse' });
    expect(lines(conn).join(' ')).not.toContain('is now');
    expect(conn.of('name').at(-1)?.name).toBe('Jesse');
    const info = room.tableInfo(null);
    expect(info.ok && info.from).toBe('Jesse');
    const sam = join(room, 'sam', 'Samantha');
    expect(sam.r.ok).toBe(true);
    expect(lines(sam.conn).join(' ')).not.toContain('Ace Pancake');
  });

  it('a game’s lines naming the made-up name aren’t kept for whoever comes later', () => {
    const { mgr, clock } = setup();
    const { room, conn } = open(mgr, 'me', 'Ace Pancake', true);
    room.handle('me', { t: 'start', game: 'jigsaw', choices: { jigsaw: { image: PUZZLE_IMAGES[0].id, pieces: 6 } } });
    // (Jigsaw's own lines leave a made-up name out altogether now: review 2026-12-15.)
    expect(lines(conn).join(' ')).not.toContain('Ace Pancake');
    clock.now += 60_000;
    room.handle('me', { t: 'name', name: 'Jesse' });
    room.handle('me', { t: 'g', m: { t: 'pz-tidy' } });
    const sam = join(room, 'sam', 'Samantha');
    const told = [...(sam.conn.of('welcome')[0]?.chat ?? []).map((m) => m.text), ...lines(sam.conn)].join(' ');
    expect(told).not.toContain('Ace Pancake');
    expect(told).toContain('Jesse tidied up the loose pieces.');
  });

  it('Jigsaw’s lines leave a made-up name out: none for what you did, and a refusal without it, popping up for you (review 2026-12-15)', async () => {
    const { mgr, clock } = setup();
    const { room, conn } = open(mgr, 'me', 'Ace Pancake', true);
    const alias = conn.of('welcome')[0].alias;
    room.handle('me', { t: 'start', game: 'jigsaw', choices: { jigsaw: { image: PUZZLE_IMAGES[0].id, pieces: 6 } } });
    room.handle('me', { t: 'g', m: { t: 'pz-tidy' } });
    room.handle('me', { t: 'g', m: { t: 'pz-setup' } });
    expect(lines(conn)).toEqual([]);
    // Continue on a save that's gone: said without the name, for your page to pop up (on your
    // own Messages isn't shown).
    clock.now += 5000;
    room.handle('me', { t: 'start', game: 'jigsaw', choices: { jigsaw: { image: PUZZLE_IMAGES[0].id, pieces: 6, resume: 'abcdefgh01234567' } } });
    await new Promise((r) => setTimeout(r, 0));
    expect(conn.of('chat').at(-1)!.msg).toMatchObject({ text: "That puzzle isn't saved any more.", system: true, popFor: alias });
    expect(lines(conn).join(' ')).not.toContain('Ace Pancake');
  });

  it('a photo added while your name is made up never carries it, and its title follows your name (review 2026-12-15)', () => {
    const { mgr, clock } = setup();
    const { room, conn } = open(mgr, 'me', 'Ace Pancake', true);
    const titles = (c: FakeConn) => c.of('photos').at(-1)!.photos.map((p) => p.title);
    room.addPhoto('me', { id: 'AAAAAAAAAAAAAAAAAAAAAA', jpeg: Buffer.alloc(0), width: 900, height: 600 });
    // ("Your photo" is the picker's tile that adds one.)
    expect(titles(conn)).toEqual(['Photo you added']);
    // A puzzle of it, started now, is called after the name he chooses too.
    room.handle('me', { t: 'start', game: 'jigsaw', choices: { jigsaw: { image: 'photo-AAAAAAAAAAAAAAAAAAAAAA', pieces: 6 } } });
    clock.now += 60_000;
    room.handle('me', { t: 'name', name: 'Jesse' });
    expect(titles(conn)).toEqual(['Jesse’s photo']);
    const sam = join(room, 'sam', 'Samantha');
    expect(titles(sam.conn)).toEqual(['Jesse’s photo']);
    const puzzle = sam.conn.sent.flatMap((m) => (m.t === 'g' && m.m.t === 'pz-state' ? [m.m.state] : [])).at(-1);
    expect(puzzle?.title).toBe('Jesse’s photo');
    // A rename: everyone's picker hears the new one, and it's kept once he's left.
    clock.now += 60_000;
    room.handle('me', { t: 'name', name: 'Jess' });
    expect(titles(sam.conn)).toEqual(['Jess’s photo']);
    room.handle('me', { t: 'leave' });
    const penny = join(room, 'penny', 'Penny');
    expect(titles(penny.conn)).toEqual(['Jess’s photo']);
    for (const c of [sam.conn, penny.conn]) expect(JSON.stringify(c.sent)).not.toContain('Ace Pancake');
  });

  it('a photo whose adder left before choosing a name is just "A photo"', () => {
    const { mgr } = setup();
    const { room } = open(mgr, 'me', 'Ace Pancake', true);
    room.addPhoto('me', { id: 'AAAAAAAAAAAAAAAAAAAAAA', jpeg: Buffer.alloc(0), width: 900, height: 600 });
    room.handle('me', { t: 'leave' });
    const sam = join(room, 'sam', 'Samantha');
    expect(sam.conn.of('photos').at(-1)!.photos.map((p) => p.title)).toEqual(['A photo']);
  });

  it('a name the table turns down says so (refused), and a made-up name is still the one it has', () => {
    const { mgr } = setup();
    const { room, conn } = open(mgr, 'me', 'Ace Pancake', true);
    room.handle('me', { t: 'name', name: '!!!' });
    expect(conn.of('name').at(-1)).toEqual({ t: 'name', name: 'Ace Pancake', refused: true });
    expect(room.tableInfo(null)).toEqual({ ok: false, reason: 'closed' });
  });

  it('choosing a name in Invite doesn’t hold up a quick correction (only the 2 s every name check has)', () => {
    const { mgr, clock } = setup();
    const { room, conn } = open(mgr, 'me', 'Ace Pancake', true);
    room.handle('me', { t: 'name', name: 'Jes' });
    clock.now += 2500;
    room.handle('me', { t: 'name', name: 'Jesse' });
    expect(conn.of('name').at(-1)).toEqual({ t: 'name', name: 'Jesse' });
    // A second change is a rename: the usual wait after it (`wait`: the Your name sheet says to
    // wait, not that the name isn't allowed).
    clock.now += 2500;
    room.handle('me', { t: 'name', name: 'Jessie' });
    expect(conn.of('name').at(-1)).toEqual({ t: 'name', name: 'Jesse', refused: true, wait: true });
  });

  it('a chosen name opens a table as before: the join page names you', () => {
    const { mgr } = setup();
    const { room } = open(mgr, 'me', 'Jesse', false);
    const info = room.tableInfo(null);
    expect(info.ok && info.people).toEqual(['Jesse']);
  });
});

describe('the way in: the first friend to arrive', () => {
  it('whoever was here hears "Samantha is here." before the new list of who’s here (the arrival sheet counts on it)', () => {
    const { mgr } = setup();
    const { room, conn } = open(mgr, 'me', 'Jesse', false);
    conn.sent.length = 0;
    join(room, 'sam', 'Samantha');
    const arrive = conn.sent.findIndex((m) => m.t === 'chat' && m.msg.notice?.kind === 'arrive');
    const members = conn.sent.findIndex((m) => m.t === 'members' && m.members.length === 2);
    expect(conn.sent[arrive]).toMatchObject({ msg: { text: 'Samantha is here.' } });
    expect(arrive).toBeGreaterThanOrEqual(0);
    expect(members).toBeGreaterThan(arrive);
  });
});
