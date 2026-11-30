/* The card games' score sheet, as HTML (kept apart from the views so it can be tested on its own). */

/**
 * A score sheet: one row per player, name on the left (one line), the points each hand scored
 * across, and the running total at the end. `history` is the running totals after each hand, one
 * array per row. With no room for every hand the oldest drop off: phones show the last 3,
 * anything else the last 8. `fresh` picks out the hand that just ended. `unit` heads each column
 * (Three Thirteen plays rounds, not hands); phones show only its number, leaving room for the names.
 */
export function scoreSheetHtml(rows: { label: string; history: number[]; total: number }[], fresh: boolean, unit = 'Hand'): string {
  const n = rows[0]?.history.length ?? 0;
  const cls = (i: number) => {
    const back = n - 1 - i;
    return `ht-h${back >= 8 ? ' ht-older' : back >= 3 ? ' ht-old' : ''}${fresh && back === 0 ? ' ht-fresh' : ''}`;
  };
  const num = (x: number) => (x < 0 ? `−${-x}` : String(x));
  let html = '<table class="ht-table ht-sheet"><thead><tr><th class="ht-who"></th>';
  for (let i = 0; i < n; i++) html += `<th class="${cls(i)}"><span class="ht-unit">${unit} </span>${i + 1}</th>`;
  html += '<th class="ht-tot">Total</th></tr></thead><tbody>';
  for (const r of rows) {
    html += `<tr><th class="ht-who" scope="row"><span class="pc-nm">${r.label}</span></th>`;
    r.history.forEach((t, i) => (html += `<td class="${cls(i)}">${num(t - (i ? r.history[i - 1] : 0))}</td>`));
    html += `<td class="ht-tot">${num(r.total)}</td></tr>`;
  }
  return html + '</tbody></table>';
}

/**
 * The box a card or tile game's score sheet opens in, the same in every game: its title, what the
 * game says first (how the hand went), the sheet, a note under it ("First to 100 ends the game."),
 * anything after that (who we're waiting for), then its buttons. All safe HTML.
 */
export function sheetPanelHtml(p: { title: string; before?: string; sheet: string; note: string; after?: string; actions: string }): string {
  return `<div class="ht-panel pc-sheet"><h2>${p.title}</h2>${p.before ?? ''}${p.sheet}<p class="pc-small">${p.note}</p>${p.after ?? ''}<div class="actions">${p.actions}</div></div>`;
}

/** Who won, for the sheet's title: "You win!", "Sam wins!" or "Sam & Liz win!" (`names` are safe HTML). */
export function winTitle(youWon: boolean, names: string[]): string {
  return youWon ? 'You win!' : `${names.join(' & ')} ${names.length > 1 ? 'win' : 'wins'}!`;
}

/** The sheet's buttons once the game is over: New game (for someone with a seat), any of the game's own, then Switch game. */
export function gameOverActions(seated: boolean, more = ''): string {
  return `${seated ? '<button class="pc-btn pc-btn-main" data-act="again" type="button">New game</button>' : ''}${more}<button class="pc-btn pc-btn-plain" data-act="lobby" type="button">Switch game</button>`;
}

/** The sheet's button while it's open in the middle of a hand. */
export const CLOSE_SCORES_HTML = '<button class="pc-btn pc-btn-main" data-act="close-scores" type="button">Close</button>';
