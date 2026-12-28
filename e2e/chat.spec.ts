import { expect, test } from './fixtures';
import { createRoom, joinByInvite, newPlayer, notNow, openChat } from './helpers';

test.skip(({ isMobile }) => isMobile, 'one screen size is enough');

const rot13 = (s: string) => s.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97));

test('tables star out swearing by default, and anyone can switch the filter', async ({ page: host, browser }) => {
  const friend = await newPlayer(browser, host);
  const code = await createRoom(host, 'Holly');
  await joinByInvite(friend, code, 'Fern');
  await notNow(host);
  await expect(host.locator('#menu-filter [data-filter="hide"]')).toHaveAttribute('aria-checked', 'true');
  await openChat(host);

  const input = host.locator('#chat-input');
  const send = host.locator('#chat-send');
  await expect(send).toBeDisabled(); // nothing typed yet
  await input.fill('well shit');
  await expect(send).toBeEnabled();
  await send.click();
  await expect(friend.locator('#chat-log')).toContainText('well ****');

  // The friend switches to Block from Messages (its funnel); everyone sees the change.
  await openChat(friend);
  await friend.locator('#chat-filter-btn').click();
  await expect(friend.locator('#chat-filter-btn')).toHaveAttribute('aria-expanded', 'true');
  await friend.locator('#menu-filter [data-filter="block"]').click();
  await expect(friend.locator('#menu-filter [data-filter="block"]')).toHaveAttribute('aria-checked', 'true');
  await expect(host.locator('#chat-log')).toContainText('set the chat filter to Block');
  await expect(host.locator('#menu-filter [data-filter="block"]')).toHaveAttribute('aria-checked', 'true');

  // Now Send greys out for swearing, with a reminder, and comes back for clean messages.
  await input.fill('well shit');
  await expect(send).toBeDisabled();
  await expect(host.locator('#chat-hint')).toBeVisible();
  await expect(host.locator('#chat-hint')).toContainText('family friendly');
  await input.press('Enter');
  await input.fill('nice shot');
  await expect(send).toBeEnabled();
  await expect(host.locator('#chat-hint')).toBeHidden();
  // Messages come in the order they're sent: once the clean one is here, the other would be too,
  // starred out or not (2026-12-28: looked for at once, it couldn't have arrived yet).
  await input.press('Enter');
  await expect(friend.locator('#chat-log .msg-text', { hasText: 'nice shot' })).toHaveCount(1);
  await expect(friend.locator('#chat-log .msg-text', { hasText: /^well / })).toHaveText(['well ****']);

  // Slurs stay blocked even with the filter off.
  await friend.locator('#menu-filter [data-filter="none"]').click();
  await expect(host.locator('#chat-log')).toContainText('set the chat filter to None');
  await input.fill(`you ${rot13('avttre')}`);
  await expect(send).toBeDisabled();
  await input.fill('well shit');
  await expect(send).toBeEnabled();
});

test('links, email addresses and phone numbers never leave the browser, and the sender is told why', async ({ page: host, browser }) => {
  // Hold the filter back, as on a slow connection, so the first message is sent before it arrives.
  let release!: () => void;
  const held = new Promise<void>((ok) => (release = ok));
  await host.route(/chatCheck/, async (route) => {
    await held;
    await route.continue();
  });
  const sent: string[] = [];
  host.on('websocket', (ws) => ws.on('framesent', (f) => sent.push(String(f.payload))));
  const friend = await newPlayer(browser, host);
  const code = await createRoom(host, 'Holly');
  await joinByInvite(friend, code, 'Fern');
  await notNow(host);
  await openChat(host);

  const input = host.locator('#chat-input');
  const send = host.locator('#chat-send');
  const hint = host.locator('#chat-hint');
  await input.fill('call me 555-123-4567');
  await input.press('Enter'); // (waits for the filter)
  await host.waitForTimeout(500);
  release();
  await expect(hint).toHaveText('Phone numbers can’t be sent in chat.');
  await expect(send).toBeDisabled();
  await input.press('Enter');
  await input.fill('jo@example.com');
  await expect(hint).toHaveText('Email addresses can’t be sent in chat.');
  await input.fill('look at example.com');
  await expect(hint).toHaveText('Links can’t be sent in chat.');
  await expect(send).toBeDisabled();

  // Swearing on Block brings back the usual reminder; a clean message goes.
  await host.locator('#chat-filter-btn').click();
  await host.locator('#menu-filter [data-filter="block"]').click();
  await expect(host.locator('#chat-log')).toContainText('set the chat filter to Block');
  await input.fill('well shit');
  await expect(hint).toContainText('family friendly');
  await input.fill('see you at 7:30');
  await expect(send).toBeEnabled();
  await expect(hint).toBeHidden();
  await send.click();
  await expect(friend.locator('#chat-log')).toContainText('see you at 7:30');
  // The number and address as typed: a random seat or device id can hold "555" (as in party.test.ts).
  expect(sent.join('\n')).not.toMatch(/555-123|example/);
});
