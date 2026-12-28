import {
  TANK_BOT_NAMES,
  heliDyns,
  Rng,
  randomSeed,
  sameDyn,
  STILL_STATE_TICKS,
  tankDyn,
  tankInfo,
  uniqueName,
  World,
  type ComputerLevel,
  type GameConfig,
  type GameEvent,
  type Snapshot,
  type Tank,
  type TankDyn,
  type TankInfo,
  type GameInput,
} from '@tank/shared';
import { botPlays, leftLongAgo, type GameHost, type Member, type Outgoing, type ServerGame } from './types';

/** A player may ask for a fresh snapshot at most this often. */
const RESYNC_COOLDOWN_MS = 2000;

/**
 * The artillery game. Every member drives a tank; bots fill the room to `botMinTanks`, give
 * their tank to a newcomer, and drive for anyone who disconnects until they come back.
 */
export class TanksGame implements ServerGame {
  readonly id = 'tanks' as const;
  readonly world: World;
  /** session -> tank id. Held while the member is disconnected. */
  private seats = new Map<string, number>();
  private pending: GameEvent[] = [];
  private removed: number[] = [];
  private rng: Rng;
  private lastResync = new Map<string, number>();
  /** The last state that went to everyone (skipped repeats don't count). */
  private lastDyn: TankDyn[] = [];
  private lastStateTick = 0;
  /** How many states in a row have shown nothing moving. */
  private stillStates = 0;

  constructor(
    private host: GameHost,
    opts: { cfg?: Partial<GameConfig>; seed?: number } = {},
    /** How good the bots are, the ones driving for someone who dropped out included. */
    readonly level: ComputerLevel = 'hard',
  ) {
    const seed = opts.seed ?? randomSeed();
    this.rng = new Rng(seed ^ 0x5bd1e995);
    this.world = new World({ cfg: opts.cfg, seed, botLevel: level });
    this.rebalanceBots();
  }

  get capacity() {
    return this.world.cfg.maxTanksPerRoom;
  }

  tankIdOf(session: string): number | null {
    return this.seats.get(session) ?? null;
  }

  private ownerOf(tankId: number): Member | undefined {
    for (const [session, id] of this.seats) if (id === tankId) return this.host.member(session);
    return undefined;
  }

  private isSeat(tankId: number) {
    for (const id of this.seats.values()) if (id === tankId) return true;
    return false;
  }

  private unreservedBots(): Tank[] {
    return [...this.world.tanks.values()].filter((t) => t.controller === 'bot' && !this.isSeat(t.id));
  }

  // ------------------------------------------------------------------ seats

  addPlayer(m: Member, _seat?: number, was?: string): boolean {
    if (this.seats.has(m.session)) return true;
    const kept = this.kept;
    this.kept = null;
    if (kept && kept.session === was && this.world.tanks.has(kept.tank)) this.giveBack(m, kept.tank);
    else {
      if (kept) this.letGo(kept.tank);
      this.freeNameFromBots(m.name);
      if (!this.seatNewcomer(m)) return false;
    }
    this.rebalanceBots();
    return true;
  }

  /**
   * A tank kept for someone coming back in a new tab (removePlayer with comingBack), until the
   * room adds them on their new session (addPlayer's `was`).
   */
  private kept: { session: string; tank: number } | null = null;

  /**
   * Someone back in a new tab drives the tank they left, just as it is (user, 2026-12-07: "give
   * them back their old tank at whatever level / status it was"): its level, kills, lives, shield
   * and perks, and its place, on the ground, under the helicopter, under its parachute, or knocked
   * out and waiting for the helicopter like anyone else.
   */
  private giveBack(m: Member, id: number) {
    const t = this.world.tanks.get(id)!;
    this.seats.set(m.session, id);
    this.world.setController(id, m.conn ? 'human' : 'bot');
    t.name = m.name;
    this.wearColour(t, m.color);
    t.infoDirty = true;
    this.freeNameFromBots(m.name);
  }

  /** A tank nobody drives any more becomes an ordinary bot (rebalanceBots may then take it away). */
  private letGo(id: number) {
    const t = this.world.tanks.get(id);
    if (!t) return;
    // It would otherwise sit there, undriven, under their name.
    this.world.setController(t.id, 'bot');
    t.name = this.botName();
    t.infoDirty = true;
  }

  /** People keep their room colour in every game; a bot wearing it changes. */
  private wearColour(t: Tank, color: number) {
    t.color = color;
    for (const other of this.world.tanks.values()) {
      if (other === t || other.color !== color) continue;
      other.color = this.world.freeColor();
      other.infoDirty = true;
    }
  }

  reconnect(m: Member): boolean {
    const id = this.seats.get(m.session);
    if (id !== undefined && this.world.tanks.has(id)) {
      const t = this.world.tanks.get(id)!;
      const fromBot = t.controller === 'bot';
      this.world.setController(id, 'human');
      t.infoDirty = true;
      this.host.log('reclaim', { pid: m.pid, success: true, device: m.device });
      return fromBot;
    }
    this.seats.delete(m.session);
    this.host.log('reclaim', { pid: m.pid, success: false, device: m.device });
    this.addPlayer(m);
    return false;
  }

  disconnect(m: Member, reason: string): string | null {
    const id = this.seats.get(m.session);
    if (id === undefined || !this.world.tanks.has(id)) return null;
    this.world.setController(id, 'bot');
    this.markInfo(id);
    this.host.log('bot_handoff', { pid: m.pid, tank: id, reason, device: m.device });
    return 'A bot is driving their tank.';
  }

  removePlayer(m: Member, opts?: { comingBack?: boolean }) {
    const id = this.seats.get(m.session);
    this.seats.delete(m.session);
    this.lastResync.delete(m.session);
    if (id !== undefined && this.world.tanks.has(id) && opts?.comingBack) {
      // The same person in a new tab: their tank waits, as it is, for addPlayer (still bot-driven,
      // as it was while they were away). Anything kept before and never claimed is let go.
      if (this.kept) this.letGo(this.kept.tank);
      this.kept = { session: m.session, tank: id };
      return;
    }
    // Their tank becomes an ordinary bot; rebalanceBots then removes it if the room has more tanks
    // than it needs.
    if (id !== undefined) this.letGo(id);
    this.rebalanceBots();
  }

  /**
   * Four tanks and more people (a table holds six): the rest watch, and get a tank once one is
   * free: a person left, or has been gone a while and a computer is driving theirs (user,
   * 2026-11-26). Someone gone who comes back later watches in turn.
   */
  seatWatchers() {
    const now = this.host.now();
    // Stepped out to look at the other games (Switch game with friends): a computer drives their
    // tank from BOT_TAKEOVER_MS on, as one plays a card game's turns (types.ts botPlays), and
    // hands it back once they're back in. (A dropped connection hands it over at once: disconnect.)
    for (const [session, id] of this.seats) {
      const m = this.host.member(session);
      const t = this.world.tanks.get(id);
      const want = m && botPlays(m, now) ? 'bot' : 'human';
      if (m?.conn && t && t.controller !== want) this.world.setController(id, want);
    }
    for (const m of this.host.members()) {
      if (!m.conn || this.seats.has(m.session)) continue;
      const full = !this.unreservedBots().length && this.world.tanks.size >= this.world.cfg.maxTanksPerRoom;
      if (full) {
        const gone = [...this.seats.keys()].find((s) => {
          const o = this.host.member(s);
          return !o || leftLongAgo(o, now);
        });
        if (gone === undefined) return;
        const o = this.host.member(gone);
        if (o) this.removePlayer(o);
        else this.seats.delete(gone);
      }
      if (!this.addPlayer(m)) return;
      this.sendInit(m, false);
    }
  }

  renamed(m: Member) {
    this.freeNameFromBots(m.name);
    const id = this.seats.get(m.session);
    const t = id !== undefined ? this.world.tanks.get(id) : undefined;
    if (t) {
      t.name = m.name;
      t.infoDirty = true;
    }
  }

  /** Give a member a fresh tank: replace an unreserved bot, or take a free slot. */
  private seatNewcomer(m: Member): boolean {
    const w = this.world;
    const bots = this.unreservedBots();
    let id: number;
    if (bots.length) {
      // Prefer replacing a bot that is dead or still on its helicopter.
      const bot = bots.find((b) => b.phase === 'dead' || b.phase === 'carried') ?? bots[0];
      id = bot.id;
      w.removeTank(id);
      this.removed.push(id);
      this.host.log('bot_replaced', { tank: id });
    } else if (w.tanks.size < w.cfg.maxTanksPerRoom) {
      id = w.freeTankId();
    } else {
      return false;
    }
    const t = w.addTank({ id, name: m.name, controller: m.conn ? 'human' : 'bot', color: m.color });
    this.wearColour(t, m.color);
    this.seats.set(m.session, t.id);
    return true;
  }

  /** Bots give up a name a person wants (they share the default name list). */
  private freeNameFromBots(name: string) {
    const lower = name.toLowerCase();
    for (const t of this.world.tanks.values()) {
      if (t.controller === 'bot' && !this.isSeat(t.id) && t.name.toLowerCase() === lower) {
        t.name = this.botName();
        t.infoDirty = true;
      }
    }
  }

  /** Keep at least botMinTanks tanks; trim surplus unreserved bots. */
  private rebalanceBots() {
    const w = this.world;
    const target = Math.min(w.cfg.maxTanksPerRoom, Math.max(w.cfg.botMinTanks, this.seats.size));
    while (w.tanks.size < target) {
      const t = w.addTank({ name: this.botName(), controller: 'bot' });
      this.markInfo(t.id);
    }
    if (w.tanks.size > target) {
      const surplus = this.unreservedBots().sort((a, b) => rank(a) - rank(b));
      while (w.tanks.size > target && surplus.length) {
        const bot = surplus.shift()!;
        w.removeTank(bot.id);
        this.removed.push(bot.id);
      }
    }
  }

  private botName() {
    const taken = new Set<string>();
    for (const t of this.world.tanks.values()) taken.add(t.name.toLowerCase());
    for (const m of this.host.members()) taken.add(m.name.toLowerCase());
    const free = TANK_BOT_NAMES.filter((n) => !taken.has(n.toLowerCase()));
    return free.length ? this.rng.pick(free) : uniqueName(this.rng.pick(TANK_BOT_NAMES), taken);
  }

  // ------------------------------------------------------------------ input

  handle(m: Member, input: GameInput) {
    const id = this.seats.get(m.session);
    if (id === undefined) return;
    const w = this.world;
    const tank = w.tanks.get(id);
    const msg = input;
    switch (msg.t) {
      case 'aim':
      case 'fire':
      case 'move':
      case 'drop': {
        if (!tank) return;
        // While carried, only 'drop' drops you. The page sends it for any gameplay press while it
        // sees you carried (TankView.tryDrop). Nothing else is a press: aim streams while an aim
        // key is held, and 'move' also goes out when a move key, a touch arrow or a pad bumper is
        // let go, or the page loses focus (Input.releaseAll). Either would drop you wherever the
        // helicopter happens to be. A fire or move sent before the page knew you were carried is
        // ignored too; the next press drops you.
        if (tank.phase === 'carried') {
          if (msg.t === 'aim') w.setAim(id, msg.angle, msg.power);
          else if (msg.t === 'drop') w.requestDrop(id);
          return;
        }
        if (msg.t === 'aim') w.setAim(id, msg.angle, msg.power);
        else if (msg.t === 'fire') w.fire(id, msg.angle, msg.power);
        else if (msg.t === 'move') w.setMove(id, msg.dir);
        return;
      }
      case 'resync': {
        const now = this.host.now();
        if (now - (this.lastResync.get(m.session) ?? -Infinity) < RESYNC_COOLDOWN_MS) return;
        this.lastResync.set(m.session, now);
        this.sendInit(m, false);
        return;
      }
      default:
        return;
    }
  }

  // ------------------------------------------------------------------ sync

  private markInfo(tankId: number | null) {
    if (tankId === null) return;
    const t = this.world.tanks.get(tankId);
    if (t) t.infoDirty = true;
  }

  private info(t: Tank): TankInfo {
    const owner = this.ownerOf(t.id);
    return tankInfo(t, owner ? { name: owner.name, alias: owner.alias } : null, !!owner && !owner.conn);
  }

  snapshot(): Snapshot {
    const w = this.world;
    return {
      tick: w.tick,
      terrain: w.terrain.toData(),
      terrainSeed: w.terrainSeed,
      terrainRev: w.terrainRev,
      wind: w.wind,
      tanks: [...w.tanks.values()].map((t) => this.info(t)),
      dyn: [...w.tanks.values()].map(tankDyn),
      helis: heliDyns(w),
      shells: w.shells.map((s) => ({ id: s.id, owner: s.owner, x: s.x, y: s.y, vx: s.vx, vy: s.vy })),
      match: w.match,
    };
  }

  sendInit(m: Member, reclaimed: boolean) {
    // No tank (four are playing): they watch the whole battlefield until one frees up (tankId -1).
    const id = this.seats.get(m.session) ?? -1;
    this.host.send(m, { t: 'init', tankId: id, reclaimed, config: this.world.cfg, snapshot: this.snapshot() });
  }

  step() {
    const w = this.world;
    // A tank kept for someone coming back (removePlayer) that nobody claimed.
    if (this.kept) {
      this.letGo(this.kept.tank);
      this.kept = null;
      this.rebalanceBots();
    }
    const events = w.step();
    if (events.length) {
      this.pending.push(...events);
      this.logGameEvents(events);
      // Winners get a line in room chat (and its history, so late joiners see it too).
      for (const e of events) if (e.type === 'win') this.host.systemChat(`${e.name} won!`);
    }
    if (w.tick % w.cfg.stateEvery === 0) this.flush();
  }

  private flush() {
    const w = this.world;
    const out: Outgoing[] = [];
    if (this.removed.length) {
      out.push({ msg: { t: 'removed', tanks: this.removed } });
      this.removed = [];
    }
    const dirty: TankInfo[] = [];
    for (const t of w.tanks.values()) {
      if (t.infoDirty) {
        t.infoDirty = false;
        dirty.push(this.info(t));
      }
    }
    if (dirty.length) out.push({ msg: { t: 'info', tanks: dirty } });
    if (this.pending.length) {
      out.push({ msg: { t: 'events', tick: w.tick, events: this.pending } });
      this.pending = [];
    }
    const dyn = [...w.tanks.values()].map(tankDyn);
    const helis = heliDyns(w);
    // A still battlefield: nothing said, nothing in the air, nobody moving. Its first repeat goes
    // out (that's how a page knows it's still), then one each STILL_STATE_TICKS.
    const still = !out.length && !helis.length && !w.shells.length && w.match.state !== 'won' && sameDyn(dyn, this.lastDyn);
    this.stillStates = still ? this.stillStates + 1 : 0;
    const repeat = this.stillStates > 1 && w.tick - this.lastStateTick < STILL_STATE_TICKS;
    if (!repeat) {
      this.lastDyn = dyn;
      this.lastStateTick = w.tick;
    }
    out.push({ msg: { t: 'state', tick: w.tick, dyn, helis }, repeat });
    this.host.broadcastTogether(out);
  }

  /** Everyone was gone a while (types.ts): the battle goes by its own ticks, so it picks up where it was. */
  stoodStill() {}

  dispose() {
    this.seats.clear();
    this.kept = null;
  }

  stats() {
    const tanks = [...this.world.tanks.values()];
    return { tanks: tanks.length, bots: tanks.filter((t) => t.controller === 'bot').length };
  }

  private logGameEvents(events: GameEvent[]) {
    const humans = this.host.members().filter((m) => m.conn).length;
    for (const e of events) {
      switch (e.type) {
        case 'fire':
          this.host.log('shot', { tank: e.tank, spread: e.spread, controller: e.controller, level: e.level, humans });
          break;
        case 'death':
        case 'kill':
        case 'milestone':
        case 'runStart':
        case 'runReset':
        case 'win':
        case 'nuke':
        case 'heliDown': {
          const { type, ...rest } = e;
          // A win carries the winner's name for the screens; the log never holds names (/privacy).
          const fields: Record<string, unknown> = { ...rest };
          delete fields.name;
          const tankId = 'tank' in e ? e.tank : 'killer' in e ? e.killer : null;
          const t = tankId !== null ? this.world.tanks.get(tankId) : undefined;
          this.host.log(type, { ...fields, runId: t?.runId, humans });
          break;
        }
        default:
          break;
      }
    }
  }
}

/** Bots to remove first: dead or still on the helicopter, then the rest. */
function rank(t: Tank) {
  return t.phase === 'dead' ? 0 : t.phase === 'carried' ? 1 : 2;
}
