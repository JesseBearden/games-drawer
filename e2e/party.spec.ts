import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { at, createRoom, createTable, expectPlaying, joinByInvite, newPlayer, notNow, notReady, passThree, pickGame, playIfMyTurn, ready, sendChat, toLobby, watchErrors, tapBar, pickPicture } from './helpers';

test('past four at a table only Jigsaw can be picked; a four-person pick is let go', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Hana', 'mahjong');
  const others: Page[] = [];
  const join = async (name: string) => {
    const p = await newPlayer(browser, host);
    await joinByInvite(p, code, name);
    others.push(p);
  };
  await join('Bo');
  await notNow(host);
  await pickGame(host, 'mahjong');
  // (Not ready, or the countdown runs out while the others are still arriving, and Mahjong starts:
  // it did on a slow machine, 2026-12-28. Someone arriving doesn't start the countdown again.)
  await notReady(host);
  for (const name of ['Cy', 'Di', 'Ed']) await join(name);
  // Five here: Mahjong is let go, and it and the other four-person games are locked. Bo, on
  // Mahjong's page, stays there (only ‹ takes you back), and its strip says why there's no button.
  const bo = others[0];
  await expect(host.locator('#chat-log')).toContainText('Mahjong is for up to 4: pick a game for 5.');
  await expect(bo.locator('#lobby-view')).not.toHaveAttribute('data-picked', '');
  await expect(bo.locator('.tb-go .tb-status')).toHaveText('For up to 4, and 5 are here');
  await expect(bo.locator('.tb-go button')).toHaveCount(0);
  await bo.locator('#btn-back').click();
  await expect(bo.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  const mahjong = bo.locator('.lobby-games [data-game="mahjong"]');
  await expect(mahjong).toHaveAttribute('aria-disabled', 'true');
  await expect(mahjong).toContainText('Up to 4');
  // Tapping a locked one does nothing; Jigsaw, the game that fits, opens its page.
  await mahjong.click({ force: true }); // (it's marked unavailable)
  await expect(bo.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  const jigsaw = bo.locator('.lobby-games [data-game="jigsaw"]');
  await expect(jigsaw).not.toHaveAttribute('aria-disabled', 'true');
  await jigsaw.click();
  await expect(bo.locator('.tb-go [data-act="play"]')).toHaveText('Play Jigsaw with everyone');
  // It takes all five to Jigsaw's page, picked for everyone, its puzzle marked.
  await bo.locator('.tb-go [data-act="play"]').click();
  await notReady(bo); // (so it doesn't start while all five are looked at)
  for (const p of [host, ...others]) await expect(p.locator('#lobby-view')).toHaveAttribute('data-picked', '');
  await expect(others[3].locator('#lobby-view .gs-title')).toHaveText('Jigsaw');
  await expect(others[3].locator('#lobby-view .pz-image.picked')).toHaveCount(1);
});

test('friends meet at a table, chat, play Hearts and switch games @smoke', async ({ page: host, browser }) => {
  const errors = watchErrors(host);
  const friend = await newPlayer(browser, host);
  const friendErrors = watchErrors(friend);

  // Hana invites Finn from Hearts' page; he lands on the landing, at her table.
  const code = await createTable(host, 'Hana', 'hearts');
  await joinByInvite(friend, code, 'Finn');
  await expect(host.locator('#chat-log')).toContainText('Finn is here');
  await notNow(host);
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'lobby');
  await expect(friend.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  // Who's here on Hearts' page is the table: everyone has a seat on arriving, across from each
  // other, and each sees their own at the bottom. Then + Invite a friend.
  await friend.locator('.lobby-games [data-game="hearts"]').click();
  await expect(host.locator('.tb-seat.s-near .pc-nm')).toHaveText('Hana');
  await expect(host.locator('.tb-seat.s-far .pc-nm')).toHaveText('Finn');
  await expect(friend.locator('.tb-seat.s-near .pc-nm')).toHaveText('Finn');
  await expect(friend.locator('.tb-seat.s-far .pc-nm')).toHaveText('Hana');
  await expect(friend.locator('.tb-seat.is-open')).toHaveCount(2);
  await expect(friend.locator('.tb-seat.is-open').first()).toContainText('ComputerTap to sit');
  await expect(friend.locator('#lobby-view .tb-seats')).toContainText('Everyone has a seat. Tap an empty one to move there, or someone’s to ask to swap.');
  await friend.locator('#lobby-view .pc-tag-add button').click();
  await expect(friend.locator('#invite')).toBeVisible();
  await friend.locator('#invite-close').click();
  await expect(friend.locator('#invite')).toBeHidden();

  await sendChat(host, 'hello from the host');
  await expect(friend.locator('#chat-log')).toContainText('hello from the host');

  // A taken seat stays taken; an empty one (the computer's) moves you there, for everyone.
  await friend.locator('.tb-seat.s-far').click({ force: true }); // (it's marked unavailable)
  await expect(friend.locator('.tb-seat.s-far .pc-nm')).toHaveText('Hana');
  await friend.locator('.tb-seat.s-left').click();
  // (The ring is drawn again from his new seat: he's at the bottom, and Hana beside him.)
  await expect(friend.locator('.tb-seat.s-near .pc-nm')).toHaveText('Finn');
  await expect(friend.locator('.tb-seat.s-left .pc-nm')).toHaveText('Hana');
  await expect(host.locator('.tb-seat.s-right .pc-nm')).toHaveText('Finn');
  // Back across from each other.
  await friend.locator('.tb-seat.s-right').click();
  await expect(host.locator('.tb-seat.s-far .pc-nm')).toHaveText('Finn');

  // Play Hearts with everyone is Hana's I'm ready: the countdown starts at once, on both strips;
  // everyone ready starts the game straight away.
  await expect(host.locator('.tb-go [data-act="play"]')).toHaveText('Play Hearts with everyone');
  await pickGame(host, 'hearts');
  await expect(friend.locator('#lobby-view')).toHaveAttribute('data-picked', '');
  await expect(host.locator('.tb-status')).toHaveText(/^You’re ready\. Starting in \d+ seconds?\.$/);
  await expect(friend.locator('.tb-status')).toHaveText(/^Hana is ready\. Starting in \d+ seconds?\.$/);
  await expect(host.locator('.tb-seat.s-near small')).toHaveText('You · Ready');
  await ready(friend);

  // Both are at the Hearts table with a full hand, across from each other.
  for (const p of [host, friend]) {
    await expect(p.locator('#game')).toHaveAttribute('data-view', 'hearts');
    await expect(p.locator('.ct-hand .card')).toHaveCount(13);
  }

  // Pass three each, then play until both people have played a card (bots fill the other seats).
  // While passing, the sunflower band is on everyone who still has to pass (the computers wait for
  // the people) and comes off as each one passes; the word "Passed" is there for screen readers
  // only (user, 2026-12-03).
  await expect(friend.locator('#hearts-view .ct-seat.turn')).toHaveCount(4);
  await passThree(host);
  await expect(friend.locator('#hearts-view .ct-seat.turn')).toHaveCount(3);
  await expect(friend.locator('#hearts-view .ct-pos-2')).not.toHaveClass(/\bturn\b/);
  const word = friend.locator('#hearts-view .ct-pos-2 .ct-unseen');
  await expect(word).toHaveText('Passed');
  expect(await word.evaluate((e) => (e as HTMLElement).offsetWidth <= 1 && getComputedStyle(e).clipPath !== 'none')).toBe(true);
  await passThree(friend);
  const played = new Set<string>();
  const deadline = Date.now() + 60_000;
  while (played.size < 2 && Date.now() < deadline) {
    for (const [name, p] of [
      ['host', host],
      ['friend', friend],
    ] as const) {
      if (await playIfMyTurn(p)) played.add(name);
    }
    await host.waitForTimeout(200);
  }
  expect([...played].sort()).toEqual(['friend', 'host']);

  // Anyone can switch games: Menu, Switch game takes Finn out to look (Hearts goes on), and
  // Propose Dominoes asks Hana. Okay: both are on Dominoes' page, picked, and it starts once both
  // are ready (Finn's Propose was his).
  await toLobby(friend);
  await expect(friend.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await expect(host.locator('#game')).toHaveAttribute('data-view', 'hearts');
  await friend.locator('.lobby-games [data-game="dominoes"]').click();
  await friend.locator('.tb-go [data-act="propose"]').click();
  await expect(host.locator('#vote-title')).toHaveText('Finn wants to play Dominoes.');
  await host.locator('#vote-okay').click();
  for (const p of [host, friend]) {
    await expect(p.locator('#lobby-view')).toHaveAttribute('data-picked', '');
    await expect(p.locator('.gs-title')).toHaveText('Dominoes');
  }
  await expect(friend.locator('.tb-go [data-act="unready"]')).toBeVisible();
  await ready(host);
  for (const p of [host, friend]) await expect(p.locator('#game')).toHaveAttribute('data-view', 'dominoes');

  expect(errors).toEqual([]);
  expect(friendErrors).toEqual([]);
});

test('who’s here is tags all one size, the + too: two to a row in the page’s column (four on a wide landing)', async ({ page: host, browser, isMobile }) => {
  // How often a name's words are measured (fitName.ts measures them with a Range).
  await host.addInitScript(() => {
    const measure = Range.prototype.getBoundingClientRect;
    let n = 0;
    Range.prototype.getBoundingClientRect = function () {
      n++;
      return measure.call(this);
    };
    Object.assign(window, { __measured: () => n });
  });
  const measured = () => host.evaluate(() => (window as unknown as { __measured: () => number }).__measured());
  const code = await createTable(host, 'Bartholomew Lee', null);
  const others = [];
  for (const name of ['Bo', 'Maximilian Ross']) {
    const p = await newPlayer(browser, host);
    await joinByInvite(p, code, name);
    if (!others.length) await notNow(host);
    others.push(p);
  }
  const boxes = (list: string) =>
    host.locator(`${list} > li`).evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        const nm = el.querySelector<HTMLElement>('.pc-nm');
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), name: nm?.textContent ?? '+', size: nm ? getComputedStyle(nm).fontSize : '', two: !!nm?.classList.contains('is-two') };
      }),
    );
  const here = '#lobby-view .lobby-people';
  await expect(host.locator(`${here} > li`)).toHaveCount(4);
  // Names are fitted again a frame after their list changes width, and when the site's font arrives
  // (fitName.ts): tags measured before that aren't the ones you see (2026-12-28).
  const fitDone = () =>
    host.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    });
  await fitDone();
  await expect.poll(async () => (await boxes(here)).find((b) => b.name === 'Maximilian Ross')?.size).toBe(isMobile ? '15px' : '16px');
  const tags = await boxes(here);
  expect(new Set(tags.map((t) => t.w)).size).toBe(1);
  expect(new Set(tags.map((t) => t.h)).size).toBe(1);
  // Two to a row, inside the page's column, on a phone (user, 2026-12-07: "the same width and ...
  // the same rules as a phone"). A computer with room has the wide landing (user, 2026-12-14),
  // two such columns side by side: four to a row there.
  const row = tags.filter((t) => t.y === tags[0].y);
  expect(row).toHaveLength(isMobile ? 2 : 4);
  const column = (await host.locator('#lobby-view .lobby-paper').boundingBox())!;
  // (Give or take the pixel the tags' sizes were rounded to.)
  expect(tags[0].x).toBeGreaterThanOrEqual(column.x - 1);
  expect(row[row.length - 1].x + row[row.length - 1].w).toBeLessThanOrEqual(column.x + column.width + 1);
  if (isMobile) {
    // The long name shrank to Note and took a second line, so its tag is the tallest, and every
    // other tag is as tall (checked above).
    expect(tags.find((t) => t.name === 'Maximilian Ross')?.two).toBe(true);
  }
  // Your own says "· You" on the name's line (user, 2026-12-07), so it never adds a line of its
  // own under a long name: nothing under it, and no more room under the name than Bo's tag has
  // under his (it was 83 tall to the name's 64 on a phone).
  const mine = host.locator(`${here} li[data-alias]`).first();
  await expect(mine.locator('.pc-nm')).toHaveText('Bartholomew Lee · You');
  await expect(mine.locator('.pc-note')).toHaveCount(0);
  const own = await host.locator(here).evaluate((list) => {
    const spare = (li: Element) => li.getBoundingClientRect().height - li.querySelector('.pc-nm')!.getBoundingClientRect().height;
    const tags = Array.from(list.children);
    const mine = tags.find((li) => li.querySelector('.pc-you'))!;
    const bo = tags.find((li) => li.querySelector('.pc-nm')?.textContent === 'Bo')!;
    const nm = mine.querySelector('.pc-nm')!.getBoundingClientRect();
    const you = mine.querySelector('.pc-you')!.getBoundingClientRect();
    return { spare: spare(mine), bo: spare(bo), youInside: you.bottom <= nm.bottom + 0.5 && you.right <= nm.right + 0.5 };
  });
  expect(own.youInside).toBe(true);
  expect(own.spare).toBeLessThanOrEqual(own.bo + 0.5);
  // A game's page without seats has the same tags (on a computer's wide page two to a row in a
  // column of their own, so a touch narrower than the landing's four); drawn again with nothing
  // changed for the names (its How to play fold opening), they keep their fit, and aren't
  // measured again. (A game with seats has the table instead.)
  const fit = (bs: typeof tags) => bs.map(({ w, h, name, size, two }) => ({ w, h, name, size, two }));
  await host.locator('.lobby-games [data-game="tanks"]').click();
  await expect(host.locator('#lobby-view')).toHaveAttribute('data-page', 'game');
  if (isMobile) await expect.poll(async () => fit(await boxes(here))).toEqual(fit(tags));
  else await expect.poll(async () => (await boxes(here)).filter((t, _, all) => t.y === all[0].y).length).toBe(2);
  await fitDone();
  const drawn = await boxes(here);
  expect(new Set(drawn.map((t) => t.w)).size).toBe(1);
  const before = await measured();
  await host.locator('#lobby-view [data-fold="rules"]').click();
  await expect(host.locator('#lobby-view .fold-open')).toBeVisible();
  expect(fit(await boxes(here))).toEqual(fit(drawn));
  expect(await measured()).toBe(before);
  // Someone who drops out keeps their tag's size: a small "zzz" in their mic mark's place (user,
  // 2026-12-07: they're off the mic anyway), never a line of words under it (a long name on two
  // lines would make it three, and every tag would grow).
  const gone = others.pop()!;
  await gone.context().close();
  const away = host.locator(`${here} .pc-tag.is-away`);
  await expect(away.getByRole('img', { name: 'Away' })).toBeVisible();
  await expect(away.locator('.pc-mic')).toHaveCount(0);
  await expect(away.locator('.pc-note')).toHaveCount(0);
  expect((await boxes(here)).map((t) => t.h)).toEqual(drawn.map((t) => t.h));
  // That gives the name its room back: "Maximilian Ross" breaks between its words, if at all,
  // never inside one ("Maximilia / n Ross").
  const breaks = await away.locator('.pc-nm').evaluate((nm) => {
    const text = nm.firstChild as Text;
    const r = document.createRange();
    const tops: number[] = [];
    for (let i = 0; i < text.length; i++) {
      r.setStart(text, i);
      r.setEnd(text, i + 1);
      tops.push(Math.round(r.getBoundingClientRect().top));
    }
    return tops.flatMap((top, i) => (i && top > tops[i - 1] ? [text.data.slice(i - 1, i + 1)] : []));
  });
  expect(breaks.every((pair) => pair.startsWith(' '))).toBe(true);
  // The menu's are two to a row everywhere, one size too.
  await tapBar(host, '#btn-menu');
  // (Fitted a frame after the menu opens and its list has a width: till then your "· You" can be
  // cut off. Once fitted, it shows.)
  const youShows = () =>
    host.locator('#menu-people .pc-you').evaluate((you) => {
      const nm = you.parentElement!.getBoundingClientRect();
      const r = you.getBoundingClientRect();
      return r.bottom <= nm.bottom + 0.5 && r.right <= nm.right + 0.5;
    });
  await expect.poll(youShows).toBe(true);
  const menu = await boxes('#menu-people');
  expect(menu).toHaveLength(4);
  // (Give or take a pixel: the menu may still be sliding in, and a tag 64.5 tall can round either way.)
  const spread = (ns: number[]) => Math.max(...ns) - Math.min(...ns);
  expect(spread(menu.map((t) => t.w))).toBeLessThanOrEqual(1);
  expect(spread(menu.map((t) => t.h))).toBeLessThanOrEqual(1);
  expect(menu.filter((t) => t.y === menu[0].y)).toHaveLength(2);
});

test('a game’s page is yours alone while you look; Play … with everyone brings the table there, and ‹ takes only you back', async ({ page: host, browser }) => {
  const errors = watchErrors(host);
  const code = await createTable(host, 'Hana', null);
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Finn');
  await notNow(host);
  for (const p of [host, friend]) await expect(p.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  // A tile opens that game's page for the tapper, and sends nothing.
  await host.locator('.lobby-games [data-game="spades"]').click();
  await expect(host).toHaveURL(/\/spades$/);
  await expect(host.locator('.gs-title')).toHaveText('Spades');
  await expect(host.locator('.gc-players')).toHaveText('2 teams of 2 · computer players fill in');
  // With a friend here, the strip is just the game's name and Play Spades with everyone.
  await expect(host.locator('.tb-go .tb-next')).toHaveText('Spades');
  await expect(host.locator('.tb-go .tb-status')).toHaveCount(0);
  await expect(host.locator('.tb-go [data-act="play"]')).toHaveText('Play Spades with everyone');
  // Across from each other on arriving, so partners in Spades.
  await expect(host.locator('#lobby-view .tb-seats')).toContainText('Hana and Finn play against two computers.');
  // (A message sent after the tap arrives after anything the tap could have sent.)
  await sendChat(host, 'looking at Spades');
  await expect(friend.locator('#chat-log')).toContainText('looking at Spades');
  await expect(friend.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  // How to play, in a fold: the rules of the game on the page.
  await host.locator('#lobby-view [data-fold="rules"]').click();
  await expect(host.locator('#lobby-view .fold-open .rules-text')).toContainText('Spades are trump.');

  // Play Spades with everyone: both are on its page, picked, and Hana is ready.
  await host.locator('.tb-go [data-act="play"]').click();
  for (const p of [host, friend]) {
    await expect(p.locator('#lobby-view')).toHaveAttribute('data-picked', '');
    await expect(p.locator('.gs-title')).toHaveText('Spades');
  }
  await expect(friend.locator('#chat-log')).toContainText('Hana picked Spades.');
  // (Not ready, so the countdown doesn't start the game under the rest of this test.)
  await host.locator('.tb-go [data-act="unready"]').click();
  await expect(friend.locator('.tb-status')).toHaveCount(0);

  // No Switch game on the page: ‹ takes only you back to the games. Spades stays picked, and the
  // landing has a strip back to it.
  await expect(friend.locator('[data-act="change"]')).toHaveCount(0);
  await friend.locator('#btn-back').click();
  await expect(friend.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  await expect(host.locator('#lobby-view')).toHaveAttribute('data-picked', '');
  await expect(friend.locator('.tb-go [data-act="to-pick"]')).toHaveText('Back to Spades');
  await friend.locator('.tb-go [data-act="to-pick"]').click();
  await expect(friend.locator('#lobby-view')).toHaveAttribute('data-picked', '');
  await expect(friend.locator('.gs-title')).toHaveText('Spades');
  expect(errors).toEqual([]);
});

test('ready, then ‹: the landing and another game’s page say Hearts is coming, with Back to Hearts and no Not ready', async ({ page: host, browser }) => {
  // (Review 2026-12-15: Hearts opened over Spades' page unsaid. Not ready is only on Hearts' own
  // page: user, 2026-12-15.)
  const code = await createTable(host, 'Hana', 'hearts');
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Finn');
  await notNow(host);
  await pickGame(host, 'hearts');
  await host.locator('#btn-back').click();
  await expect(host.locator('#lobby-view')).toHaveAttribute('data-page', 'landing');
  const strip = host.locator('#lobby-view .tb-go');
  await expect(strip.locator('.tb-status')).toHaveText(/^You’re ready\. Starting in \d+ seconds?\.$/);
  await expect(strip.locator('[data-act="to-pick"]')).toHaveText('Back to Hearts');
  await expect(strip.locator('[data-act="unready"]')).toHaveCount(0);
  // Another game's page: a line over the buttons, naming the game.
  await host.locator('.lobby-games [data-game="spades"]').click();
  await expect(strip.locator('.tb-status')).toHaveText(/^You’re ready for Hearts\. It starts in \d+ seconds?\.$/);
  await expect(strip.locator('[data-act="to-pick"]')).toHaveText('Back to Hearts');
  await expect(strip.locator('[data-act="play"]')).toHaveText('Play Spades with everyone');
  await expect(strip.locator('[data-act="unready"]')).toHaveCount(0);
  // Finn, on Spades' page too, isn't ready: the line says who is.
  await friend.locator('#btn-back').click();
  await friend.locator('.lobby-games [data-game="spades"]').click();
  await expect(friend.locator('#lobby-view .tb-go .tb-status')).toHaveText(/^Hana is ready for Hearts\. It starts in \d+ seconds?\.$/);
  // Back to Hearts, and Not ready there: nobody is, so the countdown stops, and Finn's strip is
  // as before.
  await strip.locator('[data-act="to-pick"]').click();
  await expect(host.locator('.gs-title')).toHaveText('Hearts');
  await host.locator('.tb-go [data-act="unready"]').click();
  await expect(friend.locator('#lobby-view .tb-go .tb-status')).toHaveCount(0);
  // (A screen reader hears it once, not a line a second.)
  await expect(friend.locator('#lobby-said')).toHaveText('Hana isn’t ready.');
  await expect(host.locator('#game')).toHaveAttribute('data-view', 'lobby');
});

test('another game picked before the start moves the table there: ready starts over, seats stay', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Hana', 'hearts');
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Finn');
  await notNow(host);
  await pickGame(host, 'hearts');
  // Finn moves beside Hana.
  await friend.locator('.tb-seat.s-left').click();
  await expect(host.locator('.tb-seat.s-right .pc-nm')).toHaveText('Finn');
  // Finn goes back to look, and picks Spades: another game's page offers both.
  await friend.locator('#btn-back').click();
  await friend.locator('.lobby-games [data-game="spades"]').click();
  await expect(friend.locator('.tb-go [data-act="to-pick"]')).toHaveText('Back to Hearts');
  await expect(friend.locator('.tb-go [data-act="play"]')).toHaveText('Play Spades with everyone');
  await expect(friend.locator('.tb-go .tb-status')).toHaveText(/^Hana is ready for Hearts\. It starts in \d+ seconds?\.$/);
  await friend.locator('.tb-go [data-act="play"]').click();
  // No vote: both are on Spades' page, Finn ready and Hana not (any more), the seats as they were.
  for (const p of [host, friend]) {
    await expect(p.locator('#lobby-view')).toHaveAttribute('data-picked', '');
    await expect(p.locator('.gs-title')).toHaveText('Spades');
  }
  await expect(host.locator('.tb-status')).toHaveText(/^Finn is ready\. Starting in \d+ seconds?\.$/);
  await expect(host.locator('.tb-go [data-act="ready"]')).toBeVisible();
  await expect(host.locator('.tb-seat.s-right .pc-nm')).toHaveText('Finn');
  await expect(host.locator('#lobby-view .tb-seats')).toContainText('Hana and a computer partner play against Finn and a computer partner.');
  await ready(host);
  for (const p of [host, friend]) await expect(p.locator('#game')).toHaveAttribute('data-view', 'spades');
});

test('Jigsaw with friends: Play picks the puzzle and starts the countdown; anyone can change it; I’m ready starts it sooner', async ({ page: ann, browser }) => {
  const errors = watchErrors(ann);
  const code = await createTable(ann, 'Ann', null);
  const bo = await newPlayer(browser, ann);
  await joinByInvite(bo, code, 'Bo');
  await notNow(ann);
  await ann.locator('.lobby-games [data-game="jigsaw"]').click();
  const [annPage, boPage] = [ann, bo].map((p) => p.locator('#lobby-view'));
  // Looking is Ann's alone: the toy shop in 6 pieces (she searches for it).
  await pickPicture(ann, 'toy-shop');
  await annPage.locator('[data-count="6"]').click();
  await expect(annPage.locator('.lobby-people li[data-alias]')).toHaveCount(2);
  await expect(ann.locator('.tb-go [data-act="play"]')).toHaveText('Play Jigsaw with everyone');
  await sendChat(ann, 'just looking');
  await expect(bo.locator('#chat-log')).toContainText('just looking');
  await expect(boPage).toHaveAttribute('data-page', 'landing');

  // Play Jigsaw with everyone: Bo is brought to the pictures with hers marked, and the countdown's on.
  await ann.locator('.tb-go [data-act="play"]').click();
  await expect(boPage).toHaveAttribute('data-picked', '');
  await expect(boPage.locator('.pz-image.picked')).toHaveAttribute('data-image', 'toy-shop');
  await expect(boPage.locator('[data-count="6"]')).toHaveClass(/picked/);
  await expect(boPage.locator('.pz-grid')).toContainText('Toy shop: 6 pieces, 3 across and 2 down.');
  await expect(bo.locator('.tb-status')).toHaveText(/^Ann is ready\. Starting in \d+ seconds?\.$/);
  await expect(bo.locator('#chat-log')).toContainText('Ann picked Jigsaw.');

  // Bo changes it to the dog in 50: Ann sees it, and she's still ready (the countdown goes on).
  await pickPicture(bo, 'dog');
  await boPage.locator('[data-count="50"]').click();
  await expect(annPage.locator('.pz-image.picked')).toHaveAttribute('data-image', 'dog');
  await expect(annPage.locator('[data-count="50"]')).toHaveClass(/picked/);
  await expect(ann.locator('.tb-go [data-act="unready"]')).toBeVisible();

  // Bo's I'm ready starts it for both, sooner.
  await ready(bo);
  for (const p of [ann, bo]) {
    await expect(p.locator('#jigsaw-view .pz-play')).toBeVisible();
    await expect(p.locator('#jigsaw-view .pz-status')).toContainText('54 pieces · Penny Pickles');
  }

  // New puzzle brings both back to Jigsaw's page with nothing picked, as leaving a game does (user,
  // 2026-12-15), the last puzzle still marked: Play Jigsaw with everyone starts the next.
  bo.once('dialog', (d) => d.accept());
  await tapBar(bo, '#btn-menu');
  await bo.locator('#menu [data-menu-item="new-puzzle"]').click();
  for (const p of [ann, bo]) await expect(p.locator('#game')).toHaveAttribute('data-view', 'lobby');
  for (const p of [annPage, boPage]) {
    await expect(p).toHaveAttribute('data-page', 'game');
    await expect(p.locator('.gs-title')).toHaveText('Jigsaw');
    await expect(p).not.toHaveAttribute('data-picked', '');
    await expect(p.locator('.pz-image.picked')).toHaveAttribute('data-image', 'dog');
    await expect(p.locator('[data-count="50"]')).toHaveClass(/picked/);
  }
  await expect(ann.locator('.tb-go [data-act="play"]')).toHaveText('Play Jigsaw with everyone');
  // ‹ takes Bo to the games, with no Back to Jigsaw there: nothing is picked.
  await bo.locator('#btn-back').click();
  await expect(boPage).toHaveAttribute('data-page', 'landing');
  await expect(bo.getByText('Back to Jigsaw')).toHaveCount(0);
  await expect(annPage).toHaveAttribute('data-page', 'game');
  expect(errors).toEqual([]);
});

test('Play Tanks starts Tanks for everyone at once', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Hana', null);
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Finn');
  await notNow(host);
  await pickGame(friend, 'tanks');
  await expect(host.locator('#game')).toHaveAttribute('data-view', 'tanks');
  await expect(host.locator('#chat-log')).toContainText('Finn started Tanks.');
});

test('Play starts the countdown, and it runs out into the game, everyone in their seats', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Hana', 'hearts');
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Finn');
  await notNow(host);
  await pickGame(host, 'hearts');
  await expect(host.locator('.tb-status')).toHaveText(/^You’re ready\. Starting in \d+ seconds?\.$/);
  await expect(friend.locator('.tb-status')).toHaveText(/^Hana is ready\. Starting in \d+ seconds?\.$/);
  // Finn never says he's ready: when the countdown runs out the game starts, with both in their
  // seats, across from each other.
  for (const p of [host, friend]) await expect(p.locator('#game')).toHaveAttribute('data-view', 'hearts', { timeout: 40_000 });
  await expect(host.locator('.ct-hand .card')).toHaveCount(13);
  await expect(host.locator('#hearts-view .ct-pos-2')).toContainText('Finn');
  await expect(host.locator('#chat-log')).toContainText('Hearts is starting.');
});

test('a choice for the whole table starts the countdown again; Not ready stops it', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Hana', 'dominoes');
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Finn');
  await notNow(host);
  await pickGame(host, 'dominoes');
  const status = friend.locator('.tb-status');
  // (It's 20 seconds here, playwright.config.ts. Well under way, with time left for the tap to get
  // there on a slow machine; then it's back near the top.)
  await expect(status).toHaveText(/Starting in [5-9] seconds\.$/, { timeout: 30_000 });
  await friend.locator('[data-players="3"]').click();
  await expect(status).toHaveText(/^Hana is ready\. Starting in (1\d|20) seconds\.$/);
  await expect(host.locator('.tb-go [data-act="unready"]')).toBeVisible();

  // Not ready, with nobody else ready: the countdown stops, and Dominoes stays picked.
  await host.locator('.tb-go [data-act="unready"]').click();
  await expect(host.locator('.tb-go [data-act="ready"]')).toBeVisible();
  await expect(status).toHaveCount(0);
  await expect(friend.locator('#lobby-view')).toHaveAttribute('data-picked', '');
});

test('asking to swap seats: Asking to swap on their seat, a sheet for them, taken back or Stay here', async ({ page: jesse, browser }) => {
  const errors = watchErrors(jesse);
  const code = await createTable(jesse, 'Jesse', 'hearts');
  const penny = await newPlayer(browser, jesse);
  await joinByInvite(penny, code, 'Penny');
  await notNow(jesse);
  await penny.locator('.lobby-games [data-game="hearts"]').click();
  // Penny is across from Jesse (the first two sit across from each other).
  const pennySeat = jesse.locator('.tb-seat.s-far');
  await expect(pennySeat.locator('.pc-nm')).toHaveText('Penny');
  const sheet = penny.locator('#swap');

  // Her seat says what a tap does, to a screen reader too (review 2026-12-15).
  await expect(pennySeat).toHaveAttribute('aria-label', 'Penny: ask to swap seats');
  // Tapping her seat asks her; tapping it again takes the ask back, and her sheet goes.
  await pennySeat.click();
  await expect(pennySeat.locator('small')).toHaveText('Asking to swap');
  await expect(pennySeat).toHaveAttribute('aria-label', 'Penny: asking to swap. Tap to stop asking');
  await expect(sheet).toBeVisible();
  await expect(penny.locator('#swap-title')).toHaveText('Jesse wants to swap seats');
  // (Jesse is the one across from her seat: just where she'd sit.)
  await expect(penny.locator('#swap-text')).toHaveText('You’d sit where Jesse is now.');
  await expect(penny.locator('#swap-yes')).toHaveText('Swap seats');
  await expect(penny.locator('#swap-no')).toHaveText('Stay here');
  await pennySeat.click();
  await expect(sheet).toBeHidden();
  await expect(pennySeat).not.toContainText('Asking to swap');

  // Penny asks him the same, and Jesse says Stay here: she hears he'd rather stay put. (Her ask, not
  // his again: the same person can be asked again only after 15 seconds, room.ts SWAP_REASK_MS,
  // review 2026-12-15; swap.test.ts has that wait.)
  const jesseSeat = penny.locator('.tb-seat.s-far');
  await expect(jesseSeat.locator('.pc-nm')).toHaveText('Jesse');
  await jesseSeat.click();
  await expect(jesseSeat.locator('small')).toHaveText('Asking to swap');
  await expect(jesse.locator('#swap')).toBeVisible();
  await jesse.locator('#swap-no').click();
  // (The note first: it's only up for a few seconds.)
  await expect(penny.locator('#toasts')).toContainText('Jesse would rather stay put.');
  await expect(jesse.locator('#swap')).toBeHidden();
  await expect(jesseSeat).not.toContainText('Asking to swap');
  // Nobody moved.
  await expect(jesse.locator('.tb-seat.s-far .pc-nm')).toHaveText('Penny');
  expect(errors).toEqual([]);
});

test('Swap seats: the two change places, each gets a note, and Messages says so', async ({ page: jesse, browser }) => {
  const errors = watchErrors(jesse);
  const code = await createTable(jesse, 'Jesse', 'hearts');
  const penny = await newPlayer(browser, jesse);
  await joinByInvite(penny, code, 'Penny');
  await notNow(jesse);
  await penny.locator('.lobby-games [data-game="hearts"]').click();
  // Penny moves to a side seat and asks Jesse: across from his seat now is the computer.
  await penny.locator('.tb-seat.is-open').first().click();
  const jesseSeat = penny.locator('.tb-seat', { has: penny.locator('.pc-nm', { hasText: /^Jesse$/ }) });
  await expect(penny.locator('.tb-seat.is-mine')).not.toHaveAttribute('data-seat', '2');
  const pennyWas = await penny.locator('.tb-seat.is-mine').getAttribute('data-seat');
  await jesseSeat.click();
  await expect(jesse.locator('#swap')).toBeVisible();
  await expect(jesse.locator('#swap-title')).toHaveText('Penny wants to swap seats');
  await expect(jesse.locator('#swap-text')).toHaveText('You’d sit where Penny is now, across from the computer.');
  await jesse.locator('#swap-yes').click();
  // Each gets a note (review 2026-12-15: the seats just changed). Looked at first: it's only up for
  // a few seconds.
  await Promise.all([
    expect(jesse.locator('#toasts')).toContainText('You and Penny swapped seats.'),
    expect(penny.locator('#toasts')).toContainText('You and Jesse swapped seats.'),
  ]);
  await expect(jesse.locator('#swap')).toBeHidden();
  // They've swapped: each sees their own seat where the other's was, and Messages says so.
  await expect(jesse.locator('.tb-seat.is-mine')).toHaveAttribute('data-seat', pennyWas!);
  await expect(penny.locator('.tb-seat.is-mine')).toHaveAttribute('data-seat', '0');
  for (const p of [jesse, penny]) await expect(p.locator('#chat-log')).toContainText('Penny and Jesse swapped seats.');
  expect(errors).toEqual([]);
});

test('a friend’s phone locks: Switch game still takes only you out, Back asks about the table, and Propose switches with nobody to ask', async ({ page: mia, browser }) => {
  const errors = watchErrors(mia);
  const code = await createRoom(mia, 'Mia', 'hearts');
  const liz = await newPlayer(browser, mia);
  await joinByInvite(liz, code, 'Liz');
  await notNow(mia);
  await expectPlaying(liz, 'hearts');
  /** Liz's phone goes: her page is gone, as when it's locked, and Mia's has heard. */
  const lizDrops = async () => {
    await liz.goto('about:blank');
    await expect(mia.locator('#menu-people li.is-away')).toHaveCount(1);
  };
  const lizIsBack = async () => {
    await liz.goto(at('/hearts'));
    await expect(mia.locator('#menu-people li[data-alias]')).toHaveCount(2);
    await expect(mia.locator('#menu-people li.is-away')).toHaveCount(0);
  };

  // Back: it's not Mia's game alone to end.
  await lizDrops();
  await mia.goBack();
  await expect(mia.locator('#leave-title')).toHaveText('Leave the table?');
  await mia.locator('#leave-stay').click();
  // Switch game: Mia's out, and Hearts is still there for them both.
  await toLobby(mia);
  await expect(mia.locator('.tb-go [data-act="back-in"]')).toBeVisible();
  await lizIsBack();
  await expectPlaying(liz, 'hearts');
  await mia.locator('.tb-go [data-act="back-in"]').click();
  await expectPlaying(mia, 'hearts');

  // Away again, and Mia wants another game: there's nobody to ask, so it switches at once.
  await lizDrops();
  await toLobby(mia);
  await mia.locator('.lobby-games [data-game="spades"]').click();
  await mia.locator('.tb-go [data-act="propose"]').click();
  await expect(mia.locator('#lobby-view')).toHaveAttribute('data-picked', '');
  await expect(mia.locator('.gs-title')).toHaveText('Spades');
  await expect(mia.locator('.tb-go [data-act="unready"]')).toBeVisible();
  expect(errors).toEqual([]);
});
