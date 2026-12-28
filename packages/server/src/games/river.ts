import {
  freshBotName,
  newRiverScore,
  RIVER,
  riverBoatDyn,
  riverDraining,
  riverObjDyn,
  riverPickUp,
  riverStandings,
  riverTick,
  RiverWorld,
  type ComputerLevel,
  type GameInput,
  type RiverEvent,
  type RiverMode,
  type RiverPlayerView,
  type RiverRound,
  type RiverScore,
} from '@tank/shared';
import { leftLongAgo, type GameHost, type Member, type ServerGame } from './types';
import { botPickedUp, chooseBotPiece, between, newBotMind, RIVER_BOTS, type RiverBotMind } from './riverBots';

/** A computer player's boat: its name and colour, and its mind (riverBots.ts). */
interface RiverBot {
  name: string;
  color: number;
  mind: RiverBotMind;
}

/**
 * River Game. Everyone at the table floats on the same river, each in their own boat with their
 * own scoreboard (score, best, clock, longest run).
 * - One person: the single-player game. No time limit; points drain after 10 seconds without
 *   scoring.
 * - Two to four: a timed round (2, 3 or 5 minutes, picked at the table). No drain; highest score
 *   at the end wins, and everyone compares their longest run on the clock too. Then Play again.
 * The table picks how many play (user, 2026-12-06): computer players (riverBots.ts) make up the
 * number past the people here. Which it is is settled when the game starts. Someone arriving
 * later takes over a computer's boat, if there is one, with their own scoreboard from zero.
 */
export class RiverGame implements ServerGame {
  readonly id = 'river' as const;
  readonly capacity = RIVER.maxBoats;
  readonly world: RiverWorld;
  readonly mode: RiverMode;
  readonly minutes: number;
  /** session -> boat id. Held while they're away (their boat waits on the river). */
  private boats = new Map<string, number>();
  /** Boat id -> the computer paddling it. */
  private bots = new Map<number, RiverBot>();
  private scores = new Map<number, RiverScore>();
  private pending: RiverEvent[] = [];
  private lastStep: number;
  /** When the round ends (timed rounds), and whether it has. */
  private endsAt = 0;
  private over = false;
  private rounds = 0;
  /** The last round written to the log (each is written at its first step, once everyone has a boat). */
  private logged = 0;
  /**
   * How many boats the river is for: the number the table picked, or more if more people came.
   * Someone arriving gets a boat of their own only while there are fewer; past that they take
   * over a computer's boat.
   */
  private readonly wanted: number;
  /** The players' list as last sent (`flush`): it goes out again only when it changes. */
  private playersSent = '';
  /** The round as last sent, without its time left (`flush`): the page counts that down itself. */
  private roundSent = '';

  constructor(
    private host: GameHost,
    /** `players`: how many the table picked (computers make up the number past the people). */
    opts: { minutes?: number; mode?: RiverMode; players?: number } = {},
    /** How good the computers are. */
    readonly level: ComputerLevel = 'medium',
  ) {
    this.world = new RiverWorld((n) => host.randomInt(n));
    this.lastStep = host.now();
    this.minutes = opts.minutes ?? RIVER.defaultRoundMinutes;
    // The people who'll get a boat as it starts (the room gives one to everyone who hasn't gone,
    // someone whose phone has just dropped too).
    const now = host.now();
    const people = host.members().filter((m) => !leftLongAgo(m, now)).length;
    this.wanted = Math.min(this.capacity, Math.max(people, opts.players ?? 0));
    const computers = Math.max(0, this.wanted - people);
    for (let i = 0; i < computers; i++) this.addBot();
    this.mode = opts.mode ?? (people + computers >= 2 ? 'round' : 'solo');
    if (this.mode === 'round') this.startRound();
  }

  private random() {
    return this.host.randomInt(1_000_000) / 1_000_000;
  }

  /** A computer takes a boat: a robot name and a colour nobody here has. */
  private addBot() {
    const taken = new Set([...this.host.members().map((m) => m.name.toLowerCase()), ...[...this.bots.values()].map((b) => b.name.toLowerCase())]);
    const name = freshBotName(taken, { int: (min, max) => min + this.host.randomInt(max - min + 1) });
    const id = this.world.freeBoatId();
    this.world.addBoat(id);
    this.bots.set(id, { name, color: this.freeColor(), mind: newBotMind(this.host.now(), () => this.random(), RIVER_BOTS[this.level]) });
    this.scores.set(id, newRiverScore());
  }

  /** The first colour number nobody here (person or computer) has. */
  private freeColor(): number {
    const used = new Set([...this.host.members().map((m) => m.color), ...[...this.bots.values()].map((b) => b.color)]);
    let c = 0;
    while (used.has(c)) c++;
    return c;
  }

  /** The computer whose boat someone arriving takes over (the last to join the river). */
  private botToReplace(): number | undefined {
    return [...this.bots.keys()].at(-1);
  }

  private startRound() {
    this.endsAt = this.host.now() + this.minutes * 60_000;
    this.over = false;
    this.rounds++;
    for (const id of this.scores.keys()) this.scores.set(id, newRiverScore());
    for (const b of this.bots.values()) b.mind.wantAt = this.host.now() + between(b.mind.skill.startMs, () => this.random());
  }

  private endRound() {
    this.over = true;
    // Everyone stops where they are.
    for (const id of this.world.boats.keys()) this.world.letGo(id);
    const order = riverStandings(this.players());
    const top = order[0];
    if (top) {
      const others = order.filter((p) => p.score === top.score);
      const names = others.map((p) => p.name);
      const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)} tied` : `${top.name} won`;
      this.host.systemChat(`River Game: ${who} with ${top.score} ${top.score === 1 ? 'point' : 'points'}.`);
    }
    this.host.log('river_round_end', { minutes: this.minutes, boats: this.boats.size, computers: this.bots.size, top: top?.score ?? 0 });
  }

  // ------------------------------------------------------------------ people

  /**
   * Everyone here as it starts gets a boat. Someone arriving later takes over a computer's boat
   * where it is, if there's a computer (their own scoreboard from zero), so the table still has
   * the number it picked; with no computers they get a boat of their own while there's one free,
   * and otherwise watch until a boat frees up.
   */
  addPlayer(m: Member, _seat?: number, was?: string): boolean {
    if (this.boats.has(m.session)) return true;
    const kept = this.kept;
    this.kept = null;
    if (kept && kept.session === was && this.world.boats.has(kept.boat)) {
      // Back in a new tab: their own boat, where it is, with their score, best, clock and run
      // (user, 2026-12-07), not a fresh scoreboard.
      this.boats.set(m.session, kept.boat);
      this.recolourBots();
      return true;
    }
    if (kept) this.sink(kept.boat);
    const boats = this.boats.size + this.bots.size;
    const bot = boats >= this.wanted ? this.botToReplace() : undefined;
    if (bot !== undefined) {
      this.bots.delete(bot);
      this.world.letGo(bot);
      this.boats.set(m.session, bot);
      this.scores.set(bot, newRiverScore());
    } else if (boats < this.capacity) {
      const id = this.world.freeBoatId();
      this.world.addBoat(id);
      this.boats.set(m.session, id);
      this.scores.set(id, newRiverScore());
    } else return true;
    this.recolourBots();
    return true;
  }

  /** A person arrived with a computer's colour or name: the computer takes another. */
  private recolourBots() {
    const people = this.host.members();
    for (const b of this.bots.values()) {
      if (people.some((m) => m.color === b.color)) b.color = this.freeColor();
      if (people.some((m) => m.name.toLowerCase() === b.name.toLowerCase())) this.renameBot(b);
    }
  }

  private renameBot(bot: RiverBot) {
    const taken = new Set([...this.host.members().map((m) => m.name.toLowerCase()), ...[...this.bots.values()].map((b) => b.name.toLowerCase())]);
    bot.name = freshBotName(taken, { int: (min, max) => min + this.host.randomInt(max - min + 1) });
  }

  reconnect(m: Member): boolean {
    if (this.boats.has(m.session)) return true;
    this.addPlayer(m);
    return false;
  }

  disconnect(m: Member): string | null {
    const id = this.boats.get(m.session);
    if (id === undefined) return null;
    this.world.letGo(id);
    return 'Their boat waits for them.';
  }

  /**
   * removePlayer({ comingBack }): the boat of someone coming back in a new tab, kept on the river
   * with its scoreboard until the room adds them on their new session (addPlayer's `was`).
   */
  private kept: { session: string; boat: number } | null = null;

  removePlayer(m: Member, opts?: { comingBack?: boolean }) {
    const id = this.boats.get(m.session);
    if (id === undefined) return;
    this.boats.delete(m.session);
    if (opts?.comingBack) {
      if (this.kept) this.sink(this.kept.boat);
      this.kept = { session: m.session, boat: id };
      return;
    }
    this.sink(id);
  }

  /** A boat nobody is in leaves the river, scoreboard and all. */
  private sink(id: number) {
    this.world.removeBoat(id);
    this.scores.delete(id);
  }

  /** Someone watching takes a computer's boat, or the boat of someone who left or has been gone a while. */
  seatWatchers() {
    const now = this.host.now();
    for (const m of this.host.members()) {
      if (!m.conn || this.boats.has(m.session)) continue;
      if (this.boats.size + this.bots.size >= this.capacity && this.botToReplace() === undefined) {
        const gone = [...this.boats.keys()].find((s) => {
          const o = this.host.member(s);
          return !o || leftLongAgo(o, now);
        });
        if (gone === undefined) return;
        const o = this.host.member(gone);
        if (o) this.removePlayer(o);
        else {
          this.sink(this.boats.get(gone)!);
          this.boats.delete(gone);
        }
      }
      this.addPlayer(m);
      this.sendInit(m);
    }
  }

  /** Someone took a computer's name: the computer finds another. */
  renamed(m: Member) {
    for (const b of this.bots.values()) if (b.name.toLowerCase() === m.name.toLowerCase()) this.renameBot(b);
  }

  // ------------------------------------------------------------------ what everyone sees

  private players(): RiverPlayerView[] {
    const now = this.host.now();
    const out: RiverPlayerView[] = [];
    for (const [session, id] of this.boats) {
      const m = this.host.member(session);
      const b = this.world.boats.get(id);
      const s = this.scores.get(id);
      if (!m || !b || !s) continue;
      out.push({
        alias: m.alias,
        name: m.name,
        color: m.color,
        boat: id,
        craft: b.craft,
        score: s.score,
        best: s.best,
        clockMs: s.clockMs,
        bestClockMs: s.bestClockMs,
        streak: s.streak,
        last: s.last ?? -1,
        draining: this.mode === 'solo' && riverDraining(s, now),
        away: !m.conn,
      });
    }
    for (const [id, bot] of this.bots) {
      const b = this.world.boats.get(id);
      const s = this.scores.get(id);
      if (!b || !s) continue;
      out.push({
        alias: `computer-${id}`,
        name: bot.name,
        color: bot.color,
        boat: id,
        craft: b.craft,
        score: s.score,
        best: s.best,
        clockMs: s.clockMs,
        bestClockMs: s.bestClockMs,
        streak: s.streak,
        last: s.last ?? -1,
        draining: false,
        away: false,
        bot: true,
      });
    }
    return out;
  }

  round(): RiverRound {
    const leftMs = this.mode === 'round' && !this.over ? Math.max(0, this.endsAt - this.host.now()) : 0;
    return { mode: this.mode, minutes: this.minutes, leftMs, over: this.over, ...(this.bots.size && { level: this.level }) };
  }

  sendInit(m: Member) {
    const w = this.world;
    this.host.send(m, {
      t: 'rv-init',
      tick: w.tick,
      boat: this.boats.get(m.session) ?? -1,
      objs: w.objects.map(riverObjDyn),
      boats: [...w.boats.values()].map(riverBoatDyn),
      players: this.players(),
      round: this.round(),
    });
  }

  handle(m: Member, input: GameInput) {
    if (input.t === 'rv-again') {
      // Anyone can start the next round once this one is over.
      if (this.mode === 'round' && this.over) {
        this.startRound();
        this.host.systemChat(`${m.name} started another round of River Game.`);
      }
      return;
    }
    if (input.t !== 'rv-go' || this.over) return;
    const id = this.boats.get(m.session);
    if (id === undefined) return;
    this.world.steer(id, input.x, input.y, input.obj);
  }

  // ------------------------------------------------------------------ time

  step() {
    // A boat kept for someone coming back (removePlayer) that nobody claimed.
    if (this.kept) {
      this.sink(this.kept.boat);
      this.kept = null;
    }
    const now = this.host.now();
    const dtMs = Math.max(0, Math.min(250, now - this.lastStep));
    this.lastStep = now;
    if (this.rounds !== this.logged) {
      this.logged = this.rounds;
      this.host.log('river_round_start', { minutes: this.minutes, boats: this.boats.size, computers: this.bots.size, round: this.rounds });
    }
    if (this.mode === 'round' && !this.over && now >= this.endsAt) this.endRound();
    // New litter is chosen to be fair to everyone partway through a run.
    this.world.lasts = [...this.scores.values()].flatMap((s) => (s.last === null ? [] : [s.last]));
    for (const e of this.world.step()) {
      if (e.type === 'bump') {
        this.pending.push({ type: 'bump', x: e.x, y: e.y, strength: e.strength });
        continue;
      }
      const s = this.scores.get(e.boat);
      if (!s || this.over) continue;
      const bot = this.bots.get(e.boat);
      if (bot) botPickedUp(bot.mind, now, () => this.random());
      // When they tapped it: that many steps ago.
      const chosenAt = now - ((this.world.tick - e.chosen) * 1000) / RIVER.stepsPerSecond;
      const r = riverPickUp(s, e.kind, now, chosenAt);
      if (r.clash) {
        this.pending.push({ type: 'pickup', boat: e.boat, kind: e.kind, x: e.x, y: e.y, points: 0, clash: r.clash, ended: { score: r.score, clockMs: r.clockMs } });
        this.host.log('river_run', { how: 'clash', clash: r.clash, score: r.score, seconds: Math.round(r.clockMs / 1000), mode: this.mode });
      } else {
        this.pending.push({ type: 'pickup', boat: e.boat, kind: e.kind, x: e.x, y: e.y, points: r.points, clash: null, pace: r.pace });
      }
    }
    if (!this.over) this.botsChoose(now);
    // Clocks stop when a round is over (the scores are the results).
    if (!this.over) {
      for (const [boat, s] of this.scores) {
        const clockMs = s.clockMs;
        if (riverTick(s, now, dtMs, this.mode === 'solo')) {
          this.pending.push({ type: 'drained', boat });
          this.host.log('river_run', { how: 'drained', seconds: Math.round(clockMs / 1000), mode: this.mode });
        }
      }
    }
    if (this.world.tick % RIVER.stateEvery === 0) this.flush();
  }

  /** Each computer not after a piece, once it has thought long enough, chooses one. */
  private botsChoose(now: number) {
    for (const [id, bot] of this.bots) {
      const b = this.world.boats.get(id);
      if (!b) continue;
      const mind = bot.mind;
      if (b.target !== null) {
        mind.wantAt = null;
        continue;
      }
      // What it was after went (taken, or floated off): a moment to look again.
      mind.wantAt ??= now + between(mind.skill.rethinkMs, () => this.random());
      if (now < mind.wantAt) continue;
      const o = chooseBotPiece(this.world, id, this.scores.get(id)?.last ?? null, () => this.random(), mind.skill);
      if (o) this.world.steer(id, o.x, o.y, o.id);
      else mind.wantAt = now + between(mind.skill.rethinkMs, () => this.random());
    }
  }

  /**
   * Where everything is, 20 times a second. The players' list goes along only when it has changed
   * (a score, someone arriving), with clocks to the second as they're shown, and every 5 seconds
   * anyway (for a page that missed one): sent every time, it was about half of every update.
   * The round likewise, only when it changes (a new one, its end) and every 5 seconds: the page
   * counts its time left down from the updates' ticks (sent every time, it was a ninth of each).
   */
  private flush() {
    const w = this.world;
    const seconds = (ms: number) => ms - (ms % 1000);
    const again = w.tick % (RIVER.stepsPerSecond * 5) === 0;
    const players = this.players().map((p) => ({ ...p, clockMs: seconds(p.clockMs), bestClockMs: seconds(p.bestClockMs) }));
    const key = JSON.stringify(players);
    const changed = key !== this.playersSent || again;
    this.playersSent = key;
    const round = this.round();
    const roundKey = `${round.mode} ${round.minutes} ${round.over} ${round.level ?? ''} ${this.rounds}`;
    const newRound = roundKey !== this.roundSent || again;
    this.roundSent = roundKey;
    this.host.broadcast({
      t: 'rv-state',
      tick: w.tick,
      objs: w.objects.map(riverObjDyn),
      boats: [...w.boats.values()].map(riverBoatDyn),
      ...(changed && { players }),
      ...(newRound && { round }),
      events: this.pending,
    });
    this.pending = [];
  }

  /** Everyone was gone a while (types.ts): the round, everyone's run and the computers' next moves carry on from where they were. */
  stoodStill(ms: number) {
    this.endsAt += ms;
    this.lastStep += ms;
    for (const s of this.scores.values()) {
      if (s.runStart !== null) s.runStart += ms;
      if (s.lastScoredAt !== null) s.lastScoredAt += ms;
    }
    for (const b of this.bots.values()) if (b.mind.wantAt !== null) b.mind.wantAt += ms;
  }

  dispose() {
    this.kept = null;
    this.boats.clear();
    this.bots.clear();
    this.scores.clear();
  }

  stats() {
    const best = Math.max(0, ...[...this.scores.values()].map((s) => s.best));
    return { mode: this.mode, boats: this.boats.size, computers: this.bots.size, objects: this.world.objects.length, best, rounds: this.rounds };
  }
}
