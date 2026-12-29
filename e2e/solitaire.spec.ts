import type { Locator, Page } from '@playwright/test';
import type { SolBoard, SolCard } from '../packages/shared/src/solitaire';
import { expect, newPlayer, test } from './fixtures';
import { at, joinByInvite, notNow, openPage, start, tableCode, tapBar, watchErrors } from './helpers';
import { faceUp, gameWith, longColumns, nearlyWon, losable, noMovesLeft, nothingGoodLeft, openGame, pile, saved } from './solGames';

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

test('Back in a game on your own asks first: Keep playing is the same deal, Leave game its page, with the game to go back to', async ({ page }) => {
  // (User, 2026-12-14: on an iPhone Back is a swipe in from the edge, easy to make while playing.)
  const errors = watchErrors(page);
  await page.goto(at('/solitaire'));
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'klondike');
  const shown = () => page.locator('#solitaire-view .sol-card:not(.sol-down)').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.k).sort());
  await expect.poll(async () => (await shown()).length).toBe(7);
  const dealt = await shown();
  await page.locator('#solitaire-view .sol-card[data-pile="stock"]').click();
  await expect.poll(async () => (await shown()).length).toBe(10);
  const mine = await shown();
  await page.goBack();
  // (It's saved on the device: user, 2026-12-28.)
  await expect(page.locator('#leave-title')).toHaveText('Leave your game?');
  await expect(page.locator('#leave-text')).toHaveText('It’s saved on this device, so you can rejoin it any time.');
  await page.locator('#leave-stay').click();
  await expect(page.locator('#leave')).toBeHidden();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'klondike');
  expect(await shown()).toEqual(mine);
  // Leave game: Solitaire's page, to go back to it or start another.
  await page.goBack();
  await page.locator('#leave-go').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await expect(page.locator('.tb-go .pc-btn')).toHaveText(['New game', 'Rejoin your game']);
  await page.locator('.tb-go [data-act="carry-on"]').click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'klondike');
  await expect.poll(shown).toEqual(mine);
  await page.goBack();
  await page.locator('#leave-go').click();
  await page.locator('.tb-go [data-act="start"]').click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'klondike');
  // (Another deal, not this one from the start.)
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(7);
  expect(await shown()).not.toEqual(dealt);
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
  await expect(page.locator('#solitaire-view .sol-who .sol-nm')).toHaveText('Penny');
  const tag = friend.locator('#solitaire-view .sol-who');
  await expect(tag.locator('.sol-nm')).toHaveText(host);
  await expect(tag.locator('.sol-plays')).toHaveText('FreeCell');
  await tag.click();
  await expect(friend.locator('#solitaire-view .sol-watching')).toHaveText(`Watching ${host}`);
  // It isn't a button, so it lies flat; the way back is one, and stands up (user, 2026-12-28).
  const shadow = (css: string) => friend.locator(css).evaluate((e) => getComputedStyle(e).boxShadow);
  const as = (v: string) => friend.locator('#solitaire-view').evaluate((e, v) => {
    const probe = e.appendChild(document.createElement('i'));
    probe.style.boxShadow = `var(${v})`;
    const s = getComputedStyle(probe).boxShadow;
    probe.remove();
    return s;
  }, v);
  // (Each colored by the felt it's on: only the shape of the shadow is compared.)
  const shape = (s: string) => s.replace(/(rgba?|color|oklch|oklab)\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  expect(shape(await shadow('#solitaire-view .sol-watching'))).toBe(shape(await as('--laid')));
  expect(shape(await shadow('#solitaire-view .sol-back-btn'))).not.toBe(shape(await as('--laid')));
  // What they see is the host's deal, card for card.
  const deal = (p: typeof page) => p.locator('#solitaire-view .sol-card:not(.sol-down)').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.k).sort());
  await expect.poll(() => deal(friend)).toEqual(await deal(page));
  // Watching, nothing can be picked up.
  await expect(friend.locator('#solitaire-view .sol-card[data-pile]')).toHaveCount(0);
  await friend.getByRole('button', { name: 'Back to my game' }).click();
  await expect(friend.locator('#solitaire-view .sol-who .sol-nm')).toHaveText(host);
  await expect(friend.locator('#solitaire-view .sol-card[data-pile]').first()).toBeVisible();
});

test('friends play different solitaire games at one table: going to another moves only you, and each can watch the other', async ({ page, browser }) => {
  // (User, 2026-12-28: "players can freely switch their own table between solitaire games. So I
  // could play pyramid and Samantha could play spider. We could still drop in to view each other's
  // games, but if anyone tries to move to a non solitaire game, everyone would need to move together.")
  const errors = watchErrors(page);
  await page.goto(at('/pyramid'));
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'pyramid');
  const code = await tableCode(page, 'Robin');
  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Penny');
  await notNow(page);
  // They start in the table's game, and play a little of it.
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'pyramid');
  await pile(friend).click();
  await expect(friend.locator('#solitaire-view .sol-card[data-pile="w"]')).toHaveCount(1);
  const theirPyramid = await faceUp(friend);
  const mine = await faceUp(page);

  // Switch game, Spider, two suits, Start: at once, with nobody asked.
  await tapBar(friend, '#btn-menu');
  await friend.locator('#menu-lobby').click();
  await friend.locator('.lobby-games [data-game="spider"]').click();
  await expect(friend.locator('.tb-go .pc-btn')).toHaveText(['Back to Pyramid', 'Start Spider']);
  await friend.locator('[data-sp-suits="2"]').click();
  await friend.locator('.tb-go [data-act="start"]').click();
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'spider');
  await expect(friend.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(10);
  // Nothing changes for the other but what the tag says.
  const tag = page.locator('#solitaire-view .sol-who');
  await expect(tag.locator('.sol-nm')).toHaveText('Penny');
  await expect(tag.locator('.sol-plays')).toHaveText('Spider');
  await expect(friend.locator('#solitaire-view .sol-who .sol-plays')).toHaveText('Pyramid');
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'pyramid');
  expect(await faceUp(page)).toEqual(mine);
  await expect(page.locator('#vote')).toBeHidden();

  // Each watches the other, as the game that one's playing.
  await tag.click();
  await expect(page.locator('#solitaire-view .sol-watching')).toHaveText('Watching Penny');
  await expect(page.locator('#solitaire-view')).toHaveAttribute('data-variant', 'spider');
  await expect.poll(() => faceUp(page)).toEqual(await faceUp(friend));
  await expect(page.locator('#solitaire-view .sol-slot-col')).toHaveCount(10);
  // (The choices are your own, so nothing about them is said. The table has told both of what came
  // after by now, so it would have said so.)
  for (const p of [page, friend]) await expect(p.locator('#chat-log')).not.toContainText(/chose|suits/);
  await friend.locator('#solitaire-view .sol-who').click();
  await expect(friend.locator('#solitaire-view')).toHaveAttribute('data-variant', 'pyramid');
  await expect.poll(() => faceUp(friend)).toEqual(mine);
  // (A row dealt while you're watching goes on their screen as it does on theirs.)
  await friend.getByRole('button', { name: 'Back to my game' }).click();
  await expect(friend.locator('#solitaire-view')).toHaveAttribute('data-variant', 'spider');
  await pile(friend).last().click();
  await expect.poll(async () => (await faceUp(page)).length).toBe(20);
  await page.getByRole('button', { name: 'Back to my game' }).click();
  await expect(page.locator('#solitaire-view')).toHaveAttribute('data-variant', 'pyramid');
  expect(await faceUp(page)).toEqual(mine);

  // A reload is back in Spider, not the table's game.
  const spider = await faceUp(friend);
  await friend.reload();
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'spider');
  await expect(friend.locator('#solitaire-view .sol-who .sol-nm')).toHaveText('Robin');
  expect(await faceUp(friend)).toEqual(spider);
  await expect(tag.locator('.sol-plays')).toHaveText('Spider');

  // Pyramid again: the game they left is still there.
  await tapBar(friend, '#btn-menu');
  await friend.locator('#menu-lobby').click();
  await expect(friend.locator('.tb-go')).toContainText('Still going');
  await friend.locator('.lobby-games [data-game="pyramid"]').click();
  await expect(friend.locator('.tb-go .pc-btn')).toHaveText(['New game', 'Rejoin your game']);
  await friend.locator('.tb-go [data-act="carry-on"]').click();
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'pyramid');
  await expect.poll(() => faceUp(friend)).toEqual(theirPyramid);
  await expect(tag.locator('.sol-plays')).toHaveText('Pyramid');

  // Any other game is for everyone: a vote.
  await tapBar(friend, '#btn-menu');
  await friend.locator('#menu-lobby').click();
  await friend.locator('.lobby-games [data-game="hearts"]').click();
  await friend.locator('.tb-go [data-act="propose"]').click();
  await expect(page.locator('#vote-title')).toHaveText('Penny wants to play Hearts.');
  await expect(page.locator('#vote-text')).toHaveText('You’d leave Pyramid. Your game is saved on this device.');
  await page.locator('#vote-okay').click();
  for (const p of [page, friend]) await expect(p.locator('#lobby-view .tb-go')).toContainText('Hearts');
  expect(errors).toEqual([]);
});

test('the last card home: the cards hop, then You won! with Deal again; a win isn’t kept', async ({ page }) => {
  const errors = watchErrors(page);
  await openGame(page, nearlyWon());
  // (One card left, and it goes by itself, a tenth of a second after the page opens: the top two of each suit are what's left to see.)
  await expect(page.locator('#solitaire-view .sol-card')).toHaveCount(8);
  await expect(page.locator('#solitaire-view .sol-card[data-k="KC0"]')).toHaveClass(/sol-home/);
  const sheet = page.locator('#solitaire-view .sol-sheet');
  await expect(sheet.locator('h2')).toHaveText('You won!');
  expect(await saved(page, 'klondike')).toBeNull();
  await sheet.getByRole('button', { name: 'Deal again' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('#solitaire-view .sol-card')).toHaveCount(29);
  expect(errors).toEqual([]);
});

test('no moves left: a strip at the foot says so, with Deal again, and Undo while there’s a move to take back', async ({ page }) => {
  await openGame(page, noMovesLeft(false));
  const strip = page.locator('#solitaire-view .sol-strip-note');
  await expect(strip).toContainText('No moves left.');
  // Nothing to take back: no Undo there, and the corner's is out of sight.
  await expect(strip.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await expect(page.locator('#solitaire-view .sol-undo')).toBeHidden();
  await strip.getByRole('button', { name: 'Deal again' }).click();
  await expect(strip).toBeHidden();
  await expect(page.locator('#solitaire-view .sol-card')).toHaveCount(29);
  await openGame(page, noMovesLeft(true));
  await expect(strip).toContainText('No moves left.');
  const before = (await saved(page, 'klondike'))!.moves;
  await strip.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await saved(page, 'klondike'))!.moves).toBe(before + 1);
});

test('Undo: in the bottom-left corner, greyed until there’s a move to take back; gone with Undo off', async ({ page }) => {
  await page.goto(at('/solitaire'));
  const undo = page.locator('#solitaire-view .sol-undo');
  await expect(undo).toBeVisible();
  await expect(undo).toBeDisabled();
  const box = (await undo.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x).toBeLessThan(40);
  expect(box.y + box.height).toBeGreaterThan(view.height - 40);
  const dealt = await faceUp(page);
  await pile(page).click();
  await expect(undo).toBeEnabled();
  await expect.poll(async () => (await faceUp(page)).length).toBe(10);
  await undo.click();
  await expect.poll(() => faceUp(page)).toEqual(dealt);
  await expect(undo).toBeDisabled();
  await openGame(page, gameWith('klondike', { tableau: nearlyWon().board.tableau.map((c, i) => (i ? { down: [], up: [(['2S0', '5H0', '8D0', 'JS0', '9C0', '3H0'] as SolCard[])[i - 1]] } : c)) }, { undo: false }));
  await expect(undo).toBeHidden();
});

/** The bands a hint draws: the cards to move, and where they go. */
const bands = (page: Page) => ({ from: page.locator('#solitaire-view .sol-band-from'), to: page.locator('#solitaire-view .sol-band-to') });
/** How far apart two things' top left corners are. */
const apart = async (a: Locator, b: Locator) => {
  const [p, q] = [(await a.boundingBox())!, (await b.boundingBox())!];
  return Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
};

test('Hint: beside Undo, points out a move and where it goes without making it; gone with Hint off', async ({ page }) => {
  // (User, 2026-12-28.) The Jack and the 10 on it go on the Queen, which turns over what's under them.
  const table = ['QH0', '2S0', '5H0', '8D0', '2C0', '6C0', 'JS0 TH0'].map((c) => ({ down: [] as SolCard[], up: c.split(' ') }));
  await openGame(page, gameWith('klondike', { tableau: table }));
  const hint = page.locator('#solitaire-view .sol-hint');
  const undo = (await page.locator('#solitaire-view .sol-undo').boundingBox())!;
  const box = (await hint.boundingBox())!;
  // Side by side, or on a phone on its side one over the other: never on each other.
  expect(box.x >= undo.x + undo.width || box.y >= undo.y + undo.height).toBe(true);
  const before = (await saved(page, 'klondike'))!;
  await hint.click();
  const { from, to } = bands(page);
  await expect(from).toHaveCount(1);
  await settled(page);
  expect(await page.locator('#solitaire-view .sol-card.sol-hinted').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.k).sort())).toEqual(['JS0', 'TH0']);
  expect(await apart(to, cardIn(page)('QH0'))).toBeLessThan(2);
  await expect(page.locator('#solitaire-view .said-aloud')).toHaveText('Hint: the Jack of spades onto the Queen of hearts.');
  // It's only pointed out.
  expect((await saved(page, 'klondike'))!.board).toBe(before.board);
  // Tap either of them and they go where it points; and the move made, the hint goes.
  await cardIn(page)('TH0').click();
  await expect(cardIn(page)('JS0')).toHaveAttribute('data-pile', 't0');
  await expect(cardIn(page)('TH0')).toHaveAttribute('data-pile', 't0');
  await expect(from).toHaveCount(0);
  await expect(to).toHaveCount(0);
  await openGame(page, gameWith('klondike', { tableau: table.map((c) => ({ ...c })) }, { hint: false }));
  await expect(page.locator('#solitaire-view .sol-undo')).toBeVisible();
  await expect(hint).toBeHidden();
});

test('Hint: the card and its outline pass over where they go, and stay together when the screen changes size', async ({ page }) => {
  // (User, 2026-12-28: resizing set the yellow outline moving again by itself; and beside where it
  // was going, the pair went under that outline.) The 5 of spades goes on the 6 next to it,
  // which turns over the card under it.
  const table = ['KH0', '2S0', '8D0', '2C0', 'JC0', '6H0', '5S0'].map((c) => ({ down: [] as SolCard[], up: [c as SolCard] }));
  const rest = (b: SolBoard, left: SolCard[]) => {
    b.tableau[6].down.push(left.pop()!);
    b.stock.push(...left);
  };
  await openGame(page, gameWith('klondike', { tableau: table }, { rest }));
  await page.locator('#solitaire-view .sol-hint').click();
  const { from, to } = bands(page);
  const card = page.locator('#solitaire-view .sol-card.sol-hinted');
  await expect(card).toHaveCount(1);
  const layer = (l: Locator) => l.evaluate((e) => Number(getComputedStyle(e).zIndex));
  const [under, middle, over, resting] = [await layer(to), await layer(card), await layer(from), await layer(page.locator('#solitaire-view .sol-card[data-pile]:not(.sol-hinted)').last())];
  expect(resting).toBeLessThan(under);
  expect(under).toBeLessThan(middle);
  expect(middle).toBeLessThan(over);
  // What's leaning, and how far into it, for the card and for its outline: always the same for both.
  const leaning = () =>
    page.evaluate(() => {
      const at = (s: string) => document.querySelector(`#solitaire-view ${s}`)!.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'sol-lean').map((a) => Math.round(Number(a.currentTime)));
      return { card: at('.sol-hinted'), band: at('.sol-band-from') };
    });
  const own = page.viewportSize()!;
  // Partway through leaning, and through a change of the cards' faces (a phone's to a computer's).
  for (const size of [{ width: 700, height: 900 }, { width: 393, height: 711 }, { width: 1100, height: 800 }]) {
    await page.setViewportSize(size);
    const now = await leaning();
    expect(now.band).toEqual(now.card);
  }
  await expect.poll(leaning).toEqual({ card: [], band: [] });
  // Once it's done, no size starts either of them again.
  await page.evaluate(() => {
    const w = window as unknown as { leans: number };
    w.leans = 0;
    document.addEventListener('animationstart', (e) => (w.leans += e.animationName === 'sol-lean' ? 1 : 0));
  });
  for (const size of [{ width: 393, height: 711 }, { width: 711, height: 360 }, { width: 1024, height: 700 }, own]) {
    await page.setViewportSize(size);
    await settled(page);
    await expect(from).toHaveCount(1);
    await expect(to).toHaveCount(1);
    await expect.poll(() => apart(from, card), { message: `${size.width} x ${size.height}` }).toBeLessThan(2);
    await expect.poll(() => apart(to, cardIn(page)('6H0'))).toBeLessThan(2);
  }
  expect(await page.evaluate(() => (window as unknown as { leans: number }).leans)).toBe(0);
  // Asked again (the pile first, the next best, then back round to this), they both lean again.
  await page.locator('#solitaire-view .sol-hint').click();
  await expect(from).toHaveCount(0);
  await page.locator('#solitaire-view .sol-hint').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { leans: number }).leans)).toBe(2);
});

test('Hint in Pyramid: each outline moves with its card, picked up, put down or dragged and let go', async ({ page }) => {
  // (User, 2026-12-28: "The boxes also move independently. They need to match the card movements.")
  // Only the 2 and the Jack make 13.
  const foot: SolCard[] = ['3H0', '4H0', '2C0', '5S0', 'JD0', '6S0', '3S0'];
  await openGame(page, gameWith('pyramid', {}, {
    rest: (b, cards) => {
      const others = cards.filter((c) => !foot.includes(c));
      b.pyramid = [...others.splice(0, 21), ...foot];
      b.stock = others;
    },
  }));
  await page.locator('#solitaire-view .sol-hint').click();
  const { from, to } = bands(page);
  await expect(from).toHaveCount(1);
  const card = cardIn(page);
  const moves = (await card('2C0').getAttribute('class'))!.includes('sol-hinted') ? '2C0' : 'JD0';
  const goes = moves === '2C0' ? 'JD0' : '2C0';
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
  await page.evaluate(() => {
    const w = window as unknown as { leans: number };
    w.leans = 0;
    document.addEventListener('animationstart', (e) => (w.leans += e.animationName === 'sol-lean' ? 1 : 0));
  });
  const leans = () => page.evaluate(() => (window as unknown as { leans: number }).leans);
  const together = async (when: string) => {
    expect(await apart(from, card(moves)), `the one that moves, ${when}`).toBeLessThan(1);
    expect(await apart(to, card(goes)), `where it goes, ${when}`).toBeLessThan(1);
  };
  const tap = async (k: string) => {
    const b = (await card(k).boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.7);
  };
  await together('to start with');
  // Once it's leaned it lies back down in the row, not lifted as a card you've picked up is
  // (user, 2026-12-28).
  const y = async (k: string) => (await card(k).boundingBox())!.y;
  const row = await y('4H0');
  expect(Math.abs((await y(moves)) - row)).toBeLessThan(1);
  await tap(goes);
  await expect(card(goes)).toHaveClass(/sol-picked/);
  await together('picked up');
  await tap(goes);
  await expect(card(goes)).not.toHaveClass(/sol-picked/);
  await together('put down');
  await tap(moves);
  await expect(card(moves)).toHaveClass(/sol-picked/);
  await together('the other picked up');
  expect(await y(moves)).toBeLessThan(row - 3);
  await tap(moves);
  await together('and put down');
  expect(Math.abs((await y(moves)) - row)).toBeLessThan(1);
  expect(await leans()).toBe(0);
  // Dragged off and let go over nothing: the outlines are gone until it's back where it was.
  const b = (await card(moves).boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.7);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y - b.height, { steps: 6 });
  await expect(from).toHaveCount(0);
  await page.mouse.up();
  await expect(from).toHaveCount(1);
  // (They lean again as it's shown again: the same for both.)
  expect(await page.evaluate(() => {
    const at = (s: string) => document.querySelector(`#solitaire-view ${s}`)!.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'sol-lean').map((a) => a.startTime);
    return JSON.stringify(at('.sol-hinted')) === JSON.stringify(at('.sol-band-from'));
  })).toBe(true);
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
  await together('back');
  // And the two make 13.
  await tap(goes);
  await tap(moves);
  await expect(card(moves)).not.toHaveAttribute('data-pile', /^p/);
  await expect(from).toHaveCount(0);
});

test('Hint: where it points shakes its head with its outline', async ({ page }) => {
  const table = ['KH0', '2S0', '8D0', '2C0', 'JC0', '6H0', '5S0'].map((c) => ({ down: [] as SolCard[], up: [c as SolCard] }));
  await openGame(page, gameWith('klondike', { tableau: table }, { rest: (b, left) => {
    b.tableau[6].down.push(left.pop()!);
    b.stock.push(...left);
  } }));
  await page.locator('#solitaire-view .sol-hint').click();
  await expect(bands(page).to).toHaveCount(1);
  // What's been told to shake since the last tap. (Not from the animation starting: it's only on for
  // 0.4 s, and a slow machine that drew one frame in that time never started it: 2026-12-28.)
  await page.evaluate(() => {
    const w = window as unknown as { shook: Set<string> };
    w.shook = new Set();
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as HTMLElement;
        if (!r.oldValue?.includes('sol-nope') && getComputedStyle(el).animationName === 'sol-nope') w.shook.add(el.dataset.k ?? 'outline');
      }
    }).observe(document.querySelector('#solitaire-view')!, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  });
  const shook = () => page.evaluate(() => [...(window as unknown as { shook: Set<string> }).shook].sort());
  await cardIn(page)('6H0').click();
  await expect.poll(shook).toEqual(['6H0', 'outline']);
  // Another card shakes on its own.
  await page.evaluate(() => (window as unknown as { shook: Set<string> }).shook.clear());
  await cardIn(page)('2S0').click();
  await expect.poll(shook).toEqual(['2S0']);
});

test('Hints: with a limit, counted on the button and kept when the page closes; how many is under Additional Settings, no limit to start with', async ({ page }) => {
  // (User, 2026-12-28: "Let's move hint and undo into additional settings and make a hint limit feature that is 1, 3, 5 or infinite"; "change the default number of hints to unlimited".)
  const errors = watchErrors(page);
  const table = ['QH0', '2S0', '5H0', '8D0', '2C0', '6C0', 'JS0 TH0'].map((c) => ({ down: [] as SolCard[], up: c.split(' ') }));
  await openGame(page, gameWith('klondike', { tableau: table }, { hint: 3 }));
  const hint = page.locator('#solitaire-view .sol-hint');
  const undo = page.locator('#solitaire-view .sol-undo');
  const hinted = async () => (await saved(page, 'klondike'))!.hinted;
  await expect(hint).toHaveText('Hint (3)');
  await hint.click();
  await expect(hint).toHaveText('Hint (2)');
  await expect(hint).toHaveAccessibleName('Hint, 2 left');
  const { from } = bands(page);
  await expect(from).toHaveCount(1);
  // Made and taken back: the same hint there again isn't another.
  await cardIn(page)('TH0').click();
  await expect(from).toHaveCount(0);
  await undo.click();
  await expect(cardIn(page)('JS0')).toHaveAttribute('data-pile', 't6');
  await settled(page);
  await hint.click();
  await expect(from).toHaveCount(1);
  await expect(hint).toHaveText('Hint (2)');
  expect(await hinted()).toBe(1);
  // Closed and opened again, there are still 2.
  await page.reload();
  await expect(hint).toHaveText('Hint (2)');
  // Used up: greyed, still in its place.
  await openGame(page, gameWith('klondike', { tableau: table.map((c) => ({ ...c })) }, { hint: 1 }));
  await hint.click();
  await expect(from).toHaveCount(1);
  await expect(hint).toHaveText('Hint (0)');
  await expect(hint).toBeDisabled();
  await expect(from).toHaveCount(1);

  // On its page: under Additional Settings, closed to start, saying what's changed.
  await page.locator('#btn-menu').click();
  await page.locator('#menu-lobby').click();
  const lobby = page.locator('#lobby-view');
  await lobby.locator('.lobby-games [data-game="klondike"]').click();
  const fold = lobby.getByRole('button', { name: 'Additional Settings' });
  const pick = (group: string, name: string) => lobby.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name, exact: true });
  await expect(lobby.getByRole('radiogroup', { name: 'Undo' })).toHaveCount(0);
  // (It starts as the game you're in: 1 hint. No limit, the usual, has nothing to say.)
  await expect(lobby.locator('[data-key="changed"]')).toHaveText('Changed: 1 hint.');
  await fold.click();
  await expect(pick('Hints', '1')).toHaveAttribute('aria-checked', 'true');
  await pick('Hints', 'No limit').click();
  await fold.click();
  await expect(lobby.locator('[data-key="changed"]')).toHaveCount(0);
  await fold.click();
  await expect(lobby.getByRole('radiogroup', { name: 'Hints' }).getByRole('radio')).toHaveText(['Off', '1', '3', '5', 'No limit']);
  await pick('Hints', '5').click();
  await pick('Undo', 'Off').click();
  await fold.click();
  await expect(lobby.locator('[data-key="changed"]')).toHaveText('Changed: no Undo, 5 hints.');
  // It goes for the game you go back to (one's been used).
  await lobby.locator('.tb-go').getByRole('button', { name: /^(Rejoin your game|Back to Solitaire)$/ }).click();
  await expect(hint).toHaveText('Hint (4)');
  await expect(undo).toBeHidden();
  expect(errors).toEqual([]);
});

test('Hint: the pile when nothing on the table is worth doing; and when nothing is at all, it says so', async ({ page }) => {
  const tops = (['KS0', 'KH0', 'KC0', 'KD0', '9H0', '9D0', '9S0'] as SolCard[]).map((c) => ({ down: [] as SolCard[], up: [c] }));
  // (The 8 the pile turns up goes on a 9: there is something in it, which a hint can't know.)
  await openGame(page, gameWith('klondike', { stock: ['8C0', '6C0', '7C0'], tableau: tops }));
  const hint = page.locator('#solitaire-view .sol-hint');
  await hint.click();
  const { from, to } = bands(page);
  await expect(to).toHaveCount(1);
  await expect(from).toHaveCount(0);
  await settled(page);
  expect(await apart(to, pile(page))).toBeLessThan(2);
  await pile(page).click();
  await expect(to).toHaveCount(0);
  await openGame(page, nothingGoodLeft());
  const strip = page.locator('#solitaire-view .sol-strip-note');
  await expect(strip).toBeHidden();
  await hint.click();
  await expect(strip).toContainText('No good moves left.');
  await expect(strip.getByRole('button', { name: 'Deal again' })).toBeVisible();
  await expect(hint).toBeHidden();
});

test('Undo and Hint never cover a card, however long the columns', async ({ page }) => {
  for (const v of ['klondike', 'spider', 'freecell', 'pyramid'] as const) {
    // (With a limit the button's a little wider: "Hint (3)".)
    await openGame(page, Object.assign(longColumns(v), { hint: 3 }));
    for (const size of [{ width: 393, height: 711 }, { width: 711, height: 360 }, { width: 568, height: 320 }, { width: 1024, height: 700 }, { width: 820, height: 1100 }]) {
      await page.setViewportSize(size);
      await expect(page.locator('#solitaire-view .sol-hint')).toBeVisible();
      await settled(page);
      const over = () => page.evaluate(() => {
        const boxes = (s: string) => Array.from(document.querySelectorAll<HTMLElement>(s), (e) => ({ k: e.dataset.k ?? e.textContent, r: e.getBoundingClientRect() }));
        const cards = boxes('#solitaire-view .sol-card');
        return boxes('#solitaire-view .sol-tools button').flatMap((b) => cards.filter((c) => c.r.left < b.r.right && c.r.right > b.r.left && c.r.top < b.r.bottom && c.r.bottom > b.r.top).map((c) => `${b.k} over ${c.k}`));
      });
      // (The table's laid out again just after the screen changes size.)
      await expect.poll(over, { message: `${v} at ${size.width} x ${size.height}`, timeout: 3000 }).toEqual([]);
    }
  }
});

/** FreeCell with a run of three (9, 8, 7) on the first column that goes on the 10 of spades. The other columns have the rest under their last card. */
const runOfThree = () => {
  const tops: SolCard[] = ['2C0', '3D0', '4C0', '5D0', '6C0', 'QC0'];
  return gameWith('freecell', { tableau: [{ down: [], up: ['KD0', '9H0', '8S0', '7H0'] }, { down: [], up: ['TS0'] }, ...tops.map((c) => ({ down: [], up: [c] }))] }, { rest: (b, cards) => cards.forEach((c, i) => b.tableau[2 + (i % 6)].up.unshift(c)) });
};

/** Once the cards have stopped moving (the deal comes out of the pile). */
const settled = (page: Page) => page.waitForFunction(() => !document.getAnimations().some((a) => a instanceof CSSTransition));
const cardIn = (page: Page) => (k: string) => page.locator(`#solitaire-view .sol-card[data-k="${k}"]`);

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
  await openGame(page, runOfThree());
  const card = cardIn(page);
  await expect(card('7H0')).toHaveAttribute('data-pile', 't0');
  await settled(page);
  const piles = await watchPiles(page, ['9H0', '8S0', '7H0']);
  // Tap the 9: the run goes onto the 10.
  const nine = (await card('9H0').boundingBox())!;
  await page.mouse.click(nine.x + nine.width / 2, nine.y + 4);
  // The 7 and the 8 into free cells, the 9 across, then the 8 and the 7 back onto it.
  await expect.poll(piles).toEqual({ '9H0': ['t0', 't1'], '8S0': ['t0', 'c1', 't1'], '7H0': ['t0', 'c0', 't1'] });
  await expect(page.locator('#solitaire-view .sol-card[data-pile^="c"]')).toHaveCount(0);
  // And they end up on the 10, in order (once the last has slid there: its pile changes as it sets off).
  await settled(page);
  const tops = await Promise.all(['TS0', '9H0', '8S0', '7H0'].map(async (k) => (await card(k).boundingBox())!.y));
  expect([...tops].sort((a, b) => a - b)).toEqual(tops);
  expect(errors).toEqual([]);
});

test('FreeCell: a run you drag across lands as you put it, without playing out', async ({ page }) => {
  await openGame(page, runOfThree());
  const card = cardIn(page);
  await expect(card('7H0')).toHaveAttribute('data-pile', 't0');
  await settled(page);
  const piles = await watchPiles(page, ['9H0', '8S0', '7H0']);
  const nine = (await card('9H0').boundingBox())!;
  const ten = (await card('TS0').boundingBox())!;
  await page.mouse.move(nine.x + nine.width / 2, nine.y + 4);
  await page.mouse.down();
  await page.mouse.move(ten.x + ten.width / 2, ten.y + ten.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(card('7H0')).toHaveAttribute('data-pile', 't1');
  expect(await piles()).toEqual({ '9H0': ['t0', 't1'], '8S0': ['t0', 't1'], '7H0': ['t0', 't1'] });
});

/** Pyramid with a known foot row (6, K, 2, 9, 3, Q, 4) and a 7 turned up from the pile. */
const pyramidDeal = () =>
  gameWith('pyramid', { waste: ['7C0'], wasteShown: 1 }, {
    rest: (b, cards) => {
      const foot: SolCard[] = ['6H0', 'KS0', '2C0', '9D0', '3S0', 'QC0', '4H0'];
      const others = cards.filter((c) => !foot.includes(c));
      b.pyramid = [...others.splice(0, 21), ...foot];
      b.stock = others;
    },
  });

test('Pyramid: tap a card to pick it up and the one that makes 13 to take both off; a King goes on its own', async ({ page }) => {
  const errors = watchErrors(page);
  await openGame(page, pyramidDeal());
  const card = cardIn(page);
  await expect(card('4H0')).toHaveAttribute('data-pile', 'p27');
  await settled(page);
  const moves = async () => (await saved(page, 'pyramid'))!.moves;
  const off = (k: string) => expect(card(k)).not.toHaveAttribute('data-pile', /^[pw]/);
  const tap = async (k: string) => {
    const b = (await card(k).boundingBox())!;
    await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.7);
  };
  // The 6 lifts, and puts down again.
  await tap('6H0');
  await expect(card('6H0')).toHaveClass(/sol-picked/);
  await tap('6H0');
  await expect(card('6H0')).not.toHaveClass(/sol-picked/);
  // A 2 and a 9 make 11: the 9 is picked instead, and nothing moves.
  await tap('2C0');
  await tap('9D0');
  await expect(card('9D0')).toHaveClass(/sol-picked/);
  await expect(card('2C0')).not.toHaveClass(/sol-picked/);
  expect(await moves()).toBe(1);
  // The 9 and the 4 make 13.
  await tap('4H0');
  await expect.poll(moves).toBe(2);
  await off('9D0');
  await off('4H0');
  // The 6 and the 7 turned up from the pile; then the King on its own.
  await tap('6H0');
  await tap('7C0');
  await expect.poll(moves).toBe(3);
  await off('6H0');
  await off('7C0');
  await tap('KS0');
  await expect.poll(moves).toBe(4);
  await off('KS0');
  expect(errors).toEqual([]);
});

test('Pyramid: drag a card onto the one that makes 13 with it', async ({ page }) => {
  await openGame(page, pyramidDeal());
  const card = cardIn(page);
  await expect(card('QC0')).toHaveAttribute('data-pile', 'p26');
  await settled(page);
  const drag = async (a: string, b: string) => {
    const from = (await card(a).boundingBox())!;
    const to = (await card(b).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
  };
  // The 3 dropped on the King (16): it goes back, and nothing moves.
  await drag('3S0', 'KS0');
  await expect(card('3S0')).toHaveAttribute('data-pile', 'p25');
  expect((await saved(page, 'pyramid'))!.moves).toBe(1);
  // (Once it's back: on its way it passes over the 9.)
  await settled(page);
  // The 9 onto the 4: 13.
  await drag('9D0', '4H0');
  await expect.poll(async () => (await saved(page, 'pyramid'))!.moves).toBe(2);
  await expect(card('9D0')).not.toHaveAttribute('data-pile', /^p/);
});

/** Pictures on the cards that can't be shown: an address that doesn't load now. */
const missingArt = (page: Page) =>
  page.locator('#solitaire-view').evaluate(async (el) => {
    const all = Array.from(el.querySelectorAll('*'));
    const urls = new Set(all.flatMap((e) => [e.getAttribute('src'), e.getAttribute('href'), ...Array.from(getComputedStyle(e).backgroundImage.matchAll(/url\("([^"]+)"\)/g), (m) => m[1])]).filter((u): u is string => !!u && /blob:|\/art\/(cards|backs)\//.test(u)));
    if (!urls.size) return ['no pictures at all'];
    const loads = (u: string) => new Promise<boolean>((r) => Object.assign(new Image(), { onload: () => r(true), onerror: () => r(false), src: u }));
    const out: string[] = [];
    for (const u of urls) if (!(await loads(u))) out.push(u);
    return out;
  });

test('no service: play, take back, deal again and start another game, with nothing in the way', async ({ page }) => {
  const errors = watchErrors(page);
  const signal = await losable(page);
  await openPage(page, null);
  await page.locator('.lobby-games [data-game="klondike"]').click();
  await start(page, 'klondike');
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(7);
  await signal.loaded();
  await signal.cut();
  const overlay = page.locator('#reconnect');
  const dealt = await faceUp(page);
  await pile(page).click();
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(10);
  await page.locator('#solitaire-view .sol-undo').click();
  await expect.poll(() => faceUp(page)).toEqual(dealt);
  // Long enough for the page to have noticed, and tried again.
  await page.waitForTimeout(12_000);
  await expect(overlay).toBeHidden();
  await pile(page).click();
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(10);
  // Deal again, three times over, each with its own card back. (Not straight after the last: two
  // taps within 0.6 s are one, DEAL_GAP_MS.)
  for (let i = 0; i < 3; i++) {
    const was = await faceUp(page);
    await page.locator('#btn-menu').click();
    await page.locator('[data-menu-item="deal"]').click();
    await expect.poll(async () => (await faceUp(page)).join() !== was.join() && (await faceUp(page)).length).toBe(7);
    await page.waitForTimeout(700);
  }
  // Every picture on the table is there: the backs, and the Kings and Queens turned up.
  for (let i = 0; i < 6; i++) await pile(page).click();
  expect(await missingArt(page)).toEqual([]);
  // Another game, from the home page, still with no service.
  await page.locator('#btn-menu').click();
  await page.locator('#menu-lobby').click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
  await page.locator('.lobby-games [data-game="freecell"]').click();
  await start(page, 'freecell');
  await expect(page.locator('#solitaire-view .sol-card:not(.sol-down)')).toHaveCount(52);
  await expect(overlay).toBeHidden();
  expect(await missingArt(page)).toEqual([]);
  // Service again: nothing on the screen changes.
  const mine = await faceUp(page);
  await signal.back();
  await page.waitForTimeout(6000);
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'freecell');
  expect(await faceUp(page)).toEqual(mine);
  await expect(overlay).toBeHidden();
  expect(errors).toEqual([]);
});

test('no service: a win still has its cheer and its sheet, and goes in Messages once there’s service again', async ({ page, browser }) => {
  const friend = await newPlayer(browser, page);
  // (The King goes by itself as the game opens: so with the pile used up but one card face down.)
  const signal = await losable(page);
  const g = nearlyWon();
  g.board.foundations[3] = g.board.foundations[3].slice(0, 11);
  g.board.tableau[0] = { down: ['QC0'], up: ['KC0'] };
  await openGame(page, g);
  const code = await tableCode(page, 'Robin');
  await joinByInvite(friend, code, 'Penny');
  await notNow(page);
  await expect(page.locator('#solitaire-view .sol-who .sol-nm')).toHaveText('Penny');
  await signal.cut('closed');
  // A small sign that Penny's out of reach, and nothing over the game.
  await expect(page.locator('#solitaire-view .sol-lost')).toBeVisible();
  await expect(page.locator('#reconnect')).toBeHidden();
  const king = (await cardIn(page)('KC0').boundingBox())!;
  await page.mouse.click(king.x + king.width / 2, king.y + king.height / 2);
  await expect(page.locator('#solitaire-view .sol-sheet h2')).toHaveText('You won!');
  await signal.back();
  await expect(page.locator('#solitaire-view .sol-lost')).toBeHidden({ timeout: 30_000 });
  await tapBar(friend, '#btn-chat');
  await expect(friend.locator('#chat')).toContainText('Robin won Solitaire!');
});
