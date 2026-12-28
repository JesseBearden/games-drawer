import { fewestPlayers, SEAT_COUNT, choosesPlayers, type GameId } from './games';

/**
 * How good the computers at a table are (user, 2026-12-28: an Easy / Medium / Hard choice in every
 * game that has computer players). One choice covers all of them, and a computer filling in for
 * someone who dropped out plays at it too. They never cheat at any level: they use only what a
 * person in that seat could see or remember.
 */
export const COMPUTER_LEVELS = ['easy', 'medium', 'hard'] as const;
export type ComputerLevel = (typeof COMPUTER_LEVELS)[number];
export const LEVEL_NAMES: Record<ComputerLevel, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

export const isComputerLevel = (v: unknown): v is ComputerLevel => (COMPUTER_LEVELS as readonly unknown[]).includes(v);

/** The games with computer players. */
export const LEVEL_GAMES: readonly GameId[] = ['hearts', 'spades', 'dominoes', 'threethirteen', 'mahjong', 'river', 'tanks'];
export const choosesLevel = (g: GameId | null): boolean => !!g && LEVEL_GAMES.includes(g);

/**
 * How they played before there was a choice, so nobody's game changes unless they choose (user,
 * 2026-12-28): Tanks' computers were Hard, everyone else's Medium.
 */
export const defaultLevel = (g: GameId | null): ComputerLevel => (g === 'tanks' ? 'hard' : 'medium');

/**
 * How many computers play this game with `people` in it, where the table picked `players` (for the
 * games that let it: CHOOSE_PLAYERS). The choice only shows when there are some.
 */
export function computersIn(g: GameId, players: number, people: number): number {
  if (!choosesLevel(g)) return 0;
  const count = choosesPlayers(g) ? Math.max(fewestPlayers(g), Math.min(SEAT_COUNT, players)) : SEAT_COUNT;
  return Math.max(0, count - people);
}
