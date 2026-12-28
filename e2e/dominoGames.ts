/** Dominoes hands the page plays by itself, for what a real deal seldom gets to. */
import type { Page } from '@playwright/test';
import { cloneLayout, DominoesRound, endCount, type DominoesView } from '../packages/shared/src/dominoes';
import type { DominoesRules } from '../packages/shared/src/tableRules';

type Msg = { t: string; m?: { t: string; view?: DominoesView } };

/**
 * Dominoes with two, at a turn of yours where nothing fits: 6-6 is down, and you hold 1-2, 1-3 and
 * 2-3, with 0-1 the next tile to draw. (Playing real deals until one came up took up to a minute,
 * and 3 to 10 games in 100 never got there: 2026-12-28.) From the first view on, the page is shown
 * this hand, played by the shared rules with the table's own choices, and the server doesn't hear
 * Draw or Pass (tableRules.test.ts has those). Call it before the page opens. Gives back what was
 * asked for, and the rules the server sent.
 */
export async function nothingFits(page: Page) {
  const asked: string[] = [];
  let rules: DominoesRules | null = null;
  let hand: { round: DominoesRound; me: number; view: DominoesView } | null = null;
  const shown = (v: DominoesView): DominoesView => {
    if (!hand && v.seat !== null) {
      const [me, other] = [v.seat, (v.seat + 2) % 4];
      const hands: string[][] = [[], [], [], []];
      hands[me] = ['1-2', '1-3', '2-3'];
      hands[other] = ['6-6', '6-4', '0-0'];
      // (Tiles are drawn from the end.)
      const round = new DominoesRound({ hands, boneyard: ['4-5', '0-1'] }, { leader: other, rules: v.rules });
      round.play(other, '6-6', 'e');
      hand = { round, me, view: v };
      rules = v.rules;
    }
    if (!hand) return v;
    const { round: r, me, view } = hand;
    return {
      ...view,
      seats: view.seats.map((s, i) => ({ ...s, tiles: r.hands[i].length })),
      layout: cloneLayout(r.layout),
      count: endCount(r.layout),
      boneyard: r.boneyard.length,
      tiles: [...r.hands[me]],
      moves: r.moves(me),
      mustDraw: r.mustDraw(me),
      mustPass: r.mustPass(me),
      turn: r.turn,
      lastPlay: r.lastPlay,
    };
  };
  const fix = (m: Msg): Msg => (m.t === 'g' && m.m?.t === 'dominoes' ? { ...m, m: { ...m.m, view: shown(m.m.view!) } } : m);
  await page.routeWebSocket(/\/ws/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((text) => {
      const { t, m } = JSON.parse(String(text)) as Msg;
      if (!hand || t !== 'g' || (m!.t !== 'draw' && m!.t !== 'dm-pass')) return server.send(text);
      asked.push(m!.t);
      if (m!.t === 'draw') hand.round.draw(hand.me);
      else hand.round.pass(hand.me);
      ws.send(JSON.stringify({ t: 'g', m: { t: 'dominoes', view: shown(hand.view) } }));
    });
    server.onMessage((text) => {
      if (typeof text !== 'string') return ws.send(text);
      const frame = JSON.parse(text) as Msg & { msgs?: Msg[] };
      ws.send(JSON.stringify(frame.msgs ? { ...frame, msgs: frame.msgs.map(fix) } : fix(frame)));
    });
  });
  return { asked, rules: () => rules };
}
