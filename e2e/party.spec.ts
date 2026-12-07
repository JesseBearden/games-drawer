import { expect, test } from './fixtures';
import { createTable, joinByInvite, newPlayer, passThree, pickGame, playIfMyTurn, ready, sendChat, watchErrors, tapBar } from './helpers';

test('past four at a table only Jigsaw can be picked; a four-person pick is let go', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Hana', 'mahjong');
  const others = [];
  for (const name of ['Bo', 'Cy', 'Di', 'Ed']) {
    const p = await newPlayer(browser, host);
    await joinByInvite(p, code, name);
    others.push(p);
  }
  // Five here: Mahjong is let go, everyone is back on Game Choice, and it and the other
  // four-person games are locked.
  await expect(host.locator('#lobby-view')).toHaveAttribute('data-page', 'choice');
  const mahjong = host.locator('.lobby-games [data-game="mahjong"]');
  await expect(mahjong).toHaveAttribute('aria-disabled', 'true');
  await expect(mahjong).toHaveAttribute('aria-pressed', 'false');
  await expect(mahjong).toContainText('Up to 4');
  await expect(host.locator('#chat-log')).toContainText('Mahjong is for up to 4: pick a game for 5.');
  // Jigsaw, the game that fits, is shown instead; tapping a locked one does nothing.
  const jigsaw = host.locator('.lobby-games [data-game="jigsaw"]');
  await expect(jigsaw).not.toHaveAttribute('aria-disabled', 'true');
  await expect(jigsaw).toHaveAttribute('aria-pressed', 'true');
  await mahjong.click({ force: true }); // (it's marked unavailable)
  await expect(mahjong).toHaveAttribute('aria-pressed', 'false');
  await expect(host.locator('.tb-go [data-act="play"]')).toHaveText('Play Jigsaw');
  // Play takes all five to Jigsaw's Game Setup, its puzzle picker.
  await host.locator('.tb-go [data-act="play"]').click();
  for (const p of [host, ...others]) await expect(p.locator('#jigsaw-view .pz-setup')).toBeVisible();
  await expect(others[3].locator('#jigsaw-view .gs-title')).toHaveText('Jigsaw');
});

test('friends meet at a table, chat, play Hearts and switch games @smoke', async ({ page: host, browser }) => {
  const errors = watchErrors(host);
  const friend = await newPlayer(browser, host);
  const friendErrors = watchErrors(friend);

  // Opened from the Hearts page: everyone gathers on its Game Setup first, nothing dealt yet.
  const code = await createTable(host, 'Hana', 'hearts');
  await joinByInvite(friend, code, 'Finn');
  await expect(host.locator('#chat-log')).toContainText('Finn is here');
  await expect(friend.locator('#game')).toHaveAttribute('data-view', 'lobby');
  await expect(friend.locator('#lobby-view')).toHaveAttribute('data-page', 'setup');
  await expect(friend.locator('.gs-title')).toHaveText('Hearts');
  // Game Setup shows who's here, seated or not, with the + to invite someone.
  await expect(friend.locator('#lobby-view .lobby-people li[data-alias]')).toHaveCount(2);
  await friend.locator('#lobby-view .pc-tag-add button').click();
  await expect(friend.locator('#invite')).toBeVisible();
  await friend.locator('#invite-close').click();
  await expect(friend.locator('#invite')).toBeHidden();

  await sendChat(host, 'hello from the host');
  await expect(friend.locator('#chat-log')).toContainText('hello from the host');

  // They pick seats across from each other; a taken seat stays taken.
  await host.locator('.tb-seat.s-near').click();
  await expect(friend.locator('.tb-seat.s-near')).toContainText('Hana');
  await friend.locator('.tb-seat.s-near').click({ force: true }); // (it's marked unavailable)
  await expect(friend.locator('.tb-seat.s-near')).toContainText('Hana');
  await friend.locator('.tb-seat.s-far').click();
  await expect(host.locator('.tb-seat.s-far')).toContainText('Finn');

  // The first one ready starts the countdown; everyone ready starts the game straight away. Until
  // then the strip is just the game and I'm ready.
  await expect(host.locator('.tb-go .tb-next')).toHaveText('Hearts');
  await expect(host.locator('.tb-status')).toHaveCount(0);
  await ready(host);
  await expect(host.locator('.tb-status')).toHaveText(/^You’re ready\. Starting in \d+ seconds?\.$/);
  await expect(friend.locator('.tb-status')).toHaveText(/^Hana is ready\. Starting in \d+ seconds?\.$/);
  await expect(host.locator('#game')).toHaveAttribute('data-view', 'lobby');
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

  // Anyone can switch games: Menu, Switch game takes everyone back to Game Choice, showing the
  // game just played; Play another, and it starts once both are ready.
  await tapBar(friend, '#btn-menu');
  await friend.locator('#menu-lobby').click();
  for (const p of [host, friend]) {
    await expect(p.locator('#game')).toHaveAttribute('data-view', 'lobby');
    await expect(p.locator('#lobby-view')).toHaveAttribute('data-page', 'choice');
    await expect(p.locator('.lobby-games [data-game="hearts"]')).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(host.locator('#lobby-view .lobby-people li[data-alias]')).toHaveCount(2);
  await pickGame(friend, 'dominoes');
  await expect(host.locator('#lobby-view')).toHaveAttribute('data-page', 'setup');
  await expect(host.locator('.gs-title')).toHaveText('Dominoes');
  for (const p of [host, friend]) await ready(p);
  for (const p of [host, friend]) await expect(p.locator('#game')).toHaveAttribute('data-view', 'dominoes');

  expect(errors).toEqual([]);
  expect(friendErrors).toEqual([]);
  await friend.context().close();
});

test('who’s here is tags all one size, the + too: two to a row in the page’s column on every screen', async ({ page: host, browser, isMobile }) => {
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
  // (Names are fitted a frame after they're drawn.)
  await expect.poll(async () => (await boxes(here)).find((b) => b.name === 'Maximilian Ross')?.size).toBe(isMobile ? '15px' : '16px');
  const tags = await boxes(here);
  expect(new Set(tags.map((t) => t.w)).size).toBe(1);
  expect(new Set(tags.map((t) => t.h)).size).toBe(1);
  // Two to a row, inside the page's column, on a computer as on a phone (user, 2026-12-07: "the
  // same width and ... the same rules as a phone"; it spread up to four across on a computer).
  expect(tags.filter((t) => t.y === tags[0].y)).toHaveLength(2);
  const column = (await host.locator('#lobby-view .lobby-paper').boundingBox())!;
  // (Give or take the pixel the tags' sizes were rounded to.)
  expect(tags[0].x).toBeGreaterThanOrEqual(column.x - 1);
  expect(tags[1].x + tags[1].w).toBeLessThanOrEqual(column.x + column.width + 1);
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
  // Game Choice redrawn with nothing changed for the names (browsing another game): they keep
  // their fit, and aren't measured again.
  const fit = (bs: typeof tags) => bs.map(({ w, h, name, size, two }) => ({ w, h, name, size, two }));
  const before = await measured();
  await host.locator('.lobby-games [data-game="dominoes"]').click();
  await expect(host.locator('.lobby-games .is-picked')).toHaveAttribute('data-game', 'dominoes');
  expect(fit(await boxes(here))).toEqual(fit(tags));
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
  expect((await boxes(here)).map((t) => t.h)).toEqual(tags.map((t) => t.h));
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
  for (const p of others) await p.context().close();
});

test('browsing Game Choice is yours alone; Play takes the table to Game Setup, and Change game brings it back', async ({ page: host, browser }) => {
  const errors = watchErrors(host);
  const code = await createTable(host, 'Hana', null);
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Finn');
  // Both start on Jigsaw, with its card and Play.
  for (const p of [host, friend]) {
    await expect(p.locator('.lobby-games [data-game="jigsaw"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(p.locator('.gc-name')).toHaveText('Jigsaw');
  }
  // A tile tap changes the tapper's card and strip, and sends nothing.
  await host.locator('.lobby-games [data-game="spades"]').click();
  await expect(host.locator('.gc-name')).toHaveText('Spades');
  await expect(host.locator('.gc-players')).toHaveText('2 teams of 2 · computer players fill in');
  // The strip is just the game's name and Play (who plays it is on the card).
  await expect(host.locator('.tb-go .tb-next')).toHaveText('Spades');
  await expect(host.locator('.tb-go .tb-status')).toHaveCount(0);
  await expect(host.locator('.tb-go [data-act="play"]')).toHaveText('Play Spades');
  // (A message sent after the tap arrives after anything the tap could have sent.)
  await sendChat(host, 'looking at Spades');
  await expect(friend.locator('#chat-log')).toContainText('looking at Spades');
  await expect(friend.locator('.lobby-games [data-game="jigsaw"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(friend.locator('.lobby-games [data-game="spades"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(friend.locator('.gc-name')).toHaveText('Jigsaw');
  // Game Rules are the rules of the game shown.
  await host.locator('.gc-card [data-act="rules"]').click();
  await expect(host.locator('#help')).toBeVisible();
  await expect(host.locator('#help-title')).toHaveText('How to play Spades');
  await host.locator('#help-close').click();

  // Play: both move to Spades' Game Setup.
  await host.locator('.tb-go [data-act="play"]').click();
  for (const p of [host, friend]) {
    await expect(p.locator('#lobby-view')).toHaveAttribute('data-page', 'setup');
    await expect(p.locator('.gs-title')).toHaveText('Spades');
  }
  await expect(friend.locator('#chat-log')).toContainText('Hana picked Spades.');

  // Change game is last on the page, just before the strip (user, 2026-12-06). It takes both back
  // to Game Choice, showing Spades.
  await expect(friend.locator('#lobby-view .lobby-paper > :nth-last-child(2)')).toHaveAttribute('data-act', 'change');
  await friend.locator('[data-act="change"]').click();
  for (const p of [host, friend]) {
    await expect(p.locator('#lobby-view')).toHaveAttribute('data-page', 'choice');
    await expect(p.locator('.lobby-games [data-game="spades"]')).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(host.locator('#chat-log')).toContainText('Finn went back to pick another game.');
  expect(errors).toEqual([]);
  await friend.context().close();
});

test('Play Jigsaw takes the table to its puzzle picker: browsing is yours alone, Start puzzle starts it for everyone', async ({ page: ann, browser }) => {
  const errors = watchErrors(ann);
  const code = await createTable(ann, 'Ann', null);
  const bo = await newPlayer(browser, ann);
  await joinByInvite(bo, code, 'Bo');
  await expect(ann.locator('.tb-go [data-act="play"]')).toHaveText('Play Jigsaw');
  await ann.locator('.tb-go [data-act="play"]').click();
  // Both are on the picker, Jigsaw's Game Setup: who's here, and no I'm ready.
  const [annPicker, boPicker] = [ann, bo].map((p) => p.locator('#jigsaw-view .pz-setup'));
  for (const picker of [annPicker, boPicker]) {
    await expect(picker).toBeVisible();
    await expect(picker.locator('.gs-title')).toHaveText('Jigsaw');
    await expect(picker.locator('.lobby-people li[data-alias]')).toHaveCount(2);
    await expect(picker.locator('[data-act="ready"]')).toHaveCount(0);
    await expect(picker.locator('.tb-go .pz-start')).toHaveText('Start puzzle');
  }
  await expect(bo.locator('#chat-log')).toContainText('Ann picked Jigsaw.');

  // Ann picks the toy shop in 6 pieces; Bo looks at the dog in 50. Neither changes the other's picker.
  await annPicker.locator('[data-image="toy-shop"]').click();
  await annPicker.locator('[data-count="6"]').click();
  await boPicker.locator('[data-image="dog"]').click();
  await boPicker.locator('[data-count="50"]').click();
  await expect(boPicker.locator('.pz-image.picked')).toHaveAttribute('data-image', 'dog');
  // (A message sent after the taps arrives after anything they could have sent.)
  await sendChat(bo, 'just looking');
  await expect(ann.locator('#chat-log')).toContainText('just looking');
  await expect(annPicker.locator('.pz-image.picked')).toHaveAttribute('data-image', 'toy-shop');
  await expect(annPicker.locator('[data-count="6"]')).toHaveClass(/picked/);
  await expect(annPicker.locator('.pz-grid')).toHaveText('Toy shop: 6 pieces, 3 across and 2 down.');

  // Ann's Start puzzle puts both in her puzzle.
  await annPicker.locator('.pz-start').click();
  for (const p of [ann, bo]) {
    await expect(p.locator('#jigsaw-view .pz-play')).toBeVisible();
    await expect(p.locator('#jigsaw-view .pz-status')).toContainText('6 pieces · Toy shop');
  }

  // New puzzle brings both back to the picker, and Change game there takes both to Game Choice.
  bo.once('dialog', (d) => d.accept());
  await tapBar(bo, '#btn-menu');
  await bo.locator('#menu [data-menu-item="new-puzzle"]').click();
  for (const picker of [annPicker, boPicker]) await expect(picker).toBeVisible();
  await expect(boPicker.locator('.lobby-paper > :nth-last-child(2)')).toHaveAttribute('data-act', 'change');
  await boPicker.locator('[data-act="change"]').click();
  for (const p of [ann, bo]) {
    await expect(p.locator('#lobby-view')).toHaveAttribute('data-page', 'choice');
    await expect(p.locator('.lobby-games [data-game="jigsaw"]')).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(ann.locator('#chat-log')).toContainText('Bo went back to pick another game.');
  expect(errors).toEqual([]);
  await bo.context().close();
});

test('Play Tanks starts Tanks for everyone, with no Game Setup', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Hana', null);
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Finn');
  await pickGame(friend, 'tanks');
  await expect(host.locator('#game')).toHaveAttribute('data-view', 'tanks');
  await expect(host.locator('#chat-log')).toContainText('Finn started Tanks.');
  await friend.context().close();
});

test('the countdown starts at the first I’m ready, and runs out into the game with seats given out', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Hana', 'hearts');
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Finn');
  await friend.locator('.tb-seat.s-far').click();
  await expect(host.locator('.tb-seat.s-far')).toContainText('Finn');
  await ready(friend);
  await expect(friend.locator('.tb-status')).toHaveText(/^You’re ready\. Starting in \d+ seconds?\.$/);
  await expect(host.locator('.tb-status')).toHaveText(/^Finn is ready\. Starting in \d+ seconds?\.$/);
  // Hana never says she's ready: when the countdown runs out the game starts, and she's given a
  // seat, across from Finn, who kept the one he picked.
  for (const p of [host, friend]) await expect(p.locator('#game')).toHaveAttribute('data-view', 'hearts', { timeout: 20_000 });
  await expect(host.locator('.ct-hand .card')).toHaveCount(13);
  await expect(host.locator('#hearts-view .ct-pos-2')).toContainText('Finn');
  await expect(host.locator('#chat-log')).toContainText('Hearts is starting.');
  await friend.context().close();
});

test('a choice for the whole table starts the countdown again; Change game ends it', async ({ page: host, browser }) => {
  const code = await createTable(host, 'Hana', 'dominoes');
  const friend = await newPlayer(browser, host);
  await joinByInvite(friend, code, 'Finn');
  await ready(host);
  const status = friend.locator('.tb-status');
  // (The server checks it once a second, never early: with 3 seconds showing, at least 2 are left.)
  await expect(status).toHaveText(/Starting in [23] seconds\.$/, { timeout: 15_000 });
  await friend.locator('[data-players="3"]').click();
  await expect(status).toHaveText(/^Hana is ready\. Starting in ([4-9]|\d\d) seconds\.$/);
  await expect(host.locator('.tb-go [data-act="unready"]')).toBeVisible();

  // Change game ends it: back on Game Setup later, nobody is ready and nothing is counting down.
  await friend.locator('[data-act="change"]').click();
  for (const p of [host, friend]) await expect(p.locator('#lobby-view')).toHaveAttribute('data-page', 'choice');
  await pickGame(host, 'dominoes');
  await expect(host.locator('.tb-go [data-act="ready"]')).toBeVisible();
  await expect(friend.locator('#lobby-view')).toHaveAttribute('data-page', 'setup');
  await expect(status).toHaveCount(0);
  await friend.context().close();
});
