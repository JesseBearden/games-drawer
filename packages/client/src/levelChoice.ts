import { computersIn, LEVEL_NAMES, COMPUTER_LEVELS, rulesFor, type ComputerLevel, type GameId, type TableRules } from '@tank/shared';

/**
 * How good the computers are, on a game's page (user, 2026-12-28): Easy, Medium or Hard, one choice
 * for all of them. Anyone can change it. It only shows when computers will play.
 */

/** What each level means in each game, after "The computers" (or "The computer"). */
const ABOUT: Partial<Record<GameId, Record<ComputerLevel, string>>> = {
  hearts: {
    easy: 'might forget what’s been played, or get stuck with the queen of spades.',
    medium: 'will duck points and get rid of the queen, but won’t count every card.',
    hard: 'will remember every card, gang up on the leader, and might try to shoot the moon.',
  },
  spades: {
    easy: 'will bid on aces and kings, never bid nil, and won’t worry about bags.',
    medium: 'will bid what the cards are worth and save a nil, but won’t count every card.',
    hard: 'will remember every card, watch the bags, and break your nil if you let them.',
  },
  // (Spades with other rules: spadesAbout, below.)
  dominoes: {
    easy: 'might miss a play that scores, and get stuck with big tiles.',
    medium: 'will take points when they can and get rid of big tiles.',
    hard: 'will remember which tiles have gone, and plan ahead to score.',
  },
  threethirteen: {
    easy: 'might throw away half a set, or miss a card they could use.',
    medium: 'will build sets and runs, but won’t remember what’s been thrown away.',
    hard: 'will remember every card thrown away, and plan a turn or two ahead.',
  },
  mahjong: {
    easy: 'might break up a set they were building, or miss a tile they could take.',
    medium: 'will finish a hand as fast as they can, but won’t watch yours.',
    hard: 'will avoid throwing what you might be waiting for and, with points, go for hands that score more.',
  },
  river: {
    easy: 'will take their time, and often slip up.',
    medium: 'will take their time and sometimes slip up, so quick decisions beat them.',
    hard: 'will choose quickly and hardly ever slip up, so you’ll need to be quick and careful.',
  },
  tanks: {
    easy: 'will take their time to fire, and miss a lot.',
    medium: 'will take a bit longer to aim, and need more shots to find you.',
    hard: 'will fire quickly, and find you after a few shots.',
  },
};

/** Spades' line leaves out nil with Nil off, and bags when they cost nothing (Additional Settings). */
function spadesAbout(level: ComputerLevel, rules: TableRules | undefined): string {
  const { nil, bags } = rulesFor('spades', rules);
  if (nil && bags) return ABOUT.spades![level];
  if (level === 'medium') return `will bid what the cards are worth${nil ? ' and save a nil' : ''}, but won’t count every card.`;
  if (level === 'easy') return nil ? 'will bid on aces and kings, and never bid nil.' : bags ? 'will bid on aces and kings, and won’t worry about bags.' : 'will only bid on aces and kings.';
  return nil ? 'will remember every card, and break your nil if you let them.' : bags ? 'will remember every card, and watch the bags.' : 'will remember every card that’s been played.';
}

/** What the computers do at this level, after "They" (Game Rules has it too), or nothing where the game hasn't any. */
export const aboutComputers = (game: GameId, level: ComputerLevel): string => ABOUT[game]?.[level] ?? '';

/**
 * The heading, the three buttons and the line under them, or nothing with no computers in the
 * game: `players` is how many the table picked, `people` how many of them are people.
 */
export function levelHtml(game: GameId, level: ComputerLevel, players: number, people: number, rules?: TableRules): string {
  const computers = computersIn(game, players, people);
  const about = game === 'spades' ? spadesAbout(level, rules) : ABOUT[game]?.[level];
  if (!computers || !about) return '';
  let html = '<h2 class="pc-h3">Computer players</h2><div class="tb-count" role="radiogroup" aria-label="Computer players">';
  for (const l of COMPUTER_LEVELS) {
    const on = l === level;
    html += `<button class="pc-btn ${on ? 'pc-btn-main' : 'pc-btn-plain'}" data-level="${l}" role="radio" aria-checked="${on}" type="button">${LEVEL_NAMES[l]}</button>`;
  }
  return `${html}</div><p class="tb-sub">The ${computers === 1 ? 'computer' : 'computers'} ${about}</p>`;
}
