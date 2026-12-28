import { test as base, expect, type Browser, type Page } from '@playwright/test';

/**
 * E2E_SLOW=4: every page runs as if on a machine 4 times slower. AWS tests each push on a small one,
 * where a test that only works when things are quick fails; this finds those before a push does
 * (`npm run e2e:stress`, e2e/README.md).
 */
const SLOW = Number(process.env.E2E_SLOW ?? 1);

/** Every test starts in a fresh browser session (no remembered name). */
export const test = base.extend<{ friendsGo: void }, { slow: void }>({
  // Friends' pages (newPlayer) close with the test, passed or failed. Playwright only closes the
  // test's own page: a friend left open went on playing in the next tests' browser, slowing them
  // (2026-12-28). It's set up before that page, so it's the last to go, and finds only what's left.
  friendsGo: [
    async ({ browser }, use) => {
      await use();
      await Promise.all(browser.contexts().map((c) => c.close()));
    },
    { auto: true },
  ],
  slow: [
    async ({ browser }, use) => {
      if (SLOW > 1) {
        const open = browser.newContext.bind(browser);
        browser.newContext = async (options) => {
          const context = await open(options);
          context.on('page', (page) => {
            // (A page that's closed already has nothing to slow down.)
            void context
              .newCDPSession(page)
              .then((cdp) => cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW }))
              .catch(() => {});
          });
          return context;
        };
      }
      await use();
    },
    { scope: 'worker', auto: true },
  ],
});

/** A second player in their own browser session, with the same screen as the test's. It closes with the test (friendsGo). */
export async function newPlayer(browser: Browser, like: Page) {
  const viewport = like.viewportSize()!;
  const touch = await like.evaluate(() => navigator.maxTouchPoints > 0);
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 3 : 1 });
  return context.newPage();
}

export { expect };
