import {
  deal,
  HEARTS_TARGET,
  HeartsRound,
  heartsComputerPass,
  heartsComputerPlay,
  passDirFor,
  scoreSpadesHand,
  spadesComputerBid,
  spadesComputerPlay,
  SpadesRound,
  spadesWinners,
  type ComputerLevel,
  type Rng,
  type TeamHandResult,
} from '../src';

/**
 * Whole games between computers of different levels, for the tests and scripts/levels-sim.ts. Each
 * takes the level in each seat and gives who won (a tie shares it) and the final scores.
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
export function heartsHand(levels: ComputerLevel[], hand: number, scores: number[], rng: Rng, timer?: Timer) {
  const random = () => rng.next();
  const r = new HeartsRound(
    deal((n) => rng.int(0, n - 1)),
    passDirFor(hand),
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

export function heartsGame(levels: ComputerLevel[], rng: Rng, timer?: Timer): Played {
  const scores = [0, 0, 0, 0];
  for (let hand = 1; Math.max(...scores) < HEARTS_TARGET; hand++) {
    const { points } = heartsHand(levels, hand, scores, rng, timer);
    for (let i = 0; i < 4; i++) scores[i] += points[i];
  }
  return { won: share(scores, Math.min(...scores)), scores };
}

/** One hand of Spades. */
export function spadesHand(levels: ComputerLevel[], dealer: number, scores: number[], bags: number[], rng: Rng, timer?: Timer): TeamHandResult[] {
  const random = () => rng.next();
  const before = { scores, bags };
  const r = new SpadesRound(
    deal((n) => rng.int(0, n - 1)),
    dealer,
  );
  while (r.phase !== 'done') {
    const s = r.turn;
    if (r.trickComplete) r.collect();
    else if (r.phase === 'bidding') r.bid(s, timed(timer, levels[s], () => spadesComputerBid(r, s, levels[s], before, random)));
    else if (!r.play(s, timed(timer, levels[s], () => spadesComputerPlay(r, s, levels[s], before, random)))) throw new Error('not allowed');
  }
  return scoreSpadesHand(r.bids as number[], r.tricks, bags);
}

/** A game of Spades: `won` and `scores` are by team (seats 0 and 2, then 1 and 3). `hands` counts each team's hands and the ones it was set on. */
export function spadesGame(levels: ComputerLevel[], rng: Rng, timer?: Timer): Played & { hands: number; set: number[] } {
  const scores = [0, 0];
  let bags = [0, 0];
  const set = [0, 0];
  let hands = 0;
  for (let dealer = rng.int(0, 3); ; dealer = (dealer + 1) % 4) {
    const r = spadesHand(levels, dealer, scores, bags, rng, timer);
    hands++;
    r.forEach((t, i) => ((scores[i] += t.points), (set[i] += t.set ? 1 : 0)));
    bags = r.map((t) => t.bagsAfter);
    const winners = spadesWinners(scores);
    if (winners) return { won: [0, 1].map((t) => (winners.includes(t) ? 1 / winners.length : 0)), scores, hands, set };
  }
}
