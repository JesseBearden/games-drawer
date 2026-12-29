import { choosesLevel, choosesPlayers, defaultLevel, defaultPlayers, hasSetup, isRuledGame, isSolo, isSolVariant, RIVER, rulesFor, solDefaultRules, type GameChoices, type GameId, type TableSetup } from '@tank/shared';

/**
 * Your choices on each game's page. In a file of their own, with nothing of the page in it, so the
 * server's tests can pick a game with the very choices a page sends.
 */

/** What a game's page starts with, before you change anything: the table's own defaults. */
export function defaultChoices(id: GameId): GameChoices {
  const c: GameChoices = {};
  if (choosesPlayers(id)) c.players = defaultPlayers(id);
  if (choosesLevel(id)) c.level = defaultLevel(id);
  if (isRuledGame(id)) c.rules = { ...rulesFor(id) };
  if (id === 'mahjong') c.mahjong = { points: false, full: false, learning: false };
  if (id === 'river') c.river = RIVER.defaultRoundMinutes;
  if (id === 'spider') c.spider = 1;
  if (isSolVariant(id)) c.sol = solDefaultRules(id);
  return c;
}

/**
 * What a page picks a game for everyone with, or proposes it with: its choices (`shown`), if it has
 * any for that game (`yours`). A page that's just been loaded again hasn't heard what the table chose
 * last time, and sending the usual ones would put them back for everyone; with none, the server goes
 * by the ones it kept, and everyone sees them while the countdown runs. A game with no countdown
 * (Tanks) starts as this page shows it, and Jigsaw's puzzle is always the one ticked.
 */
export function picksWith(id: GameId, yours: GameChoices | null, shown: GameChoices): GameChoices | undefined {
  return yours || id === 'jigsaw' || !hasSetup(id) ? shown : undefined;
}

/**
 * The game picked is played by the table's choices, and they become this page's own too, whoever
 * made them: whoever picks a game sends their page's choices with it, so otherwise the next pick put
 * back what the table had changed (Claude's call, 2026-12-28). Only that game's: what you've chosen
 * on another's page stays. Not Jigsaw's picture, which starts at Surprise me each time (user), nor a
 * solitaire game's rules, which are each person's own.
 */
export function keepTableChoices(yours: Map<GameId, GameChoices>, t: TableSetup) {
  const id = t.pick;
  if (!id || id === 'jigsaw' || isSolo(id)) return;
  yours.set(id, {
    ...(yours.get(id) ?? defaultChoices(id)),
    ...(choosesPlayers(id) && { players: t.players }),
    ...(t.level && { level: t.level }),
    ...(t.rules && { rules: t.rules }),
    ...(id === 'mahjong' && { mahjong: t.mahjong }),
    ...(t.river && { river: t.river.minutes }),
  });
}
