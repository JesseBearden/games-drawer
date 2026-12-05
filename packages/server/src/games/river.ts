import {
  newRiverScore,
  RIVER,
  riverBoatDyn,
  riverDraining,
  riverObjDyn,
  riverPickUp,
  riverTick,
  RiverWorld,
  type GameInput,
  type RiverEvent,
  type RiverPlayerView,
  type RiverScore,
} from '@tank/shared';
import { leftLongAgo, type GameHost, type Member, type ServerGame } from './types';

/**
 * River Game: everyone at the table floats on the same river, each in their own boat with their
 * own scoreboard. For now everyone plays the single-player rules (score, clock and the drain);
 * timed rounds and bumper boats for two to four players come next.
 */
export class RiverGame implements ServerGame {
  readonly id = 'river' as const;
  readonly capacity = RIVER.maxBoats;
  readonly world: RiverWorld;
  /** session -> boat id. Held while they're away (their boat waits on the river). */
  private boats = new Map<string, number>();
  private scores = new Map<number, RiverScore>();
  private pending: RiverEvent[] = [];
  private lastStep: number;

  constructor(private host: GameHost) {
    this.world = new RiverWorld((n) => host.randomInt(n));
    this.lastStep = host.now();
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
        draining: riverDraining(s, now),
        away: !m.conn,
      });
    }
    return out;
  }

  sendInit(m: Member) {
    const w = this.world;
    this.host.send(m, {
      t: 'rv-init',
      boat: this.boats.get(m.session) ?? -1,
      objs: w.objects.map(riverObjDyn),
      boats: [...w.boats.values()].map(riverBoatDyn),
      players: this.players(),
    });
  }

  handle(m: Member, input: GameInput) {
    if (input.t !== 'rv-go') return;
    const id = this.boats.get(m.session);
    if (id === undefined) return;
    this.world.steer(id, input.x, input.y, input.obj);
  }

  // ------------------------------------------------------------------ time

  step() {
    const now = this.host.now();
    const dtMs = Math.max(0, Math.min(250, now - this.lastStep));
    this.lastStep = now;
    // New litter is chosen to be fair to everyone partway through a run.
    this.world.lasts = [...this.scores.values()].flatMap((s) => (s.last === null ? [] : [s.last]));
    for (const e of this.world.step()) {
      const s = this.scores.get(e.boat);
      if (!s) continue;
      // When they tapped it: that many steps ago.
      const chosenAt = now - ((this.world.tick - e.chosen) * 1000) / RIVER.stepsPerSecond;
      const r = riverPickUp(s, e.kind, now, chosenAt);
      if (r.clash) {
        this.pending.push({ type: 'pickup', boat: e.boat, kind: e.kind, x: e.x, y: e.y, points: 0, clash: r.clash, ended: { score: r.score, clockMs: r.clockMs } });
        this.host.log('river_run', { how: 'clash', clash: r.clash, score: r.score, seconds: Math.round(r.clockMs / 1000) });
      } else {
        this.pending.push({ type: 'pickup', boat: e.boat, kind: e.kind, x: e.x, y: e.y, points: r.points, clash: null, pace: r.pace });
      }
    }
    for (const [boat, s] of this.scores) {
      const clockMs = s.clockMs;
      if (riverTick(s, now, dtMs)) {
        this.pending.push({ type: 'drained', boat });
        this.host.log('river_run', { how: 'drained', seconds: Math.round(clockMs / 1000) });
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
    return { boats: this.boats.size, objects: this.world.objects.length, best };
  }
}
