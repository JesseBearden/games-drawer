import {
  cloneLayout,
  dealDominoes,
  DOMINO_SEATS,
  DOMINOES_USUAL,
  dominoesComputerMove,
  DominoesRound,
  endCount,
  freshBotName,
  nameKey,
  seatsInPlay,
  UNCLE_MATT,
  type ComputerLevel,
  type DominoesRules,
  type DominoesView,
  type GameInput,
} from '@tank/shared';
import { botPlays, colourSeats, computerDice, leftLongAgo, TIMER_GAME_TICKS, watchersTakeSeats, type GameHost, type Member, type ServerGame } from './types';
import { HAND_END_MS } from './hearts';

/** Bots (and bots covering for disconnected players) think this long. */
const BOT_PLAY_MS: [number, number] = [900, 1700];
/** Drawing from the boneyard is quicker, one tile at a time. */
const BOT_DRAW_MS: [number, number] = [350, 650];
/** Someone stuck with nothing to draw passes by themselves after this long (unless the table taps Pass). */
export const PASS_MS = 1300;
/** With Hard computers, one game in this many has Uncle Matt in it. */
export const UNCLE_MATT_ONE_IN = 10;

interface Seat {
  session: string | null;
  botName: string;
  botColor: number;
  score: number;
}

/**
 * Dominoes (All Fives) for two, three or four, everyone for themselves (the table picks how
 * many: user, 2026-11-25). Members take the seats in play in the order they arrived; bots fill
 * the rest and play for anyone who disconnects. Each player only ever sees their own tiles.
 */
export class DominoesGame implements ServerGame {
  readonly id = 'dominoes' as const;
  readonly tickEvery = TIMER_GAME_TICKS;
  readonly capacity = DOMINO_SEATS;
  /** The seats in play this game, in seat order. */
  readonly active: number[];
  seats: Seat[];
  round!: DominoesRound;
  handNumber = 0;
  history: number[][] = [];
  phase: DominoesView['phase'] = 'playing';
  winners: number[] = [];
  /** Between hands: seats whose player said they're ready for the next one. */
  ready = new Set<number>();
  /** With nobody at the table (only bots and absent players), the next hand starts at this time. */
  private nextHandAt: number | null = null;
  private botAt = 0;
  private lastLeader: number | undefined;
  /** The seat Uncle Matt has this game, or null (see `maybeUncleMatt`). */
  uncleMatt: number | null = null;
  private dice = { int: (min: number, max: number) => min + this.host.randomInt(max - min + 1) };

  constructor(
    private host: GameHost,
    table?: { players: number; seats: (string | null)[] },
    /** How good the computers are, the ones covering for someone included. */
    readonly level: ComputerLevel = 'medium',
    /** The table's rules (tableRules.ts). */
    readonly rules: Readonly<DominoesRules> = DOMINOES_USUAL,
  ) {
    const used = new Set(host.members().map((m) => m.name.toLowerCase()));
    const colors = new Set(host.members().map((m) => m.color));
    this.seats = Array.from({ length: DOMINO_SEATS }, () => {
      const botName = freshBotName(used, this.dice);
      used.add(botName.toLowerCase());
      let botColor = 0;
      while (colors.has(botColor)) botColor++;
      colors.add(botColor);
      return { session: null, botName, botColor, score: 0 };
    });
    // In play, as in Three Thirteen: the seats people picked, then free ones (across first) up to
    // how many play (never fewer than the people here, never fewer than 2). Someone who left long
    // ago isn't one of them, unless they'd picked a seat.
    const sessions = new Set(host.members().map((m) => m.session));
    const picked = (table?.seats ?? []).flatMap((s, i) => (s && sessions.has(s) ? [i] : []));
    const playing = host.members().filter((m) => table?.seats.includes(m.session) || !leftLongAgo(m, host.now()));
    const count = Math.max(2, Math.min(DOMINO_SEATS, Math.max(table?.players ?? DOMINO_SEATS, playing.length)));
    this.active = seatsInPlay(picked, count);
    this.startHand(undefined);
  }

  // ------------------------------------------------------------------ seats

  seatOf(session: string): number | null {
    const i = this.seats.findIndex((s) => s.session === session);
    return i >= 0 ? i : null;
  }

  private memberAt(seat: number): Member | undefined {
    const s = this.seats[seat].session;
    return s ? this.host.member(s) : undefined;
  }

  private botControls(seat: number) {
    return botPlays(this.memberAt(seat), this.host.now());
  }

  private nameOf(seat: number) {
    return this.memberAt(seat)?.name ?? this.seats[seat].botName;
  }

  /** Everyone there at the start has sat down: the computers take the colours nobody has (types.ts colourSeats). */
  seated() {
    colourSeats(this.host, this.seats, this.active);
    this.maybeUncleMatt();
  }

  /**
   * An Easter egg (user, 2026-12-28): with Hard computers, 1 game in 10 one of them is Uncle Matt,
   * who's extra good. Rolled as each game starts, Play again too. It's a surprise, so nothing says
   * he might come: he's just there. Not when someone here already goes by his name.
   */
  private maybeUncleMatt() {
    this.uncleMattLeaves();
    if (this.level !== 'hard' || this.someoneIsUncleMatt()) return;
    const computers = this.active.filter((i) => this.seats[i].session === null);
    if (!computers.length || this.host.randomInt(UNCLE_MATT_ONE_IN) !== 0) return;
    this.uncleMatt = computers[this.host.randomInt(computers.length)];
    this.seats[this.uncleMatt].botName = UNCLE_MATT;
  }

  private someoneIsUncleMatt() {
    return this.host.members().some((m) => nameKey(m.name) === nameKey(UNCLE_MATT));
  }

  /** His seat goes back to an ordinary computer, name and skill together. */
  private uncleMattLeaves() {
    if (this.uncleMatt === null) return;
    const seat = this.seats[this.uncleMatt];
    this.uncleMatt = null;
    seat.botName = freshBotName(new Set([...this.host.members().map((m) => m.name), ...this.seats.map((s) => s.botName)].map((n) => n.toLowerCase())), this.dice);
  }

  /** Someone sat down in his seat, or goes by his name now: he's gone for the rest of this game. */
  private checkUncleMatt() {
    if (this.uncleMatt !== null && (this.seats[this.uncleMatt].session !== null || this.someoneIsUncleMatt())) this.uncleMattLeaves();
  }

  addPlayer(m: Member, seat?: number): boolean {
    if (this.seatOf(m.session) !== null) return true;
    // The seat they picked at the table, if it's in play and free; otherwise the first free one.
    const open = (i: number) => this.active.includes(i) && this.seats[i]?.session === null;
    const free = seat !== undefined && open(seat) ? seat : (this.active.find(open) ?? -1);
    if (free < 0) {
      const matt = this.uncleMatt;
      this.checkUncleMatt();
      if (matt !== this.uncleMatt) this.sync();
      this.sendInit(m, false);
      return true;
    }
    this.seats[free].session = m.session;
    this.checkUncleMatt();
    this.renameClashingBots(m.name);
    this.host.log('dominoes_seat', { pid: m.pid, seat: free });
    this.schedule();
    this.sync();
    return true;
  }

  reconnect(m: Member, seat?: number): boolean {
    const had = this.seatOf(m.session) !== null;
    if (!had) this.addPlayer(m, seat);
    this.sync();
    return had;
  }

  disconnect(m: Member): string | null {
    if (this.seatOf(m.session) === null) return null;
    this.schedule();
    this.sync();
    return 'If they’re not back soon, the computer plays their tiles until they are.';
  }

  removePlayer(m: Member, opts?: { comingBack?: boolean }) {
    const seat = this.seatOf(m.session);
    if (seat === null) return;
    this.seats[seat].session = null;
    // Ready was theirs, not the seat's (whoever sits here next says so themselves).
    if (!opts?.comingBack) this.ready.delete(seat);
    // (Not when they're coming straight back in a new tab: the seat is still theirs.)
    const watcher = opts?.comingBack ? undefined : this.host.members().find((o) => o.session !== m.session && this.seatOf(o.session) === null && !leftLongAgo(o, this.host.now()));
    if (watcher) this.seats[seat].session = watcher.session;
    this.schedule();
    this.sync();
  }

  seatWatchers() {
    const moved = watchersTakeSeats(this.host, this.seats, this.active);
    if (!moved.length) return;
    for (const seat of moved) this.ready.delete(seat);
    this.checkUncleMatt();
    this.schedule();
    this.sync();
  }

  renamed(m: Member) {
    this.checkUncleMatt();
    this.renameClashingBots(m.name);
    this.sync();
  }

  private renameClashingBots(name: string) {
    const lower = name.toLowerCase();
    const taken = new Set(this.host.members().map((o) => o.name.toLowerCase()));
    for (const s of this.seats) taken.add(s.botName.toLowerCase());
    for (const s of this.seats) {
      if (s.session === null && s.botName.toLowerCase() === lower) {
        s.botName = freshBotName(taken, this.dice);
        taken.add(s.botName.toLowerCase());
      }
    }
  }

  // ------------------------------------------------------------------ flow

  /** `leader` undefined: the first hand, led by the highest double. */
  private startHand(leader: number | undefined) {
    this.handNumber++;
    this.round = new DominoesRound(dealDominoes((n) => this.host.randomInt(n), this.active), { leader, rules: this.rules });
    this.lastLeader = this.round.turn;
    this.phase = 'playing';
    this.nextHandAt = null;
    this.ready.clear();
    this.schedule();
  }

  /**
   * Between hands, everyone gets to look at the board and the scores: the next hand waits until
   * every player at the table says they're ready. Bots and players who have dropped out don't
   * hold it up; a table with nobody at it moves on after a short pause.
   */
  private nextHandIfReady(): boolean {
    if (this.phase !== 'handEnd') return false;
    const people = this.active.filter((i) => !this.botControls(i));
    const go = people.length ? people.every((i) => this.ready.has(i)) : this.nextHandAt !== null && this.host.now() >= this.nextHandAt;
    if (!go) return false;
    // The last hand's winner leads; after a blocked tie, the next player along.
    const res = this.round.result;
    this.startHand(res?.winner ?? this.round.next(this.lastLeader ?? 0));
    return true;
  }

  private newGame() {
    for (const s of this.seats) s.score = 0;
    this.history = [];
    this.winners = [];
    this.handNumber = 0;
    this.maybeUncleMatt();
    this.startHand(undefined);
    this.host.log('dominoes_new_game', {});
  }

  private schedule(ms?: [number, number]) {
    const [lo, hi] = ms ?? BOT_PLAY_MS;
    this.botAt = this.host.now() + lo + this.host.randomInt(hi - lo);
  }

  /** After any points: reaching the target ends the game, even mid-hand. */
  private checkWin(): boolean {
    const top = Math.max(...this.seats.map((s) => s.score));
    if (top < this.rules.target) return false;
    this.winners = this.seats.flatMap((s, i) => (s.score === top ? [i] : []));
    this.phase = 'gameOver';
    this.history.push(this.seats.map((s) => s.score));
    this.host.systemChat(`${this.winners.map((i) => this.nameOf(i)).join(' and ')} won Dominoes!`);
    this.host.log('dominoes_game_over', { scores: this.seats.map((s) => s.score), winners: this.winners });
    return true;
  }

  private afterMove() {
    const r = this.round;
    if (r.phase === 'done') {
      const res = r.result!;
      if (res.winner !== null) this.seats[res.winner].score += res.points;
      this.host.log('dominoes_hand', { hand: this.handNumber, winner: res.winner, blocked: res.blocked, points: res.points });
      if (this.checkWin()) return;
      this.history.push(this.seats.map((s) => s.score));
      this.phase = 'handEnd';
      this.ready.clear();
      this.nextHandAt = this.host.now() + HAND_END_MS;
      return;
    }
    this.schedule();
  }

  private playMove(seat: number, tile: string, arm: string): boolean {
    const points = this.round.play(seat, tile, arm);
    if (points === null) return false;
    if (points) {
      this.seats[seat].score += points;
      if (this.seats[seat].score >= this.rules.target) {
        // The game is won on this tile. Going out with it scores the others' tiles as well. A
        // board it happened to block scores nothing more (the game was already over), so the
        // sheet mustn't claim points for that.
        const res = this.round.result;
        if (res?.winner === seat) this.seats[seat].score += res.points;
        else if (res) this.round.result = null;
      }
      if (this.checkWin()) return true;
    }
    this.afterMove();
    return true;
  }

  // ------------------------------------------------------------------ input

  handle(m: Member, input: GameInput) {
    const seat = this.seatOf(m.session);
    if (input.t === 'again') {
      if (this.phase === 'gameOver' && seat !== null) {
        this.host.systemChat(`${m.name} dealt a new game.`);
        this.newGame();
        this.sync();
      }
      return;
    }
    if (input.t === 'ready') {
      if (this.phase === 'handEnd' && seat !== null && !this.ready.has(seat)) {
        this.ready.add(seat);
        this.nextHandIfReady();
        this.sync();
      }
      return;
    }
    if (seat === null || this.phase !== 'playing') return;
    if (input.t === 'place') {
      if (this.playMove(seat, input.tile, input.arm)) this.sync();
    } else if (input.t === 'draw') {
      if (this.round.draw(seat)) {
        this.schedule();
        this.sync();
      }
    } else if (input.t === 'dm-pass') {
      if (this.rules.tapPass && this.round.pass(seat)) {
        this.afterMove();
        this.sync();
      }
    }
  }

  /**
   * With Tap Pass, is the table waiting for this seat to tap it? Only for someone who's here:
   * anyone whose connection has dropped, or who has stepped out to look at the other games, passes
   * by themselves as quickly as they do without the rule, and so do the computers.
   */
  private tapsPass(seat: number) {
    const m = this.memberAt(seat);
    return this.rules.tapPass && !!m?.conn && m.outSince == null && !this.botControls(seat);
  }

  // ------------------------------------------------------------------ time

  step() {
    const now = this.host.now();
    let changed = false;
    // Someone we were waiting on may have dropped out.
    if (this.nextHandIfReady()) changed = true;
    const r = this.round;
    if (this.phase === 'playing' && r.phase === 'playing' && now >= this.botAt) {
      const seat = r.turn;
      if (r.mustPass(seat)) {
        // Nobody can do anything else here, person or bot (but the table may let them say so).
        if (!this.tapsPass(seat) && now >= this.botAt + (this.botControls(seat) ? 0 : PASS_MS - BOT_PLAY_MS[0])) {
          r.pass(seat);
          this.afterMove();
          changed = true;
        }
      } else if (this.botControls(seat)) {
        const skill = seat === this.uncleMatt ? 'uncle' : this.level;
        const scores = this.seats.map((s) => s.score);
        const move = dominoesComputerMove(r, seat, skill, scores, computerDice(this.host), () => this.host.randomInt(100) / 50);
        if (move) changed = this.playMove(seat, move.tile, move.arm) || changed;
        else if (r.draw(seat)) {
          this.schedule(BOT_DRAW_MS);
          changed = true;
        }
      }
    }
    if (changed) this.sync();
  }

  // ------------------------------------------------------------------ views

  viewFor(session: string | null): DominoesView {
    const seat = session !== null ? this.seatOf(session) : null;
    const r = this.round;
    const playing = this.phase === 'playing';
    return {
      seat,
      phase: this.phase,
      hand: this.handNumber,
      seats: this.seats.map((s, i) => {
        const m = this.memberAt(i);
        return {
          name: m?.name ?? s.botName,
          alias: m?.alias ?? null,
          color: m?.color ?? s.botColor,
          bot: !m,
          away: !!m && !m.conn,
          score: s.score,
          tiles: r.hands[i].length,
          playing: this.active.includes(i),
        };
      }),
      layout: cloneLayout(r.layout),
      count: endCount(r.layout),
      boneyard: r.boneyard.length,
      tiles: seat !== null ? [...r.hands[seat]] : [],
      moves: seat !== null && playing ? r.moves(seat) : [],
      mustDraw: seat !== null && playing && r.mustDraw(seat),
      mustPass: seat !== null && playing && r.mustPass(seat),
      turn: playing && r.turn >= 0 ? r.turn : null,
      lastPlay: r.lastPlay,
      result: r.result,
      history: this.history.map((h) => [...h]),
      ready: [...this.ready].sort((x, y) => x - y),
      winners: [...this.winners],
      target: this.rules.target,
      rules: this.rules,
    };
  }

  sendInit(m: Member, _reclaimed = false) {
    this.host.send(m, { t: 'dominoes', view: this.viewFor(m.session) });
  }

  private sync() {
    for (const m of this.host.members()) if (m.conn) this.host.send(m, { t: 'dominoes', view: this.viewFor(m.session) });
  }

  /** Everyone was gone a while (types.ts): what was about to happen still is. */
  stoodStill(ms: number) {
    this.botAt += ms;
    if (this.nextHandAt !== null) this.nextHandAt += ms;
  }

  dispose() {}

  stats() {
    return { hand: this.handNumber, phase: this.phase, players: this.active.length, scores: this.active.map((i) => this.seats[i].score), bots: this.active.filter((i) => this.botControls(i)).length };
  }
}
