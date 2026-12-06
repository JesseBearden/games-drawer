import './cardTable.css';
import { CARD_SOUNDS } from './audio';
import { isJoker, isWild, ttSuit, type GameServerMessage, type TTCard, type TTSeatView, type ThreeThirteenView } from '@tank/shared';
import { cardFaceSvg, feltBackHtml, type Rank, type Suit } from './paperArt';
import { patchHtml, syncKeyed } from './dom';
import { escapeHtml, nameHtml } from './html';
import type { ShellApi, View } from './views';
import { CardTable, handSlot, handSpacing, moveCard, spreadHand } from './cardTable';
import { CLOSE_SCORES_HTML, gameOverActions, readyButtonHtml, scoreSheetHtml, seatOrder, seatRows, sheetPanelHtml, waitingHtml, winTitle } from './scoreSheet';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** The same card is drawn differently in a round where it's wild (it wears a star). */
const cardKey = (c: TTCard, round: number) => `${c}${!isJoker(c) && isWild(c, round) ? '*' : ''}`;
const cardClass = (c: TTCard, extra: string) => `card s-${ttSuit(c)}${isJoker(c) ? ' tt-joker' : ''} ${extra}`;
/** How long to wait for the server to show a rearranged hand before believing it instead. */
const ARRANGE_ECHO_MS = 1500;

/** How far a press has to move (on screen) before it's a drag rather than a tap. */
const DRAG_PX = 8;

/**
 * "3s", "10s", "Jacks"…; `short`, a face rank by its letter: "Js", "Qs", "Ks" (user, 2026-12-05:
 * on a phone held upright, where "Queens are wild" doesn't fit the bar's cell).
 */
export function wildName(rank: number, short = false): string {
  if (rank < 11) return `${rank}s`;
  return short ? `${'JQK'[rank - 11]}s` : ['Jacks', 'Queens', 'Kings'][rank - 11];
}

/**
 * A Three Thirteen card: the face from paperArt (a card is "QS0": rank, suit, deck), or one of
 * the user's felt jokers. This round's wilds wear a small sunflower star.
 */
export function ttCardHtml(c: TTCard, round: number, extra = '') {
  const face = isJoker(c)
    ? `<svg viewBox="0 0 250 350" role="img" aria-label="${c[1] === 'R' ? 'Red' : 'Black'} joker"><image href="/art/cards/joker-${c[1] === 'R' ? 'red' : 'black'}.webp" width="250" height="350"/></svg>`
    : cardFaceSvg((c[0] === 'T' ? '10' : c[0]) as Rank, ttSuit(c) as Suit);
  const wild = !isJoker(c) && isWild(c, round) ? '<i class="tt-wild" aria-label="wild"></i>' : '';
  return `<span class="card s-${ttSuit(c)}${isJoker(c) ? ' tt-joker' : ''} ${extra}" data-card="${c}">${face}${wild}</span>`;
}

/**
 * Which round, and what's wild, over the piles: "Round 3 of 11 · 5s are wild". Only on a phone
 * held sideways, whose bar has room for one cell: everywhere else they're in the bar
 * (wildCellHtml), and cardTable.css hides this line.
 */
export function roundLineHtml(round: number, rounds: number, wild: number): string {
  return `<span class="ct-round-n">Round ${round} of ${rounds}</span><b class="ct-wild">${wildName(wild)} are wild</b>`;
}

/**
 * What's wild and which round, the bar's first cell (safe HTML): "7s are wild" over "Round 5 of
 * 11". A face rank comes both ways, "Queens" and "Qs", and cardTable.css shows the short one on a
 * phone held upright only. (Not on a phone held sideways, where they're over the piles instead.)
 */
export function wildCellHtml(round: number, rounds: number, wild: number): string {
  const name = wild > 10 ? `<span class="ct-long">${wildName(wild)}</span><span class="ct-short">${wildName(wild, true)}</span>` : wildName(wild);
  return `<b class="ct-main">${name} are wild</b> <span class="ct-sub">Round ${round} of ${rounds}</span>`;
}

/**
 * What a player's tag says after their name: their points, or "Went out" while everyone takes
 * their last turn (their points can't change until the round is over, and the two together would
 * leave a name too little room).
 */
export function seatLine(s: Pick<TTSeatView, 'score' | 'out'>): string {
  return s.out ? '<span class="ct-badge">Went out</span>' : `${s.score} pts`;
}

/**
 * Left over, the bar's last cell (safe HTML): the points still loose in your hand, "25 pts" over
 * "left over", or on a phone held sideways "Left over: 25 pts" on one line (the label comes both
 * ways, and cardTable.css shows the one the design uses); or "All in melds" (`done`, which turns
 * the cell mint, like the cards in a meld). Nothing when you're watching or between rounds: the
 * cell stays where it is, empty.
 */
export function leftOver(v: Pick<ThreeThirteenView, 'plan' | 'phase' | 'cards'>): { html: string; done: boolean } | null {
  if (!v.plan || v.phase !== 'playing' || !v.cards.length) return null;
  const n = v.plan.points;
  if (!n) return { html: '<b class="ct-main">All in melds</b>', done: true };
  return { html: `<span class="ct-sub ct-left-side">Left over:</span> <b class="ct-main">${n} ${n === 1 ? 'pt' : 'pts'}</b> <span class="ct-sub ct-left-under">left over</span>`, done: false };
}

/** The bar's cells (cardTable.ts TableParts.bar): what's wild and the round, then Left over, said aloud when it changes. */
const BAR_CELLS = '<div class="ct-cell ct-round-cell"></div><div class="ct-cell ct-left" aria-live="polite"></div>';

/**
 * The line saying what's happening (safe HTML). Kept to two lines on the narrowest table, a phone
 * held upright, with a 15-letter name: so after someone goes out it says whose last turn it is,
 * and the tag of whoever went out says "Went out".
 */
export function statusHtml(v: ThreeThirteenView, lifted: boolean): string {
  if (v.seat === null) return 'Watching. You’ll get a seat when one frees up.';
  if (v.phase === 'roundEnd') return `Round ${v.round} done`;
  if (v.phase !== 'playing' || v.turn === null) return '';
  const last = v.outSeat !== null;
  if (v.turn !== v.seat) return `${nameHtml(v.seats[v.turn].name)}’s ${last ? 'last turn' : 'turn'}`;
  const turn = last ? 'Last turn' : 'Your turn';
  if (v.step === 'draw') return `${turn}: take a card from the pile or the discards`;
  if (v.goOut) return `${turn}: you can go out!`;
  return `${turn}: ${lifted ? 'tap it again to throw it away' : 'tap a card to throw away'}`;
}

/** Between rounds, over the score sheet: everyone's hand (you first), melds first, then what's loose and what it cost. */
export function revealHtml(v: ThreeThirteenView): string {
  if (!v.result) return '';
  let html = '<ul class="tt-reveal">';
  for (const s of seatOrder(v.seats, v.seat)) {
    const r = v.result[s];
    const groups = r.melds.map((m) => `<span class="tt-group">${m.map((c) => ttCardHtml(c, v.round)).join('')}</span>`).join('');
    const loose = r.loose.length ? `<span class="tt-group tt-left">${r.loose.map((c) => ttCardHtml(c, v.round)).join('')}</span>` : '';
    const what = r.out ? 'went out' : r.points ? `+${r.points}` : 'all in melds';
    html += `<li><div class="tt-who"><b class="pc-nm">${escapeHtml(s === v.seat ? 'You' : v.seats[s].name)}</b><span>${what}</span></div><div class="tt-cards">${groups}${loose}</div></li>`;
  }
  return html + '</ul>';
}

/** The middle of the table: the round and what's wild (on a phone held sideways), then the pile and the discards side by side. */
const MIDDLE_HTML = `
          <div class="ct-round"></div>
          <div class="ct-piles">
            <button class="ct-pile ct-stock" type="button" aria-label="Take the top card from the pile"><span class="card ct-back" data-back=""></span><span class="ct-count"></span></button>
            <button class="ct-pile ct-discard" type="button" aria-label="The discards"></button>
          </div>`;

/**
 * Three Thirteen on the fixed card table (cardTable.ts), as Hearts and Spades are: one of four
 * designs, scaled to fit the screen. The pile and the discards are in the middle; Go out is under
 * the line when you can; what's wild, the round and what's left over in your hand are in the
 * table's bar (the round and what's wild over the piles on a phone held sideways). Drag cards to
 * arrange them; tap one to lift it, and tap it again (or the discards) to throw it away.
 */
export class ThreeThirteenTable implements View {
  readonly landscape = false;
  readonly helpHtml =
    '<p>Round 1 deals 3 cards, round 2 deals 4, up to 13. Jokers are always wild, and so is the card matching the number dealt (3s in round 1, Kings in round 11). Wild cards wear a small star.</p>' +
    '<p>On your turn, tap the pile or the discards to take a card. Then tap a card to lift it, and tap it again to throw it away (not the card you just took from the discards).</p>' +
    '<p>Make sets (three or more of a kind) and runs (three or more in a row in one suit, Ace low). Cards already in a meld are tinted green, and Left over, beside Scores, shows the points left over (what you’d score if the round ended now). When everything but one card fits, <b>Go out</b> lights up; everyone else then gets one last turn.</p>' +
    '<p>Drag your cards to arrange them however you like. Leftover cards count against you: Aces 1, number cards their number, J/Q/K 10, jokers 20. Lowest total after 11 rounds wins.</p>';
  private el = $('threethirteen-view');
  private view: ThreeThirteenView | null = null;
  private lifted: TTCard | null = null;
  private pending = false;
  private readySent = false;
  private scoresOpen = false;
  /** A press on a card in your hand: a tap, or (once it moves) a drag to rearrange. */
  private press: { id: number; card: TTCard; x: number; y: number; dragging: boolean; target: number } | null = null;
  /** The order you just dropped your cards into, until the server's answer shows it. */
  private arranged: { order: TTCard[]; until: number } | null = null;
  /**
   * The table every card game shares (cardTable.ts): the piles in the middle, Go out under the
   * line, and what's wild, the round and Left over in the bar.
   */
  private table: CardTable;

  constructor(private shell: ShellApi) {
    this.table = new CardTable(
      this.el,
      {
        middle: MIDDLE_HTML,
        under: '<button class="pc-btn pc-btn-main ct-action" data-act="go-out" type="button" hidden>Go out</button>',
        bar: BAR_CELLS,
      },
      () => this.layoutHand(),
    );
    this.el.addEventListener('click', this.onClick);
    const hand = this.hand();
    // (A hand you can rearrange: a finger on a card drags it, never the page.)
    hand.classList.add('ct-arrange');
    hand.addEventListener('pointerdown', this.onDown);
    hand.addEventListener('pointermove', this.onMove);
    hand.addEventListener('pointerup', this.onUp);
    hand.addEventListener('pointercancel', this.onCancel);
    // iPhones sometimes never send the finger lifting; losing the pointer ends the drag too.
    hand.addEventListener('lostpointercapture', this.onCancel);
    shell.sfx.preloadSounds(CARD_SOUNDS);
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string) {
    return this.table.q<T>(sel);
  }

  private hand() {
    return this.q('.ct-hand');
  }

  onGameMessage(m: GameServerMessage) {
    if (m.t !== 'threethirteen') return;
    const prev = this.view;
    this.view = m.view;
    this.pending = false;
    this.keepArrangement(m.view);
    if (m.view.phase !== 'roundEnd') this.readySent = false;
    if (this.lifted && (!m.view.cards.includes(this.lifted) || m.view.step !== 'discard' || m.view.turn !== m.view.seat)) this.lifted = null;
    this.sounds(prev, m.view);
    // Mid-drag, keep the hand still: the drop sends its own order.
    if (this.press?.dragging) this.renderTable();
    else this.render();
  }

  /** An update that set out before your rearrange landed has the old order: don't jump back to it. */
  private keepArrangement(v: ThreeThirteenView) {
    const a = this.arranged;
    if (!a) return;
    const landed = a.order.join() === v.cards.join();
    const sameCards = a.order.length === v.cards.length && a.order.every((c) => v.cards.includes(c));
    if (landed || !sameCards || performance.now() > a.until) this.arranged = null;
    else v.cards = [...a.order];
  }

  onSpeaking(aliases: Set<string>) {
    this.table.onSpeaking(aliases);
  }

  resize() {
    this.table.layout();
  }

  private myTurn() {
    const v = this.view!;
    return v.phase === 'playing' && v.seat !== null && v.turn === v.seat;
  }

  private render() {
    this.renderTable();
    this.renderHand();
    this.renderOverlay();
  }

  /** Everything but your hand: the tags, the round, the piles, Go out, Left over and the line. */
  private renderTable() {
    const v = this.view;
    if (!v) return;
    this.table.phase(v.phase);

    // Each player's own felt, name and points. No card count (user, 2026-11-26): everyone holds
    // the round's number. A seat not in play (the table chose fewer players) keeps its place but
    // shows nothing.
    this.table.tags(v.seats, v.seat, v.turn, (seat) => seatLine(v.seats[seat]));

    // What's wild and the round: in the bar, or over the piles on a phone held sideways (cardTable.css shows the one the design uses).
    patchHtml(this.q('.ct-round'), roundLineHtml(v.round, v.rounds, v.wild));
    patchHtml(this.q('.ct-round-cell'), wildCellHtml(v.round, v.rounds, v.wild));
    const mine = this.myTurn();
    this.q('.ct-stock').classList.toggle('can-take', mine && v.step === 'draw');
    this.q('.ct-count').textContent = String(v.stock);
    // This game's card back (the same for everyone at the table), drawn once per game.
    const back = this.q('.ct-back');
    if (back.dataset.back !== String(v.back)) {
      back.dataset.back = String(v.back);
      back.innerHTML = feltBackHtml(v.back);
    }
    const discard = this.q('.ct-discard');
    const top = v.discardTop;
    syncKeyed(discard, [
      top
        ? { key: cardKey(top, v.round), className: cardClass(top, 'ct-top'), make: () => ttCardHtml(top, v.round) }
        : { key: 'empty', className: 'ct-empty', make: () => '<span></span>' },
    ]);
    discard.classList.toggle('can-take', mine && v.step === 'draw' && !!v.discardTop);
    discard.classList.toggle('can-drop', mine && v.step === 'discard' && !!this.lifted);
    discard.setAttribute('aria-label', mine && v.step === 'discard' ? 'Throw the lifted card away' : 'Take the top discard');

    const goOut = this.q<HTMLButtonElement>('.ct-action');
    goOut.hidden = !(mine && v.step === 'discard' && v.goOut);
    goOut.disabled = this.pending;

    // Left over, in the bar: empty when there's nothing to say, but still there.
    const left = leftOver(v);
    const cell = this.q('.ct-left');
    patchHtml(cell, left?.html ?? '');
    cell.classList.toggle('ct-done', !!left?.done);

    this.table.status(statusHtml(v, !!this.lifted));
  }

  private renderHand() {
    const v = this.view;
    if (!v) return;
    const hand = this.hand();
    const melded = new Set(v.plan?.melds.flat() ?? []);
    const classes = (c: TTCard) => {
      const cls: string[] = [];
      if (this.lifted === c) cls.push('raised');
      if (melded.has(c)) cls.push('tt-meld');
      // (The card you just took from the discards: a "Taken" sticker, as Hearts' passed cards say "New".)
      if (v.tookFromDiscard === c) cls.push('ct-took');
      if (v.goOut === c && !this.lifted) cls.push('tt-goout-card');
      return cls.join(' ');
    };
    const cards = v.phase === 'playing' ? v.cards : [];
    syncKeyed(hand, cards.map((c) => ({ key: cardKey(c, v.round), className: cardClass(c, classes(c)), make: () => ttCardHtml(c, v.round) })));
    hand.classList.toggle('my-turn', this.myTurn());
    this.layoutHand();
  }

  /** Spread the hand to the design's width for it; while you drag a card, the others close up round where it would land. */
  private layoutHand() {
    const hand = this.el.querySelector<HTMLElement>('.ct-hand');
    if (!hand) return;
    const p = this.press?.dragging ? this.press : null;
    spreadHand(hand, p && { card: p.card, at: p.target });
  }

  // ------------------------------------------------------------------ dragging and tapping

  private onDown = (e: PointerEvent) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('.ct-hand .card');
    if (!el || !this.view || this.view.seat === null) return;
    const cards = this.view.cards;
    this.press = { id: e.pointerId, card: el.dataset.card!, x: e.clientX, y: e.clientY, dragging: false, target: cards.indexOf(el.dataset.card!) };
    el.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    const hand = this.hand();
    if (!p.dragging) {
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      p.dragging = true;
      hand.classList.add('ct-dragging');
    }
    const el = hand.querySelector<HTMLElement>(`.card[data-card="${p.card}"]`);
    if (!el) return;
    const n = this.view!.cards.length;
    const spacing = handSpacing(hand, n);
    // The finger is on the screen; the hand is in the design's px, scaled to fit.
    const scale = this.table.stage.scale || 1;
    const x = this.table.stage.point(hand, e.clientX, e.clientY).x - spacing.cw / 2;
    // Follows the finger with no easing (the others still glide aside).
    el.classList.add('ct-held');
    el.style.left = `${x}px`;
    el.style.transform = `translateY(${Math.min(0, dy / scale)}px)`;
    p.target = handSlot(x, spacing, n);
    this.layoutHand();
  };

  private onUp = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.press = null;
    const hand = this.hand();
    hand.classList.remove('ct-dragging');
    const el = hand.querySelector<HTMLElement>(`.card[data-card="${p.card}"]`);
    if (el) el.style.transform = '';
    if (!p.dragging) {
      this.tapCard(p.card);
      return;
    }
    const v = this.view!;
    // Updates that arrived mid-drag drew only the table (the hand was kept still), so draw
    // everything now. A round that ended during the drag otherwise left no score sheet and no
    // Ready button: against computers nothing more ever arrives, and the game sat there.
    if (v.cards.includes(p.card)) {
      const order = moveCard(v.cards, p.card, p.target);
      if (order.join() !== v.cards.join()) {
        v.cards = order;
        this.arranged = { order, until: performance.now() + ARRANGE_ECHO_MS };
        this.shell.sendGame({ t: 'tt-arrange', cards: order });
      }
    }
    this.render();
  };

  private onCancel = (e: PointerEvent) => {
    if (!this.press || e.pointerId !== this.press.id) return;
    const el = this.el.querySelector<HTMLElement>(`.ct-hand .card[data-card="${this.press.card}"]`);
    if (el) el.style.transform = '';
    this.press = null;
    this.hand().classList.remove('ct-dragging');
    this.render();
  };

  /** Tap a card: lift it to throw away; tap it again to throw it. */
  private tapCard(c: TTCard) {
    const v = this.view;
    if (!v || v.seat === null || this.pending || !this.myTurn()) return;
    if (v.step !== 'discard') {
      this.shell.toast('First take a card from the pile or the discards.');
      return;
    }
    if (c === v.tookFromDiscard) {
      this.shell.toast('You just took that one from the discards: throw away a different card.');
      return;
    }
    if (this.lifted !== c) {
      this.lifted = c;
      this.renderTable();
      this.renderHand();
      return;
    }
    this.throwAway(c);
  }

  private throwAway(c: TTCard) {
    this.lifted = null;
    this.pending = true;
    this.shell.sendGame({ t: 'tt-discard', card: c });
  }

  private onClick = (e: Event) => {
    const t = e.target as HTMLElement;
    const v = this.view;
    if (!v) return;
    const act = t.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'again') return this.shell.sendGame({ t: 'again' });
    if (act === 'lobby') return this.shell.toLobby();
    if (act === 'ready') {
      if (this.readySent) return;
      this.readySent = true;
      this.shell.sendGame({ t: 'ready' });
      this.renderOverlay();
      return;
    }
    if (act === 'close-scores' || t.closest('.ct-scores')) {
      this.scoresOpen = act === 'close-scores' ? false : !this.scoresOpen;
      this.renderOverlay();
      return;
    }
    if (act === 'go-out') {
      if (v.goOut && !this.pending) this.throwAway(v.goOut);
      return;
    }
    if (!this.myTurn() || this.pending) return;
    if (t.closest('.ct-stock') && v.step === 'draw') {
      this.pending = true;
      this.shell.sendGame({ t: 'tt-draw', from: 'stock' });
    } else if (t.closest('.ct-discard')) {
      if (v.step === 'draw' && v.discardTop) {
        this.pending = true;
        this.shell.sendGame({ t: 'tt-draw', from: 'discard' });
      } else if (v.step === 'discard' && this.lifted) this.throwAway(this.lifted);
    }
  };

  // ------------------------------------------------------------------ between rounds

  /**
   * The score sheet's box (scoreSheet.ts), as in every card game: between rounds everyone's hand
   * comes first, then the sheet (headed Round), then who we're waiting for, and Ready.
   */
  private renderOverlay() {
    const v = this.view;
    if (!v) return;
    const box = this.q('.ht-overlay');
    const show = v.phase !== 'playing' || this.scoresOpen;
    box.hidden = !show;
    if (!show) return;
    let title = 'Scores';
    if (v.phase === 'gameOver') title = winTitle(v.seat !== null && v.winners.includes(v.seat), v.winners.map((i) => nameHtml(v.seats[i].name)));
    else if (v.phase === 'roundEnd') title = `Round ${v.round} done`;
    let actions = '';
    if (v.phase === 'gameOver') actions = gameOverActions(v.seat !== null);
    else if (v.phase === 'roundEnd') {
      if (v.seat !== null && !v.ready.includes(v.seat)) actions = readyButtonHtml(`Ready for round ${v.round + 1}`, this.readySent);
    } else if (this.scoresOpen) actions = CLOSE_SCORES_HTML;
    const html = sheetPanelHtml({
      title,
      before: v.phase !== 'playing' ? revealHtml(v) : '',
      sheet: scoreSheetHtml(seatRows(v.seats, v.history, v.seat), v.phase !== 'playing', 'Round'),
      note: `Lowest total after ${v.rounds} rounds wins.`,
      after: v.phase === 'roundEnd' ? waitingHtml(v.seats, v.ready, v.seat) : '',
      actions,
    });
    patchHtml(box, html);
  }

  private sounds(prev: ThreeThirteenView | null, v: ThreeThirteenView) {
    const play = (name: string) => this.shell.play(name);
    if (!prev || prev.round !== v.round) {
      if (v.cards.length) play('cardDeal');
      return;
    }
    const d = v.lastDiscard;
    if (d && (d.card !== prev.lastDiscard?.card || d.seat !== prev.lastDiscard?.seat)) play('cardPlay');
    if (prev.outSeat === null && v.outSeat !== null) play('trickTake');
    if (prev.turn !== v.seat && v.turn === v.seat && v.seat !== null) play('yourTurn');
    if (prev.phase !== v.phase && (v.phase === 'roundEnd' || v.phase === 'gameOver')) play(v.phase === 'gameOver' && v.seat !== null && v.winners.includes(v.seat) ? 'win' : 'handEnd');
  }

  dispose() {
    const hand = this.hand();
    hand.removeEventListener('pointerdown', this.onDown);
    hand.removeEventListener('pointermove', this.onMove);
    hand.removeEventListener('pointerup', this.onUp);
    hand.removeEventListener('pointercancel', this.onCancel);
    hand.removeEventListener('lostpointercapture', this.onCancel);
    this.el.removeEventListener('click', this.onClick);
    this.table.dispose();
  }
}
