/**
 * The way in (user, 2026-12-14; DESIGN.md, You land at your own table): the landing and the games'
 * pages before anyone asks your name, Invite asking it, Join a friend, the first friend arriving,
 * and switching games with friends by stepping out and asking everyone.
 */
import type { Browser, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { at, createTable, enterName, joinByInvite, newPlayer, notNow, openPage, pickGame, ready, start, toLobby, watchErrors } from './helpers';

test('the landing to a game’s page to Start: on your own, nothing is asked and nothing opens until Start', async ({ page }) => {
  const errors = watchErrors(page);
  let sockets = 0;
  page.on('websocket', () => sockets++);
  await openPage(page, null);
  await page.locator('.lobby-games [data-game="hearts"]').click();
  await expect(page).toHaveURL(/\/hearts$/);
  const lobby = page.locator('#lobby-view');
  await expect(lobby).toHaveAttribute('data-page', 'game');
  // Its page: the name, the card, How to play folded away, who's here (the table: you at the
  // bottom, the computer in the other seats), and the strip.
  await expect(page.locator('.gs-title')).toHaveText('Hearts');
  // (Its line is in the card, or beside the clip on a computer's wide page.)
  await expect(page.locator('#lobby-view .gc-line')).not.toBeEmpty();
  await expect(lobby.locator('[data-fold="rules"]')).toHaveAttribute('aria-expanded', 'false');
  await expect(lobby.locator('.tb-seat.s-near.is-mine .pc-nm')).toHaveText('You');
  await expect(lobby.locator('.tb-seat.is-open .pc-nm')).toHaveText(['Computer', 'Computer', 'Computer']);
  await expect(page.locator('.tb-go .tb-next')).toHaveText('Hearts');
  await expect(page.locator('.tb-go .tb-status')).toHaveText('You and 3 computers');
  await expect(page.locator('.tb-go [data-act="start"]')).toHaveText('Start Hearts');
  // The ‹ tab goes back to the games.
  await expect(page.locator('#btn-back')).toBeVisible();
  expect(sockets).toBe(0);
  // Start Hearts: dealt at once, the computer in the other three seats.
  await start(page, 'hearts');
  expect(sockets).toBe(1);
  await expect(page.locator('.ct-hand .card')).toHaveCount(13);
  await expect(page).toHaveURL(/\/hearts$/);
  expect(errors).toEqual([]);
});

test('Back: between the landing and a game’s page it’s an ordinary step; in a game on your own it asks first', async ({ page }) => {
  const errors = watchErrors(page);
  await openPage(page, null);
  await page.locator('.lobby-games [data-game="hearts"]').click();
  const lobby = page.locator('#lobby-view');
  await expect(lobby).toHaveAttribute('data-page', 'game');
  // Looking around, Back and Forward just go between the pages.
  await page.goBack();
  await expect(lobby).toHaveAttribute('data-page', 'landing');
  await expect(page.locator('#leave')).toBeHidden();
  await page.goForward();
  await expect(lobby).toHaveAttribute('data-page', 'game');
  await expect(page.locator('.gs-title')).toHaveText('Hearts');

  // In a game on your own, Back asks whether to end it.
  await start(page, 'hearts');
  // (A tap first: Chrome's Back skips steps a page added before anything was tapped there.)
  await page.locator('.ct-hand .card').last().click();
  await page.goBack();
  await expect(page.locator('#leave-title')).toHaveText('End your game?');
  await expect(page.locator('#leave-text')).toHaveText('Going back ends this game of Hearts.');
  await expect(page.locator('#leave-stay')).toHaveText('Keep playing');
  await expect(page.locator('#leave-go')).toHaveText('End game');
  // Keep playing: still in it, and Back asks again.
  await page.locator('#leave-stay').click();
  await expect(page.locator('#leave')).toBeHidden();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'hearts');
  await page.goBack();
  await expect(page.locator('#leave')).toBeVisible();
  // End game: Hearts' page, to start again.
  await page.locator('#leave-go').click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
  await expect(lobby).toHaveAttribute('data-page', 'game');
  await expect(page.locator('.tb-go [data-act="start"]')).toHaveText('Start Hearts');
  expect(errors).toEqual([]);
});

test('Invite asks your name before the code shows; the code works at Join a friend', async ({ page: host, browser }) => {
  const errors = watchErrors(host);
  await openPage(host, 'dominoes');
  await host.locator('#lobby-view .pc-tag-add button').click();
  const sheet = host.locator('#invite');
  await expect(sheet).toBeVisible();
  await expect(host.locator('#invite-title')).toHaveText('Invite a friend');
  // No name yet: the box for it, and the code waits for it.
  const you = host.locator('#invite-you-name');
  const box = host.locator('#invite-code');
  await expect(you).toBeVisible();
  await expect(box).toHaveValue('');
  await expect(box).toBeHidden();
  await expect(host.locator('#invite-code-wait')).toHaveText('Add your name first');
  await expect(host.locator('#invite-copy')).toBeDisabled();
  // Send without a name points to the box.
  await host.locator('#invite-send').click();
  await expect(host.locator('#invite-you-note')).toHaveText('Type your name first, so they know who the invite is from.');
  await expect(sheet).toBeVisible();
  // The name, then the code.
  await you.fill('Jesee');
  await you.press('Enter');
  await expect(box).toHaveValue(/^[A-Z]{6}$/);
  await expect(host.locator('#invite-copy')).toBeEnabled();
  await expect(host.locator('#invite-you-note')).toBeHidden();
  // A typo put right in the same box goes too (review 2026-12-15: it was kept as it was first
  // sent). (A name is checked at most every 2 seconds.)
  await host.waitForTimeout(2100);
  await you.fill('Jesse');
  await you.press('Enter');
  await expect(host.locator('#lobby-view .tb-seat.is-mine .pc-nm')).toHaveText('Jesse');
  await expect(host.locator('#invite-you-note')).toBeHidden();
  const code = await box.inputValue();
  await host.locator('#invite-close').click();
  await expect(sheet).toBeHidden();
  // Your seat says your name now (Dominoes' page: who's here is the table).
  await expect(host.locator('#lobby-view .tb-seat.is-mine .pc-nm')).toHaveText('Jesse');
  await expect(host.locator('#lobby-view .tb-seat.is-mine small')).toHaveText('You');

  // Samantha types it at Join a friend.
  const friend = await newPlayer(browser, host);
  await friend.goto(at('/join'));
  // (Small letters do as well.)
  await friend.locator('#code-input').fill(code.toLowerCase());
  await friend.locator('#code-form button').click();
  await expect(friend).toHaveURL(new RegExp(`/r/${code}$`));
  await expect(friend.locator('#join-title')).toHaveText('Join Jesse at the table');
  // The name box and Join, and nothing else to tap: no dice for a made-up name and no See the games
  // (user, 2026-12-15; that one's only for a table you can't join).
  await expect(friend.locator('#join-name')).toBeVisible();
  await expect(friend.locator('#page-join :is(button, a):visible')).toHaveText(['Join with mic on', 'Join with mic off']);
  await enterName(friend, 'join', 'Samantha');
  await friend.getByRole('button', { name: 'Join with mic off' }).click();
  await expect(friend.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  // (On a phone, with the pencil and the mic mark beside it, the one-word name ends in "…" to keep
  // "· You" on its line: review 2026-12-15. A pattern sees "· You"'s no-break spaces as they are.)
  await expect(friend.locator('#lobby-view .lobby-people li[data-alias]')).toHaveText(['Jesse', /^Sam(antha|\S*…)\s·\sYou$/]);
  await notNow(host);
  expect(errors).toEqual([]);
});

test('the first friend to arrive: "Samantha is here." asks about the mic, once; the mic tab and Messages come', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Jesse', 'hearts');
  for (const id of ['#btn-mic', '#btn-chat', '#btn-menu']) await expect(host.locator(id)).toBeHidden();
  const sam = await newPlayer(browser, host);
  await joinByInvite(sam, code, 'Samantha');
  const sheet = host.locator('#arrive');
  await expect(sheet).toBeVisible();
  await expect(host.locator('#arrive-title')).toHaveText('Samantha is here.');
  await expect(sheet).toContainText('Turn on your mic to talk while you play.');
  await expect(host.locator('#arrive-mic')).toHaveText('Turn on mic');
  // Not now: the mic tab stays there for later, with Messages and the menu.
  await host.locator('#arrive-later').click();
  await expect(sheet).toBeHidden();
  await expect(host.locator('#btn-mic')).toHaveText('Turn on mic');
  for (const id of ['#btn-chat', '#btn-menu']) await expect(host.locator(id)).toBeVisible();
  // Hearts' page now plays it with everyone; Samantha sat down across from Jesse as she arrived.
  await expect(host.locator('.tb-go [data-act="play"]')).toHaveText('Play Hearts with everyone');
  await expect(host.locator('#lobby-view .tb-seat.s-far .pc-nm')).toHaveText('Samantha');
  // The next friend to arrive doesn't ask again: Messages says so instead.
  const penny = await newPlayer(browser, host);
  await joinByInvite(penny, code, 'Penny');
  await expect(host.locator('#lobby-view .tb-seat[data-alias]')).toHaveCount(3);
  await expect(host.locator('#chat-log')).toContainText('Penny is here.');
  await expect(sheet).toBeHidden();
  // Whoever arrives chose their mic on the join page: no sheet for them.
  await expect(sam.locator('#arrive')).toBeHidden();
});

/** Jesse, then the others by name, at one table, all playing Hearts. */
async function heartsWithEveryone(host: Page, browser: Browser, names: string[]) {
  const code = await createTable(host, 'Jesse', 'hearts');
  const others: Page[] = [];
  for (const name of names) {
    const p = await newPlayer(browser, host);
    await joinByInvite(p, code, name);
    if (!others.length) await notNow(host);
    others.push(p);
  }
  await pickGame(host, 'hearts');
  for (const p of [host, ...others]) await ready(p);
  for (const p of [host, ...others]) await expect(p.locator('#game')).toHaveAttribute('data-view', 'hearts');
  return others;
}

test('Switch game with friends takes only you out; Back to Hearts takes you back in', async ({ page: jesse, browser }) => {
  const errors = watchErrors(jesse);
  const [sam] = await heartsWithEveryone(jesse, browser, ['Samantha']);
  await toLobby(jesse);
  // Out on the landing, with the way back held at the bottom. Hearts goes on for Samantha.
  await expect(jesse.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  const strip = jesse.locator('.tb-go');
  await expect(strip.locator('.tb-next')).toHaveText('Hearts');
  await expect(strip.locator('.tb-status')).toHaveText('Still going');
  await expect(strip.locator('[data-act="back-in"]')).toHaveText('Back to Hearts');
  await expect(sam.locator('#game')).toHaveAttribute('data-view', 'hearts');
  // Hearts' own page while out: just the button.
  await jesse.locator('.lobby-games [data-game="hearts"]').click();
  await expect(jesse.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await expect(jesse.locator('.tb-go [data-act="back-in"]')).toHaveText('Back to Hearts');
  await expect(jesse.locator('.tb-go [data-act="propose"]')).toHaveCount(0);
  // Another game's page: Back to Hearts beside Propose Spades.
  await jesse.locator('#btn-back').click();
  await jesse.locator('.lobby-games [data-game="spades"]').click();
  await expect(jesse.locator('.tb-go [data-act="back-in"]')).toHaveText('Back to Hearts');
  await expect(jesse.locator('.tb-go [data-act="propose"]')).toHaveText('Propose Spades');
  // Back in: the same game, your hand as it was.
  await jesse.locator('.tb-go [data-act="back-in"]').click();
  await expect(jesse.locator('#game')).toHaveAttribute('data-view', 'hearts');
  await expect(jesse.locator('.ct-hand .card')).toHaveCount(13);
  expect(errors).toEqual([]);
});

test('a vote to switch games: most keep playing, then most say Okay', async ({ page: jesse, browser }) => {
  const errors = watchErrors(jesse);
  const [sam, penny] = await heartsWithEveryone(jesse, browser, ['Samantha', 'Penny']);
  // Jesse steps out and proposes Spades.
  await toLobby(jesse);
  await jesse.locator('.lobby-games [data-game="spades"]').click();
  await jesse.locator('.tb-go [data-act="propose"]').click();
  await expect(jesse.locator('#vote-title')).toHaveText('You proposed Spades');
  await expect(jesse.locator('#vote-cancel')).toBeVisible();
  // Everyone else is asked, over their game. (Both looked at together: there are 15 seconds to
  // answer, then no answer is an Okay.)
  await Promise.all(
    [sam, penny].map(async (p) => {
      await expect(p.locator('#vote-title')).toHaveText('Jesse wants to play Spades.');
      await expect(p.locator('#vote-text')).toHaveText('This game of Hearts would end.');
      await expect(p.locator('#vote')).toContainText('No answer counts as Okay.');
      await expect(p.locator('#vote-okay')).toHaveText('Okay');
      await expect(p.locator('#vote-keep')).toHaveText('Keep playing Hearts');
      await expect(p.locator('#game')).toHaveAttribute('data-view', 'hearts');
    }),
  );
  // Samantha says Keep playing: her tag on Jesse's sheet has the cross.
  await sam.locator('#vote-keep').click();
  await expect(jesse.locator('#vote-people li[data-alias].is-no')).toHaveCount(1);
  // Penny too: one Okay of three isn't more than half, so Hearts goes on.
  await penny.locator('#vote-keep').click();
  // (The note first: it's only up for a few seconds.)
  await expect(sam.locator('#toasts')).toContainText('Most want to keep playing Hearts.');
  for (const p of [jesse, sam, penny]) await expect(p.locator('#vote')).toBeHidden();
  await expect(jesse.locator('.tb-wait')).toHaveText(/^Most want to keep playing Hearts\. You can propose again in \d+ seconds?\.$/);
  await expect(jesse.locator('.tb-go [data-act="propose"]')).toBeDisabled();
  await expect(sam.locator('#game')).toHaveAttribute('data-view', 'hearts');

  // Samantha steps out and proposes Spades: Jesse (out too) and Penny say Okay, and everyone is
  // on Spades' page, picked for everyone.
  await toLobby(sam);
  await sam.locator('.lobby-games [data-game="spades"]').click();
  await sam.locator('.tb-go [data-act="propose"]').click();
  for (const p of [jesse, penny]) {
    await expect(p.locator('#vote-title')).toHaveText('Samantha wants to play Spades.');
    await p.locator('#vote-okay').click();
  }
  for (const p of [jesse, sam, penny]) {
    await expect(p.locator('#lobby-view')).toHaveAttribute('data-picked', '');
    await expect(p.locator('.gs-title')).toHaveText('Spades');
  }
  await expect(jesse.locator('.tb-wait')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('tapping outside your own proposal, or Esc, cancels it for everyone', async ({ page: jesse, browser }) => {
  const errors = watchErrors(jesse);
  const [sam] = await heartsWithEveryone(jesse, browser, ['Samantha']);
  await toLobby(jesse);
  await jesse.locator('.lobby-games [data-game="spades"]').click();
  const propose = jesse.locator('.tb-go [data-act="propose"]');
  for (const how of ['outside', 'Esc'] as const) {
    await propose.click();
    // (Open again first: the sheets keep the last vote's words while they're hidden.)
    for (const p of [jesse, sam]) await expect(p.locator('#vote')).toBeVisible();
    await expect(jesse.locator('#vote-title')).toHaveText('You proposed Spades');
    await expect(sam.locator('#vote-title')).toHaveText('Jesse wants to play Spades.');
    if (how === 'outside') await jesse.locator('#vote').click({ position: { x: 5, y: 5 } });
    else await jesse.keyboard.press('Escape');
    // Over for both, Hearts goes on, and Jesse can propose again at once.
    for (const p of [jesse, sam]) await expect(p.locator('#vote')).toBeHidden();
    await expect(sam.locator('#game')).toHaveAttribute('data-view', 'hearts');
    await expect(propose).toBeEnabled();
    await expect(jesse.locator('.tb-wait')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
