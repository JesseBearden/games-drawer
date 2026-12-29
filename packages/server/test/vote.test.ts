import { describe, expect, it } from 'vitest';
import { PROPOSE_AGAIN_MS, READY_COUNTDOWN_MS, Rng, VOTE_MS, type GameId, type ServerMessage } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import { RoomManager } from '../src/manager';
import { BOT_TAKEOVER_MS, botPlays } from '../src/games/types';
import type { Conn, Room } from '../src/room';

/**
 * Switching games by vote (user, 2026-12-14): Switch game in a running game with friends takes only
 * you out to look at the games; from another game's page, Propose <game> asks everyone. More than
 * half Okay switches, no answer counts as Okay, a tie keeps the game, computers don't vote.
 */

class FakeConn implements Conn {
  sent: ServerMessage[] = [];
  closed = false;
  send(data: string | Buffer) {
    this.sent.push(JSON.parse(data.toString()));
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

/** Jesse starts Hearts on his own (the computers in the other seats), then friends join mid-game. */
function table(...friends: string[]) {
  return tableAt('hearts', ...friends);
}

/** The same, for another game. */
function tableAt(game: GameId, ...friends: string[]) {
  const { clock, mgr } = setup();
  const lookup = mgr.resolve({ kind: 'create-private', game, start: {} }, 'jesse');
  if (!lookup.ok) throw new Error(lookup.code);
  const room = lookup.room;
  const conns: Record<string, FakeConn> = { jesse: new FakeConn() };
  const r = room.join(conns.jesse, 'jesse', 'Jesse', 'phone');
  if (!r.ok) throw new Error(r.code);
  room.startAlone('jesse', game, {});
  room.sendWelcome('jesse', r);
  for (const name of friends) arrive(room, conns, name);
  return { clock, room, conns };
}

function arrive(room: Room, conns: Record<string, FakeConn>, name: string) {
  const session = name.toLowerCase();
  conns[session] = new FakeConn();
  const r = room.join(conns[session], session, name, 'phone');
  if (!r.ok) throw new Error(r.code);
  room.sendWelcome(session, r);
}

/** Jesse steps out of Hearts and proposes Spades. */
function proposeSpades(room: Room) {
  room.handle('jesse', { t: 'step-out' });
  room.handle('jesse', { t: 'propose', game: 'spades' });
}

const lastVote = (c: FakeConn) => c.of('vote').at(-1);

describe('stepping out of a running game', () => {
  it('your turns wait 20 seconds, then the computer plays them, as for someone who dropped out', () => {
    const conn = new FakeConn();
    const m = { session: 's', pid: 'p', alias: 'a', name: 'Jesse', color: 0, device: 'phone' as const, conn, awaySince: null, outSince: 1000 };
    expect(botPlays(m, 1000 + BOT_TAKEOVER_MS - 1)).toBe(false);
    expect(botPlays(m, 1000 + BOT_TAKEOVER_MS)).toBe(true);
    expect(botPlays({ ...m, outSince: null }, 10 ** 9)).toBe(false);
  });

  it('in Hearts, the computer passes for you 20 seconds after you stepped out, not before', () => {
    const { room, conns, clock } = table('Samantha');
    room.handle('jesse', { t: 'step-out' });
    const view = () => {
      const last = conns.samantha.of('g').filter((m) => m.m.t === 'hearts').at(-1);
      if (!last || last.m.t !== 'hearts') throw new Error('no Hearts view');
      return last.m.view;
    };
    expect(view().phase).toBe('passing');
    room.handle('samantha', { t: 'g', m: { t: 'pass', cards: view().cards.slice(0, 3) } });
    const until = (ms: number) => {
      for (const end = clock.now + ms; clock.now < end; ) {
        clock.now += 100;
        room.step();
      }
    };
    until(BOT_TAKEOVER_MS - 500);
    expect(view().phase).toBe('passing');
    until(5000);
    expect(view().phase).toBe('playing');
  });

  it('in Tanks, the computer drives your tank 20 seconds after you stepped out, and hands it back as you go back in (review 2026-12-15)', () => {
    const { room, clock } = tableAt('tanks', 'Samantha');
    const driver = () => room.tanks!.world.tanks.get(room.tanks!.tankIdOf('jesse')!)!.controller;
    const wait = (ms: number) => {
      for (const end = clock.now + ms; clock.now < end; ) {
        clock.now += 1000;
        room.housekeeping();
      }
    };
    room.handle('jesse', { t: 'step-out' });
    wait(BOT_TAKEOVER_MS - 1000);
    expect(driver()).toBe('human');
    wait(1000);
    expect(driver()).toBe('bot');
    // (Not at the next second's look: at once.)
    room.handle('jesse', { t: 'step-in' });
    expect(driver()).toBe('human');
    wait(5000);
    expect(driver()).toBe('human');
  });

  it('keeps you out through a dropped connection, and Back to the game sends it to draw', () => {
    const { room, conns } = table('Samantha');
    room.handle('jesse', { t: 'step-out' });
    room.disconnect('jesse', conns.jesse, 'network', true);
    conns.jesse = new FakeConn();
    const r = room.join(conns.jesse, 'jesse', 'Jesse', 'phone');
    if (!r.ok) throw new Error(r.code);
    room.sendWelcome('jesse', r);
    expect(conns.jesse.of('welcome')[0].out).toBe(true);
    conns.jesse.sent.length = 0;
    room.handle('jesse', { t: 'step-in' });
    expect(conns.jesse.sent[0]).toEqual({ t: 'game', game: 'hearts' });
    expect(conns.jesse.sent.some((m) => m.t === 'g')).toBe(true);
  });
});

describe('the vote to switch games', () => {
  it('switches with more than half Okay: everyone lands on Spades’ Game Setup', () => {
    const { room, conns } = table('Samantha', 'Penny');
    proposeSpades(room);
    room.handle('samantha', { t: 'answer', okay: true });
    room.handle('penny', { t: 'answer', okay: false });
    expect(room.game).toBeNull();
    expect(room.tableSetup().pick).toBe('spades');
    for (const c of Object.values(conns)) expect(lastVote(c)).toMatchObject({ vote: null, result: 'switch' });
    // The pick comes before the game's end, so pages go straight to Game Setup.
    const sent = conns.samantha.sent;
    const last = (f: (m: ServerMessage) => boolean) => sent.length - 1 - [...sent].reverse().findIndex(f);
    const picked = last((m) => m.t === 'table' && m.table.pick === 'spades');
    expect(picked).toBeLessThan(sent.length);
    expect(last((m) => m.t === 'game' && m.game === null)).toBeGreaterThan(picked);
  });

  it('a tie keeps the game (two people: the other must agree, or not answer)', () => {
    const two = table('Samantha');
    proposeSpades(two.room);
    two.room.handle('samantha', { t: 'answer', okay: false });
    expect(two.room.game?.id).toBe('hearts');
    expect(lastVote(two.conns.samantha)).toMatchObject({ vote: null, result: 'keep' });

    const four = table('Samantha', 'Penny', 'Judy');
    proposeSpades(four.room);
    four.room.handle('samantha', { t: 'answer', okay: true });
    four.room.handle('penny', { t: 'answer', okay: false });
    four.room.handle('judy', { t: 'answer', okay: false });
    expect(four.room.game?.id).toBe('hearts');
  });

  it('no answer counts as Okay, once the 15 seconds are up', () => {
    const { room, clock } = table('Samantha', 'Penny');
    proposeSpades(room);
    room.handle('penny', { t: 'answer', okay: false });
    clock.now += VOTE_MS - 1;
    room.housekeeping();
    expect(room.game?.id).toBe('hearts');
    clock.now += 1;
    room.housekeeping();
    expect(room.tableSetup().pick).toBe('spades');
  });

  it('the proposer counts as Okay from the start; computers don’t vote', () => {
    const { room, conns } = table('Samantha', 'Penny');
    proposeSpades(room);
    const vote = lastVote(conns.samantha)!.vote!;
    // Three people at a table of four seats: the computer in the fourth seat has no say.
    expect(vote.voters).toHaveLength(3);
    expect(vote.answers).toEqual({ [vote.by]: true });
    expect(vote).toMatchObject({ game: 'spades', ending: 'hearts', leftMs: VOTE_MS });
    // Jesse's Okay and Samantha's make two of three.
    room.handle('samantha', { t: 'answer', okay: true });
    room.handle('penny', { t: 'answer', okay: false });
    expect(room.tableSetup().pick).toBe('spades');
  });

  it('after most want to keep playing, the same person waits a minute; after Cancel (or closing their own sheet), not at all', () => {
    const { room, conns, clock } = table('Samantha');
    proposeSpades(room);
    room.handle('samantha', { t: 'answer', okay: false });
    expect(lastVote(conns.jesse)).toEqual({ t: 'vote', vote: null, result: 'keep', againInMs: PROPOSE_AGAIN_MS });
    expect(lastVote(conns.samantha)).toEqual({ t: 'vote', vote: null, result: 'keep' });
    clock.now += PROPOSE_AGAIN_MS - 1000;
    room.handle('jesse', { t: 'propose', game: 'spades' });
    expect(lastVote(conns.samantha)!.vote).toBeNull();
    // (A note to him alone, for his page to pop up: on his own Messages isn't shown.)
    expect(conns.jesse.of('chat').at(-1)?.msg).toMatchObject({ text: 'You can propose again in 1 second.', popFor: conns.jesse.of('welcome')[0].alias });
    expect(lastVote(conns.jesse)).toEqual({ t: 'vote', vote: null, againInMs: 1000 });
    clock.now += 1000;
    room.handle('jesse', { t: 'propose', game: 'spades' });
    expect(lastVote(conns.samantha)!.vote).not.toBeNull();
    room.handle('jesse', { t: 'withdraw' });
    expect(lastVote(conns.samantha)).toEqual({ t: 'vote', vote: null, result: 'cancel' });
    expect(lastVote(conns.jesse)).toEqual({ t: 'vote', vote: null, result: 'cancel' });
    expect(room.game?.id).toBe('hearts');
    room.handle('jesse', { t: 'propose', game: 'dominoes' });
    expect(lastVote(conns.samantha)!.vote?.game).toBe('dominoes');
  });

  it('at most 3 proposals a minute from one person, however each ended: then the first must be a minute old (review 2026-12-15)', () => {
    const { room, conns, clock } = table('Samantha');
    const start = clock.now;
    room.handle('jesse', { t: 'step-out' });
    for (const game of ['spades', 'dominoes', 'spades'] as const) {
      room.handle('jesse', { t: 'propose', game });
      expect(lastVote(conns.samantha)!.vote?.game).toBe(game);
      room.handle('jesse', { t: 'withdraw' });
      expect(lastVote(conns.jesse)).toEqual({ t: 'vote', vote: null, result: 'cancel' });
      clock.now += 5000;
    }
    // Each put a sheet over Samantha's game: a 4th waits.
    room.handle('jesse', { t: 'propose', game: 'dominoes' });
    expect(lastVote(conns.samantha)!.vote).toBeNull();
    expect(conns.jesse.of('chat').at(-1)?.msg).toMatchObject({ text: 'You can propose again in 45 seconds.', popFor: conns.jesse.of('welcome')[0].alias });
    expect(lastVote(conns.jesse)).toEqual({ t: 'vote', vote: null, againInMs: 45_000 });
    // (One turned down doesn't count.)
    clock.now = start + 60_000 - 1;
    room.handle('jesse', { t: 'propose', game: 'dominoes' });
    expect(lastVote(conns.samantha)!.vote).toBeNull();
    expect(conns.jesse.of('chat').at(-1)?.msg.text).toBe('You can propose again in 1 second.');
    clock.now += 1;
    room.handle('jesse', { t: 'propose', game: 'dominoes' });
    expect(lastVote(conns.samantha)!.vote?.game).toBe('dominoes');
  });

  it('closing the page and coming straight back is no way round it (review 2026-12-15)', () => {
    const { room, conns, clock } = table('Samantha');
    room.handle('jesse', { t: 'step-out' });
    for (let i = 0; i < 3; i++) {
      room.handle('jesse', { t: 'propose', game: 'spades' });
      expect(lastVote(conns.samantha)!.vote?.game).toBe('spades');
      room.disconnect('jesse', conns.jesse, 'network', true);
      expect(lastVote(conns.samantha)).toMatchObject({ vote: null, result: 'cancel' });
      conns.jesse = new FakeConn();
      const r = room.join(conns.jesse, 'jesse', 'Jesse', 'phone');
      if (!r.ok) throw new Error(r.code);
      room.sendWelcome('jesse', r);
      clock.now += 3000;
    }
    room.handle('jesse', { t: 'propose', game: 'spades' });
    expect(lastVote(conns.samantha)!.vote).toBeNull();
    expect(lastVote(conns.jesse)).toEqual({ t: 'vote', vote: null, againInMs: 51_000 });
  });

  it('only the proposer can cancel: anyone else closing the sheet leaves no answer, which is Okay', () => {
    const { room, conns, clock } = table('Samantha');
    proposeSpades(room);
    room.handle('samantha', { t: 'withdraw' });
    expect(lastVote(conns.samantha)!.vote).not.toBeNull();
    clock.now += VOTE_MS;
    room.housekeeping();
    expect(lastVote(conns.samantha)).toMatchObject({ vote: null, result: 'switch' });
    expect(room.tableSetup().pick).toBe('spades');
  });

  it('the proposer leaving the table ends it with no change', () => {
    const { room, conns } = table('Samantha', 'Penny');
    proposeSpades(room);
    room.handle('samantha', { t: 'answer', okay: true });
    room.handle('jesse', { t: 'leave' });
    expect(lastVote(conns.samantha)).toMatchObject({ vote: null, result: 'cancel' });
    expect(room.game?.id).toBe('hearts');
  });

  it('someone else leaving is dropped from the count', () => {
    const { room, conns } = table('Samantha', 'Penny');
    proposeSpades(room);
    room.handle('samantha', { t: 'answer', okay: false });
    room.disconnect('penny', conns.penny, 'left');
    // Penny gone: Jesse Okay and Samantha Keep playing, one each, is a tie.
    expect(room.game?.id).toBe('hearts');
    expect(lastVote(conns.samantha)).toMatchObject({ result: 'keep' });
  });

  it('someone arriving during it doesn’t vote', () => {
    const { room, conns } = table('Samantha');
    proposeSpades(room);
    arrive(room, conns, 'Penny');
    // Told it's running (Propose is off for them too), but not one of those who vote.
    const seen = lastVote(conns.penny)!.vote!;
    expect(seen.voters).not.toContain(conns.penny.of('welcome')[0].alias);
    room.handle('penny', { t: 'answer', okay: false });
    expect(lastVote(conns.samantha)!.vote).not.toBeNull();
    room.handle('samantha', { t: 'answer', okay: true });
    expect(room.tableSetup().pick).toBe('spades');
  });

  it('runs one at a time', () => {
    const { room, conns } = table('Samantha');
    proposeSpades(room);
    room.handle('samantha', { t: 'step-out' });
    room.handle('samantha', { t: 'propose', game: 'dominoes' });
    expect(lastVote(conns.jesse)!.vote?.game).toBe('spades');
  });

  it('isn’t held with one person here, or from inside the game, or between games', () => {
    const alone = table();
    proposeSpades(alone.room);
    expect(alone.conns.jesse.of('vote')).toHaveLength(0);

    const two = table('Samantha');
    two.room.handle('jesse', { t: 'propose', game: 'spades' });
    expect(two.conns.samantha.of('vote')).toHaveLength(0);

    two.room.handle('jesse', { t: 'lobby' });
    proposeSpades(two.room);
    expect(two.conns.samantha.of('vote')).toHaveLength(0);
  });

  it('with nobody else here to ask, it switches at once, and whoever’s phone had dropped comes back to it (2026-12-28)', () => {
    const { room, conns, clock } = table('Liz');
    room.disconnect('liz', conns.liz, 'network', true);
    room.handle('jesse', { t: 'step-out' });
    expect(room.game?.id).toBe('hearts');
    room.handle('jesse', { t: 'propose', game: 'spades', choices: { level: 'easy' } });
    expect(room.game).toBeNull();
    expect(conns.jesse.of('vote')).toHaveLength(0);
    // Picked and ready as after a vote, with the countdown for Liz to be back in time.
    expect(room.tableSetup()).toMatchObject({ pick: 'spades', level: 'easy', ready: [conns.jesse.of('welcome')[0].alias], startsInMs: READY_COUNTDOWN_MS });
    // (The pick is told before the game's end, so the page goes straight there.)
    expect(conns.jesse.sent.slice(-2)).toMatchObject([{ t: 'table', table: { pick: 'spades' } }, { t: 'game', game: null }]);
    arrive(room, conns, 'Liz');
    clock.now += READY_COUNTDOWN_MS;
    room.housekeeping();
    expect(room.game?.id).toBe('spades');
    expect(room.game!.seatOf!('liz')).not.toBeNull();
  });

  it('but not in the minute after they said Keep playing: a phone dropping doesn’t undo that (2026-12-28)', () => {
    const { room, conns, clock } = table('Liz');
    proposeSpades(room);
    room.handle('liz', { t: 'answer', okay: false });
    clock.now += 5000;
    room.disconnect('liz', conns.liz, 'network', true);
    room.handle('jesse', { t: 'propose', game: 'spades' });
    expect(room.game?.id).toBe('hearts');
    expect(conns.jesse.of('vote').slice(-1)[0]).toMatchObject({ vote: null, againInMs: PROPOSE_AGAIN_MS - 5000 });
    clock.now += PROPOSE_AGAIN_MS - 5000;
    room.handle('jesse', { t: 'propose', game: 'spades' });
    expect(room.tableSetup().pick).toBe('spades');
  });

  it('a game ended another way ends the vote too', () => {
    const { room, conns } = table('Samantha', 'Penny');
    proposeSpades(room);
    room.handle('penny', { t: 'lobby' });
    expect(lastVote(conns.samantha)).toMatchObject({ vote: null, result: 'cancel' });
    expect(room.game).toBeNull();
  });

  it('a game for fewer than are here now is called off, and the game goes on (review 2026-12-15)', () => {
    // (Klondike takes six, so a fifth can come in while it runs.)
    const { room, conns } = tableAt('klondike', 'Samantha', 'Penny', 'Judy');
    room.handle('jesse', { t: 'step-out' });
    room.handle('jesse', { t: 'propose', game: 'hearts' });
    expect(lastVote(conns.samantha)!.vote?.game).toBe('hearts');
    // A fifth person arrives during it.
    conns.penny2 = new FakeConn();
    const r = room.join(conns.penny2, 'penny2', 'Penny', 'phone');
    if (!r.ok) throw new Error(r.code);
    room.sendWelcome('penny2', r);
    for (const who of ['samantha', 'penny', 'judy']) room.handle(who, { t: 'answer', okay: true });
    // Most said Okay, but Hearts can't start with five: nobody is left waiting on its page.
    expect(room.game?.id).toBe('klondike');
    expect(room.tableSetup().pick).toBeNull();
    for (const c of Object.values(conns)) expect(lastVote(c)).toMatchObject({ vote: null, result: 'cancel' });
    expect(conns.samantha.of('chat').at(-1)!.msg.text).toBe('Hearts is for up to 4, and there are 5 here.');
  });

  it('a phone dropping doesn’t end it: it runs its 15 seconds, then switches with the countdown, so they can come back in time (review 2026-12-15, 2026-12-28)', () => {
    const { room, conns, clock } = table('Samantha');
    proposeSpades(room);
    clock.now += 5000;
    room.disconnect('samantha', conns.samantha, 'network', true);
    // Jesse is the only one left to count, and his sheet says so, but Hearts goes on until the time's up.
    expect(lastVote(conns.jesse)!.vote).toMatchObject({ voters: [conns.jesse.of('welcome')[0].alias], leftMs: VOTE_MS - 5000 });
    clock.now += VOTE_MS - 5001;
    room.housekeeping();
    expect(room.game?.id).toBe('hearts');
    clock.now += 1;
    room.housekeeping();
    // Spades is picked and he's ready, but it doesn't start at once with everyone here ready. The
    // countdown is for a phone that has dropped.
    expect(room.game).toBeNull();
    expect(room.tableSetup()).toMatchObject({ pick: 'spades', startsInMs: READY_COUNTDOWN_MS });
    arrive(room, conns, 'Samantha');
    clock.now += READY_COUNTDOWN_MS;
    room.housekeeping();
    expect(room.game?.id).toBe('spades');
    expect(room.game!.seatOf!('samantha')).not.toBeNull();
  });

  it('with a phone dropped, the last answer still to come ends it, and so does someone leaving', () => {
    const a = table('Samantha', 'Penny');
    proposeSpades(a.room);
    a.room.disconnect('penny', a.conns.penny, 'network', true);
    a.room.housekeeping();
    expect(a.room.game?.id).toBe('hearts');
    a.room.handle('samantha', { t: 'answer', okay: true });
    expect(a.room.tableSetup().pick).toBe('spades');

    const b = table('Samantha', 'Penny');
    proposeSpades(b.room);
    b.room.disconnect('penny', b.conns.penny, 'network', true);
    b.room.handle('samantha', { t: 'leave' });
    // Over at once, and the countdown still runs, for Penny.
    expect(b.room.tableSetup()).toMatchObject({ pick: 'spades', startsInMs: READY_COUNTDOWN_MS });
  });

  it('a phone dropping can leave a tie, which keeps the game at once, as someone leaving does', () => {
    const { room, conns } = table('Samantha', 'Penny');
    proposeSpades(room);
    room.handle('samantha', { t: 'answer', okay: false });
    room.disconnect('penny', conns.penny, 'network', true);
    expect(room.game?.id).toBe('hearts');
    expect(lastVote(conns.samantha)).toMatchObject({ vote: null, result: 'keep' });
  });

  it('the house’s Wi-Fi going never ends the game, whoever drops first and whatever they’d said (2026-12-28)', () => {
    const everyOrder = (a: string[]): string[][] => (a.length < 2 ? [a] : a.flatMap((x, i) => everyOrder([...a.slice(0, i), ...a.slice(i + 1)]).map((rest) => [x, ...rest])));
    const orders = everyOrder(['jesse', 'samantha', 'penny', 'judy']);
    expect(orders).toHaveLength(24);
    const said = [undefined, true, false];
    // (With all three having answered, the vote is over already.)
    const answers = said.flatMap((s) => said.flatMap((p) => said.map((j) => ({ samantha: s, penny: p, judy: j })))).filter((a) => Object.values(a).includes(undefined));
    // (The first just after it started; the second as its time runs out, before the next second's look.)
    for (const at of [1000, VOTE_MS]) {
      for (const order of orders) {
        for (const answered of answers) {
          const { room, conns, clock } = table('Samantha', 'Penny', 'Judy');
          const game = room.game;
          proposeSpades(room);
          for (const [who, okay] of Object.entries(answered)) if (okay !== undefined) room.handle(who, { t: 'answer', okay });
          clock.now += at;
          for (const who of order) {
            room.disconnect(who, conns[who], 'disconnect', true);
            if (at < VOTE_MS) room.housekeeping();
          }
          const how = `${order.join(', ')} ${JSON.stringify(answered)} at ${at}`;
          expect(room.game, how).toBe(game);
          // Nothing is left of the vote to end it later, or for whoever comes back.
          clock.now += VOTE_MS;
          room.housekeeping();
          for (const name of ['Judy', 'Jesse']) arrive(room, conns, name);
          room.housekeeping();
          expect(room.game, how).toBe(game);
          expect(conns.jesse.of('vote'), how).toHaveLength(0);
        }
      }
    }
  });
});
