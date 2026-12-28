import './cardTable.css';
import { SPADES_SOUNDS } from './audio';
import { suitOf, type Card, type GameServerMessage, type SpadesSeatView, type SpadesTeamView, type SpadesView, type TeamHandResult } from '@tank/shared';
import { patchHtml } from './dom';
import { showHand, showTrick } from './heartsView';
import { CLOSE_SCORES_HTML, gameOverActions, num, scoreSheetHtml, sheetPanelHtml, winTitle } from './scoreSheet';
import { SUIT_NAME, type Suit } from './paperArt';
import { nameHtml } from './html';
import { focusForPad, moveFocus, type PadPress } from './gamepad';
import type { ShellApi, View } from './views';
import { brokenHtml, CardTable, seatPos, spreadHand, stepCursor, TRICK_HTML } from './cardTable';
import { rulesSheet } from './gameRules';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

type Phase = SpadesView['phase'];

/** Once play starts, until the scores are in: the tricks won count. */
const counting = (phase: Phase) => phase === 'playing' || phase === 'handEnd';

/**
 * What a player's tag says after their name (safe HTML): nothing until they've bid (whose turn it is
 * shows as the sunflower band on their tag, and the line in the middle says so; user, 2026-12-05:
 * "Bidding…" on every tag made bidding look very crowded on a phone), then their bid ("Bid 3", or
 * "Nil"), bold as soon as it's made, and once play starts the tricks they've won.
 */
export function seatLine(s: Pick<SpadesSeatView, 'bid' | 'tricks'>, phase: Phase): string {
  if (s.bid === null) return '';
  const bid = `<span class="ct-badge">${s.bid === 0 ? 'Nil' : `Bid ${s.bid}`}</span>`;
  return counting(phase) ? `${bid} · ${s.tricks} won` : bid;
}

/**
 * A team's cell in the bar (safe HTML): "Us 120" on top, with its bags after it once it has any
 * ("Us 120 · 2 bags": cardTable.css shows them on tablets and computers only, since on a phone
 * they're on the score sheet), and once play starts, under it, the tricks it has won of the ones it
 * bid ("3 of 5 won"; a team that bid nothing but nil just counts them). Until then it's one line.
 */
export function teamCellHtml(label: string, t: SpadesTeamView, phase: Phase, names = false): string {
  const bags = t.bags ? `<span class="ct-bags"> · ${t.bags} ${t.bags === 1 ? 'bag' : 'bags'}</span>` : '';
  const won = counting(phase) ? ` <span class="ct-sub">${t.bid ? `${t.tricks} of ${t.bid} won` : `${t.tricks} won`}</span>` : '';
  // `names`: the label is the team's players (someone watching). They end in "…" where they don't
  // fit (cardTable.css), so the score always shows.
  if (names) return `<b class="ct-main ct-named"><span class="ct-team">${label}</span><span class="ct-num">&nbsp;${num(t.score)}${bags}</span></b>${won}`;
  return `<b class="ct-main">${label} ${num(t.score)}${bags}</b>${won}`;
}

/**
 * What a team is called (safe HTML): Us and Them to a player, and to someone watching, who's on it
 * ("Mom & Liz"), the way Hearts, Three Thirteen and Dominoes name the players to someone watching
 * instead of saying "You".
 */
export function teamName(v: Pick<SpadesView, 'seat' | 'seats'>, team: number): string {
  if (v.seat !== null) return team === v.seat % 2 ? 'Us' : 'Them';
  return [team, team + 2].map((s) => nameHtml(v.seats[s].name)).join(' & ');
}

/**
 * How a team's hand went, on the sheet after it (safe HTML): "bid 3, took 2, set, Liz missed nil:
 * hand −129". The tricks taken are the ones toward the bid: a nil bidder's are told apart, as their
 * nil made or missed. The number is the team's whole hand, so it says so (user, 2026-12-07:
 * "missed nil → −37" read as if the nil cost 37).
 */
export function handResultHtml(r: TeamHandResult, name: (seat: number) => string): string {
  const parts: string[] = [];
  if (r.bid > 0) parts.push(`bid ${r.bid}, took ${r.won}${r.set ? ', set' : ''}`);
  for (const n of r.nils) parts.push(`${nameHtml(name(n.seat))} ${n.made ? 'made' : 'missed'} nil`);
  if (r.bagPenalty) parts.push('10 bags cost 100');
  const hand = `hand <b class="${r.points < 0 ? 'neg' : ''}">${r.points > 0 ? '+' : ''}${num(r.points)}</b>`;
  return parts.length ? `${parts.join(', ')}: ${hand}` : hand;
}

/** The bar's cells (cardTable.ts TableParts.bar): Us, then Them, each said aloud when it changes. */
const BAR_CELLS = '<div class="ct-cell ct-us" aria-live="polite"></div><div class="ct-cell ct-them" aria-live="polite"></div>';

/** The bid buttons: Nil, then 1 to 13. With Nil off (Additional Settings), just the 13. */
export function bidButtonsHtml(disabled: boolean, nil = true): string {
  let html = '';
  for (let n = nil ? 0 : 1; n <= 13; n++) {
    html += `<button class="pc-btn pc-btn-plain" type="button" data-bid="${n}" aria-label="Bid ${n === 0 ? 'nil' : n}"${disabled ? ' disabled' : ''}>${n === 0 ? 'Nil' : n}</button>`;
  }
  return html;
}

/**
 * Who has bid so far this hand, in the order they bid, for the bid sheet (safe HTML): "Samantha,
 * your partner, bid 4. Penny bid 2.", or "You bid first." The sheet covers the side players' tags
 * (and on a phone held sideways your partner's), where their bids show (user, 2026-12-15: agreed
 * from Claude's recommendation).
 */
export function bidsSoFarHtml(v: Pick<SpadesView, 'seat' | 'seats' | 'dealer'>): string {
  const said: string[] = [];
  for (let i = 1; i <= 4; i++) {
    const seat = (v.dealer + i) % 4;
    const s = v.seats[seat];
    if (seat === v.seat || !s || s.bid === null) continue;
    const bid = s.bid === 0 ? 'Nil' : String(s.bid);
    const partner = v.seat !== null && seat === (v.seat + 2) % 4;
    said.push(partner ? `${nameHtml(s.name)}, your partner, bid ${bid}.` : `${nameHtml(s.name)} bid ${bid}.`);
  }
  // (Each a sentence of its own: on a phone held sideways each takes a line, cardTable.css.)
  return (said.length ? said : ['You bid first.']).map((t) => `<span class="sp-said">${t}</span>`).join(' ');
}

/**
 * The bid sheet's insides (safe HTML): the question as its title, Nil and 1 to 13, and who has bid
 * so far (bidsSoFarHtml). User, 2026-12-15: "For the bidding on Spades, can we pop that up as a
 * modal dialog? I'm realizing we spent a lot of time trying to make it fit the game board, but
 * popping it out allows us to make the space a little less cramped."
 */
export function bidSheetHtml(soFar: string, disabled: boolean, nil = true): string {
  return `<h2 class="sp-bid-q" id="sp-bid-q">How many tricks will you take?</h2><div class="ct-bids" role="group" aria-label="Your bid">${bidButtonsHtml(disabled, nil)}</div><p class="sp-so-far">${soFar}</p>`;
}

/**
 * The bid sheet and the shade behind it: pieces of the table (cardTable.css lays the sheet out in
 * each design, over the table above your hand, so it grows and shrinks with the table), hidden
 * until it's your turn to bid. Everything but your cards dims behind it.
 */
/** A controller's highlight on the bid sheet: on 3, a likely bid in the middle of the first row. */
function padToBids(sheet: HTMLElement) {
  const start = sheet.querySelector<HTMLElement>('[data-bid="3"]') ?? sheet.querySelector<HTMLElement>('button');
  if (start) focusForPad(start);
}

const BID_PIECES =
  '<div class="sp-bid-shade" hidden></div><div class="sp-bid-room" hidden><div class="sp-bid pc-sheet" role="dialog" aria-modal="true" aria-labelledby="sp-bid-q"></div></div>';

/**
 * Spades on the fixed card table (cardTable.ts), as Hearts is: one of four designs, scaled to fit
 * the screen. You sit at the bottom and your partner across the top. You bid on a sheet over the
 * table, your cards bright under it, and each team's score is a cell in the table's bar: Us and
 * Them.
 */
export class SpadesTable implements View {
  readonly landscape = false;
  /** Game Rules, with what this table changed first (rulesChoice.ts): the menu asks for them as it opens. */
  get helpHtml() {
    return rulesSheet('spades', { rules: this.view?.rules });
  }
  private el = $('spades-view');
  private view: SpadesView | null = null;
  /** Touch: the card lifted by the first tap. */
  private lifted: Card | null = null;
  /** A bid or play is on its way; ignore taps until the server answers. */
  private pending = false;
  private scoresOpen = false;
  /** The card a controller has highlighted. */
  private cursor: Card | null = null;
  /**
   * The table every card game shares (cardTable.ts): the trick in the middle, the bid sheet over
   * the table, and Us and Them in the bar.
   */
  private table: CardTable;

  constructor(private shell: ShellApi) {
    this.table = new CardTable(
      this.el,
      {
        middle: TRICK_HTML,
        pieces: BID_PIECES,
        bar: BAR_CELLS,
      },
      () => this.layoutHand(),
    );
    this.el.addEventListener('click', this.onClick);
    // Card sounds aren't loaded with the tank ones; fetch them now so the first deal has them.
    shell.sfx.preloadSounds(SPADES_SOUNDS);
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string) {
    return this.table.q<T>(sel);
  }

  onGameMessage(m: GameServerMessage) {
    if (m.t !== 'spades') return;
    const prev = this.view;
    this.view = m.view;
    this.pending = false;
    if (this.lifted && !m.view.legal.includes(this.lifted)) this.lifted = null;
    this.sounds(prev, m.view);
    this.render();
  }

  onSpeaking(aliases: Set<string>) {
    this.table.onSpeaking(aliases);
  }

  resize() {
    this.table.layout();
  }

  // ------------------------------------------------------------------ controller

  /**
   * Controller: left/right moves a highlight through your hand and A plays that card; up moves to
   * the buttons, down comes back. While it's your turn to bid, the controller stays on the bid
   * sheet: it moves between the bids (starting on 3) and A bids. View shows the scores.
   */
  onPad(p: PadPress, down: boolean): boolean {
    if (!down || !this.view) return false;
    const b = p.button;
    if (b === 'view') {
      this.scoresOpen = !this.scoresOpen;
      this.renderOverlay();
      return true;
    }
    if (this.padScope()) return false;
    // Bidding: the first press lands on 3, the rest move between the bids, and A (the shell)
    // presses the one highlighted; B lets go of it, as anywhere.
    const sheet = this.bidSheet();
    if (sheet) {
      if (!sheet.contains(document.activeElement)) {
        padToBids(sheet);
        return true;
      }
      if (b === 'up' || b === 'down' || b === 'left' || b === 'right') {
        moveFocus(sheet, b);
        return true;
      }
      return false;
    }
    const focused = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    if (focused) {
      if (b === 'down' && this.el.contains(focused)) {
        focused.blur();
        this.moveCursor(0);
        return true;
      }
      return false;
    }
    if (b === 'left' || b === 'right') {
      this.moveCursor(b === 'left' ? -1 : 1);
      return true;
    }
    if (b === 'a') {
      if (this.cursor && this.view.cards.includes(this.cursor)) this.tapCard(this.cursor, true);
      else this.moveCursor(0);
      return true;
    }
    return false;
  }

  private moveCursor(step: number) {
    const v = this.view;
    const next = v && stepCursor(v.cards, v.legal, this.cursor, step);
    if (!next) return;
    this.cursor = next;
    document.body.classList.add('pad-mode');
    this.renderHand();
  }

  padOrigin() {
    const el = this.cursor ? this.el.querySelector(`.ct-hand .card[data-card="${this.cursor}"]`) : null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top };
  }

  padScope() {
    const o = this.el.querySelector('.ht-overlay') as HTMLElement | null;
    return o && !o.hidden ? o : null;
  }

  /** The bid sheet, while it's open (your turn to bid). */
  private bidSheet(): HTMLElement | null {
    const room = this.el.querySelector<HTMLElement>('.sp-bid-room');
    return room && !room.hidden ? room.querySelector<HTMLElement>('.sp-bid') : null;
  }

  // ------------------------------------------------------------------ rendering

  /** Screen position (0 bottom, 1 left, 2 top, 3 right) of a seat. */
  private pos(seat: number) {
    return seatPos(seat, this.view?.seat ?? null);
  }

  private name(seat: number) {
    return this.view!.seats[seat].name;
  }

  /** "Us", the team of the person looking. Someone watching sees it from seat 0's place, so seat 0's team comes first. */
  private myTeam() {
    return (this.view?.seat ?? 0) % 2;
  }

  private render() {
    const v = this.view;
    if (!v) return;
    this.table.phase(v.phase);

    // Each player's own felt (the one their name has on Your table), name, bid and tricks won.
    this.table.tags(v.seats, v.seat, v.turn, (seat) => seatLine(v.seats[seat], v.phase));

    // Us and Them, in the bar (to someone watching, each team's players).
    const mine = this.myTeam();
    const watching = v.seat === null;
    // (With no penalty for bags, there's nothing to count.)
    const team = (t: number) => (v.rules.bags ? v.teams[t] : { ...v.teams[t], bags: 0 });
    patchHtml(this.q('.ct-us'), teamCellHtml(teamName(v, mine), team(mine), v.phase, watching));
    patchHtml(this.q('.ct-them'), teamCellHtml(teamName(v, 1 - mine), team(1 - mine), v.phase, watching));

    // Trick: each card sits toward the player who played it.
    showTrick(this.el, v.trick, v.trickWinner, (seat) => this.pos(seat), 'ct-slot');
    this.q('.ct-trick').dataset.taker = v.trickWinner !== null ? String(this.pos(v.trickWinner)) : '';

    // Bidding: the sheet opens over the table on your turn, and closes once you've bid (the next
    // view says it's someone else's turn). Nothing else closes it: there's no Close, and tapping
    // the dimmed table does nothing (user, 2026-12-15). After a tap it stays, its bids greyed,
    // until the server answers.
    const myBidTurn = v.phase === 'bidding' && v.seat !== null && v.turn === v.seat;
    const room = this.q('.sp-bid-room');
    const wasOpen = !room.hidden;
    room.hidden = !myBidTurn;
    this.q('.sp-bid-shade').hidden = !myBidTurn;
    this.q('.ct-stage').toggleAttribute('data-bid-open', myBidTurn);
    if (myBidTurn) {
      patchHtml(this.q('.sp-bid'), bidSheetHtml(bidsSoFarHtml(v), this.pending, v.rules.nil));
      // A controller in use: the highlight goes straight to 3, as the first press would put it.
      if (!wasOpen && document.body.classList.contains('pad-mode')) padToBids(this.q('.sp-bid'));
    } else if (wasOpen && this.q('.sp-bid').contains(document.activeElement)) {
      (document.activeElement as HTMLElement).blur();
    }

    let text = '';
    let mark = '';
    if (v.seat === null) text = 'Watching. You’ll get a seat when one frees up.';
    else if (v.phase === 'bidding') {
      // (Your partner's bid is on their tag, across the table. On your turn the sheet asks.)
      if (!myBidTurn && v.turn !== null) text = `${nameHtml(this.name(v.turn))}'s turn to bid`;
    } else if (v.phase === 'playing') {
      if (v.trickWinner !== null) text = v.trickWinner === v.seat ? 'You take the trick' : `${nameHtml(this.name(v.trickWinner))} takes the trick`;
      else if (v.turn === v.seat) text = this.shell.device.touch ? (this.lifted ? 'Tap it again to play' : 'Your turn: tap a card') : 'Your turn';
      else if (v.turn !== null) text = `${nameHtml(this.name(v.turn))}'s turn`;
      // Once spades are broken, a mark under the line (cardTable.ts brokenHtml).
      if (v.spadesBroken) mark = brokenHtml('S');
    } else if (v.phase === 'handEnd') text = 'Next hand coming up…';
    this.table.status(text, mark);

    this.renderHand();
    this.renderOverlay();
  }

  private renderHand() {
    const v = this.view!;
    const hand = this.q('.ct-hand');
    const myTurn = v.phase === 'playing' && v.turn === v.seat && v.trickWinner === null;
    showHand(hand, v.cards, (c) => {
      const cls: string[] = [];
      if (this.lifted === c) cls.push('raised');
      if (myTurn) cls.push(v.legal.includes(c) ? 'legal' : 'illegal');
      if (this.cursor === c) cls.push('pad-cursor');
      return cls.join(' ');
    });
    hand.classList.toggle('my-turn', myTurn);
    this.layoutHand();
  }

  /** Spread the hand to fit the design's width for it, overlapping as needed. */
  private layoutHand() {
    const hand = this.el.querySelector('.ct-hand') as HTMLElement | null;
    if (hand) spreadHand(hand);
  }

  private renderOverlay() {
    const v = this.view!;
    const box = this.q('.ht-overlay');
    const show = v.phase === 'handEnd' || v.phase === 'gameOver' || this.scoresOpen;
    box.hidden = !show;
    if (!show) return;
    const mine = this.myTeam();
    const watching = v.seat === null;
    const label = (t: number) => teamName(v, t);
    const players = (t: number) => [t, t + 2].map((s) => nameHtml(this.name(s)));
    let title = 'Scores';
    if (v.phase === 'gameOver') {
      const weWon = v.winners.includes(mine) && v.seat !== null;
      title = !weWon && v.winners.length > 1 ? 'A tie!' : winTitle(weWon, players(v.winners[0]));
    } else if (v.phase === 'handEnd') {
      title = `Hand ${v.hand} done`;
    }
    let before = '';
    if (v.result && v.phase !== 'bidding' && v.phase !== 'playing') {
      before += '<ul class="sp-result">';
      for (const t of [mine, 1 - mine]) {
        // (Someone watching sees the players' names as the team's, so not twice.)
        const who = watching ? `<b>${label(t)}</b>` : `<b>${label(t)}</b> <small>(${players(t).join(' & ')})</small>`;
        before += `<li>${who}: ${handResultHtml(v.result[t], (s) => this.name(s))}</li>`;
      }
      before += '</ul>';
    }
    const bags = (t: number) => `${watching ? label(t) : t === mine ? 'us' : 'them'} ${v.teams[t].bags}`;
    const html = sheetPanelHtml({
      title,
      before,
      sheet: scoreSheetHtml(
        [mine, 1 - mine].map((t) => ({ label: label(t), history: v.history.map((h) => h[t]), total: v.teams[t].score })),
        v.phase === 'handEnd' || v.phase === 'gameOver',
      ),
      note: `First team to ${v.target} wins. ${v.rules.bags ? `Bags: ${bags(mine)}, ${bags(1 - mine)} (10 cost 100).` : 'No penalty for bags.'}`,
      actions: v.phase === 'gameOver' ? gameOverActions(v.seat !== null) : this.scoresOpen ? CLOSE_SCORES_HTML : '',
    });
    patchHtml(box, html);
  }

  // ------------------------------------------------------------------ sounds

  private sounds(prev: SpadesView | null, v: SpadesView) {
    const play = (name: string) => this.shell.play(name);
    if (!prev || prev.hand !== v.hand) {
      if (v.cards.length) play('cardDeal');
      return;
    }
    if (v.trick.length > prev.trick.length) play('cardPlay');
    if (!prev.spadesBroken && v.spadesBroken) play('heartsBroken');
    if (prev.trickWinner === null && v.trickWinner !== null) play('trickTake');
    if (prev.turn !== v.seat && v.turn === v.seat && v.seat !== null && v.trickWinner === null) play('yourTurn');
    if (prev.phase !== v.phase && (v.phase === 'handEnd' || v.phase === 'gameOver')) play(v.phase === 'gameOver' && v.seat !== null && v.winners.includes(this.myTeam()) ? 'win' : 'handEnd');
  }

  // ------------------------------------------------------------------ input

  private onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'again') return this.shell.sendGame({ t: 'again' });
    if (act === 'lobby') return this.shell.toLobby();
    if (act === 'close-scores') {
      this.scoresOpen = false;
      this.renderOverlay();
      return;
    }
    const bid = t.closest<HTMLElement>('[data-bid]')?.dataset.bid;
    if (bid !== undefined) {
      if (this.pending) return;
      this.pending = true;
      this.shell.sendGame({ t: 'bid', bid: Number(bid) });
      this.render();
      return;
    }
    if (t.closest('.ct-scores')) {
      this.scoresOpen = !this.scoresOpen;
      this.renderOverlay();
      return;
    }
    const cardEl = t.closest<HTMLElement>('.ct-hand .card');
    if (cardEl) this.tapCard(cardEl.dataset.card!);
  };

  private tapCard(c: Card, direct = false) {
    const v = this.view;
    if (!v || v.seat === null || this.pending) return;
    if (v.phase !== 'playing' || v.turn !== v.seat || v.trickWinner !== null) return;
    if (!v.legal.includes(c)) {
      this.shell.toast(this.whyIllegal(v));
      return;
    }
    // Phones: first tap lifts the card, second plays it (no misplays from a stray tap).
    if (this.shell.device.touch && !direct && this.lifted !== c) {
      this.lifted = c;
      this.render();
      return;
    }
    this.lifted = null;
    this.pending = true;
    this.shell.sendGame({ t: 'play', card: c });
  }

  private whyIllegal(v: SpadesView): string {
    if (v.trick.length) return `You have to follow suit: play one of your ${SUIT_NAME[suitOf(v.trick[0].card) as Suit]}.`;
    return 'Spades can’t be led until one has been played.';
  }

  dispose() {
    this.el.removeEventListener('click', this.onClick);
    this.table.dispose();
  }
}
