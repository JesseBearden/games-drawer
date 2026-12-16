// Which solver plays which deal.
import type { SolBoard } from '../../packages/shared/src/solitaire';
import type { Budget, DealKey, SolveResult } from './common';
import { solveFreecell } from './freecell';
import { solveKlondike } from './klondike';
import { solvePyramid } from './pyramid';
import { solveSpider } from './spider';

export function solverFor(key: DealKey): (b: SolBoard, budget: Budget) => SolveResult {
  if (key === 'freecell') return solveFreecell;
  if (key.startsWith('klondike')) return solveKlondike;
  if (key.startsWith('pyramid')) return solvePyramid;
  return solveSpider;
}
