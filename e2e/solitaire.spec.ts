import type { Page } from '@playwright/test';
import { PROTOCOL_VERSION } from '../packages/shared/src/protocol';
import type { SolitaireView } from '../packages/shared/src/solitaire';
import { expect, newPlayer, test } from './fixtures';
import { at, enterName, joinByInvite, notNow, tableCode, watchErrors } from './helpers';

test('a first visit to /solitaire deals you straight in, with nothing asked', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(at('/solitaire'));
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'klondike');
  await expect(page).toHaveURL(/\/solitaire$/);
  // On your own: just the menu. The mic and Messages come with the first friend.
  await expect(page.locator('#btn-menu')).toBeVisible();
  for (const id of ['#btn-mic', '#btn-chat']) await expect(page.locator(id)).toBeHidden();
  // The name the page made up is never kept on this device.
  expect(await page.evaluate(() => localStorage.getItem('tank.name'))).toBeNull();
  // The pile and 28 cards in seven columns.
  const cards = page.locator('#solitaire-view .sol-card');
  await expect(cards).toHaveCount(29);
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(7);
  // Tap the pile: three cards turn over.
  await page.locator('#solitaire-view .sol-card[data-pile="stock"]').click();
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(10);
  expect(errors).toEqual([]);
});

test('Pyramid from its address: 28 cards in the pyramid, the foot row free, and the pile turns one at a time', async ({ page }) => {
  // (User, 2026-12-14: "can you also add pyramid solitaire?")
  const errors = watchErrors(page);
  await page.goto(at('/pyramid'));
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'pyramid');
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(28);
  await expect(page.locator('#solitaire-view .sol-card[data-pile^="p"]')).toHaveCount(7);
  await page.locator('#solitaire-view .sol-card[data-pile="stock"]').click();
  await expect(page.locator('#solitaire-view .sol-card[data-pile="w"]')).toHaveCount(1);
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(29);
  expect(errors).toEqual([]);
});

test('Spider from its address is one suit, and FreeCell deals every card face up', async ({ page }) => {
  await page.goto(at('/spider'));
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'spider');
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(10);
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down):not(.s-S)')).toHaveCount(0);
  // (In a new tab: the table lives in its tab, and this one's still playing Spider.)
  const tab = await page.context().newPage();
  await tab.goto(at('/freecell'));
  await expect(tab.locator('#game')).toHaveAttribute('data-view', 'freecell');
  await expect(tab.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(52);
});

test('Back in a game on your own asks first: Keep playing is the same deal, End game its page', async ({ page }) => {
  // (User, 2026-12-14: on an iPhone Back is a swipe in from the edge, easy to make while playing.)
  const errors = watchErrors(page);
  await page.goto(at('/solitaire'));
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'klondike');
  await page.locator('#solitaire-view .sol-card[data-pile="stock"]').click();
  const shown = () => page.locator('#solitaire-view .sol-card:not(.sol-down)').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.k).sort());
  await expect.poll(async () => (await shown()).length).toBe(10);
  const mine = await shown();
  await page.goBack();
  await expect(page.locator('#leave-title')).toHaveText('End your game?');
  await expect(page.locator('#leave-text')).toHaveText('Going back ends this game of Solitaire.');
  await page.locator('#leave-stay').click();
  await expect(page.locator('#leave')).toBeHidden();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'klondike');
  expect(await shown()).toEqual(mine);
  // End game: Solitaire's page, to start another.
  await page.goBack();
  await page.locator('#leave-go').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await expect(page.locator('.tb-go [data-act="start"]')).toHaveText('Start Solitaire');
  expect(errors).toEqual([]);
});

test('a friend at the table: tap their name to watch their game, and Back to my game', async ({ page, browser }) => {
  await page.goto(at('/freecell'));
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'freecell');
  // Invite from the menu asks your name, then gives the code.
  const host = 'Jesse';
  const code = await tableCode(page, host);
  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Penny');
  await notNow(page);
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'freecell');
  await expect(page.locator('#solitaire-view .sol-who')).toHaveText('Penny');
  const tag = friend.locator('#solitaire-view .sol-who');
  await expect(tag).toHaveText(host);
  await tag.click();
  await expect(friend.locator('#solitaire-view .sol-watching')).toHaveText(`Watching ${host}`);
  // What they see is the host's deal, card for card.
  const deal = (p: typeof page) => p.locator('#solitaire-view .sol-card:not(.sol-down)').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.k).sort());
  await expect.poll(() => deal(friend)).toEqual(await deal(page));
  // Watching, nothing can be picked up.
  await expect(friend.locator('#solitaire-view .sol-card[data-pile]')).toHaveCount(0);
  await friend.getByRole('button', { name: 'Back to my game' }).click();
  await expect(friend.locator('#solitaire-view .sol-who')).toHaveText(host);
  await expect(friend.locator('#solitaire-view .sol-card[data-pile]').first()).toBeVisible();
  await friend.context().close();
});

const suit = (s: string, to = 13) => 'A23456789TJQK'.slice(0, to).split('').map((r) => `${r}${s}0`);

/** A Solitaire deal one card from won, as the server would send it. */
const nearlyWon = (over: Partial<SolitaireView> = {}): SolitaireView => ({
  variant: 'klondike',
  suits: 4,
  owner: 'me',
  mine: true,
  back: 4,
  deal: 1,
  stock: 0,
  waste: [],
  wasteShown: 0,
  foundations: [suit('S'), suit('H'), suit('D'), suit('C', 12)],
  cells: [],
  tableau: [{ down: 0, up: ['KC0'] }, ...Array.from({ length: 6 }, () => ({ down: 0, up: [] }))],
  pyramid: [],
  turned: 0,
  draw: 3,
  trips: 0,
  undo: true,
  canUndo: false,
  won: false,
  stuck: false,
  finishing: false,
  ...over,
});

/** Join a pretend table that's playing Solitaire (or `game`): the test plays the server. Returns what to send, and what the page sent. */
async function pretendTable(page: Page, game: 'klondike' | 'freecell' | 'pyramid' = 'klondike') {
  await page.route('**/api/table**', (route) => route.fulfill({ json: { ok: true, from: 'Gus', for: null, game, people: ['Gus'], away: [], full: false } }));
  const sent: { t: string; m?: { t: string } }[] = [];
  let socket: { send(m: string): void } | null = null;
  await page.routeWebSocket(/\/ws/, (ws) => {
    socket = ws;
    ws.onMessage((m) => {
      const msg = JSON.parse(String(m));
      sent.push(msg);
      if (msg.t !== 'hello') return;
      ws.send(
        JSON.stringify({
          t: 'welcome',
          v: PROTOCOL_VERSION,
          session: 's',
          name: 'Ivy',
          reclaimed: false,
          alias: 'me',
          voice: { enabled: false, iceServers: [] },
          room: { code: 'BCDFGH', kind: 'private' },
          game,
          members: [{ id: 'me', name: 'Ivy', color: 0, connected: true }],
          chat: [],
          chatFilter: 'hide',
          table: { pick: game, seats: [], ready: [], players: 4, mahjong: { points: false, full: false } },
        }),
      );
    });
  });
  await page.goto(at('/r/BCDFGH'));
  await enterName(page, 'join', 'Ivy');
  await page.getByRole('button', { name: 'Join with mic off' }).click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', game);
  const show = (view: SolitaireView) => socket!.send(JSON.stringify({ t: 'g', m: { t: 'solitaire', view } }));
  return { show, sent };
}

test('the last card home: the cards hop, then You won! with Deal again', async ({ page }) => {
  const errors = watchErrors(page);
  const { show, sent } = await pretendTable(page);
  show(nearlyWon());
  await expect(page.locator('#solitaire-view .sol-card')).toHaveCount(9);
  show(nearlyWon({ foundations: [suit('S'), suit('H'), suit('D'), suit('C')], tableau: Array.from({ length: 7 }, () => ({ down: 0, up: [] })), won: true }));
  const sheet = page.locator('#solitaire-view .sol-sheet');
  await expect(sheet.locator('h2')).toHaveText('You won!');
  await sheet.getByRole('button', { name: 'Deal again' }).click();
  await expect.poll(() => sent.some((m) => m.t === 'g' && m.m?.t === 'sol-new')).toBe(true);
  expect(errors).toEqual([]);
});

test('no moves left: a strip at the foot says so, with Deal again, and Undo while there’s a move to take back', async ({ page }) => {
  const { show, sent } = await pretendTable(page);
  const stuck = nearlyWon({ stock: 5, foundations: [[], [], [], []], tableau: [{ down: 3, up: ['2S0'] }, ...['5H0', '8D0', 'JS0', '9C0', '3H0', 'QD0'].map((c) => ({ down: 0, up: [c] }))], stuck: true });
  show(stuck);
  const strip = page.locator('#solitaire-view .sol-strip-note');
  await expect(strip).toContainText('No moves left.');
  // Nothing to take back: no Undo there, and the corner's is out of sight.
  await expect(strip.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await expect(page.locator('#solitaire-view .sol-undo')).toBeHidden();
  await strip.getByRole('button', { name: 'Deal again' }).click();
  await expect.poll(() => sent.some((m) => m.t === 'g' && m.m?.t === 'sol-new')).toBe(true);
  show({ ...stuck, canUndo: true });
  await strip.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => sent.some((m) => m.t === 'g' && m.m?.t === 'sol-undo')).toBe(true);
});

test('Undo: in the bottom-left corner, greyed until there’s a move to take back; gone with Undo off', async ({ page }) => {
  const { show, sent } = await pretendTable(page);
  show(nearlyWon({ stock: 5, foundations: [[], [], [], []] }));
  const undo = page.locator('#solitaire-view .sol-undo');
  await expect(undo).toBeVisible();
  await expect(undo).toBeDisabled();
  const box = (await undo.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x).toBeLessThan(40);
  expect(box.y + box.height).toBeGreaterThan(view.height - 40);
  show(nearlyWon({ stock: 5, foundations: [[], [], [], []], deal: 1, canUndo: true }));
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect.poll(() => sent.filter((m) => m.t === 'g' && m.m?.t === 'sol-undo').length).toBe(1);
  show(nearlyWon({ stock: 5, foundations: [[], [], [], []], undo: false, canUndo: false }));
  await expect(undo).toBeHidden();
});

/** FreeCell with a run of three (9, 8, 7) on the first column that goes on the 10 of spades, before and after it does. */
const runOfThree = (moved: boolean): SolitaireView => ({
  ...nearlyWon(),
  variant: 'freecell',
  foundations: [[], [], [], []],
  cells: [null, null, null, null],
  tableau: [
    { down: 0, up: moved ? ['KD0'] : ['KD0', '9H0', '8S0', '7H0'] },
    { down: 0, up: moved ? ['TS0', '9H0', '8S0', '7H0'] : ['TS0'] },
    ...['2C0', '3D0', '4C0', '5D0', '6C0', 'QC0'].map((c) => ({ down: 0, up: [c] })),
  ],
});

/** Once the cards have stopped moving (the deal comes out of the pile). */
const settled = (page: Page) => page.waitForFunction(() => !document.getAnimations().some((a) => a instanceof CSSTransition));

/** Where each of these cards is now (data-pile), and every pile it's put on from now, in order. */
async function watchPiles(page: Page, keys: string[]) {
  await page.evaluate(() => {
    const box = document.querySelector('#solitaire-view .sol-cards')!;
    const seen: Record<string, string[]> = {};
    box.querySelectorAll<HTMLElement>('[data-k][data-pile]').forEach((el) => (seen[el.dataset.k!] = [el.dataset.pile!]));
    (window as unknown as { seen: typeof seen }).seen = seen;
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as HTMLElement;
        const k = el.dataset.k;
        const pile = el.dataset.pile;
        if (!k || !pile || seen[k]?.at(-1) === pile) continue;
        (seen[k] ??= []).push(pile);
      }
    }).observe(box, { subtree: true, attributes: true, attributeFilter: ['data-pile'] });
  });
  return () => page.evaluate((keys) => Object.fromEntries(keys.map((k) => [k, (window as unknown as { seen: Record<string, string[]> }).seen[k]])), keys);
}

test('FreeCell: a run that goes across plays out a card at a time, through the free cells', async ({ page }) => {
  // (User, 2026-12-14: "the version I'm used to playing shows each card moving really quickly".)
  const errors = watchErrors(page);
  const { show, sent } = await pretendTable(page, 'freecell');
  show(runOfThree(false));
  const card = (k: string) => page.locator(`#solitaire-view .sol-card[data-k="${k}"]`);
  await expect(card('7H0')).toHaveAttribute('data-pile', 't0');
  await settled(page);
  const piles = await watchPiles(page, ['9H0', '8S0', '7H0']);
  // Tap the 9: the run goes onto the 10.
  const nine = (await card('9H0').boundingBox())!;
  await page.mouse.click(nine.x + nine.width / 2, nine.y + 4);
  await expect.poll(() => sent.find((m) => m.t === 'g' && m.m?.t === 'sol-move')?.m).toEqual({ t: 'sol-move', from: 't0', at: 1, to: 't1' });
  show(runOfThree(true));
  // The 7 and the 8 into free cells, the 9 across, then the 8 and the 7 back onto it.
  await expect.poll(piles).toEqual({ '9H0': ['t0', 't1'], '8S0': ['t0', 'c1', 't1'], '7H0': ['t0', 'c0', 't1'] });
  await expect(page.locator('#solitaire-view .sol-card[data-pile^="c"]')).toHaveCount(0);
  // And they end up on the 10, in order.
  const tops = await Promise.all(['TS0', '9H0', '8S0', '7H0'].map(async (k) => (await card(k).boundingBox())!.y));
  expect([...tops].sort((a, b) => a - b)).toEqual(tops);
  expect(errors).toEqual([]);
});

test('FreeCell: a run you drag across lands as you put it, without playing out', async ({ page }) => {
  const { show, sent } = await pretendTable(page, 'freecell');
  show(runOfThree(false));
  const card = (k: string) => page.locator(`#solitaire-view .sol-card[data-k="${k}"]`);
  await expect(card('7H0')).toHaveAttribute('data-pile', 't0');
  await settled(page);
  const piles = await watchPiles(page, ['9H0', '8S0', '7H0']);
  const nine = (await card('9H0').boundingBox())!;
  const ten = (await card('TS0').boundingBox())!;
  await page.mouse.move(nine.x + nine.width / 2, nine.y + 4);
  await page.mouse.down();
  await page.mouse.move(ten.x + ten.width / 2, ten.y + ten.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => sent.find((m) => m.t === 'g' && m.m?.t === 'sol-move')?.m).toEqual({ t: 'sol-move', from: 't0', at: 1, to: 't1' });
  show(runOfThree(true));
  await expect(card('7H0')).toHaveAttribute('data-pile', 't1');
  expect(await piles()).toEqual({ '9H0': ['t0', 't1'], '8S0': ['t0', 't1'], '7H0': ['t0', 't1'] });
});

/** Pyramid with a known foot row (6, K, 2, 9, 3, Q, 4) and a 7 turned up from the pile. */
const pyramidDeal = (): SolitaireView => ({
  ...nearlyWon(),
  variant: 'pyramid',
  stock: 5,
  waste: ['7C0'],
  wasteShown: 1,
  foundations: [[]],
  tableau: [],
  pyramid: [...'A23456789TJQKA23456789TJ'.slice(0, 21).split('').map((r, i) => `${r}${'SD'[i % 2]}1`), '6H0', 'KS0', '2C0', '9D0', '3S0', 'QC0', '4H0'],
});

test('Pyramid: tap a card to pick it up and the one that makes 13 to take both off; a King goes on its own', async ({ page }) => {
  const errors = watchErrors(page);
  const { show, sent } = await pretendTable(page, 'pyramid');
  show(pyramidDeal());
  const card = (k: string) => page.locator(`#solitaire-view .sol-card[data-k="${k}"]`);
  await expect(card('4H0')).toHaveAttribute('data-pile', 'p27');
  await settled(page);
  const moves = () => sent.filter((m) => m.t === 'g' && m.m?.t === 'sol-move').map((m) => m.m);
  const tap = async (k: string) => {
    const b = (await card(k).boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.7);
  };
  // The 6 lifts, and puts down again.
  await tap('6H0');
  await expect(card('6H0')).toHaveClass(/sol-picked/);
  await tap('6H0');
  await expect(card('6H0')).not.toHaveClass(/sol-picked/);
  // A 2 and a 9 make 11: the 9 is picked instead, and nothing is sent.
  await tap('2C0');
  await tap('9D0');
  await expect(card('9D0')).toHaveClass(/sol-picked/);
  await expect(card('2C0')).not.toHaveClass(/sol-picked/);
  expect(moves()).toEqual([]);
  // The 9 and the 4 make 13.
  await tap('4H0');
  await expect.poll(moves).toEqual([{ t: 'sol-move', from: 'p24', at: 0, to: 'p27' }]);
  // The 6 and the 7 turned up from the pile; then the King on its own.
  await tap('6H0');
  await tap('7C0');
  await tap('KS0');
  await expect.poll(moves).toEqual([
    { t: 'sol-move', from: 'p24', at: 0, to: 'p27' },
    { t: 'sol-move', from: 'p21', at: 0, to: 'w' },
    { t: 'sol-move', from: 'p22', at: 0, to: 'f0' },
  ]);
  expect(errors).toEqual([]);
});

test('Pyramid: drag a card onto the one that makes 13 with it', async ({ page }) => {
  const { show, sent } = await pretendTable(page, 'pyramid');
  show(pyramidDeal());
  const card = (k: string) => page.locator(`#solitaire-view .sol-card[data-k="${k}"]`);
  await expect(card('QC0')).toHaveAttribute('data-pile', 'p26');
  await settled(page);
  // The 3 dropped on the King (16): it goes back, and nothing is sent.
  const from = (await card('3S0').boundingBox())!;
  const to = (await card('KS0').boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(card('3S0')).toHaveAttribute('data-pile', 'p25');
  expect(sent.some((m) => m.t === 'g' && m.m?.t === 'sol-move')).toBe(false);
  // The 9 onto the 4: 13.
  const nine = (await card('9D0').boundingBox())!;
  const four = (await card('4H0').boundingBox())!;
  await page.mouse.move(nine.x + nine.width / 2, nine.y + nine.height / 2);
  await page.mouse.down();
  await page.mouse.move(four.x + four.width / 2, four.y + four.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => sent.find((m) => m.t === 'g' && m.m?.t === 'sol-move')?.m).toEqual({ t: 'sol-move', from: 'p24', at: 0, to: 'p27' });
});
