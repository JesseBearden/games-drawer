import { expect, test } from './fixtures';
import { createRoom, createTable, joinByInvite, newPlayer, sendChat, toLobby, tapBar } from './helpers';

// Browsers with fake microphones on this machine; deployed copies are tested by hand.
test.skip(({ isMobile }) => isMobile, 'one screen size is enough');
test.skip(() => !!process.env.E2E_BASE_URL, 'local only');

test('two people who join with their mics on can hear each other', async ({ page: host, browser }) => {
  const friend = await newPlayer(browser, host);
  const code = await createRoom(host, 'Vera', 'jigsaw', 'on');
  await joinByInvite(friend, code, 'Vic', 'on');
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
  const code = await createTable(host, 'Vera', null, 'on');
  await tapBar(host, '#btn-menu');
  // Game sounds is always there (no separate off button: the slider is the switch). Nobody else
  // is on the mic yet, so there's no one to hear.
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

  // Vic joins on the mic, Wes with his mic off: only Vic can be heard.
  const vic = await newPlayer(browser, host);
  await joinByInvite(vic, code, 'Vic', 'on');
  const wes = await newPlayer(browser, host);
  await joinByInvite(wes, code, 'Wes', 'off');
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
  // Wes turns his mic on: a slider for him too, at normal.
  await wes.locator('#btn-mic').click();
  await expect(voices).toHaveText(['Vic', 'Wes']);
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
  await expect(voices).toHaveText(['Vic', 'Wes']);
  await expect(vicLevel).toHaveValue('0');

  // Kept on this device: after a reload Vic is still off, and Wes still normal.
  await host.reload();
  await expect(host.locator('#btn-mic')).toHaveText('Mute mic');
  await tapBar(host, '#btn-menu');
  await expect(voices).toHaveText(['Vic', 'Wes'], { timeout: 20_000 });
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

test('"with mic on" turns the mic on, and the bar mutes and unmutes it', async ({ page }) => {
  await createRoom(page, 'Nova', 'jigsaw', 'on');
  const btn = page.locator('#btn-mic');
  await expect(btn).toHaveText('Mute mic');
  await expect(btn).toHaveClass(/pc-btn-main/);
  await btn.click();
  // Muted is tomato, so it's hard to miss.
  await expect(btn).toHaveText('Unmute mic');
  await expect(btn).toHaveClass(/pc-btn-alert/);
  await btn.click();
  await expect(btn).toHaveText('Mute mic');

  // Turning it off completely is in the menu.
  await tapBar(page, '#btn-menu');
  await page.locator('#menu-mic [data-v="leave"]').click();
  await expect(btn).toHaveText('Turn on mic');
});

test('"with mic off" leaves it off, with an easy way to turn it on', async ({ page }) => {
  await createRoom(page, 'Nash', 'jigsaw', 'off');
  const btn = page.locator('#btn-mic');
  await expect(btn).toHaveText('Turn on mic');
  await expect(btn).toHaveClass(/pc-btn-alert/);
  // Between games it's the bar's button that says so (Game Choice has no mic strip of its own).
  await toLobby(page);
  await expect(page.locator('.lobby-view .pc-alert')).toHaveCount(0);
  await expect(btn).toHaveText('Turn on mic');
  await btn.click();
  await expect(btn).toHaveText('Mute mic');
});

test('a reload comes back muted if you were muted, and off if you turned the mic off', async ({ page }) => {
  await createRoom(page, 'Remy', 'jigsaw', 'on');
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
});

test('a microphone the browser blocks explains how to allow it', async ({ page }) => {
  // The browser says no to the mic (as if you'd tapped Don't Allow).
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  await createRoom(page, 'Bea', 'jigsaw', 'on');
  const btn = page.locator('#btn-mic');
  await expect(btn).toHaveText('Turn on mic');
  await btn.click();
  const help = page.locator('#mic-help');
  await expect(help).toBeVisible();
  await expect(help).toContainText('Your mic is blocked');
  await page.locator('#mic-help-close').click();
  // It says the same between games, however often it's tapped.
  await toLobby(page);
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
});

test('a mic question closed without an answer: the mic button asks again', async ({ page }) => {
  // No the first time (the question closed by mistake), yes after that.
  await page.addInitScript(() => {
    let asked = 0;
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => (asked++ === 0 ? Promise.reject(new DOMException('Permission dismissed', 'NotAllowedError')) : real(c));
  });
  await createRoom(page, 'Bea', 'jigsaw', 'on');
  const btn = page.locator('#btn-mic');
  await expect(btn).toHaveText('Turn on mic');
  await btn.click();
  await expect(btn).toHaveText('Mute mic');
  await expect(page.locator('#mic-help')).toBeHidden();
});

test('the mic help shows this browser’s steps, and Reload the page comes back asking, with the mic on', async ({ page }) => {
  // No on this page; yes on a fresh one (as on an iPhone, in Chrome).
  await page.addInitScript(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type !== 'reload') navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  await createRoom(page, 'Bea', 'jigsaw', 'on');
  const btn = page.locator('#btn-mic');
  await expect(btn).toHaveText('Turn on mic');
  await btn.click();
  const help = page.locator('#mic-help');
  await expect(help).toBeVisible();
  await expect(help.locator('[data-for]:visible')).toHaveCount(1);
  await expect(help.locator('[data-for="computer"]')).toBeVisible();
  await page.locator('#mic-help-reload').click();
  await expect(page.locator('#game')).toHaveAttribute('data-view', 'jigsaw');
  await expect(btn).toHaveText('Mute mic');
});
