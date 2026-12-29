import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
import { hashAdminPassword } from './packages/server/src/adminAuth';
import { E2E_ADMIN_PASSWORD } from './e2e/testPassword';

/**
 * Browser tests that play the site like people do, on a desktop and a phone-sized screen.
 *
 *   npm run e2e                                    build a release and test it locally
 *   E2E_BASE_URL=https://staging.example.com npx playwright test --grep @smoke
 *                                                  quick checks against a deployed copy
 *   E2E_PORT=8791 npm run e2e                      on another port (8790 by default), so a run
 *                                                  never reuses a server another checkout started
 *
 * Locally they use the Chrome already installed; CI, and a Mac without Chrome, use Playwright's own
 * Chromium (`npx playwright install chromium`).
 */
const external = process.env.E2E_BASE_URL;
const port = Number(process.env.E2E_PORT ?? 8790);
const ci = !!process.env.CI;
const noChrome = process.platform === 'darwin' && !existsSync('/Applications/Google Chrome.app');

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: ci ? 2 : 3,
  retries: ci ? 1 : 0,
  // (On GitHub, a test that needed its second try is named on the run's own page, not only in its log.)
  reporter: ci ? [['list'], ['html', { open: 'never' }], ...(process.env.GITHUB_ACTIONS ? [['github'] as const] : [])] : 'list',
  use: {
    baseURL: external ?? `http://127.0.0.1:${port}`,
    channel: ci || noChrome ? undefined : 'chrome',
    trace: 'retain-on-failure',
    // A tap on something that's gone fails by itself, naming it (2026-12-28: it used to wait out the
    // test's whole 90 seconds and say only that the test ran out of time). Not sooner: on a machine
    // with too much to do, a good tap was seen to take 15.
    actionTimeout: 30_000,
    launchOptions: {
      args: [
        // Voice tests: a fake microphone, no permission prompt, real local addresses.
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--disable-features=WebRtcHideLocalIpsWithMdns',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { viewport: { width: 393, height: 711 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
  ],
  webServer: external
    ? undefined
    : {
        command: 'node release/server.mjs',
        url: `http://127.0.0.1:${port}/healthz`,
        reuseExistingServer: !ci,
        stdout: 'ignore',
        env: {
          GAME_PORT: String(port),
          HOST: '127.0.0.1',
          NODE_ENV: 'production',
          RELEASE: 'e2e',
          LOG_DIR: 'test-results/server-logs',
          PUZZLE_DIR: 'test-results/puzzles',
          // Photo uploads with the pretend check (no AWS here): it refuses a photo 404 px wide.
          PHOTO_CHECK: 'pretend',
          ADMIN_PASSWORD_HASH: hashAdminPassword(E2E_ADMIN_PASSWORD),
          // Many tests open tables at once; production keeps its 50-table cap.
          MAX_PRIVATE_ROOMS: '200',
          // Long enough that a test can close its only page and be back in another before the table
          // goes, on a machine as slow as AWS's too (2026-12-28: 5 seconds wasn't, with pages 4 times
          // slower). Only rejoin.spec.ts waits for one to close.
          EMPTY_ROOM_MS: '20000',
          // Longer than the real 15 seconds: whatever a test checks between Play and the game
          // starting has to fit in it, on two or more pages at once (2026-12-28: at 8 seconds games
          // started under tests on a slow machine). A test with more to do than that says it isn't
          // ready (helpers.ts notReady), and only two in party.spec.ts wait for it to run out.
          READY_COUNTDOWN_MS: '20000',
          // Every test comes from this one machine. (Wrong codes too: the tests that play the
          // server load a made-up table's page, /r/BCDFGH, from this one, and each counts as a
          // wrong try; past 10 in 5 minutes, real joins said "Too many tries". And looks at saved puzzles:
          // past 20 in a minute, Jigsaw's page has no Continue list.)
          LIMITS: JSON.stringify({ privateRoomsPer10Min: 1000, maxConnectionsPerIp: 500, connectsPerMinute: 5000, failedJoinsPer5Min: 1000, savesAsksPerMinute: 1000 }),
        },
      },
});
