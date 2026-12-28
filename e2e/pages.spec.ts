import { PROTOCOL_VERSION } from '../packages/shared/src/protocol';
import { expect, test } from './fixtures';
import { E2E_ADMIN_PASSWORD } from './testPassword';
import { at, createRoom, createTable, enterName, joinByInvite, newPlayer, notNow, openInvite, openPage, pickGame, start, tableCode, tapBar, watchErrors, pickPicture } from './helpers';

test('the landing: your table and the games, with Join a friend in the corner @smoke', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(at('/'));
  await expect(page).toHaveTitle('Games Drawer');
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await expect(page.locator('.lobby-welcome h1')).toHaveText('Play a game together.');
  // Your table: just you (no name asked yet, so "You"), and + Invite a friend beside you.
  await expect(page.locator('#lobby-view .lobby-people li[data-alias]')).toHaveText(['You']);
  await expect(page.locator('#lobby-view .pc-tag-add')).toHaveText('Invite a friend');
  await expect(page.locator('.lobby-games [data-game="hearts"]')).toBeVisible();
  // On your own on the landing, the one tab is Join a friend: no mic, Messages or menu yet, and
  // no Invite tab beside it (Invite a friend is beside your tag: user, 2026-12-15).
  await expect(page.locator('#btn-join')).toBeVisible();
  for (const id of ['#btn-mic', '#btn-chat', '#btn-menu', '#btn-back', '#btn-invite']) await expect(page.locator(id)).toBeHidden();

  // Join a friend: its own page, the code box ready to type.
  await page.locator('#btn-join').click();
  await expect(page).toHaveURL(/\/join$/);
  await expect(page.locator('#page-code h1')).toHaveText('Join a friend’s table');
  await expect(page.locator('#code-input')).toBeVisible();
  // No See the games there (user, 2026-12-15): Games Drawer at the top goes back, and the
  // browser's Back returns to Join a friend.
  await expect(page.locator('#page-code')).not.toContainText('See the games');
  await expect(page.locator('#join-home')).toBeHidden();
  await page.locator('#landing .pc-brand').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await page.goBack();
  await expect(page.locator('#page-code')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a game’s own address is its page; unknown ones go to the landing', async ({ page }) => {
  await page.goto(at('/tankyouforbeingafriend'));
  await expect(page).toHaveURL(/\/tanks$/);
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await expect(page.locator('.gs-title')).toHaveText('Tanks');
  await page.goto(at('/dominoes'));
  await expect(page.locator('.gs-title')).toHaveText('Dominoes');
  await expect(page.locator('.tb-go [data-act="start"]')).toHaveText('Start Dominoes');
  await page.goto(at('/not-a-game'));
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
});

test('a code that’s too short, or one that finds no table, says so on screen; a table seen open that then closes says it has closed', async ({ page }) => {
  // The server's answer for a dead code, played here: real wrong codes count against this
  // computer's limit on guesses, which would lock the other tests out of their tables.
  let info: object = { ok: false, reason: 'closed' };
  await page.route('**/api/table**', (route) => route.fulfill({ json: info }));
  await page.goto(at('/join'));
  await page.locator('#code-input').fill('bcd');
  await page.locator('#code-form button').click();
  const error = page.locator('#landing-error');
  await expect(error).toHaveText('Table codes are 6 letters.');
  await expect(page.locator('#code-form + #landing-error')).toHaveCount(1);
  // Fixing the code clears it.
  await page.locator('#code-input').fill('bcdf');
  await expect(error).toBeHidden();

  // A code that finds no table (a letter misheard, or a table gone: the server can't say which):
  // you stay here, the code still in its box to fix (review 2026-12-15).
  await page.locator('#code-input').fill('bcdfgh');
  await page.locator('#code-form button').click();
  await expect(error).toHaveText('We couldn’t find a table with that code. Check the letters with whoever gave it to you.');
  await expect(page).toHaveURL(/\/join$/);
  await expect(page.locator('#code-input')).toHaveValue(/^bcdfgh$/i);

  // Its link: it says only what's known.
  await page.goto(at('/r/BCDFGH'));
  await expect(page.locator('#join-title')).toHaveText('We couldn’t find this table');
  await expect(page.locator('#join-form')).toBeHidden();
  await expect(page.locator('#join-about')).toBeHidden();
  // Seen open on this page, then gone: it has closed.
  info = { ok: true, from: 'Jesse', for: null, game: 'jigsaw', people: ['Jesse'], away: [], full: false };
  await page.goto(at('/r/BCDFGH'));
  await expect(page.locator('#join-title')).toHaveText('Join Jesse for a puzzle');
  info = { ok: false, reason: 'closed' };
  await expect(page.locator('#join-title')).toHaveText('This table has closed', { timeout: 12_000 });
  await expect(page.locator('#join-form')).toBeHidden();
  // A table you can't join keeps See the games, the page's one main button (user, 2026-12-15).
  await expect(page.locator('#join-home')).toBeVisible();
  await expect(page.locator('#join-home')).toHaveText('See the games');
  await expect(page.locator('#join-home')).toHaveClass(/pc-btn-main/);
  await expect(page.locator('#page-join .pc-btn:visible')).toHaveCount(1);
});

test('if joining fails, the reason shows under the join buttons', async ({ page }) => {
  await page.route('**/api/table**', (route) => route.fulfill({ json: { ok: true, from: 'Gus', for: null, game: 'jigsaw', people: ['Gus'], away: [], full: false } }));
  const why = 'That room has closed or the code is wrong.';
  await page.routeWebSocket(/\/ws/, (ws) =>
    ws.onMessage((m) => {
      if (JSON.parse(String(m)).t !== 'hello') return;
      setTimeout(() => {
        ws.send(JSON.stringify({ t: 'error', code: 'not-found', message: why }));
        ws.close({ code: 4004, reason: 'not-found' });
      }, 600);
    }),
  );
  await page.goto(at('/r/BCDFGH'));
  // Gus invited you and is there: one line says it all. Under it, what the site is, in the
  // landing's own words (user, 2026-12-15).
  await expect(page.locator('#join-title')).toHaveText('Join Gus for a puzzle');
  await expect(page.locator('#join-detail')).toBeHidden();
  await expect(page.locator('#join-about')).toHaveText('Games to play together while you talk. It’s free: no apps, no logins, no ads.');
  await enterName(page, 'join', 'Ivy');
  await page.getByRole('button', { name: 'Join with mic off' }).click();
  const error = page.locator('#landing-error');
  // "room" is a "table" on the page.
  await expect(error).toHaveText('That table has closed or the code is wrong.');
  await expect(error).toBeInViewport();
  await expect(page.locator('#join-form + #landing-error')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Join with mic off' })).toBeEnabled();
});

test('before joining you see everyone at the table, kept up to date', async ({ page }) => {
  let people = ['Jesse', 'Sam', 'Mory'];
  let away: string[] = [];
  await page.route('**/api/table**', (route) => route.fulfill({ json: { ok: true, from: 'Jesse', for: null, game: 'jigsaw', people, away, full: false } }));
  await page.goto(at('/r/BCDFGH'));
  const title = page.locator('#join-title');
  const detail = page.locator('#join-detail');
  await expect(title).toHaveText('Join Jesse, Sam and Mory for a puzzle');
  await expect(title.locator('b')).toHaveText(['Jesse', 'Sam', 'Mory']);
  // Someone arrives while you're deciding: the page catches up by itself.
  people = ['Jesse', 'Sam', 'Mory', 'Pat'];
  await expect(title).toHaveText('Join Jesse, Sam, Mory and Pat for a puzzle', { timeout: 12_000 });
  // Jesse steps away: who invited you, then who's there. Names are shown as text, never as page code.
  people = ['<img src=x onerror=alert(1)>'];
  await expect(title).toHaveText('Jesse invited you to play', { timeout: 12_000 });
  await expect(detail).toHaveText('Join <img src=x onerror=alert(1)> for a puzzle.');
  await expect(detail.locator('img')).toHaveCount(0);
  // Someone who dropped out still holds a seat: they're named too.
  people = ['Jesse'];
  away = ['Sam'];
  await expect(title).toHaveText('Join Jesse for a puzzle', { timeout: 12_000 });
  await expect(detail).toHaveText('Sam stepped away and may come back.');
});

test('back at a table you just left: you’re told it’s yours, not that it’s full or that you stepped away', async ({ page }) => {
  // Four at the table, one of them you, from a tab you've just closed that isn't noticed yet.
  let info: object = { ok: true, from: 'Jesse', for: null, game: 'jigsaw', people: ['Jesse', 'Jesse 2', 'iPad', 'Jesse Phone'], away: [], full: true, back: null, here: true };
  let device = '';
  await page.route('**/api/table**', (route) => {
    device = route.request().headers()['x-gd-device'] ?? '';
    return route.fulfill({ json: info });
  });
  await page.goto(at('/r/BCDFGH'));
  const title = page.locator('#join-title');
  const detail = page.locator('#join-detail');
  const join = page.getByRole('button', { name: 'Join with mic off' });
  await expect(title).toHaveText('You’re already at this table');
  await expect(detail).toContainText('If you just closed it, you can join again here in a moment');
  await expect(join).toBeHidden();
  // The page asks with this device's number (a header, never in the address).
  expect(device).toMatch(/^[0-9a-f]{32}$/);
  // It's noticed: your seat waits for you (the table is still "full", but the seat is yours).
  info = { ...info, people: ['Jesse 2', 'iPad', 'Jesse Phone'], away: ['Jesse'], here: false, back: 'Jesse' };
  await expect(title).toHaveText('Welcome back, Jesse', { timeout: 6000 });
  await expect(detail).toHaveText('Your seat is saved. Join Jesse 2, iPad and Jesse Phone for a puzzle.');
  await expect(join).toBeVisible();
});

test('an invite made for someone by name fills it in for them @smoke', async ({ page: host, browser }) => {
  // Catch the link instead of opening the phone's share sheet.
  await host.addInitScript(() => {
    const nav = navigator as Navigator & { __shared?: ShareData };
    nav.share = async (d?: ShareData) => {
      nav.__shared = d;
    };
    nav.canShare = () => true;
  });
  const code = await createRoom(host, 'Holly');
  await openInvite(host);
  // Your name is known now: only theirs is asked, and the code is in its box.
  await expect(host.locator('#invite-you')).toBeHidden();
  await expect(host.locator('#invite-code')).toHaveValue(code);
  await host.locator('#invite-name').fill('Liz');
  await host.locator('#invite-send').click();
  await expect(host.locator('#invite')).toBeHidden();
  const shared = await host.evaluate(() => (navigator as Navigator & { __shared?: ShareData }).__shared!);
  expect(shared.text).toContain('Liz, come play');
  expect(shared.url).toMatch(new RegExp(`/r/${code}\\?i=[a-z2-9]{8}$`));

  const friend = await newPlayer(browser, host);
  await friend.goto(at(new URL(shared.url!).pathname + new URL(shared.url!).search));
  await expect(friend.locator('#join-title')).toHaveText('Join Holly for a puzzle');
  await expect(friend.locator('#join-name-shown')).toHaveText('Liz');
  await friend.getByRole('button', { name: 'Join with mic off' }).click();
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'jigsaw');
  await expect(host.locator('#arrive-title')).toHaveText('Liz is here.');
  await expect(host.locator('#chat-log')).toContainText('Liz is here');
  await friend.context().close();
});

test('on a Mac the invite is one piece of text with the link in it (Messages pastes a separate link twice)', async ({ page }) => {
  await page.addInitScript(() => {
    const nav = navigator as Navigator & { __shared?: ShareData };
    Object.defineProperty(nav, 'userAgent', { get: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15' });
    Object.defineProperty(nav, 'maxTouchPoints', { get: () => 0 });
    nav.share = async (d?: ShareData) => {
      nav.__shared = d;
    };
    nav.canShare = () => true;
  });
  const code = await createRoom(page, 'Holly');
  await openInvite(page);
  await page.locator('#invite-send').click();
  await expect(page.locator('#invite')).toBeHidden();
  const shared = await page.evaluate(() => (navigator as Navigator & { __shared?: ShareData }).__shared!);
  expect(shared.url).toBeUndefined();
  expect(shared.text).toMatch(new RegExp(`^Come play a game with us! .*Tap the link to join: \\S+/r/${code}\\?i=[a-z2-9]{8}$`));
});

test('the bar: on your own just the menu; a friend brings the mic and Messages, and Leave table asks first', async ({ page, browser }) => {
  const code = await createRoom(page, 'Fay', 'hearts');
  // On your own in a game: the menu, with Game Rules; no mic or Messages, and nothing to leave.
  for (const id of ['#btn-mic', '#btn-chat']) await expect(page.locator(id)).toBeHidden();
  await page.locator('#btn-menu').click();
  await expect(page.locator('#menu-people li[data-alias]')).toHaveText(['Fay · You']);
  await expect(page.locator('#menu-people .pc-tag-add')).toBeVisible();
  await expect(page.locator('#menu-leave')).toBeHidden();
  // Game Rules: how to play the game on screen, titled as the button is (user, 2026-12-15).
  await page.locator('#btn-help').click();
  await expect(page.locator('#menu')).toBeHidden();
  await expect(page.locator('#help-title')).toHaveText('Game Rules');
  await expect(page.locator('#help-body')).toContainText('pass 3 cards');
  await page.locator('#help-close').click();
  await expect(page.locator('#help')).toBeHidden();

  // A friend arrives: the mic and Messages come, and stay.
  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Gil');
  await notNow(page);
  await expect(page.locator('#btn-mic')).toHaveText('Turn on mic');
  // Messages starts closed (on computers too): the bar's button opens it and hides; the panel's
  // Close brings the button back.
  const btn = page.locator('#btn-chat');
  await expect(page.locator('#chat-input')).toBeHidden();
  await btn.click();
  await expect(page.locator('#chat-input')).toBeVisible();
  await expect(btn).toBeHidden();
  await page.locator('#chat-collapse').click();
  await expect(btn).toBeVisible();
  // Leave table asks first; leaving takes you to the landing, on your own.
  await tapBar(page, '#btn-menu');
  await page.locator('#menu-leave').click();
  await expect(page.locator('#leave-title')).toHaveText('Leave the table?');
  await page.locator('#leave-go').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await expect(page).toHaveURL(/\/$/);
  await expect(friend.locator('#menu-people li[data-alias]')).toHaveCount(1);
  await friend.context().close();
});

test('after a game the page starts at its top, however far down you were when you pressed Start', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a computer’s page for Mahjong doesn’t scroll');
  // (User, 2026-12-28. The pages are one box, which kept its scroll while a game was up: Mahjong's
  // page came back at its foot, and so did the landing, which hadn't been scrolled at all.)
  const lobby = page.locator('#lobby-view');
  const scrolled = () => lobby.evaluate((el) => el.scrollTop);
  const startFromTheFoot = async () => {
    await lobby.evaluate((el) => (el.scrollTop = el.scrollHeight));
    expect(await scrolled()).toBeGreaterThan(100);
    await start(page, 'mahjong');
  };
  await openPage(page, 'mahjong');
  await startFromTheFoot();
  // Back's End game: Mahjong's page.
  await page.goBack();
  await page.locator('#leave-go').click();
  await expect(lobby).toHaveAttribute('data-page', 'game');
  await expect(page.locator('.tb-go [data-act="start"]')).toBeVisible();
  expect(await scrolled()).toBe(0);
  // Switch game: the landing.
  await startFromTheFoot();
  await page.locator('#btn-menu').click();
  await page.locator('#menu-lobby').click();
  await expect(lobby).toHaveAttribute('data-page', 'landing');
  await expect(page.locator('.lobby-games [data-game="mahjong"]')).toBeAttached();
  expect(await scrolled()).toBe(0);
});

test('Back at a table asks first: staying keeps you there, Leave table goes to the landing', async ({ page, browser }) => {
  // (User, 2026-12-07, from the Android test: a back swipe from a phone's edge, easy to make by
  // accident mid-drag, took you away from the table.) A friend who came by the link has no page of
  // ours to go back to, so Back would have left the site altogether.
  const code = await createRoom(page, 'Gus');
  const friend = await newPlayer(browser, page);
  const errors = watchErrors(friend);
  await joinByInvite(friend, code, 'Lou');
  await notNow(page);
  // In, the friend's address is the game's.
  const table = /\/jigsaw$/;
  await expect(friend).toHaveURL(table);
  const ask = friend.locator('#leave');
  await friend.goBack();
  await expect(ask).toBeVisible();
  await expect(friend.locator('#leave-title')).toHaveText('Leave the table?');
  await expect(friend).toHaveURL(table);
  // Staying (the button, Esc, the dimmed table) keeps you at the table, and Back asks again.
  await friend.locator('#leave-stay').click();
  await expect(ask).toBeHidden();
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'jigsaw');
  await expect(friend).toHaveURL(table);
  await friend.goBack();
  await expect(ask).toBeVisible();
  await friend.keyboard.press('Escape');
  await expect(ask).toBeHidden();
  await friend.goBack();
  await expect(ask).toBeVisible();
  await friend.locator('#leave').click({ position: { x: 5, y: 5 } });
  await expect(ask).toBeHidden();
  await friend.goBack();
  await expect(ask).toBeVisible();
  // Leave table: the landing, and the table knows you've gone.
  await friend.locator('#leave-go').click();
  await expect(friend.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await expect(friend).toHaveURL(/\/$/);
  await tapBar(page, '#btn-menu');
  await expect(page.locator('#menu-people li[data-alias]')).toHaveCount(1);
  expect(errors).toEqual([]);
  await friend.context().close();
});

test('on an iPad, Back goes to the landing without asking, for the page Safari slid in, and your place is kept', async ({ page, browser }) => {
  // (User's iPad recording, 2026-12-08: Safari slides the last page in first, so asking made the
  // table jump back over it.) An iPad says it's a Mac with a touch screen.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15' });
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 });
  });
  const errors = watchErrors(page);
  // The landing, then Hearts' page from its tile (one page, so Back stays in it).
  await openPage(page, null);
  const code = await tableCode(page, 'Gus');
  await page.locator('.lobby-games [data-game="hearts"]').click();
  await expect(page).toHaveURL(/\/hearts$/);
  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Lou');
  await notNow(page);
  // Picked for everyone: the table holds Back. Taps there add no steps: one Back is the landing.
  await pickGame(page, 'hearts');
  await page.locator('#game').click({ position: { x: 5, y: 200 } });
  await page.goBack();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await expect(page.locator('#leave')).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
  // It's an easy swipe to make by accident, so the place at the table is kept, for Rejoin on the
  // landing (user, 2026-12-28; e2e/rejoin.spec.ts): still the two of them.
  const back = page.locator('#lobby-view [data-act="rejoin"]');
  await expect(back).toHaveText('Rejoin your Hearts game?');
  await expect(back).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(/\/hearts$/);
  await expect(page.locator('#reconnect')).toBeHidden();
  await tapBar(friend, '#btn-menu');
  await expect(friend.locator('#menu-people li[data-alias]')).toHaveCount(2);
  expect(errors).toEqual([]);
  await friend.context().close();
});

test('on a phone that can’t go full screen, Full screen explains the home screen icon', async ({ page }) => {
  // Like an iPhone: web pages can't go full screen.
  await page.addInitScript(() => {
    Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false });
    Object.defineProperty(Document.prototype, 'webkitFullscreenEnabled', { get: () => false });
  });
  await createRoom(page, 'Fern', 'jigsaw');
  await tapBar(page, '#btn-menu');
  await page.locator('#btn-fullscreen').click();
  const help = page.locator('#home-help');
  await expect(help).toBeVisible();
  await expect(help).toContainText('Add to Home Screen');
  await expect(page.locator('#menu')).toBeHidden();
  await page.locator('#home-help-close').click();
  await expect(help).toBeHidden();
});

test('the admin page asks for its password, then shows who plays what', async ({ page }) => {
  test.skip(!!process.env.E2E_BASE_URL, 'deployed copies have their own password');
  await page.goto(at('/admin'));
  await expect(page.locator('h1')).toHaveText('Games Drawer admin');
  await page.locator('input[name="password"]').fill('not the password');
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('.err')).toHaveText('That’s not the password.');
  await page.locator('input[name="password"]').fill(E2E_ADMIN_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('h2').first()).toHaveText('Games, most played first');
  await expect(page.locator('tbody tr', { hasText: 'Jigsaw' })).toHaveCount(1);
  await page.locator('a', { hasText: '30 days' }).click();
  await expect(page).toHaveURL(/days=30/);
  await page.locator('button', { hasText: 'Sign out' }).click();
  await expect(page.locator('input[name="password"]')).toBeVisible();
});

/** A welcome as the server sends it, for tests that play the server: you, and Gus. */
const fakeWelcome = (chat: { id: string; text: string }[]) =>
  JSON.stringify({
    t: 'welcome',
    v: PROTOCOL_VERSION,
    session: 's',
    name: 'Ivy',
    reclaimed: false,
    alias: 'me',
    voice: { enabled: false, iceServers: [] },
    room: { code: 'BCDFGH', kind: 'private' },
    game: null,
    members: [
      { id: 'me', name: 'Ivy', color: 0, connected: true },
      { id: 'gus', name: 'Gus', color: 1, connected: true },
    ],
    chat: chat.map((m) => ({ ...m, from: 'Gus', speaker: 'gus', color: 1, at: Date.now() })),
    chatFilter: 'hide',
    table: { pick: null, seats: [], ready: [], players: 4, mahjong: { points: false, full: false } },
  });

test('going back to the games while joining cancels it, even if the answer comes later', async ({ page }) => {
  await page.route('**/api/table**', (route) => route.fulfill({ json: { ok: true, from: 'Gus', for: null, game: null, people: ['Gus'], away: [], full: false } }));
  let answer = () => {};
  let cancelled = false;
  await page.routeWebSocket(/\/ws/, (ws) => {
    ws.onClose(() => (cancelled = true));
    ws.onMessage((m) => {
      if (JSON.parse(String(m)).t === 'hello') answer = () => ws.send(fakeWelcome([]));
    });
  });
  await page.goto(at('/r/BCDFGH'));
  await enterName(page, 'join', 'Ivy');
  await page.getByRole('button', { name: 'Join with mic off' }).click();
  await expect(page.locator('#landing-error')).toHaveText('Joining the table…');
  // (Games Drawer at the top: the join page has no See the games, user 2026-12-15.)
  await page.locator('#landing .pc-brand').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await expect(page.locator('#landing-error')).toBeHidden();
  await expect.poll(() => cancelled).toBe(true);
  answer();
  await page.waitForTimeout(300);
  // Still on your own: nobody else at your table.
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await expect(page.locator('#lobby-view .lobby-people li[data-alias]')).toHaveCount(1);
  await expect(page.locator('#btn-join')).toBeVisible();
});

test('a reconnect keeps Messages and adds what was missed, as unread; the next table starts read', async ({ page }) => {
  await page.route('**/api/table**', (route) => route.fulfill({ json: { ok: true, from: 'Gus', for: null, game: null, people: ['Gus'], away: [], full: false } }));
  let visits = 0;
  await page.routeWebSocket(/\/ws/, (ws) =>
    ws.onMessage((m) => {
      if (JSON.parse(String(m)).t !== 'hello') return;
      visits++;
      const all = [{ id: 'a', text: 'first' }, { id: 'b', text: 'second' }, { id: 'c', text: 'while you were away' }];
      ws.send(fakeWelcome(visits === 1 ? all.slice(0, 2) : all.slice(1)));
      if (visits === 1) setTimeout(() => void ws.close(), 500);
    }),
  );
  await page.goto(at('/r/BCDFGH'));
  await enterName(page, 'join', 'Ivy');
  await page.getByRole('button', { name: 'Join with mic off' }).click();
  await expect(page.locator('#chat-log .msg-text')).toHaveText(['first', 'second', 'while you were away']);
  await expect(page.locator('#chat-unread')).toHaveJSProperty('hidden', false);

  await tapBar(page, '#btn-menu');
  await page.locator('#menu-leave').click();
  await page.locator('#leave-go').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await page.goto(at('/r/BCDFGH'));
  await page.getByRole('button', { name: 'Join with mic off' }).click();
  await expect(page.locator('#chat-log .msg-text')).toHaveCount(2);
  await expect(page.locator('#chat-unread')).toHaveJSProperty('hidden', true);
});

test('back after a reload with a weak signal: it keeps trying, and you’re back at your table (review 2026-12-15)', async ({ page }) => {
  await page.route('**/api/table**', (route) => route.fulfill({ json: { ok: true, from: 'Gus', for: null, game: null, people: ['Gus'], away: [], full: false } }));
  let visits = 0;
  await page.routeWebSocket(/\/ws/, (ws) =>
    ws.onMessage((m) => {
      if (JSON.parse(String(m)).t !== 'hello') return;
      visits++;
      // The first try after the reload doesn't get through.
      if (visits === 2) ws.close();
      else ws.send(fakeWelcome([]));
    }),
  );
  await page.goto(at('/r/BCDFGH'));
  await enterName(page, 'join', 'Ivy');
  await page.getByRole('button', { name: 'Join with mic off' }).click();
  const gus = page.locator('#lobby-view .lobby-people li[data-alias="gus"]');
  await expect(gus).toBeVisible();
  await page.reload();
  await expect.poll(() => visits).toBe(3);
  await expect(page.locator('#reconnect')).toBeHidden();
  await expect(gus).toBeVisible();
  // (Still this tab's table, for the next reload.)
  expect(await page.evaluate(() => sessionStorage.getItem('tank.active'))).toContain('BCDFGH');
});

test('an ask to swap seats waits for the sheet you’re in; from someone you muted, an ask or a vote gets no sheet (review 2026-12-15)', async ({ page }) => {
  await page.route('**/api/table**', (route) => route.fulfill({ json: { ok: true, from: 'Gus', for: null, game: null, people: ['Gus'], away: [], full: false } }));
  const got: { t: string; swap?: boolean; okay?: boolean }[] = [];
  let send = (_m: object) => {};
  await page.routeWebSocket(/\/ws/, (ws) =>
    ws.onMessage((m) => {
      const msg = JSON.parse(String(m));
      got.push(msg);
      if (msg.t !== 'hello') return;
      send = (o) => ws.send(JSON.stringify(o));
      ws.send(fakeWelcome([{ id: 'a', text: 'hello' }]));
    }),
  );
  await page.goto(at('/r/BCDFGH'));
  await enterName(page, 'join', 'Ivy');
  await page.getByRole('button', { name: 'Join with mic off' }).click();
  await expect(page.locator('#lobby-view .lobby-people li[data-alias="gus"]')).toBeVisible();
  const ask = { t: 'swap', ask: { by: 'gus', to: 'me', game: 'hearts' } };
  const answers = () => got.filter((m) => m.t === 'swap-answer' || m.t === 'answer');

  // Your name open: the ask waits until it closes, then shows (it used to take its place).
  await page.locator('#lobby-view .lobby-people [data-act="rename"]').click();
  await expect(page.locator('#name')).toBeVisible();
  send(ask);
  await page.waitForTimeout(300);
  await expect(page.locator('#swap')).toBeHidden();
  await page.locator('#name-cancel').click();
  await expect(page.locator('#swap')).toBeVisible();
  await expect(page.locator('#swap-title')).toHaveText('Gus wants to swap seats');
  await page.locator('#swap-no').click();
  await expect.poll(answers).toEqual([{ t: 'swap-answer', swap: false }]);
  send({ t: 'swap', ask: null });

  // Gus muted (from his message): his ask is Stay here, and his vote Keep playing, with no sheet.
  await tapBar(page, '#btn-chat');
  await page.locator('#chat-log li.reportable').click();
  await page.getByRole('button', { name: 'Mute Gus' }).click();
  send(ask);
  await expect.poll(answers).toEqual([
    { t: 'swap-answer', swap: false },
    { t: 'swap-answer', swap: false },
  ]);
  send({ t: 'swap', ask: null });
  send({ t: 'vote', vote: { by: 'gus', game: 'spades', ending: 'hearts', voters: ['me', 'gus'], answers: { gus: true }, leftMs: 15_000 } });
  await expect.poll(answers).toHaveLength(3);
  expect(answers()[2]).toEqual({ t: 'answer', okay: false });
  await expect(page.locator('#swap')).toBeHidden();
  await expect(page.locator('#vote')).toBeHidden();
});

test('a reconnect between games leaves the page as it was: the picture you picked, in the same order (review 2026-12-15)', async ({ page }) => {
  await page.route('**/api/table**', (route) => route.fulfill({ json: { ok: true, from: 'Gus', for: null, game: null, people: ['Gus'], away: [], full: false } }));
  let visits = 0;
  let drop = () => {};
  await page.routeWebSocket(/\/ws/, (ws) =>
    ws.onMessage((m) => {
      if (JSON.parse(String(m)).t !== 'hello') return;
      visits++;
      drop = () => void ws.close();
      ws.send(fakeWelcome([]));
    }),
  );
  await page.goto(at('/r/BCDFGH'));
  await enterName(page, 'join', 'Ivy');
  await page.getByRole('button', { name: 'Join with mic off' }).click();
  const lobby = page.locator('#lobby-view');
  await lobby.locator('.lobby-games [data-game="jigsaw"]').click();
  const dog = lobby.locator('.pz-image[data-image="dog"]');
  await pickPicture(page, 'dog');
  await expect(dog).toHaveClass(/picked/);
  const order = () => lobby.locator('.pz-image[data-image]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.image));
  const before = await order();
  // (A phone locked and unlocked: the connection drops, and comes back.)
  drop();
  await expect.poll(() => visits).toBe(2);
  await expect(page.locator('#toasts')).toContainText('Reconnected.');
  await expect(dog).toHaveClass(/picked/);
  expect(await order()).toEqual(before);
});

test('a line said for you pops up, on your own too, where Messages isn’t there (review 2026-12-15)', async ({ page }) => {
  await page.route('**/api/table**', (route) => route.fulfill({ json: { ok: true, from: 'Gus', for: null, game: null, people: ['Gus'], away: [], full: false } }));
  let send = (_m: object) => {};
  await page.routeWebSocket(/\/ws/, (ws) =>
    ws.onMessage((m) => {
      if (JSON.parse(String(m)).t !== 'hello') return;
      send = (o) => ws.send(JSON.stringify(o));
      // (Gus has gone home: you're on your own.)
      const w = JSON.parse(fakeWelcome([]));
      w.members = w.members.filter((x: { id: string }) => x.id === 'me');
      ws.send(JSON.stringify(w));
    }),
  );
  await page.goto(at('/r/BCDFGH'));
  await enterName(page, 'join', 'Ivy');
  await page.getByRole('button', { name: 'Join with mic off' }).click();
  await expect(page.locator('#lobby-view .lobby-people li[data-alias="me"]')).toBeVisible();
  await expect(page.locator('#btn-chat')).toBeHidden();
  const line = (id: string, text: string, popFor?: string) => send({ t: 'chat', msg: { id, from: '', color: -1, text, at: Date.now(), system: true, popFor } });
  line('a', 'The table is quiet.');
  line('b', 'That puzzle isn’t saved any more.', 'me');
  await expect(page.locator('#toasts')).toContainText('That puzzle isn’t saved any more.');
  await expect(page.locator('#toasts')).not.toContainText('The table is quiet.');
});

test('nothing opens a table until Start or Invite; a name chosen in Invite is kept, and changed from the menu', async ({ page }) => {
  const errors = watchErrors(page);
  let sockets = 0;
  page.on('websocket', () => sockets++);
  // Looking around: the landing and a game's page are yours alone, and nothing is sent.
  await openPage(page, null);
  await page.locator('.lobby-games [data-game="dominoes"]').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await page.locator('#btn-back').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  expect(sockets).toBe(0);
  // Invite asks your name, then the table opens and it's yours, on this device too.
  await tableCode(page, 'Ivy');
  expect(sockets).toBe(1);
  await expect(page.locator('#lobby-view .lobby-people li[data-alias]')).toHaveText(['Ivy · You']);
  expect(await page.evaluate(() => localStorage.getItem('tank.name'))).toBe('Ivy');
  // Asked again, it doesn't ask your name: the code is there at once.
  await openInvite(page);
  await expect(page.locator('#invite-you')).toBeHidden();
  await expect(page.locator('#invite-code')).toHaveValue(/^[A-Z]{6}$/);
  await page.locator('#invite-close').click();

  // In a game, your own tag in the menu changes it. It's kept for next time. (Every name check
  // has a short wait after it, 2 seconds, before the next: the server runs each through the chat
  // filter.)
  await page.locator('.lobby-games [data-game="hearts"]').click();
  await start(page, 'hearts');
  await page.waitForTimeout(2100);
  await tapBar(page, '#btn-menu');
  await page.locator('#menu-people [data-act="rename"]').click();
  // The Your name sheet, over the menu (user, 2026-12-15): saving puts you back in the menu.
  await expect(page.locator('#name')).toBeVisible();
  await expect(page.locator('#name-box')).toHaveValue('Ivy');
  await page.locator('#name-box').fill('Ivy B');
  await page.locator('#name-save').click();
  await expect(page.locator('#name')).toBeHidden();
  await expect(page.locator('#menu')).toBeVisible();
  await expect(page.locator('#menu-people li[data-alias]')).toHaveText(['Ivy B · You']);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('tank.name'))).toBe('Ivy B');
  expect(errors).toEqual([]);
});

test('a game’s page with a known name: nothing opens until Start, and a reload stays on the page', async ({ page }) => {
  await page.goto(at('/'));
  await page.evaluate(() => localStorage.setItem('tank.name', 'Ivy'));
  let sockets = 0;
  page.on('websocket', () => sockets++);
  await openPage(page, 'dominoes');
  await expect(page.locator('.gs-title')).toHaveText('Dominoes');
  // Who's here is the table: you in your seat, at the bottom; the computer in the rest.
  await expect(page.locator('#lobby-view .tb-seat.is-mine .pc-nm')).toHaveText('Ivy');
  await expect(page.locator('#lobby-view .tb-seat.is-open')).toHaveCount(3);
  await page.reload();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await expect(page).toHaveURL(/\/dominoes$/);
  expect(sockets).toBe(0);
});

test('Jigsaw’s page is its puzzle picker; on your own, Start puzzle starts it', async ({ page }) => {
  await page.goto(at('/'));
  await page.evaluate(() => localStorage.setItem('tank.name', 'Ivy'));
  await openPage(page, 'jigsaw');
  const lobby = page.locator('#lobby-view');
  await expect(lobby.locator('.gs-title')).toHaveText('Jigsaw');
  await expect(lobby.locator('.lobby-people li[data-alias]')).toHaveText(['Ivy · You']);
  // (Continue a puzzle comes first, once you have one.)
  await expect(lobby.locator('.pz-part h2')).toHaveText(['About how many pieces?', 'Choose a puzzle']);
  await expect(lobby.locator('.pz-grid')).toBeVisible();
  // No I'm ready on your own, and no Switch game: ‹ is the way back.
  await expect(lobby.locator('.tb-go [data-act="ready"]')).toHaveCount(0);
  await expect(lobby.locator('[data-act="change"]')).toHaveCount(0);
  await expect(lobby.locator('.tb-go [data-act="start"]')).toHaveText('Start puzzle');
  await pickPicture(page, 'dog');
  await lobby.locator('[data-count="20"]').click();
  // The strip names the puzzle you'd start (review 2026-12-15).
  await expect(lobby.locator('.tb-go .tb-status')).toHaveText(/^Penny Pickles · \d+\spieces$/); // (a no-break space keeps the count together)
  await lobby.locator('.pz-image[data-image="surprise"]').click();
  await expect(lobby.locator('.tb-go .tb-status')).toHaveText('Surprise me · about 20 pieces');
  await pickPicture(page, 'dog');
  await start(page, 'jigsaw');
  await expect(page.locator('#jigsaw-view .pz-status')).toContainText('Penny Pickles');
});

test('if Start can’t reach the table, the game’s page says why, to try again', async ({ page }) => {
  let visits = 0;
  await page.routeWebSocket(/\/ws/, (ws) =>
    ws.onMessage((m) => {
      if (JSON.parse(String(m)).t !== 'hello') return;
      visits++;
      // No answer (as if the internet went), then a full server.
      if (visits === 1) ws.close();
      else {
        ws.send(JSON.stringify({ t: 'error', code: 'capacity', message: 'Try again later.' }));
        ws.close({ code: 4003, reason: 'capacity' });
      }
    }),
  );
  await openPage(page, 'hearts');
  const startBtn = page.locator('.tb-go [data-act="start"]');
  const toasts = page.locator('#toasts');
  await startBtn.click();
  await expect(toasts).toContainText("Couldn't reach Games Drawer. Check your internet connection and try again.");
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await expect(startBtn).toBeEnabled();
  await startBtn.click();
  await expect(toasts).toContainText('Try again later.');
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await expect(startBtn).toBeEnabled();
  expect(visits).toBe(2);
});

test('the reading pages go back to the games with Games Drawer at the top, not See the games', async ({ page }) => {
  for (const path of ['/privacy', '/rules', '/faq']) {
    await page.goto(at(path));
    // (User, 2026-12-15: See the games went from the way-in pages.)
    await expect(page.locator('.entry-page:visible')).not.toContainText('See the games');
    await page.locator('#landing .pc-brand').click();
    await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  }
});

test('Join a friend from a table’s code: the table, with who’s there first', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Jesse', 'hearts');
  const friend = await newPlayer(browser, host);
  await friend.goto(at('/join'));
  await friend.locator('#code-input').fill(code.toLowerCase());
  await friend.locator('#code-form button').click();
  await expect(friend).toHaveURL(new RegExp(`/r/${code}$`));
  await expect(friend.locator('#join-title')).toHaveText('Join Jesse at the table');
  // No dice for a made-up name and no See the games (user, 2026-12-15): the name box and Join.
  await expect(friend.locator('#join-name')).toBeVisible();
  await expect(friend.locator('#page-join [aria-label="Pick a random name"], #page-join .entry-dice')).toHaveCount(0);
  // (Its See the games is only for a table you can't join: hidden here.)
  await expect(friend.locator('#page-join').getByText('See the games')).toBeHidden();
  await enterName(friend, 'join', 'Samantha');
  await friend.getByRole('button', { name: 'Join with mic off' }).click();
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'lobby');
  await notNow(host);
  // (On a phone, with the pencil and the mic mark beside it, the one-word name ends in "…" to keep
  // "· You" on its line: review 2026-12-15. A pattern sees "· You"'s no-break spaces as they are.)
  await expect(friend.locator('#lobby-view .lobby-people li[data-alias]')).toHaveText(['Jesse', /^Sam(antha|\S*…)\s·\sYou$/]);
  await friend.context().close();
});

test('Your name: the pencil on your own tag opens its sheet; Esc leaves it as it was, Enter saves', async ({ page }) => {
  const errors = watchErrors(page);
  await openPage(page, null);
  // Your tag on the landing says You (your name is made up) and has a pencil.
  const mine = page.locator('#lobby-view .lobby-people [data-act="rename"]');
  await expect(mine).toHaveText('You');
  await expect(mine.locator('.pc-edit')).toHaveCount(1);
  await mine.click();
  const sheet = page.locator('#name');
  await expect(sheet).toBeVisible();
  await expect(page.locator('#name-title')).toHaveText('Your name');
  await expect(page.locator('#name-about')).toHaveText('Everyone at the table sees it.');
  // (A made-up name isn't put in the box.)
  await expect(page.locator('#name-box')).toHaveValue('');
  await expect(page.locator('#name-box')).toBeFocused();
  await page.locator('#name-save').click();
  await expect(page.locator('#name-note')).toHaveText('Type your name first.');
  await page.locator('#name-box').fill('Penny');
  await expect(page.locator('#name-note')).toBeHidden();
  await page.locator('#name-box').press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page.locator('#lobby-view .lobby-people li[data-alias]')).toHaveText(['You']);

  await mine.click();
  await page.locator('#name-box').fill('Penny');
  await page.locator('#name-box').press('Enter');
  await expect(sheet).toBeHidden();
  await expect(page.locator('#lobby-view .lobby-people li[data-alias]')).toHaveText(['Penny · You']);
  expect(await page.evaluate(() => localStorage.getItem('tank.name'))).toBe('Penny');

  // On a game with seats, your own seat stands up with the pencil, and opens the same sheet.
  await page.locator('.lobby-games [data-game="hearts"]').click();
  const seat = page.locator('#lobby-view .tb-seat.is-mine');
  await expect(seat.locator('.pc-edit')).toHaveCount(1);
  await seat.click();
  await expect(sheet).toBeVisible();
  await expect(page.locator('#name-box')).toHaveValue('Penny');
  await page.locator('#name-cancel').click();
  await expect(sheet).toBeHidden();
  await expect(seat.locator('.pc-nm')).toHaveText('Penny');
  expect(errors).toEqual([]);
});

test('the Invite tab, a person with a plus: in a game only, not on the pages', async ({ page }) => {
  const errors = watchErrors(page);
  // The pages have their own big Invite a friend (user, 2026-12-15), so no tab there.
  await openPage(page, null);
  await expect(page.locator('#btn-join')).toBeVisible();
  const tab = page.locator('#btn-invite');
  await expect(tab).toBeHidden();
  await openPage(page, 'hearts');
  await expect(page.locator('#btn-back')).toBeVisible();
  await expect(tab).toBeHidden();

  // In a game (user, 2026-12-15), just left of the menu, the same size as its tab.
  await start(page, 'hearts');
  await expect(tab).toBeVisible();
  await expect(tab).toHaveAttribute('aria-label', 'Invite a friend');
  await expect(tab).toHaveAttribute('title', 'Invite a friend');
  const [i, m] = await Promise.all([tab.boundingBox(), page.locator('#btn-menu').boundingBox()]);
  expect(i!.x + i!.width).toBeLessThanOrEqual(m!.x);
  expect(Math.abs(i!.y - m!.y)).toBeLessThan(1);
  expect(Math.abs(i!.width - m!.width)).toBeLessThan(1);
  await tab.click();
  await expect(page.locator('#invite')).toBeVisible();
  await page.locator('#invite-close').click();
  await expect(page.locator('#invite')).toBeHidden();
  expect(errors).toEqual([]);
});
