import { describe, expect, it } from 'vitest';
import { READY_COUNTDOWN_MS, Rng, RULE_CHOICES, RULED_GAMES, rulesFor, type DominoesView, type GameChoices, type GameId, type RuledGame, type RuleValue, type ServerMessage, type SpadesView, type HeartsView, type ThreeThirteenView } from '@tank/shared';
import { ChatModerator } from '../src/chat';
import { MemoryLog } from '../src/eventlog';
import { type DominoesGame, PASS_MS } from '../src/games/dominoes';
import { RoomManager } from '../src/manager';
import type { Conn } from '../src/room';
import { Page } from './page';

/** The rules under Additional Settings (user, 2026-12-28), from the table to the game. */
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
  const log = new MemoryLog();
  const mgr = new RoomManager({ now: () => clock.now, log, moderator: new ChatModerator(), emptyRoomMs: 60_000, maxPrivateRooms: 10, chatHistorySize: 50, randomInt: (n) => rng.int(0, n - 1) });
  const lookup = mgr.resolve({ kind: 'create-private' }, people[0]);
  if (!lookup.ok) throw new Error(lookup.code);
  const { room } = lookup;
  const join = (name: string) => {
    const conn = new FakeConn();
    const r = room.join(conn, name, name, 'desktop');
    if (!r.ok) throw new Error(r.code);
    room.sendWelcome(name, r);
    return conn;
  };
  const conns = Object.fromEntries(people.map((p) => [p, join(p)]));
  /** Time going by, in the game's own steps. */
  const wait = (ms: number) => {
    for (const end = clock.now + ms; clock.now < end; ) {
      clock.now += 100;
      room.game?.step();
    }
  };
  return { room, clock, log, conns, wait, lines: () => room.chatHistory.map((m) => m.text) };
}
type Table = ReturnType<typeof table>;
/** Alone with it: Start on the game's page. With friends: picked, and everyone ready. */
const start = (t: Table, who: string, game: GameId, choices: GameChoices = {}) => t.room.handle(who, { t: 'start', game, choices });
const rulesIn = (t: Table) => (t.room.game as unknown as { rules: Record<string, RuleValue> }).rules;
const rule = (t: Table, who: string, game: RuledGame, name: string, value: RuleValue) => t.room.handle(who, { t: 'rule', game, rule: name, value });

describe('the rules at the table', () => {
  for (const game of RULED_GAMES) {
    it(`${game}: each one picked reaches the game, and nothing picked is the usual`, () => {
      const t = table('jesse');
      start(t, 'jesse', game);
      expect(rulesIn(t)).toEqual(rulesFor(game));
      expect(t.log.events.find((e) => e.type === 'game_start')).not.toHaveProperty('rules');
      for (const [name, values] of Object.entries(RULE_CHOICES[game]) as [string, RuleValue[]][]) {
        for (const value of values) {
          const u = table('jesse');
          start(u, 'jesse', game, { rules: { [name]: value } });
          expect(rulesIn(u)).toEqual({ ...rulesFor(game), [name]: value });
          // (And the page playing it is told, for the words that say a rule.)
          expect((u.room.game as unknown as { viewFor(s: string): { rules: unknown } }).viewFor('jesse').rules).toEqual(rulesIn(u));
        }
      }
    });
  }

  it('anyone can change them: Messages says who and what, and the countdown starts again', () => {
    const t = table('jesse', 'mom', 'sam');
    t.room.handle('jesse', { t: 'pick', game: 'spades' });
    expect(t.room.tableSetup().rules).toEqual({ target: 500, bags: true, nil: true });
    t.clock.now += 10_000;
    rule(t, 'mom', 'spades', 'nil', false);
    expect(t.room.tableSetup().rules).toEqual({ target: 500, bags: true, nil: false });
    expect(t.lines().at(-1)).toBe('mom chose Spades without Nil.');
    expect(t.room.tableSetup().startsInMs).toBe(READY_COUNTDOWN_MS);
    // (The one it already is says nothing, and doesn't start the countdown again.)
    const said = t.lines().length;
    t.clock.now += 5000;
    rule(t, 'sam', 'spades', 'nil', false);
    expect(t.lines()).toHaveLength(said);
    expect(t.room.tableSetup().startsInMs).toBe(READY_COUNTDOWN_MS - 5000);
    // Another keeps the first.
    rule(t, 'sam', 'spades', 'target', 250);
    expect(t.lines().at(-1)).toBe('sam chose Spades to 250 points.');
    for (const s of ['mom', 'sam']) t.room.handle(s, { t: 'ready', ready: true });
    expect(rulesIn(t)).toEqual({ target: 250, bags: true, nil: false });
    expect(t.log.events.find((e) => e.type === 'game_start')).toMatchObject({ rules: { target: 250, nil: false } });
  });

  it('has a line for every one of them', () => {
    const t = table('jesse', 'mom');
    const said = new Set<string>();
    for (const game of RULED_GAMES) {
      t.room.handle('jesse', { t: 'pick', game });
      for (const [name, values] of Object.entries(RULE_CHOICES[game]) as [string, RuleValue[]][]) {
        for (const value of [...values, ...values]) {
          if (t.room.tableSetup().rules![name] === value) continue;
          t.clock.now += 5000;
          rule(t, 'mom', game, name, value);
          said.add(t.lines().at(-1)!);
        }
      }
    }
    expect(said.size).toBe(RULED_GAMES.flatMap((g) => Object.values(RULE_CHOICES[g]).flat()).length);
    for (const line of said) expect(line).toMatch(/^mom chose (Hearts|Spades|Dominoes|Three Thirteen) .+[a-z0-9]\.$/i);
    for (const line of said) expect(line).not.toMatch(/undefined|bots?\b|house rule/i);
  });

  it('are each game’s own, and kept for the next one, whoever changed them and whoever picks it', () => {
    const t = table('mia', 'liz');
    const [mia, liz] = ['mia', 'liz'].map((who) => new Page(t.room, who, t.conns[who].sent));
    mia.choose('hearts', { rules: { ...rulesFor('hearts', { target: 50 }) } });
    mia.pick('hearts');
    expect(t.room.tableSetup().rules).toEqual({ target: 50, passing: true, moon: 'others' });
    rule(t, 'liz', 'hearts', 'passing', false);
    mia.pick('jigsaw');
    expect(t.room.tableSetup().rules).toBeUndefined();
    rule(t, 'mia', 'hearts', 'moon', 'self');
    mia.pick('dominoes');
    expect(t.room.tableSetup().rules).toEqual(rulesFor('dominoes'));
    // (A tap meant for the game just picked away from does nothing to this one.)
    rule(t, 'mia', 'hearts', 'target', 100);
    expect(t.room.tableSetup().rules).toEqual(rulesFor('dominoes'));
    for (const page of [mia, liz]) {
      const kept = { target: 50, passing: false, moon: 'others' };
      // (Its page says so before it's picked.)
      expect(page.shows('hearts').rules).toEqual(kept);
      page.pick('hearts');
      expect(t.room.tableSetup().rules).toEqual(kept);
      page.pick('spades');
    }
  });

  it('nor are how many play, Mahjong’s type and River Game’s minutes put back by the next pick', () => {
    const t = table('mia', 'liz');
    const [mia, liz] = ['mia', 'liz'].map((who) => new Page(t.room, who, t.conns[who].sent));
    const setup = () => t.room.tableSetup();
    mia.pick('threethirteen');
    t.room.handle('liz', { t: 'players', n: 2 });
    mia.pick('mahjong');
    t.room.handle('liz', { t: 'mj-rules', points: true, full: true, learning: false });
    mia.pick('river');
    t.room.handle('mia', { t: 'rv-rules', minutes: 5 });
    t.room.handle('mia', { t: 'players', n: 3 });
    for (const page of [mia, liz]) {
      page.pick('threethirteen');
      expect(setup().players).toBe(2);
      page.pick('mahjong');
      expect(setup().mahjong).toEqual({ points: true, full: true, learning: false });
      page.pick('river');
      expect(setup()).toMatchObject({ players: 3, river: { minutes: 5 } });
    }
  });

  it('nor by someone whose page has just been loaded again, or who came since', () => {
    const t = table('mia', 'liz');
    const mia = new Page(t.room, 'mia', t.conns.mia.sent);
    mia.choose('hearts', { level: 'hard', rules: { ...rulesFor('hearts', { target: 50 }) } });
    mia.pick('hearts');
    mia.pick('spades');
    // (Liz's page starts afresh here: all it has heard is that Spades is picked.)
    t.conns.liz.sent.splice(0, t.conns.liz.sent.length - 1);
    const liz = new Page(t.room, 'liz', t.conns.liz.sent);
    expect(liz.shows('hearts').rules).toEqual(rulesFor('hearts'));
    liz.pick('hearts');
    expect(t.room.tableSetup()).toMatchObject({ level: 'hard', rules: { target: 50 } });
    expect(liz.shows('hearts')).toMatchObject({ level: 'hard', rules: { target: 50 } });
  });

  it('what you’ve chosen on your own page for one game stays through what the table does with another', () => {
    const t = table('mia', 'liz');
    const [mia, liz] = ['mia', 'liz'].map((who) => new Page(t.room, who, t.conns[who].sent));
    mia.choose('spades', { rules: { ...rulesFor('spades', { nil: false }) } });
    liz.pick('hearts');
    rule(t, 'liz', 'hearts', 'target', 50);
    mia.pick('spades');
    expect(t.room.tableSetup().rules).toMatchObject({ target: 500, nil: false });
  });

  it('can’t change under a game being played', () => {
    const t = table('jesse');
    start(t, 'jesse', 'hearts', { rules: { target: 50 } });
    rule(t, 'jesse', 'hearts', 'target', 100);
    expect(rulesIn(t).target).toBe(50);
  });
});

describe('in the game', () => {
  const view = <V>(t: Table, who = 'jesse') => (t.room.game as unknown as { viewFor(s: string): V }).viewFor(who);

  it('Hearts with no passing goes straight to play, hand after hand, and ends at 50', () => {
    const t = table('jesse');
    start(t, 'jesse', 'hearts', { level: 'easy', rules: { target: 50, passing: false } });
    t.room.handle('jesse', { t: 'leave' });
    let hands = 0;
    for (let i = 0; i < 4000 && view<HeartsView>(t).phase !== 'gameOver'; i++) {
      t.wait(1000);
      const v = view<HeartsView>(t);
      expect(v.phase).not.toBe('passing');
      expect(v.passDir).toBe('none');
      expect(v.target).toBe(50);
      hands = v.hand;
    }
    const scores = view<HeartsView>(t).seats.map((s) => s.score);
    expect(hands).toBeGreaterThan(1);
    expect(Math.max(...scores)).toBeGreaterThanOrEqual(50);
    expect(Math.max(...scores)).toBeLessThan(76);
  });

  it('Spades with Nil off turns down a bid of 0, and takes 1', () => {
    const t = table('jesse');
    start(t, 'jesse', 'spades', { rules: { nil: false, target: 250 } });
    const me = view<SpadesView>(t).seat!;
    for (let i = 0; i < 60 && view<SpadesView>(t).turn !== me; i++) t.wait(500);
    t.room.handle('jesse', { t: 'g', m: { t: 'bid', bid: 0 } });
    expect(view<SpadesView>(t).seats[me].bid).toBeNull();
    t.room.handle('jesse', { t: 'g', m: { t: 'bid', bid: 1 } });
    expect(view<SpadesView>(t).seats[me].bid).toBe(1);
    expect(view<SpadesView>(t).target).toBe(250);
  });

  it('Three Thirteen without jokers has a pile four cards smaller', () => {
    const pile = (jokers: boolean) => {
      const t = table('jesse');
      start(t, 'jesse', 'threethirteen', { players: 2, rules: { jokers } });
      return view<ThreeThirteenView>(t).stock;
    };
    expect(pile(true)).toBe(108 - 6 - 1);
    expect(pile(false)).toBe(104 - 6 - 1);
  });

  it('Play again deals by the same rules', () => {
    const t = table('jesse');
    start(t, 'jesse', 'dominoes', { players: 2, rules: { target: 100, draw: 'none' } });
    const game = t.room.game as DominoesGame;
    game.phase = 'gameOver';
    t.room.handle('jesse', { t: 'g', m: { t: 'again' } });
    expect(game.phase).toBe('playing');
    expect(game.round.rules).toMatchObject({ target: 100, draw: 'none' });
  });
});

describe('Dominoes: passing your turn', () => {
  /** Two or more at the table, with `who` to play and nothing they can do but pass. */
  function stuck(tapPass: boolean, people = ['jesse', 'mom'], who = people[0], draw = 'until') {
    const t = table(...people);
    t.room.handle(people[0], { t: 'pick', game: 'dominoes', choices: { players: 2, rules: { tapPass, draw } } });
    for (const p of people) t.room.handle(p, { t: 'ready', ready: true });
    const game = t.room.game as DominoesGame;
    const seat = game.seatOf(who)!;
    const other = game.active.find((s) => s !== seat)!;
    const r = game.round;
    r.hands[other] = ['6-6', '6-4', '0-0'];
    r.hands[seat] = ['1-2', '1-3', '2-3'];
    r.boneyard = [];
    r.turn = other;
    r.mustLead = null;
    r.play(other, '6-6', 'e');
    // (Its turn begins now, as after anyone's play.)
    (game as unknown as { schedule(): void }).schedule();
    expect(r.mustPass(seat)).toBe(true);
    const passed = () => r.seen.some((x) => x.seat === seat && x.did === 'pass');
    /** How long until they've passed (or a minute), in ms. */
    const passesAfter = () => {
      const from = t.clock.now;
      while (!passed() && t.clock.now < from + 60_000) t.wait(100);
      return passed() ? t.clock.now - from : null;
    };
    return { t, game, r, seat, passed, passesAfter };
  }
  /** As long as anyone's pass takes without the rule: the pause before it varies by 0.8 s. */
  const LONGEST = PASS_MS + 800 + 100;

  it('by itself (the usual): about a second after the turn comes round, and there’s nothing to tap', () => {
    const { t, passed, passesAfter } = stuck(false);
    t.room.handle('jesse', { t: 'g', m: { t: 'dm-pass' } });
    expect(passed()).toBe(false);
    expect(passesAfter()).toBeLessThanOrEqual(LONGEST);
  });

  it('Tap Pass: the table waits, says so to them alone, and a tap passes', () => {
    const { t, game, seat, passed, passesAfter } = stuck(true);
    const sees = (who: string) => game.viewFor(who) as DominoesView;
    expect(sees('jesse')).toMatchObject({ mustPass: true, mustDraw: false, turn: seat });
    expect(sees('mom')).toMatchObject({ mustPass: false });
    expect(passesAfter()).toBeNull();
    // (Nobody can pass for them.)
    t.room.handle('mom', { t: 'g', m: { t: 'dm-pass' } });
    expect(passed()).toBe(false);
    t.room.handle('jesse', { t: 'g', m: { t: 'dm-pass' } });
    expect(passed()).toBe(true);
    expect(sees('jesse').mustPass).toBe(false);
  });

  it('Draw 1: you tap to draw, and with nothing still fitting your turn passes by itself, or waits for your tap', () => {
    for (const tapPass of [false, true]) {
      const { t, game, r, seat, passed, passesAfter } = stuck(tapPass, undefined, undefined, 'one');
      r.boneyard = ['0-1', '4-5'];
      const sees = () => game.viewFor('jesse') as DominoesView;
      expect(sees()).toMatchObject({ mustDraw: true, mustPass: false });
      t.room.handle('jesse', { t: 'g', m: { t: 'draw' } });
      expect(sees()).toMatchObject({ mustDraw: false, mustPass: true, turn: seat, boneyard: 1 });
      // (One is all they get.)
      t.room.handle('jesse', { t: 'g', m: { t: 'draw' } });
      expect(r.hands[seat]).toHaveLength(4);
      if (tapPass) {
        expect(passesAfter()).toBeNull();
        t.room.handle('jesse', { t: 'g', m: { t: 'dm-pass' } });
        expect(passed()).toBe(true);
      } else {
        // Long enough to see what they drew.
        const ms = passesAfter();
        expect(ms).toBeGreaterThanOrEqual(PASS_MS);
        expect(ms).toBeLessThanOrEqual(LONGEST);
      }
    }
  });

  it('Tap Pass is only for passing: not with something to play or draw', () => {
    const { t, r, seat, passed } = stuck(true);
    r.boneyard = ['0-1'];
    t.room.handle('jesse', { t: 'g', m: { t: 'dm-pass' } });
    expect(passed()).toBe(false);
    r.boneyard = [];
    r.hands[seat] = ['1-6'];
    t.room.handle('jesse', { t: 'g', m: { t: 'dm-pass' } });
    expect(passed()).toBe(false);
  });

  it('Tap Pass: someone whose connection drops holds it up no longer than without it', () => {
    for (const tapPass of [false, true]) {
      const { t, passesAfter } = stuck(tapPass);
      t.room.disconnect('jesse', t.conns.jesse, 'closed');
      expect(passesAfter(), String(tapPass)).toBeLessThanOrEqual(LONGEST);
    }
  });

  it('Tap Pass: nor does someone who steps out to look at the other games, or leaves', () => {
    const out = stuck(true);
    expect(out.passesAfter()).toBeNull();
    out.t.room.handle('jesse', { t: 'step-out' });
    expect(out.passesAfter()).toBeLessThanOrEqual(LONGEST);
    const gone = stuck(true);
    gone.t.room.handle('jesse', { t: 'leave' });
    expect(gone.passesAfter()).toBeLessThanOrEqual(LONGEST);
  });

  it('Tap Pass: computers pass by themselves, and the one covering for someone away', () => {
    const t = table('jesse');
    start(t, 'jesse', 'dominoes', { players: 4, rules: { tapPass: true } });
    const game = t.room.game as DominoesGame;
    t.room.disconnect('jesse', t.conns.jesse, 'closed');
    const mine = game.seatOf('jesse')!;
    const passes = new Set<number>();
    for (let i = 0; i < 5000 && game.phase !== 'gameOver'; i++) {
      t.wait(200);
      for (const x of game.round.seen) if (x.did === 'pass') passes.add(x.seat);
    }
    // (The game gets to its end, the empty seat's passes included.)
    expect(game.phase).toBe('gameOver');
    expect(passes.has(mine)).toBe(true);
    expect(passes.size).toBe(4);
  });
});
