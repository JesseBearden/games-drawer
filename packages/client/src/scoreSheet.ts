/* The card games' score sheet, as HTML (kept apart from the views so it can be tested on its own). */

import { escapeHtml, nameHtml } from './html';

/** A score as it's shown: one below zero with a real minus sign, "−26". */
export const num = (x: number) => (x < 0 ? `−${-x}` : String(x));

/**
 * The seats in the game, you first, then in turn order (someone watching sees it from seat 0's
 * place). A seat not in play (`playing: false`: the table chose fewer players) is left out.
 */
export function seatOrder(seats: readonly { playing?: boolean }[], me: number | null): number[] {
  const first = me ?? 0;
  return seats.map((_, k) => (first + k) % seats.length).filter((s) => seats[s].playing !== false);
}

/** Rows for a score sheet with one row per player in the game: you first, then in turn order. */
export function seatRows(seats: readonly { name: string; score: number; playing?: boolean }[], history: number[][], mySeat: number | null) {
  return seatOrder(seats, mySeat).map((s) => ({ label: escapeHtml(seats[s].name), history: history.map((h) => h[s]), total: seats[s].score }));
}

/**
 * A score sheet: one row per player, name on the left (one line), the points each hand scored
 * across, and the running total at the end. `history` is the running totals after each hand, one
 * array per row. With no room for every hand the oldest drop off: phones show the last 3,
 * anything else the last 8. `fresh` picks out the hand that just ended. `unit` is what the
 * columns count (Three Thirteen plays rounds, not hands). It's written once, over the names, and
 * each column is headed by its number alone: "Round 1 2 3 … Total", leaving the names room. A
 * screen reader still hears each column as "Round 3" (the word is there, kept off the felt by
 * .ct-unseen in cardTable.css), and doesn't hear the word over the names as their heading. Before
 * any hand is over there's no word either.
 */
export function scoreSheetHtml(rows: { label: string; history: number[]; total: number }[], fresh: boolean, unit = 'Hand'): string {
  const n = rows[0]?.history.length ?? 0;
  const cls = (i: number) => {
    const back = n - 1 - i;
    return `ht-h${back >= 8 ? ' ht-older' : back >= 3 ? ' ht-old' : ''}${fresh && back === 0 ? ' ht-fresh' : ''}`;
  };
  let html = `<table class="ht-table ht-sheet"><thead><tr><th class="ht-who">${n ? `<span aria-hidden="true">${unit}</span>` : ''}</th>`;
  for (let i = 0; i < n; i++) html += `<th class="${cls(i)}"><span class="ct-unseen">${unit} </span>${i + 1}</th>`;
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

/** The sheet's button between hands or rounds: "Ready for round 4" (greyed once you've said so, until the table answers). */
export function readyButtonHtml(label: string, sent: boolean): string {
  return `<button class="pc-btn pc-btn-main" data-act="ready" type="button"${sent ? ' disabled' : ''}>${label}</button>`;
}

/** "Sam", "Sam and Liz", "Sam, Liz and Mory" (`names` are safe HTML). */
export function joinNames(names: readonly string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * The seats the table is still waiting for between hands or rounds: every person in the game who
 * hasn't said they're ready. The computers don't hold it up; someone whose phone has just dropped
 * does, for the few seconds before the computer takes over (the server's rule).
 */
export function stillWaiting(seats: readonly { bot: boolean; playing?: boolean }[], ready: readonly number[]): number[] {
  return seats.flatMap((s, i) => (s.playing !== false && !s.bot && !ready.includes(i) ? [i] : []));
}

/**
 * Under the sheet between hands or rounds (Three Thirteen, Dominoes): who the table is waiting
 * for (stillWaiting). Someone whose phone has just dropped is named, rather than "Everyone else is
 * ready" looking stuck. Before you've said you're ready it names who already has. Safe HTML: a
 * line, or nothing.
 */
export function waitingHtml(seats: readonly { name: string; bot: boolean; away: boolean; playing?: boolean }[], ready: readonly number[], me: number | null): string {
  const inGame = (i: number) => seats[i].playing !== false;
  const name = (i: number) => nameHtml(seats[i].name);
  const waiting = stillWaiting(seats, ready);
  const others = waiting.filter((i) => i !== me).map((i) => name(i) + (seats[i].away ? ' (dropped out)' : ''));
  let line = '';
  if (me === null || !waiting.includes(me)) line = others.length ? `Waiting for ${joinNames(others)}…` : '';
  else if (!others.length) line = 'Everyone else is ready.';
  else {
    const done = ready.filter((i) => i !== me && inGame(i)).map(name);
    line = done.length ? `${joinNames(done)} ${done.length > 1 ? 'are' : 'is'} ready.` : '';
  }
  return line && `<p class="ht-wait">${line}</p>`;
}
