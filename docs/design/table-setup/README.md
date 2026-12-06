# Table set-up: mocks and decisions

Pictures and decisions for the new way of starting a table and picking a game. Work started
2026-12-05 on the branch `game-choice-setup`. `DESIGN.md` ("The table comes before the game") still
describes the flow as it is today, until each piece is built.

**Names (user, 2026-12-05).** In notes, code and talk the two pages are **Game Choice** (today's
Your table, where you pick a game) and **Game Setup** (the page after "Play <game>", where you set
choices, pick seats and get ready). What the pages say on screen doesn't change: Game Choice is still
headed "Your table".

The mocks were made on 2026-11-27 by rearranging the live page, so they show the real pieces, but no
site code was written for them.

## The pictures

| File | What it shows |
| --- | --- |
| `5a-start-flow-today.webp` | The flow as it is today: home, Start a table, Your table. |
| `5b-table-options-today.webp` | Today's Your table, with each game's options popping in at the bottom. |
| `6a-two-page-flow-mock.webp` | First mock: pick on one page, the clip and choices on a second. **Superseded.** |
| `6b-set-up-pages-mock.webp` | First mock's set-up pages. **Superseded**: Game Setup has no clip. |
| `7a-clip-on-your-table-mock.webp` | Second mock, phone. **The look to build from** (user: "Oh, I like the look"), with the changes below. |
| `7b-clip-on-your-table-laptop-mock.webp` | Second mock, Game Choice on a laptop. **Superseded**: laptops get the phone layout, centred. |
| `8-your-table-laptop-mock.webp` | Mock "D" (2026-11-30), Game Choice on a laptop. **Superseded** 2026-12-05: laptops get the phone layout, centred. |
| `9a-game-choice-order-iphone.webp` | Game Choice on an iPhone in Safari (393 × 660): three orders, on arrival and scrolled to the end. **C is the one to build from** (user, 2026-12-05). The strip's second line is a placeholder. |
| `9b-game-choice-order-small-phone.webp` | The same on a small Android phone (360 × 560). |

Where the second mock (7a) is out of date:

- It shows a Game Setup page for Tanks. Tanks gets none: Play Tanks starts the game.
- It shows the red "Turn on mic" inside the page. That one goes; the one in the menu stays.
- The clip card stands up off the felt. It should lie flat ("laid down"): it isn't a button.
- The clip shows the whole screen, the site's bar and buttons included (my suggestion, not yet
  answered: film the play area up close, so nobody tries to tap a button inside the video).
- It has seven games. River Game makes eight on the staging site.

## The stages

1. **Start a table.** Asks for a name and the mic, as today. Skipped when the name is already known:
   straight to Game Choice with the mic off. **Built 2026-12-05** (if starting fails, the page shows
   after all, with the reason). The join page (an invite link) stays even with a known
   name, because it names who's at the table before you join (my reading; asked 2026-12-05).
2. **Game Choice** (on screen: "Your table"). The only page with the clip.
   - From the top (order "C", user, 2026-12-05): the bar, the heading, the name tags ending in the
     + tag. "Games": compact tiles, three across, the tapped one marked with a check. Then one clip
     card, lying flat: a short clip of the game, its icon and name, two lines on how to play, and a
     "Game Rules" button. At the bottom of the screen, a strip like Game Setup's ready strip, held up
     over the page as you scroll: the game's name, a short line, and the main button
     "Play <game>".
   - Why: tapping a tile above changes what's below it, and Play is on screen at every size, so
     getting back into a game is two taps. The cost, measured: the clip sits under the tiles and
     needs a scroll to watch; on a 360 × 560 phone the strip covers half of the second row of tiles.
     Turned down: the card first (A, as mocked: no tiles show on arrival on a small phone) and the
     games first with Play in the card (B: the card starts below the screen). Pictures: `9a` and
     `9b`.
   - Tapping a tile changes only your own clip card. Browsing is yours alone.
   - A game is always selected, so the card never pops in. Jigsaw by default.
3. **Game Setup**, after anyone taps "Play <game>". Everyone at the table moves there together, and
   someone who joins during it lands on the same page. A "Change game" button, the game's icon and
   name, the game's choices, "Pick your seat" where seats matter, then the ready strip with
   "I'm ready". No clip on this page.
   - Games with choices or seats get this page: Jigsaw, Dominoes, Hearts, Spades, Three Thirteen and
     Mahjong. Tanks does not. (River Game: not decided.)
   - Countdown: about 15 seconds, starting when the first person taps I'm ready. Anyone who hasn't
     tapped gets a seat (or whatever is unset) given to them, and the game starts. This replaces
     waiting for everyone. Change game cancels it. Changing a choice the whole table shares starts it
     again from the top.
4. **The game.**

**Every screen size:** on tablets and computers both pages are the phone layout in a centred column
(user, 2026-12-05: "That keeps things consistent and easy"). On a phone held sideways both pages
simply scroll.

## The clips

- Video, not gif: about 10 seconds, silent, with a small fade out and in as it loops.
- Made by us, by a script in the repo, so that adding a game includes making its clip (user,
  2026-12-05: a repeatable process). Each clip comes with a still, shown when a phone won't play
  video on its own (an iPhone in Low Power Mode) or the "reduce motion" setting is on.
- Served from our own server, like the felt and the sounds. S3 was considered (2026-12-05): it would
  keep the privacy page true (only Amazon Web Services is involved) but saves nothing and adds a
  public bucket, an upload step and a second address. When CloudFront is turned on, the clips are
  cached with everything else.
- Our server answers byte-range requests (206), which iPhone Safari needs to play video at all,
  sends `.mp4` as video, and lets a browser keep a clip for a day (built 2026-12-05). Caddy and the
  site's security header needed no change.
- How a clip sits: DESIGN.md says pictures are cut out and sit straight on the page, never in a box
  or cropped, and a clip is always a rectangle. So it has its own rule, in DESIGN.md section 1
  (user, 2026-12-05: "You can add the clip rule. We'll see how it looks in real life"): a
  rectangle with the 12 px corner, lying flat in its card, no frame.

## Decided

2026-11-27 (user):

- Skip Start a table when the name is known.
- The clip sits on Game Choice, "so you could click through them quickly".
- When one person picks, everyone moves together: "the team should stick together".
- The countdown, because "I've had a few people drift off at that point".
- No Game Setup page for Tanks: it's an ongoing game, and fine if someone jumps in after.

2026-11-30 (user, in the MacBook session):

- Changing a table-wide choice on Game Setup resets the countdown.
- Clips are video, not gif: about 10 seconds, with a small fade out and in as it loops.
- The clip is on Game Choice only, never on Game Setup: "I actually think we only need the video on
  the game choice screen ... Same goes for portrait. no video on the second screen."
- "Game Rules" shows the same as the menu's Game Rules. The instructions and rules will be looked at
  again later; they stay as they are for now.
- The red mic ask inside the page is removed for now. The one in the menu stays.
- Someone who joins during Game Setup or the countdown lands where everyone else is.

2026-12-05 (user):

- The pages are called Game Choice and Game Setup; their on-screen words don't change.
- Tablets and computers get the phone layout, centred, on both pages (mock "D" and 7b dropped).
  Phones held sideways scroll.
- The clip card lies flat: by DESIGN.md only buttons stand up.
- We make the clips ourselves, with a repeatable process.
- The red mic ask going away is fine.
- Game Choice on a phone is order C: the games first, then the clip card, with "Play <game>" in a
  strip at the bottom of the screen.
- A clip is a rectangle with the 12 px corner, flat in its card, no frame (DESIGN.md section 1), to
  be looked at again once real clips exist.

## Still open

- What the Play strip's second line says (the pictures use "For 4. The computer plays any empty
  seat." as a placeholder).
- What the clips film: the whole screen or the play area up close.
- Whether River Game gets a Game Setup page.
- Parked, not for now: a "roulette" when people pick different games.
