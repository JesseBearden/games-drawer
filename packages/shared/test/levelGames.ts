import {
  deal,
  dealDominoes,
  DOMINOES_USUAL,
  dominoesComputerMove,
  DominoesRound,
  HEARTS_USUAL,
  HeartsRound,
  heartsComputerPass,
  heartsComputerPlay,
  BOT_SKILLS,
  MahjongHand,
  mjComputerClaim,
  mjComputerTurn,
  passDirFor,
  scoreSpadesHand,
  spadesComputerBid,
  spadesComputerPlay,
  SPADES_USUAL,
  SpadesRound,
  spadesWinners,
  THREE_THIRTEEN_USUAL,
  ThreeThirteenRound,
  TT_ROUNDS,
  ttComputerDiscard,
  ttComputerTakesDiscard,
  type ComputerLevel,
  World,
  type DominoesRules,
  type DominoesSkill,
  type HeartsRules,
  type MjRules,
  type MjClaim,
  type MjResult,
  type Rng,
  type SpadesRules,
  type TeamHandResult,
  type ThreeThirteenRules,
} from '../src';

/**
 * Whole games between computers of different levels, for the tests and scripts/levels-sim.ts. Each
 * takes the level in each seat and gives who won (a tie shares it) and the final scores. `rules`:
 * the table's (the usual ones unless given).
 */
export interface Played {
  /** Each seat's share of the win: 1, or 1/2 each for a tie. */
  won: number[];
  scores: number[];
}

/** Told how long each choice took, in ms, and the level that made it. */
export interface Timer {
  now(): number;
  took(level: string, ms: number): void;
}

const share = (scores: number[], best: number): number[] => {
  const n = scores.filter((s) => s === best).length;
  return scores.map((s) => (s === best ? 1 / n : 0));
};

const timed = <T>(timer: Timer | undefined, level: string, f: () => T): T => {
  if (!timer) return f();
  const t = timer.now();
  const r = f();
  timer.took(level, timer.now() - t);
  return r;
};

/** One hand of Hearts. */
export function heartsHand(levels: ComputerLevel[], hand: number, scores: number[], rng: Rng, timer?: Timer, rules: HeartsRules = HEARTS_USUAL) {
  const random = () => rng.next();
  const r = new HeartsRound(
    deal((n) => rng.int(0, n - 1)),
    rules.passing ? passDirFor(hand) : 'none',
    rules,
  );
  if (r.phase === 'passing') {
    const passes = [0, 1, 2, 3].map((s) => timed(timer, levels[s], () => heartsComputerPass(r, s, levels[s], scores, random)));
    passes.forEach((p, s) => r.submitPass(s, p));
  }
  while (r.phase === 'playing') {
    if (r.trickComplete) r.collect();
    else if (!r.play(r.turn, timed(timer, levels[r.turn], () => heartsComputerPlay(r, r.turn, levels[r.turn], scores, random)))) throw new Error('not allowed');
  }
  return r.result();
}

export function heartsGame(levels: ComputerLevel[], rng: Rng, timer?: Timer, rules: HeartsRules = HEARTS_USUAL): Played {
  const scores = [0, 0, 0, 0];
  for (let hand = 1; Math.max(...scores) < rules.target; hand++) {
    const { points } = heartsHand(levels, hand, scores, rng, timer, rules);
    for (let i = 0; i < 4; i++) scores[i] += points[i];
  }
  return { won: share(scores, Math.min(...scores)), scores };
}

/** One hand of Spades. */
export function spadesHand(levels: ComputerLevel[], dealer: number, scores: number[], bags: number[], rng: Rng, timer?: Timer, rules: SpadesRules = SPADES_USUAL): TeamHandResult[] {
  const random = () => rng.next();
  const before = { scores, bags };
  const r = new SpadesRound(
    deal((n) => rng.int(0, n - 1)),
    dealer,
    rules,
  );
  while (r.phase !== 'done') {
    const s = r.turn;
    if (r.trickComplete) r.collect();
    else if (r.phase === 'bidding') {
      if (!r.bid(s, timed(timer, levels[s], () => spadesComputerBid(r, s, levels[s], before, random)))) throw new Error('not allowed');
    }
    else if (!r.play(s, timed(timer, levels[s], () => spadesComputerPlay(r, s, levels[s], before, random)))) throw new Error('not allowed');
  }
  return scoreSpadesHand(r.bids as number[], r.tricks, bags, rules);
}

/** A game of Spades: `won` and `scores` are by team (seats 0 and 2, then 1 and 3). `hands` counts each team's hands and the ones it was set on. */
export function spadesGame(levels: ComputerLevel[], rng: Rng, timer?: Timer, rules: SpadesRules = SPADES_USUAL): Played & { hands: number; set: number[] } {
  const scores = [0, 0];
  let bags = [0, 0];
  const set = [0, 0];
  let hands = 0;
  for (let dealer = rng.int(0, 3); ; dealer = (dealer + 1) % 4) {
    const r = spadesHand(levels, dealer, scores, bags, rng, timer, rules);
    hands++;
    r.forEach((t, i) => ((scores[i] += t.points), (set[i] += t.set ? 1 : 0)));
    bags = r.map((t) => t.bagsAfter);
    const winners = spadesWinners(scores, rules);
    if (winners) return { won: [0, 1].map((t) => (winners.includes(t) ? 1 / winners.length : 0)), scores, hands, set };
  }
}

/** A game of Dominoes for two, three or four (as server/games/dominoes.ts plays it). */
export function dominoesGame(skills: DominoesSkill[], rng: Rng, timer?: Timer, rules: DominoesRules = DOMINOES_USUAL): Played {
  const n = skills.length;
  const seats = Array.from({ length: n }, (_, i) => i);
  const scores = [0, 0, 0, 0];
  const random = () => rng.next();
  const done = () => Math.max(...scores) >= rules.target;
  let leader: number | undefined;
  while (!done()) {
    const r = new DominoesRound(
      dealDominoes((k) => rng.int(0, k - 1), seats),
      { leader, rules },
    );
    const led = r.turn;
    while (r.phase === 'playing' && !done()) {
      const s = r.turn;
      if (r.mustPass(s)) r.pass(s);
      else if (r.mustDraw(s)) r.draw(s);
      else {
        const m = timed(timer, skills[s], () => dominoesComputerMove(r, s, skills[s], scores, random))!;
        const points = r.play(s, m.tile, m.arm);
        if (points === null) throw new Error('not allowed');
        scores[s] += points;
      }
    }
    if (r.result?.winner != null) scores[r.result.winner] += r.result.points;
    leader = r.result?.winner ?? r.next(led);
  }
  const playing = scores.slice(0, n);
  return { won: share(playing, Math.max(...playing)), scores: playing };
}

/** One round of Three Thirteen: each seat's points, and who went out. */
export function ttRound(levels: ComputerLevel[], round: number, rng: Rng, timer?: Timer, rules: ThreeThirteenRules = THREE_THIRTEEN_USUAL) {
  const seats = levels.map((_, i) => i);
  const random = () => rng.next();
  const r = new ThreeThirteenRound(round, round % seats.length, (n) => rng.int(0, n - 1), seats, rules);
  let turns = 0;
  while (r.phase === 'playing') {
    const s = r.turn;
    if (r.step === 'draw') {
      turns++;
      r.draw(s, timed(timer, levels[s], () => ttComputerTakesDiscard(r, s, levels[s], random)) ? 'discard' : 'stock');
    } else if (!r.throwAway(s, timed(timer, levels[s], () => ttComputerDiscard(r, s, levels[s], random)))) throw new Error('not allowed');
  }
  return { points: seats.map((s) => r.result![s].points), out: r.outSeat, turns: turns / seats.length };
}

/** A game of Three Thirteen: 11 rounds, the lowest total wins. */
export function ttGame(levels: ComputerLevel[], rng: Rng, timer?: Timer): Played {
  const scores = levels.map(() => 0);
  for (let round = 1; round <= TT_ROUNDS; round++) ttRound(levels, round, rng, timer).points.forEach((p, i) => (scores[i] += p));
  return { won: share(scores, Math.min(...scores)), scores };
}

/** One hand of Mahjong. */
export function mjHand(levels: ComputerLevel[], rules: MjRules, dealer: number, prevailing: number, rng: Rng, timer?: Timer, dice: Rng = rng): MjResult {
  const h = new MahjongHand(dealer, prevailing, rules, (n) => rng.int(0, n - 1));
  const random = () => dice.next();
  while (h.step !== 'done') {
    if (h.step === 'discard') {
      const s = h.turn;
      const a = timed(timer, levels[s], () => mjComputerTurn(h, s, levels[s], random));
      if (!(a.t === 'win' ? h.declareWin(s) : a.t === 'kong' ? h.declareKong(s, a.tile) : h.discard(s, a.tile))) throw new Error('not allowed');
    } else {
      const answers: (MjClaim | null)[] = [null, null, null, null];
      for (const s of h.claimants()) answers[s] = timed(timer, levels[s], () => mjComputerClaim(h, s, levels[s], random));
      h.resolve(answers);
    }
  }
  return h.result!;
}

/** A game of Mahjong: with points, once round the table (the dealer stays after winning, or nobody winning); without, eight hands, the most won. */
export function mjGame(points: boolean, levels: ComputerLevel[], rng: Rng, timer?: Timer): Played {
  const rules: MjRules = { points, full: false, learning: false };
  const scores = [0, 0, 0, 0];
  for (let passed = 0; passed < (points ? 4 : 8); ) {
    const dealer = passed % 4;
    const r = mjHand(levels, rules, dealer, 0, rng, timer);
    if (points) r.pay.forEach((p, i) => (scores[i] += p));
    else if (r.winner !== null) scores[r.winner]++;
    if (!points || (r.winner !== null && r.winner !== dealer)) passed++;
  }
  return { won: share(scores, Math.max(...scores)), scores };
}

/** A battle of Tanks, until someone wins with the nuke or `minutes` go by (then the most kills wins). Scores: kills. */
export function tanksGame(levels: ComputerLevel[], rng: Rng, timer?: Timer, minutes = 15): Played {
  const w = new World({ seed: rng.int(1, 0x7fffffff) });
  const ids = levels.map((l, i) => {
    const { id } = w.addTank({ name: `${l} ${i}`, controller: 'bot' });
    w.bots.get(id)!.skill = BOT_SKILLS[l];
    return id;
  });
  const kills = levels.map(() => 0);
  let won = -1;
  for (let t = 0; t < minutes * 60 * w.cfg.tickRate && won < 0; t++) {
    const t0 = timer?.now() ?? 0;
    const events = w.step();
    // (A step of the whole battle: every tank's thinking, and the shells.)
    if (timer) for (const l of new Set(levels)) timer.took(l, timer.now() - t0);
    for (const e of events) if (e.type === 'kill' && e.killer !== null && e.killer !== e.victim && ids.includes(e.killer)) kills[ids.indexOf(e.killer)]++;
    if (w.match.state === 'won') won = ids.indexOf(w.match.winner);
  }
  return { won: won >= 0 ? levels.map((_, i) => Number(i === won)) : share(kills, Math.max(...kills)), scores: kills };
}
