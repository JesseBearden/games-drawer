import { expect, test } from './fixtures';
import type { Browser, Page } from '@playwright/test';
import { createRoom, createTable, joinByInvite, newPlayer, sendChat, tapBar } from './helpers';

// Browsers with fake microphones on this machine; deployed copies are tested by hand.
test.skip(({ isMobile }) => isMobile, 'one screen size is enough');
test.skip(() => !!process.env.E2E_BASE_URL, 'local only');

/**
 * A friend joining Penny's table with their mic on or off (the mic is chosen on the join page;
 * whoever opened the table is asked when the first friend arrives). `before` runs in the friend's
 * browser first. Returns the friend's page.
 */
async function friendJoins(browser: Browser, host: Page, mic: 'on' | 'off', before?: () => void) {
  const code = await createTable(host, 'Penny');
  const friend = await newPlayer(browser, host);
  if (before) await friend.addInitScript(before);
  await joinByInvite(friend, code, 'Judy', mic);
  return friend;
}

test('a friend joins with their mic on, you turn yours on when they arrive, and you can hear each other', async ({ page: host, browser }) => {
  const friend = await newPlayer(browser, host);
  const code = await createRoom(host, 'Vera', 'jigsaw');
  await joinByInvite(friend, code, 'Vic', 'on');
  // "Vic is here.": Turn on mic.
  await expect(host.locator('#arrive-title')).toHaveText('Vic is here.');
  await host.locator('#arrive-mic').click();
  await expect(host.locator('#arrive')).toBeHidden();
  for (const p of [host, friend]) await expect(p.locator('#btn-mic')).toHaveText('Mute mic');

  await tapBar(host, '#btn-menu');
  // Their name tag in the menu has a mic mark (on), and yours does too.
  const peer = host.locator('#menu-people li[data-alias]', { hasText: 'Vic' });
  await expect(peer.locator('.pc-mic.is-on')).toBeVisible({ timeout: 20_000 });
  await expect(host.locator('#menu-people li', { hasText: 'Vera' }).locator('.pc-mic.is-on')).toBeVisible();
  // Connected: no "Connecting…" or "Couldn't connect" under their name.
  await expect(peer).not.toContainText('onnect', { timeout: 20_000 });
  // When they mute, their tag shows it here too (user, 2026-12-13), and unmuting puts it back.
  await tapBar(friend, '#btn-mic');
  await expect(friend.locator('#btn-mic')).toHaveText('Unmute mic');
  await expect(peer.locator('.pc-mic.is-muted')).toBeVisible();
  await expect(peer.locator('.pc-mic')).toHaveAttribute('aria-label', 'Mic muted');
  await tapBar(friend, '#btn-mic');
  await expect(peer.locator('.pc-mic.is-on')).toBeVisible();
  await friend.context().close();
});

test('the menu has a slider for each person you can hear, under Game sounds: all the way left is off', async ({ page: host, browser }) => {
  // Every voice's audio element, to see what a slider does to it.
  await host.addInitScript(() => {
    const kept: HTMLAudioElement[] = [];
    Object.assign(window, { __audios: kept });
    window.Audio = class extends window.Audio {
      constructor(src?: string) {
        super(src);
        kept.push(this);
      }
    };
  });
  const played = () => host.evaluate(() => (window as unknown as { __audios: HTMLAudioElement[] }).__audios.map((a) => ({ muted: a.muted, volume: Math.round(a.volume * 100) / 100 })));
  const code = await createTable(host, 'Vera');
  // Wes joins with his mic off; Vera turns hers on as he arrives.
  const wes = await newPlayer(browser, host);
  await joinByInvite(wes, code, 'Wes', 'off');
  await host.locator('#arrive-mic').click();
  await expect(host.locator('#btn-mic')).toHaveText('Mute mic');
  await tapBar(host, '#btn-menu');
  // Game sounds is always there (no separate off button: the slider is the switch). Nobody else
  // is on the mic, so there's no one to hear.
  const gameSounds = host.getByRole('slider', { name: 'Game sounds' });
  await expect(gameSounds).toHaveValue('80');
  await expect(host.getByRole('button', { name: /sound/i })).toHaveCount(0);
  const voices = host.locator('#menu-voices .sound-row');
  await expect(voices).toHaveCount(0);
  // M turns game sounds off (all the way left) and back on where they were.
  await host.keyboard.press('m');
  await expect(gameSounds).toHaveValue('0');
  await host.keyboard.press('m');
  await expect(gameSounds).toHaveValue('80');
  // A slider moved with the mouse keeps focus, and the keys still work: M, then Escape closes the menu.
  await gameSounds.click();
  await expect(gameSounds).toBeFocused();
  const moved = await gameSounds.inputValue();
  await host.keyboard.press('m');
  await expect(gameSounds).toHaveValue('0');
  await host.keyboard.press('m');
  await expect(gameSounds).toHaveValue(moved);
  await host.keyboard.press('Escape');
  await expect(host.locator('#menu')).toBeHidden();
  await expect(host.locator('#menu-volume')).not.toBeFocused();

  // Vic joins on the mic: only Vic can be heard.
  const vic = await newPlayer(browser, host);
  await joinByInvite(vic, code, 'Vic', 'on');
  await tapBar(host, '#btn-menu');
  await expect(voices).toHaveText(['Vic']);
  const vicLevel = host.getByRole('slider', { name: 'Vic' });
  await expect(vicLevel).toHaveValue('100');
  await expect.poll(played).toEqual([{ muted: false, volume: 1 }]);
  // Part way down: quieter. All the way left: off.
  await vicLevel.fill('40');
  await expect.poll(played).toEqual([{ muted: false, volume: 0.4 }]);
  await vicLevel.fill('0');
  await expect.poll(played).toEqual([{ muted: true, volume: 0.4 }]);
  // Wes turns his mic on: a slider for him too, at normal (in the order they came to the table).
  await wes.locator('#btn-mic').click();
  await expect(voices).toHaveText(['Wes', 'Vic']);
  await expect(host.getByRole('slider', { name: 'Wes' })).toHaveValue('100');
  await host.locator('#menu-close').click();

  // Muting Vic from a message takes his slider away (he's under People you muted); Unmute brings
  // it back where it was.
  await sendChat(vic, 'can you hear me');
  if (!(await host.locator('#chat-input').isVisible())) await tapBar(host, '#btn-chat');
  await host.locator('#chat-log li.reportable', { hasText: 'can you hear me' }).click();
  await host.getByRole('button', { name: 'Mute Vic' }).click();
  await tapBar(host, '#btn-menu');
  await expect(voices).toHaveText(['Wes']);
  await host.getByRole('button', { name: 'Unmute Vic' }).click();
  await expect(voices).toHaveText(['Wes', 'Vic']);
  await expect(vicLevel).toHaveValue('0');

  // Kept on this device: after a reload Vic is still off, and Wes still normal. (And the reload
  // doesn't bring "Wes is here." back: what was said before it is already read.)
  await host.reload();
  await expect(host.locator('#lobby-view .lobby-people li[data-alias]')).toHaveCount(3);
  await expect(host.locator('#arrive')).toBeHidden();
  await expect(host.locator('#btn-mic')).toHaveText('Mute mic');
  await tapBar(host, '#btn-menu');
  await expect(voices).toHaveText(['Wes', 'Vic'], { timeout: 20_000 });
  await expect(vicLevel).toHaveValue('0');
  await expect(host.getByRole('slider', { name: 'Wes' })).toHaveValue('100');
  await expect.poll(played).toContainEqual({ muted: true, volume: 1 });
  expect(await host.evaluate(() => localStorage.getItem('tank.voiceLevels'))).toBe('{"vic":0}');

  // With your own mic off you hear nobody: no sliders but Game sounds.
  await host.locator('#menu-mic [data-v="leave"]').click();
  await expect(voices).toHaveCount(0);
  await expect(gameSounds).toBeVisible();
  for (const p of [vic, wes]) await p.context().close();
});

test('"with mic on" turns the mic on, and the bar mutes and unmutes it', async ({ page: host, browser }) => {
  const page = await friendJoins(browser, host, 'on');
  const btn = page.locator('#btn-mic');
  await expect(btn).toHaveText('Mute mic');
  // Cobalt, with the plain mic, only while the table can hear you (user, 2026-12-15).
  await expect(btn).toHaveClass(/pc-btn-main/);
  await expect(btn).not.toHaveClass(/pc-btn-alert|is-struck/);
  await btn.click();
  // Muted is tomato, struck through, so it's hard to miss.
  await expect(btn).toHaveText('Unmute mic');
  await expect(btn).toHaveClass(/pc-btn-alert/);
  await expect(btn).toHaveClass(/is-struck/);
  await expect(btn).not.toHaveClass(/pc-btn-main/);
  await btn.click();
  await expect(btn).toHaveText('Mute mic');
  await expect(btn).toHaveClass(/pc-btn-main/);

  // Turning it off completely is in the menu: tomato and struck through too.
  await tapBar(page, '#btn-menu');
  await page.locator('#menu-mic [data-v="leave"]').click();
  await expect(btn).toHaveText('Turn on mic');
  await expect(btn).toHaveClass(/pc-btn-alert/);
  await expect(btn).toHaveClass(/is-struck/);
  await page.context().close();
});

test('on your own, turning your mic on brings its tab, and it stays when you turn the mic off', async ({ page }) => {
  // (User, 2026-12-28. Until then the tab came only with a friend, so a mic you'd turned on had
  // nothing in the bar to say so, or to mute it.)
  await createRoom(page, 'Olive', 'hearts');
  const btn = page.locator('#btn-mic');
  await expect(btn).toBeHidden();
  await page.locator('#btn-menu').click();
  // Opening the menu isn't turning it on.
  await expect(btn).toBeHidden();
  await page.locator('#menu-mic [data-v="join"]').click();
  await expect(btn).toHaveText('Mute mic');
  await expect(btn).toBeVisible();
  // Messages still waits for somebody to send one to.
  await expect(page.locator('#btn-chat')).toBeHidden();
  await page.locator('#menu-mic [data-v="leave"]').click();
  await page.locator('#menu-close').click();
  await expect(btn).toBeVisible();
  await expect(btn).toHaveText('Turn on mic');
  await btn.click();
  await expect(btn).toHaveText('Mute mic');
  await btn.click();
  await expect(btn).toHaveText('Unmute mic');

  // Between games it's still there: over ‹ and the name on the game's page, and beside Join a
  // friend, over Games Drawer, on the landing. Nothing sits on anything else, wide or narrow.
  await page.goBack();
  await page.locator('#leave-go').click();
  const clear = async (ids: string[]) => {
    for (const id of ids) await expect(page.locator(id)).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate((all) => {
          const boxes = all.map((id) => ({ id, r: document.querySelector(id)!.getBoundingClientRect() }));
          const bad = boxes.filter(({ r }) => r.left < 0 || r.right > innerWidth).map(({ id }) => `${id} off the side`);
          boxes.forEach((a, i) =>
            boxes.slice(i + 1).forEach((b) => {
              if (a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom) bad.push(`${a.id} on ${b.id}`);
            }),
          );
          return bad;
        }, ids),
      )
      .toEqual([]);
  };
  const widths = [1280, 360];
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  await expect(btn).toHaveText('Unmute mic');
  for (const width of widths) {
    await page.setViewportSize({ width, height: 740 });
    await clear(['#btn-back', '#btn-mic', '.lobby-paper > .gs-title > span']);
  }
  await page.locator('#btn-back').click();
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  for (const width of widths) {
    await page.setViewportSize({ width, height: 740 });
    await clear(['#btn-mic', '#btn-join', '.lobby-brand']);
  }
});

test('"with mic off" leaves it off, with an easy way to turn it on', async ({ page: host, browser }) => {
  const page = await friendJoins(browser, host, 'off');
  const btn = page.locator('#btn-mic');
  await expect(btn).toHaveText('Turn on mic');
  // Not on yet is tomato, struck through: nobody can hear you (user, 2026-12-15; it was white
  // felt from 2026-12-14).
  await expect(btn).toHaveClass(/pc-btn-alert/);
  await expect(btn).toHaveClass(/is-struck/);
  await expect(btn).not.toHaveClass(/pc-btn-plain|pc-btn-main/);
  // Between games it's the bar's button that says so (the pages have no mic strip of their own).
  await expect(page.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await expect(page.locator('.lobby-view .pc-alert')).toHaveCount(0);
  await btn.click();
  await expect(btn).toHaveText('Mute mic');
  await page.context().close();
});

test('a reload comes back muted if you were muted, and off if you turned the mic off', async ({ page: host, browser }) => {
  const page = await friendJoins(browser, host, 'on');
  const btn = page.locator('#btn-mic');
  await expect(btn).toHaveText('Mute mic');
  await btn.click();
  await expect(btn).toHaveText('Unmute mic');
  await page.reload();
  await expect(page.locator('#game')).toBeVisible();
  await expect(page.locator('.toasts')).toContainText('muted');
  await expect(btn).toHaveText('Unmute mic');
  await tapBar(page, '#btn-menu');
  await page.locator('#menu-mic [data-v="leave"]').click();
  await expect(btn).toHaveText('Turn on mic');
  await page.reload();
  await expect(page.locator('#game')).toBeVisible();
  await expect(btn).toHaveText('Turn on mic');
  await page.context().close();
});

test('a microphone the browser blocks explains how to allow it', async ({ page: host, browser }) => {
  // The browser says no to the mic (as if you'd tapped Don't Allow).
  const page = await friendJoins(browser, host, 'on', () => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  const btn = page.locator('#btn-mic');
  await expect(btn).toHaveText('Turn on mic');
  // Not working: tomato, struck through, as every way the table can't hear you.
  await expect(btn).toHaveClass(/pc-btn-alert/);
  await expect(btn).toHaveClass(/is-struck/);
  await btn.click();
  const help = page.locator('#mic-help');
  await expect(help).toBeVisible();
  await expect(help).toContainText('Your mic is blocked');
  await page.locator('#mic-help-close').click();
  // It says the same however often it's tapped.
  for (let i = 0; i < 2; i++) {
    await btn.click();
    await expect(help).toBeVisible();
    if (i === 0) await page.locator('#mic-help-close').click();
  }
  // Allowed now: Try again turns it on.
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = (c) => MediaDevices.prototype.getUserMedia.call(navigator.mediaDevices, c);
  });
  await page.locator('#mic-help-retry').click();
  await expect(help).toBeHidden();
  await expect(btn).toHaveText('Mute mic');
  await page.context().close();
});

test('the first no to Turn on mic says the mic is blocked at once, with Show me how', async ({ page: host, browser }) => {
  // (Review 2026-12-15: it was a note saying to tap again. PRODUCT.md: "Your mic is blocked." with "Show me how".)
  const page = await friendJoins(browser, host, 'off', () => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  await page.locator('#btn-mic').click();
  const help = page.locator('#mic-help');
  await expect(help).toBeVisible();
  await expect(page.locator('#mic-help-title')).toHaveText('Your mic is blocked');
  await expect(page.locator('#mic-help-retry')).toBeVisible();
  // The steps wait behind Show me how (the no may have been a slip: Try again asks again).
  await expect(help.locator('.help-steps')).toBeHidden();
  await expect(page.locator('#mic-help-reload')).toBeHidden();
  await page.locator('#mic-help-how').click();
  await expect(help.locator('[data-for="computer"]')).toBeVisible();
  await expect(page.locator('#mic-help-reload')).toBeVisible();
  await expect(page.locator('#mic-help-how')).toBeHidden();
  await page.context().close();
});

test('a mic question closed without an answer: the mic button asks again', async ({ page: host, browser }) => {
  // No the first time (the question closed by mistake), yes after that.
  const page = await friendJoins(browser, host, 'on', () => {
    let asked = 0;
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => (asked++ === 0 ? Promise.reject(new DOMException('Permission dismissed', 'NotAllowedError')) : real(c));
  });
  const btn = page.locator('#btn-mic');
  await expect(btn).toHaveText('Turn on mic');
  await btn.click();
  await expect(btn).toHaveText('Mute mic');
  await expect(page.locator('#mic-help')).toBeHidden();
  await page.context().close();
});

test('the mic help shows this browser’s steps, and Reload the page comes back asking, with the mic on', async ({ page: host, browser }) => {
  // No on this page; yes on a fresh one (as on an iPhone, in Chrome).
  const page = await friendJoins(browser, host, 'on', () => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type !== 'reload') navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  const btn = page.locator('#btn-mic');
  await expect(btn).toHaveText('Turn on mic');
  await btn.click();
  const help = page.locator('#mic-help');
  await expect(help).toBeVisible();
  await expect(help.locator('[data-for]:visible')).toHaveCount(1);
  await expect(help.locator('[data-for="computer"]')).toBeVisible();
  await page.locator('#mic-help-reload').click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'lobby');
  await expect(btn).toHaveText('Mute mic');
  await page.context().close();
});
