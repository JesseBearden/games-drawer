# Browser tests

They play the site like people do, at a computer's and a phone's size (`playwright.config.ts`).

```bash
npm run e2e                                  # build a release and play it all
npm run e2e:stress -- e2e/party.spec.ts      # a file over and over, slowly: before you push it
```

Every push to `main` runs all of them on AWS before it goes to staging, on a machine with four slow
cores, a test on each. A test that needs things to be quick passes on yours and stops the push there. So **run
`e2e:stress` on a browser test you add or change**.

## What has gone wrong before

Every one of these stopped a push, or would have, with the site working (looked into 2026-12-28).

- **Luck.** Dealing until the right hand turns up, or a piece landing beside the one it fits. Give the
  test its deal (`solGames.ts`, `dominoGames.ts`, a fixed seed), or choose a piece with room around
  where it will land (`landsClear` in `jigsaw.spec.ts`).
- **Looking once.** `count()`, `isVisible()`, `boundingBox()` and `textContent()` look now, and the page
  may be a frame behind. Use `await expect(locator)…`, `expect.poll` or `toPass`, which look again.
- **Looking changes it.** A check that's repeated mustn't empty the list it reads.
- **Waiting a fixed time.** Too short on a slow machine, or so long that the moment has passed. Wait for
  what you're waiting for. `networkidle` doesn't mean the page you just opened has finished.
- **Racing the game.** The countdown, a computer's turn, a note that goes away, a table closing. Say
  you're not ready (`notReady`), or check what stays.
- **Measuring something moving.** Wait for its animations, and for the fonts, or measure it all in one
  `evaluate`.
- **The same words in many tests.** Wording changes often here. Check it in one place; elsewhere find
  things by role, id or `data-` attribute.
- **The site's own limits.** Every test comes from one address, and may start 60 puzzles an hour (a whole
  run starts about 30) and look up saved ones 20 times a minute. `e2e:stress` has a new server each
  time through, so repeating is fine there.
- **Checks that can't fail.** A loop over nothing, `toHaveCount(0)` of something renamed, a "not there"
  before it could have come. Break the feature once and see the test fail.

Unit tests are quicker and steadier: keep the browser for what needs one.
