import { describe, expect, it } from 'vitest';
import { parseClientMessage, Rng, SWAP_AGAIN_MS, SWAP_ASK_GAP_MS, SWAP_ASK_MS, type ServerMessage } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import { RoomManager } from '../src/manager';
import { SWAP_REASK_MS, type Conn, type Room } from '../src/room';

/**
 * Asking to swap seats (user, 2026-12-15): tap someone's seat on a game's page, and they get Swap
 * seats or Stay here.
 */

class FakeConn implements Conn {
  sent: ServerMessage[] = [];
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {}
  of<T extends ServerMessage['t']>(t: T) {
    return this.sent.filter((m): m is Extract<ServerMessage, { t: T }> => m.t === t);
  }
}

type Who = 'Jesse' | 'Samantha' | 'Penny' | 'Judy';

/**
 * A table of `names`, seated as people arrive: Jesse 0, Samantha 2 (across from him), Penny 1, Judy 3.
 */
function table(names: Who[] = ['Jesse', 'Samantha', 'Penny', 'Judy']) {
  const clock = { now: 1_000_000 };
  const rng = new Rng(5);
  const mgr = new RoomManager({
    now: () => clock.now,
    log: new MemoryLog(),
    moderator: new ChatModerator(),
    emptyRoomMs: 60_000,
    maxPrivateRooms: 10,
    chatHistorySize: 20,
    randomInt: (n) => rng.int(0, n - 1),
  });
  let room: Room | null = null;
  const conns = {} as Record<Who, FakeConn>;
  for (const name of names) {
    const session = `session-${name.toLowerCase()}`;
    const lookup = mgr.resolve(room ? { kind: 'private', code: room.code } : { kind: 'create-private' }, session);
    if (!lookup.ok) throw new Error(lookup.code);
    room = lookup.room;
    const conn = new FakeConn();
    const r = room.join(conn, session, name, 'desktop');
    if (!r.ok) throw new Error(r.code);
    room.sendWelcome(session, r);
    conns[name] = conn;
  }
  const r = room!;
  const session = (who: Who) => `session-${who.toLowerCase()}`;
  const alias = (who: Who) => r.players.get(session(who))!.alias;
  const seatOf = (who: Who) => r.tableSetup().seats.indexOf(alias(who));
  const ask = (by: Who, to: Who, game = 'hearts' as const) => r.handle(session(by), { t: 'swap-ask', to: alias(to), game });
  const answer = (who: Who, swap: boolean) => r.handle(session(who), { t: 'swap-answer', swap });
  const swaps = (who: Who) => conns[who].of('swap');
  const last = (who: Who) => swaps(who).at(-1);
  const wait = (ms: number) => {
    clock.now += ms;
    r.housekeeping();
  };
  return { mgr, clock, room: r, conns, session, alias, seatOf, ask, answer, swaps, last, wait };
}

describe('asking to swap seats', () => {
  it('Swap seats: the two change places, keep their I’m ready, and Messages says so', () => {
    const t = table();
    expect([t.seatOf('Jesse'), t.seatOf('Samantha'), t.seatOf('Penny'), t.seatOf('Judy')]).toEqual([0, 2, 1, 3]);
    // Jesse picks Hearts for everyone: he's ready.
    t.room.handle(t.session('Jesse'), { t: 'pick', game: 'hearts' });
    expect(t.room.tableSetup().ready).toEqual([t.alias('Jesse')]);
    t.ask('Jesse', 'Penny');
    const ask = { by: t.alias('Jesse'), to: t.alias('Penny'), game: 'hearts' };
    // Only the two of them hear of it.
    expect(t.last('Jesse')).toEqual({ t: 'swap', ask });
    expect(t.last('Penny')).toEqual({ t: 'swap', ask });
    expect(t.swaps('Samantha')).toEqual([]);
    expect(t.swaps('Judy')).toEqual([]);
    t.answer('Penny', true);
    expect([t.seatOf('Jesse'), t.seatOf('Penny')]).toEqual([1, 0]);
    expect(t.room.tableSetup().ready).toEqual([t.alias('Jesse')]);
    expect(t.room.chatHistory.at(-1)!.text).toBe('Jesse and Penny swapped seats.');
    expect(t.last('Jesse')).toEqual({ t: 'swap', ask: null, ended: 'swapped', with: t.alias('Penny') });
    expect(t.last('Penny')).toEqual({ t: 'swap', ask: null });
    // Answered: a second answer does nothing.
    t.answer('Penny', true);
    expect([t.seatOf('Jesse'), t.seatOf('Penny')]).toEqual([1, 0]);
  });

  it('works at a table with empty seats too', () => {
    const t = table(['Jesse', 'Samantha']);
    t.ask('Samantha', 'Jesse', 'dominoes' as never);
    t.answer('Jesse', true);
    expect([t.seatOf('Jesse'), t.seatOf('Samantha')]).toEqual([2, 0]);
  });

  it('Stay here: nothing moves, the asker is told, and can’t ask the same person again for a while', () => {
    const t = table();
    t.ask('Jesse', 'Penny');
    t.answer('Penny', false);
    expect([t.seatOf('Jesse'), t.seatOf('Penny')]).toEqual([0, 1]);
    expect(t.last('Jesse')).toEqual({ t: 'swap', ask: null, ended: 'stay', with: t.alias('Penny') });
    expect(t.last('Penny')).toEqual({ t: 'swap', ask: null });
    // Again soon after: turned down, and Penny hears nothing.
    t.wait(SWAP_ASK_GAP_MS);
    const before = t.swaps('Penny').length;
    t.ask('Jesse', 'Penny');
    expect(t.last('Jesse')).toEqual({ t: 'swap', ask: null, ended: 'again', with: t.alias('Penny') });
    expect(t.swaps('Penny')).toHaveLength(before);
    // Someone else can still ask her, and Jesse can ask someone else.
    t.ask('Judy', 'Penny');
    expect(t.last('Penny')!.ask).toMatchObject({ by: t.alias('Judy') });
    t.ask('Jesse', 'Samantha');
    expect(t.last('Samantha')!.ask).toMatchObject({ by: t.alias('Jesse') });
    // Later, he can ask her again.
    t.answer('Penny', false);
    t.answer('Samantha', false);
    t.wait(SWAP_AGAIN_MS);
    t.ask('Jesse', 'Penny');
    expect(t.last('Penny')!.ask).toMatchObject({ by: t.alias('Jesse') });
  });

  it('taking the ask back ends it for both', () => {
    const t = table();
    t.ask('Jesse', 'Penny');
    t.room.handle(t.session('Jesse'), { t: 'swap-withdraw' });
    expect(t.last('Penny')).toEqual({ t: 'swap', ask: null });
    expect(t.last('Jesse')).toMatchObject({ ask: null, ended: 'off' });
    t.answer('Penny', true);
    expect([t.seatOf('Jesse'), t.seatOf('Penny')]).toEqual([0, 1]);
    // (Only the asker can take it back.)
    t.wait(SWAP_REASK_MS);
    t.ask('Jesse', 'Penny');
    t.room.handle(t.session('Penny'), { t: 'swap-withdraw' });
    expect(t.last('Penny')!.ask).not.toBeNull();
  });

  it('ends when either of them leaves or drops out', () => {
    const t = table();
    t.ask('Jesse', 'Penny');
    t.room.disconnect(t.session('Penny'), t.conns.Penny, 'disconnect');
    expect(t.last('Jesse')).toMatchObject({ ask: null, ended: 'off' });
    t.wait(SWAP_ASK_GAP_MS);
    t.ask('Samantha', 'Judy');
    t.room.disconnect(t.session('Samantha'), t.conns.Samantha, 'left');
    expect(t.last('Judy')).toEqual({ t: 'swap', ask: null });
    // Someone away can't be asked.
    t.wait(SWAP_ASK_GAP_MS);
    const before = t.swaps('Jesse').length;
    t.ask('Jesse', 'Penny');
    expect(t.swaps('Jesse')).toHaveLength(before);
  });

  it('ends when either of them moves seat, the pick changes, or the game starts', () => {
    const t = table(['Jesse', 'Samantha', 'Penny']);
    t.ask('Jesse', 'Penny');
    t.room.handle(t.session('Penny'), { t: 'sit', seat: 3 });
    expect(t.last('Jesse')).toMatchObject({ ask: null, ended: 'off' });
    // (Asking her again waits SWAP_REASK_MS, however the last ask ended.)
    t.wait(SWAP_REASK_MS);
    t.ask('Jesse', 'Penny');
    expect(t.last('Penny')!.ask).not.toBeNull();
    t.room.handle(t.session('Samantha'), { t: 'pick', game: 'spades' });
    expect(t.last('Penny')).toEqual({ t: 'swap', ask: null });
    // (Samantha this time: Penny was asked a moment ago, and Spades' countdown is running.)
    t.wait(SWAP_ASK_GAP_MS);
    t.ask('Jesse', 'Samantha');
    expect(t.last('Samantha')!.ask).not.toBeNull();
    for (const who of ['Jesse', 'Samantha', 'Penny'] as const) t.room.handle(t.session(who), { t: 'ready', ready: true });
    expect(t.room.game?.id).toBe('spades');
    expect(t.last('Samantha')).toEqual({ t: 'swap', ask: null });
    expect(t.last('Jesse')).toMatchObject({ ask: null });
    // Not during a game.
    t.wait(SWAP_ASK_GAP_MS);
    const before = t.swaps('Penny').length;
    t.ask('Jesse', 'Penny');
    expect(t.swaps('Penny')).toHaveLength(before);
  });

  it('ends after 30 seconds with no answer', () => {
    const t = table();
    t.ask('Jesse', 'Penny');
    t.wait(SWAP_ASK_MS - 1000);
    expect(t.last('Penny')!.ask).not.toBeNull();
    t.wait(1000);
    expect(t.last('Penny')).toEqual({ t: 'swap', ask: null });
    expect(t.last('Jesse')).toEqual({ t: 'swap', ask: null, ended: 'timeout', with: t.alias('Penny') });
  });

  it('one ask each: someone in another ask is busy, and a new ask takes the place of your last', () => {
    const t = table();
    t.ask('Jesse', 'Penny');
    // Penny is being asked, and Jesse is asking: neither can be asked now.
    t.ask('Judy', 'Penny');
    expect(t.last('Judy')).toEqual({ t: 'swap', ask: null, ended: 'busy', with: t.alias('Penny') });
    t.wait(SWAP_ASK_GAP_MS);
    t.ask('Judy', 'Jesse');
    expect(t.last('Judy')).toEqual({ t: 'swap', ask: null, ended: 'busy', with: t.alias('Jesse') });
    // Penny, being asked, answers first.
    const before = t.swaps('Judy').length;
    t.ask('Penny', 'Judy');
    expect(t.swaps('Judy')).toHaveLength(before);
    // Jesse asks Samantha instead: Penny's sheet goes.
    t.wait(SWAP_ASK_GAP_MS);
    t.ask('Jesse', 'Samantha');
    expect(t.last('Penny')).toEqual({ t: 'swap', ask: null });
    expect(t.last('Samantha')!.ask).toMatchObject({ by: t.alias('Jesse'), to: t.alias('Samantha') });
    t.answer('Penny', true);
    expect(t.seatOf('Penny')).toBe(1);
  });

  it('turned down, the ask you have open stays open on your page; a second tap on the same seat is nothing new (review 2026-12-15)', () => {
    const t = table();
    t.ask('Judy', 'Samantha');
    t.ask('Jesse', 'Penny');
    const mine = { by: t.alias('Jesse'), to: t.alias('Penny'), game: 'hearts' };
    // A second tap on Penny's seat, before the ask came back: nothing said, nothing turned down.
    const before = t.swaps('Jesse').length;
    t.ask('Jesse', 'Penny');
    expect(t.swaps('Jesse')).toHaveLength(before);
    // Samantha's seat straight after: too soon, and she's busy later. Each time Jesse's page is
    // told why, and still has his ask to Penny (it shows on her seat, and he can take it back).
    t.ask('Jesse', 'Samantha');
    expect(t.last('Jesse')).toEqual({ t: 'swap', ask: mine, ended: 'wait', with: t.alias('Samantha') });
    t.wait(SWAP_ASK_GAP_MS);
    t.ask('Jesse', 'Samantha');
    expect(t.last('Jesse')).toEqual({ t: 'swap', ask: mine, ended: 'busy', with: t.alias('Samantha') });
    expect(t.last('Penny')).toEqual({ t: 'swap', ask: mine });
    // Penny's Swap seats moves him, as his page said it would.
    t.answer('Penny', true);
    expect(t.last('Jesse')).toEqual({ t: 'swap', ask: null, ended: 'swapped', with: t.alias('Penny') });
    expect([t.seatOf('Jesse'), t.seatOf('Penny')]).toEqual([1, 0]);
  });

  it('at most one ask every few seconds from each person', () => {
    const t = table();
    t.ask('Jesse', 'Penny');
    t.room.handle(t.session('Jesse'), { t: 'swap-withdraw' });
    t.ask('Jesse', 'Samantha');
    expect(t.last('Jesse')).toEqual({ t: 'swap', ask: null, ended: 'wait', with: t.alias('Samantha') });
    expect(t.swaps('Samantha')).toEqual([]);
    t.wait(SWAP_ASK_GAP_MS);
    t.ask('Jesse', 'Samantha');
    expect(t.last('Samantha')!.ask).not.toBeNull();
  });

  it('asking, taking it back and asking again doesn’t pop the same person’s sheet up every few seconds (review 2026-12-15)', () => {
    const t = table();
    const popped = () => t.swaps('Penny').filter((m) => m.ask).length;
    t.ask('Jesse', 'Penny');
    t.room.handle(t.session('Jesse'), { t: 'swap-withdraw' });
    expect(t.last('Penny')).toEqual({ t: 'swap', ask: null });
    for (let i = 0; i < 3; i++) {
      t.wait(SWAP_ASK_GAP_MS);
      t.ask('Jesse', 'Penny');
      expect(t.last('Jesse')).toEqual({ t: 'swap', ask: null, ended: 'wait', with: t.alias('Penny') });
      t.room.handle(t.session('Jesse'), { t: 'swap-withdraw' });
    }
    expect(popped()).toBe(1);
    // Nor does asking someone else in between (it takes the place of the ask to Penny).
    t.ask('Jesse', 'Samantha');
    expect(t.last('Samantha')!.ask).toMatchObject({ by: t.alias('Jesse') });
    t.wait(SWAP_ASK_GAP_MS);
    t.ask('Jesse', 'Penny');
    expect(t.last('Jesse')).toMatchObject({ ended: 'wait', with: t.alias('Penny') });
    expect(popped()).toBe(1);
    // A while after he last asked her, he can again.
    t.wait(SWAP_REASK_MS - 4 * SWAP_ASK_GAP_MS);
    t.ask('Jesse', 'Penny');
    expect(t.last('Penny')!.ask).toMatchObject({ by: t.alias('Jesse') });
    expect(popped()).toBe(2);
  });

  it('moving seat between asks doesn’t get round it either', () => {
    const t = table(['Jesse', 'Samantha', 'Penny']);
    t.ask('Jesse', 'Penny');
    t.room.handle(t.session('Jesse'), { t: 'sit', seat: 3 });
    expect(t.last('Penny')).toEqual({ t: 'swap', ask: null });
    t.wait(SWAP_ASK_GAP_MS);
    t.ask('Jesse', 'Penny');
    expect(t.last('Jesse')).toMatchObject({ ended: 'wait', with: t.alias('Penny') });
    expect(t.swaps('Penny').filter((m) => m.ask)).toHaveLength(1);
  });

  it('only between people sitting at the table, for a game played in seats', () => {
    const t = table();
    const nothing = (fn: () => void) => {
      const counts = (['Jesse', 'Samantha', 'Penny', 'Judy'] as const).map((w) => t.swaps(w).length);
      fn();
      expect((['Jesse', 'Samantha', 'Penny', 'Judy'] as const).map((w) => t.swaps(w).length)).toEqual(counts);
    };
    nothing(() => t.ask('Jesse', 'Jesse'));
    nothing(() => t.ask('Jesse', 'Penny', 'jigsaw' as never));
    nothing(() => t.ask('Jesse', 'Penny', 'tanks' as never));
    nothing(() => t.ask('Jesse', 'Penny', 'nope' as never));
    nothing(() => t.room.handle(t.session('Jesse'), { t: 'swap-ask', to: 'nobody', game: 'hearts' }));
    nothing(() => t.answer('Penny', true));
    expect([t.seatOf('Jesse'), t.seatOf('Penny')]).toEqual([0, 1]);
  });

  it('turns away messages that aren’t right', () => {
    const parse = (m: object) => parseClientMessage(JSON.stringify(m));
    for (const bad of [
      { t: 'swap-ask' },
      { t: 'swap-ask', to: 5, game: 'hearts' },
      { t: 'swap-ask', to: '', game: 'hearts' },
      { t: 'swap-ask', to: 'x'.repeat(33), game: 'hearts' },
      { t: 'swap-ask', to: 'abcd1234', game: 'nope' },
      { t: 'swap-ask', to: 'abcd1234' },
      { t: 'swap-answer' },
      { t: 'swap-answer', swap: 'yes' },
      { t: 'swap-answer', swap: 1 },
    ])
      expect(parse(bad), JSON.stringify(bad)).toBeNull();
    // Rebuilt from the fields it knows.
    expect(parse({ t: 'swap-ask', to: 'abcd1234', game: 'mahjong', extra: 1 })).toEqual({ t: 'swap-ask', to: 'abcd1234', game: 'mahjong' });
    expect(parse({ t: 'swap-answer', swap: false, by: 'x' })).toEqual({ t: 'swap-answer', swap: false });
    expect(parse({ t: 'swap-withdraw', to: 'x' })).toEqual({ t: 'swap-withdraw' });
  });
});
