import { PROTOCOL_VERSION } from '../packages/shared/src/protocol';
import { expect, test } from './fixtures';
import { E2E_ADMIN_PASSWORD } from './testPassword';
import { at, createRoom, enterName, joinByInvite, newPlayer, tapBar, watchErrors } from './helpers';

test('home: start a table or type a code; starting lists the games @smoke', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(at('/'));
  await expect(page).toHaveTitle('Games Drawer');
  await expect(page.locator('#page-home h1')).toHaveText('Play a game together.');
  await expect(page.locator('#code-input')).toBeVisible();

  // Start a table: just your name and the mic (the game is picked together at the table).
  await page.locator('#home-start').click();
  await expect(page).toHaveURL(/\/start$/);
  await expect(page.locator('#start-detail')).toContainText('to play games,');
  await expect(page.locator('#page-start .pc-choice')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start with mic on' })).toBeVisible();

  // No name yet: it asks for one, right there.
  await page.getByRole('button', { name: 'Start with mic off' }).click();
  await expect(page.locator('#landing-error')).toHaveText('Type your name first, so everyone knows who you are.');
  await expect(page.locator('#landing-error')).toBeInViewport();

  // Back, and the browser's back button returns to the start page.
  await page.locator('#page-start .entry-home').click();
  await expect(page.locator('#page-home')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#page-start')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a game’s own address starts a table with that game picked; unknown ones go home', async ({ page }) => {
  await page.goto(at('/tankyouforbeingafriend'));
  await expect(page).toHaveURL(/\/tanks(\?|$)/);
  await expect(page.locator('#start-detail')).toContainText('to play Tanks,');
  await page.goto(at('/dominoes'));
  await expect(page.locator('#start-detail')).toContainText('to play Dominoes,');
  await page.goto(at('/not-a-game'));
  await expect(page).toHaveURL(/\/(\?|$)/);
  await expect(page.locator('#page-home')).toBeVisible();
});

test('a code that’s too short, or a table that has closed, says so on screen', async ({ page }) => {
  // The server's answer for a dead code, played here: real wrong codes count against this
  // computer's limit on guesses, which would lock the other tests out of their tables.
  await page.route('**/api/table**', (route) => route.fulfill({ json: { ok: false, reason: 'closed' } }));
  await page.goto(at('/'));
  await page.locator('#code-input').fill('bcd');
  await page.locator('#code-form button').click();
  const error = page.locator('#landing-error');
  await expect(error).toHaveText('Table codes are 6 letters.');
  await expect(page.locator('#code-form + #landing-error')).toHaveCount(1);
  // Fixing the code clears it.
  await page.locator('#code-input').fill('bcdf');
  await expect(error).toBeHidden();

  await page.locator('#code-input').fill('bcdfgh');
  await page.locator('#code-form button').click();
  await expect(page).toHaveURL(/\/r\/BCDFGH/);
  await expect(page.locator('#join-title')).toHaveText('This table has closed');
  await expect(page.locator('#join-form')).toBeHidden();
  await expect(page.locator('#join-home')).toHaveText('Back to home');
  await expect(page.locator('#join-home')).toHaveClass(/pc-btn-main/);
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
  // Gus invited you and is there: one line says it all.
  await expect(page.locator('#join-title')).toHaveText('Join Gus for a puzzle');
  await expect(page.locator('#join-detail')).toBeHidden();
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
  await tapBar(host, '#btn-share');
  await expect(host.locator('#invite-code')).toHaveText(code);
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
  await tapBar(page, '#btn-share');
  await page.locator('#invite-send').click();
  await expect(page.locator('#invite')).toBeHidden();
  const shared = await page.evaluate(() => (navigator as Navigator & { __shared?: ShareData }).__shared!);
  expect(shared.url).toBeUndefined();
  expect(shared.text).toMatch(new RegExp(`^Come play a game with us! .*Tap the link to join: \\S+/r/${code}\\?i=[a-z2-9]{8}$`));
});

test('the bar: Help explains the game, Messages shows only while closed, and leaving goes home', async ({ page }) => {
  await createRoom(page, 'Fay', 'hearts');
  // The bar is the mic, Messages and the menu on every screen; Invite and Help are in the menu.
  await expect(page.locator('#btn-share')).toBeHidden();
  await page.locator('#btn-menu').click();
  await expect(page.locator('#btn-share')).toBeVisible();
  // Who's at the table, you included, as on Your table.
  await expect(page.locator('#menu-people li[data-alias]')).toHaveText(['Fay · You']);
  // Help: how to play the game on screen.
  await page.locator('#btn-help').click();
  await expect(page.locator('#menu')).toBeHidden();
  await expect(page.locator('#help-title')).toHaveText('How to play Hearts');
  await expect(page.locator('#help-body')).toContainText('pass 3 cards');
  await page.locator('#help-close').click();
  await expect(page.locator('#help')).toBeHidden();
  // Messages: the bar's button opens it and hides; the panel's Close brings the button back.
  const btn = page.locator('#btn-chat');
  if (!(await page.locator('#chat-input').isVisible())) await tapBar(page, '#btn-chat');
  await expect(page.locator('#chat-input')).toBeVisible();
  await expect(btn).toBeHidden();
  await page.locator('#chat-collapse').click();
  await expect(btn).toBeVisible();
  await tapBar(page, '#btn-menu');
  await page.locator('#menu-leave').click();
  await expect(page.locator('#page-home')).toBeVisible();
  await expect(page).toHaveURL(/\/(\?|$)/);
});

test('Back at a table asks first: staying keeps you there, Leave table goes home', async ({ page, browser }) => {
  // (User, 2026-12-07, from the Android test: a back swipe from a phone's edge, easy to make by
  // accident mid-drag, took you away from the table.) A friend who came by the link has no page of
  // ours to go back to, so Back would have left the site altogether.
  const code = await createRoom(page, 'Gus');
  const friend = await newPlayer(browser, page);
  const errors = watchErrors(friend);
  await joinByInvite(friend, code, 'Lou');
  const table = new RegExp(`/r/${code}$`);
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
  // Leave table: home, and the table knows you've gone.
  await friend.locator('#leave-go').click();
  await expect(friend.locator('#page-home')).toBeVisible();
  await expect(friend).toHaveURL(/\/(\?|$)/);
  await expect(page.locator('#menu-people li[data-alias]')).toHaveCount(1);
  expect(errors).toEqual([]);
  await friend.context().close();

  // Leaving through the menu doesn't ask (that tap meant it), and Back from home doesn't bring
  // back the table's address.
  await tapBar(page, '#btn-menu');
  await page.locator('#menu-leave').click();
  await expect(page.locator('#page-home')).toBeVisible();
  await expect(page.locator('#leave')).toBeHidden();
  await page.goBack();
  await expect(page).not.toHaveURL(table);
  await expect(page.locator('#game')).toBeHidden();
});

test('on an iPad, Back leaves the table without asking, for the page Safari slid in', async ({ page, browser }) => {
  // (User's iPad recording, 2026-12-08: Safari slides the last page in first, so asking made the
  // table jump back over it.) An iPad says it's a Mac with a touch screen.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15' });
    Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 });
  });
  const errors = watchErrors(page);
  // Home, then Start a table from there (one page, so Back stays in it).
  await page.goto(at('/'));
  await page.locator('#home-start').click();
  await enterName(page, 'start', 'Gus');
  await page.getByRole('button', { name: 'Start with mic off' }).click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
  await expect(page).toHaveURL(/\/r\/[A-Z]{6}$/);
  const code = new URL(page.url()).pathname.slice('/r/'.length);
  const friend = await newPlayer(browser, page);
  await joinByInvite(friend, code, 'Lou');
  await expect(page).toHaveURL(new RegExp(`/r/${code}$`));
  // Taps at the table add no steps: one Back is home.
  await page.locator('#game').click({ position: { x: 5, y: 200 } });
  await page.goBack();
  await expect(page.locator('#page-home')).toBeVisible();
  await expect(page.locator('#leave')).toBeHidden();
  await expect(page.locator('#game')).toBeHidden();
  await expect(page).toHaveURL(/\/(\?|$)/);
  await expect(friend.locator('#menu-people li[data-alias]')).toHaveCount(1);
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

/** A welcome as the server sends it, for tests that play the server. */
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
    members: [{ id: 'me', name: 'Ivy', color: 0, connected: true }],
    chat: chat.map((m) => ({ ...m, from: 'Gus', speaker: 'gus', color: 1, at: Date.now() })),
    chatFilter: 'hide',
    table: { pick: null, seats: [], ready: [], players: 4, mahjong: { points: false, full: false } },
  });

test('Back to home while joining cancels it, even if the answer comes later', async ({ page }) => {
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
  await page.locator('#join-home').click();
  await expect(page.locator('#page-home')).toBeVisible();
  await expect(page.locator('#landing-error')).toBeHidden();
  await expect(page.locator('#code-form button')).toBeEnabled();
  await expect.poll(() => cancelled).toBe(true);
  answer();
  await page.waitForTimeout(300);
  await expect(page.locator('#page-home')).toBeVisible();
  await expect(page.locator('#game')).toBeHidden();
});

test('a reconnect keeps Messages and adds what was missed, as unread; the next table starts read', async ({ page }) => {
  // Narrow enough that Messages starts closed.
  await page.setViewportSize({ width: Math.min(900, page.viewportSize()!.width), height: 700 });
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
  await page.goto(at('/start'));
  await enterName(page, 'start', 'Ivy');
  await page.getByRole('button', { name: 'Start with mic off' }).click();
  await expect(page.locator('#chat-log .msg-text')).toHaveText(['first', 'second', 'while you were away']);
  await expect(page.locator('#chat-unread')).toHaveJSProperty('hidden', false);

  await tapBar(page, '#btn-menu');
  await page.locator('#menu-leave').click();
  // (The name is known now: Start a table goes straight to the table.)
  await page.locator('#home-start').click();
  await expect(page.locator('#chat-log .msg-text')).toHaveCount(2);
  await expect(page.locator('#chat-unread')).toHaveJSProperty('hidden', true);
});

test('once this device knows your name, Start a table goes straight to Your table with the mic off', async ({ page }) => {
  const errors = watchErrors(page);
  // A first visit: the page, to type a name.
  await page.goto(at('/'));
  await page.locator('#home-start').click();
  await expect(page.locator('#page-start')).toBeVisible();
  await enterName(page, 'start', 'Ivy');
  await page.getByRole('button', { name: 'Start with mic off' }).click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
  await tapBar(page, '#btn-menu');
  await page.locator('#menu-leave').click();
  await expect(page.locator('#page-home')).toBeVisible();

  // Known now: no Start a table page, not even for a moment.
  await page.evaluate(() => {
    const start = document.getElementById('page-start')!;
    new MutationObserver(() => {
      if (!start.hidden) (window as unknown as { startShown: boolean }).startShown = true;
    }).observe(start, { attributes: true, attributeFilter: ['hidden'] });
  });
  await page.locator('#home-start').click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
  await expect(page).toHaveURL(/\/r\/[A-Z]{6}/);
  await expect(page.locator('#btn-mic')).toHaveText('Turn on mic');
  expect(await page.evaluate(() => (window as unknown as { startShown?: boolean }).startShown ?? false)).toBe(false);

  // Your name changes at the table instead: your own tag in the menu. The next table uses the new one.
  await tapBar(page, '#btn-menu');
  await expect(page.locator('#menu-people li[data-alias]')).toHaveText(['Ivy · You']);
  await page.locator('#menu-people [data-act="rename"]').click();
  await page.locator('#menu-name').fill('Ivy B');
  await page.locator('#menu-name-save').click();
  await expect(page.locator('#menu-people li[data-alias]')).toHaveText(['Ivy B · You']);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('tank.name'))).toBe('Ivy B');
  expect(errors).toEqual([]);
});

test('a game’s own address with a known name opens the table on that game’s Game Setup, mic off', async ({ page }) => {
  await page.goto(at('/'));
  await page.evaluate(() => localStorage.setItem('tank.name', 'Ivy'));
  await page.goto(at('/dominoes'));
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'setup');
  await expect(page.locator('.gs-title')).toHaveText('Dominoes');
  await expect(page.locator('#btn-mic')).toHaveText('Turn on mic');
  // A reload goes back to the same table, as from any table.
  const url = page.url();
  await page.reload();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
  expect(page.url()).toBe(url);
});

test('Jigsaw’s own address with a known name opens the table on its puzzle picker, its Game Setup', async ({ page }) => {
  await page.goto(at('/'));
  await page.evaluate(() => localStorage.setItem('tank.name', 'Ivy'));
  await page.goto(at('/jigsaw'));
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'jigsaw');
  const picker = page.locator('#jigsaw-view .pz-setup');
  await expect(picker).toBeVisible();
  await expect(picker.locator('.gs-title')).toHaveText('Jigsaw');
  await expect(picker.locator('.lobby-people li[data-alias]')).toHaveText(['Ivy · You']);
  // No I'm ready: Start puzzle in the strip, and Change game last on the page.
  await expect(picker.locator('.tb-go [data-act="ready"]')).toHaveCount(0);
  await expect(picker.locator('.tb-go .pz-start')).toHaveText('Start puzzle');
  await expect(picker.locator('.lobby-paper > :nth-last-child(2)')).toHaveAttribute('data-act', 'change');
});

test('if starting straight away fails, the Start a table page shows with the reason, to try again', async ({ page }) => {
  let visits = 0;
  await page.routeWebSocket(/\/ws/, (ws) =>
    ws.onMessage((m) => {
      if (JSON.parse(String(m)).t !== 'hello') return;
      visits++;
      // No answer (as if the internet went), then a full server, then in.
      if (visits === 1) ws.close();
      else if (visits === 2) {
        ws.send(JSON.stringify({ t: 'error', code: 'capacity', message: 'Try again later.' }));
        ws.close({ code: 4003, reason: 'capacity' });
      } else ws.send(fakeWelcome([]));
    }),
  );
  await page.goto(at('/'));
  await page.evaluate(() => localStorage.setItem('tank.name', 'Ivy'));
  const error = page.locator('#landing-error');
  await page.locator('#home-start').click();
  await expect(page.locator('#page-start')).toBeVisible();
  await expect(error).toHaveText("Couldn't reach Games Drawer. Check your internet connection and try again.");
  await expect(page.locator('#start-form + #landing-error')).toHaveCount(1);
  await expect(page.locator('#start-name-shown')).toHaveText('Ivy');

  await page.locator('#page-start .entry-home').click();
  await page.locator('#home-start').click();
  await expect(page.locator('#page-start')).toBeVisible();
  await expect(error).toHaveText('Try again later.');
  await expect(page.locator('#start-form + #landing-error')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Start with mic off' })).toBeEnabled();

  await page.getByRole('button', { name: 'Start with mic off' }).click();
  await expect(page.locator('#game')).toBeVisible();
  await expect(page).toHaveURL(/\/r\/BCDFGH/);
});
