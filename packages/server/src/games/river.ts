import {
  newRiverScore,
  RIVER,
  riverBoatDyn,
  riverDraining,
  riverObjDyn,
  riverPickUp,
  riverStandings,
  riverTick,
  RiverWorld,
  type GameInput,
  type RiverEvent,
  type RiverMode,
  type RiverPlayerView,
  type RiverRound,
  type RiverScore,
} from '@tank/shared';
import { leftLongAgo, type GameHost, type Member, type ServerGame } from './types';

/**
 * River Game. Everyone at the table floats on the same river, each in their own boat with their
 * own scoreboard (score, best, clock, longest run).
 * - One person: the single-player game. No time limit; points drain after 10 seconds without
 *   scoring.
 * - Two to four: a timed round (2, 3 or 5 minutes, picked at the table). No drain; highest score
 *   at the end wins, and everyone compares their longest run on the clock too. Then Play again.
 * Which it is is settled when the game starts, by how many people are at the table.
 */
export class RiverGame implements ServerGame {
  readonly id = 'river' as const;
  readonly capacity = RIVER.maxBoats;
  readonly world: RiverWorld;
  readonly mode: RiverMode;
  readonly minutes: number;
  /** session -> boat id. Held while they're away (their boat waits on the river). */
  private boats = new Map<string, number>();
  private scores = new Map<number, RiverScore>();
  private pending: RiverEvent[] = [];
  private lastStep: number;
  /** When the round ends (timed rounds), and whether it has. */
  private endsAt = 0;
  private over = false;
  private rounds = 0;

  constructor(
    private host: GameHost,
    opts: { minutes?: number; mode?: RiverMode } = {},
  ) {
    this.world = new RiverWorld((n) => host.randomInt(n));
    this.lastStep = host.now();
    this.minutes = opts.minutes ?? RIVER.defaultRoundMinutes;
    this.mode = opts.mode ?? (host.members().filter((m) => m.conn).length >= 2 ? 'round' : 'solo');
    if (this.mode === 'round') this.startRound();
  }

  private startRound() {
    this.endsAt = this.host.now() + this.minutes * 60_000;
    this.over = false;
    this.rounds++;
    for (const id of this.scores.keys()) this.scores.set(id, newRiverScore());
    this.host.log('river_round_start', { minutes: this.minutes, boats: this.boats.size, round: this.rounds });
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
    this.host.log('river_round_end', { minutes: this.minutes, boats: this.boats.size, top: top?.score ?? 0 });
  }

  // ------------------------------------------------------------------ people

  /** Everyone gets a boat while there's one free; anyone else watches until one frees up. */
  addPlayer(m: Member): boolean {
    if (this.boats.has(m.session)) return true;
    if (this.boats.size >= this.capacity) return true;
    const id = this.world.freeBoatId();
    this.world.addBoat(id);
    this.boats.set(m.session, id);
    this.scores.set(id, newRiverScore());
    return true;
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

  removePlayer(m: Member) {
    const id = this.boats.get(m.session);
    if (id === undefined) return;
    this.boats.delete(m.session);
    this.world.removeBoat(id);
    this.scores.delete(id);
  }

  /** Someone watching takes the boat of someone who left, or has been gone a while. */
  seatWatchers() {
    const now = this.host.now();
    for (const m of this.host.members()) {
      if (!m.conn || this.boats.has(m.session)) continue;
      if (this.boats.size >= this.capacity) {
        const gone = [...this.boats.keys()].find((s) => {
          const o = this.host.member(s);
          return !o || leftLongAgo(o, now);
        });
        if (gone === undefined) return;
        const o = this.host.member(gone);
        if (o) this.removePlayer(o);
        else {
          const id = this.boats.get(gone)!;
          this.boats.delete(gone);
          this.world.removeBoat(id);
          this.scores.delete(id);
        }
      }
      this.addPlayer(m);
      this.sendInit(m);
    }
  }

  renamed() {}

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
    return out;
  }

  round(): RiverRound {
    const leftMs = this.mode === 'round' && !this.over ? Math.max(0, this.endsAt - this.host.now()) : 0;
    return { mode: this.mode, minutes: this.minutes, leftMs, over: this.over };
  }

  sendInit(m: Member) {
    const w = this.world;
    this.host.send(m, {
      t: 'rv-init',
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
    const now = this.host.now();
    const dtMs = Math.max(0, Math.min(250, now - this.lastStep));
    this.lastStep = now;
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

  private flush() {
    const w = this.world;
    this.host.broadcast({
      t: 'rv-state',
      tick: w.tick,
      objs: w.objects.map(riverObjDyn),
      boats: [...w.boats.values()].map(riverBoatDyn),
      players: this.players(),
      round: this.round(),
      events: this.pending,
    });
    this.pending = [];
  }

  dispose() {
    this.boats.clear();
    this.scores.clear();
  }

  stats() {
    const best = Math.max(0, ...[...this.scores.values()].map((s) => s.best));
    return { mode: this.mode, boats: this.boats.size, objects: this.world.objects.length, best, rounds: this.rounds };
  }
}
