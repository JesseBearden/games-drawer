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
| `10a-change-game-spot.webp` | Game Setup (Hearts, two people): "Change game" at the top as built (A), at the end after the seats (B, on arrival and scrolled down), or beside the game's name (C). Asked 2026-12-05. |
| `10b-card-felt-jigsaw.webp` | Game Choice's card with Jigsaw's real clip, the Game Rules button kept white: the card white (as built), dove grey, or the game's own colour (sky). Asked 2026-12-05. |
| `10c-card-felt-dominoes.webp` | The same with Dominoes' clip (mint for its own colour). |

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
   name, because it names who's at the table before you join (user, 2026-12-06: "Keep the join
   page").
2. **Game Choice** (on screen: "Your table"). The only page with the clip.
   - From the top (order "C", user, 2026-12-05): the bar, the heading, the name tags ending in the
     + tag. "Games": compact tiles, three across, the tapped one marked with a check. Then one clip
     card, lying flat: a short clip of the game, its icon and name, two lines on how to play, who
     plays it, and a "Game Rules" button. At the bottom of the screen, a strip like Game Setup's
     ready strip, held up over the page as you scroll: the game's name and the main button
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
   name, who's here (the name tags and the + invite tag, as on Game Choice), the game's choices,
   "Pick your seat" where seats matter, then the ready strip with "I'm ready". No clip on this
   page.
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
- **Sample clips, 2026-12-05** (the user asked for Jigsaw and Dominoes "so we can get a sample of
  how this is going to look for real"). Filmed from the dev site by a script, no new installs:
  headless Chrome films the page, a Chrome page encodes H.264 (WebCodecs), and the script writes an
  ordinary MP4 with its index first, so a phone can start it at once. 960 × 540, about 10 seconds,
  fading in and out of the card's white over half a second.
  - Jigsaw (1.5 MB): Penny Pickles, 20 pieces, most already in; five pieces glide into their spots
    and snap, one stays loose (so "Finished!" and its button never show). Filmed up close: just the
    puzzle and the pieces beside it, no buttons.
  - Dominoes (1.0 MB): the first ten seconds of a hand at a sideways phone's size, filmed at 2× so
    the tiles are big and sharp: the opening double, the computers' plays and their score pops, and
    our turn (the tile lifts, the spot glows, the tile goes down). The site's mic, Messages and menu
    buttons are hidden while filming; the table's own pieces show (name tags, the Scores button,
    "Ends add up to").
  - Two ways of filming, both in the script: Chrome's screencast (smooth, but only ever at 1×) for
    Jigsaw, where the camera can be zoomed; Chrome capturing its own tab (sharp at 2×; a frame only
    when something changes) for Dominoes, whose layout is fixed by the window's size.
  - Not yet seen on an iPhone. Page weight: Jigsaw is the game picked on arrival, so Game Choice
    now downloads its 1.5 MB clip straight away.
  - The user, 2026-12-05: "Those clips look great. Go ahead and make clips for all of the other
    games as well." On the dev site (computer and phone) they saw "a subtle flash" when switching
    games on the computer. Filmed and confirmed: each tap started the new clip from its opening
    quarter second of white and half-second fade-in, so the card went old clip, white, fade-up.
    Decided (DESIGN.md section 1, the clip bullet): a tap cuts straight to the new clip once it's
    playing, past its fade; the fade only shows where a clip loops and when the page first appears.
  - The card games, filmed like Dominoes (sideways phone at 2×, a few tricks or a round in):
    Hearts (0.6 MB: the queen of spades dumped for 13, hearts broken, our ace of hearts goes on a
    diamond trick), Spades (0.6 MB: a computer trumps with the 5♠; our 2♣ goes under an ace near
    the end), Three Thirteen (0.4 MB: round 3, 5s wild; we draw a wild that joins a meld of 8s and
    throw the 9♥). At a phone's card width the cards read well as shapes, but the writing (corner
    ranks, "Bid 3 · 1 won", "Left over") is only 6 to 9 px tall: sharp, small. Three Thirteen's
    computers move with no animation (a pile count ticks, the discard changes), so its clip is
    stiller than the others; that's how the game looks. A card coming in from the right player
    slides over the "♥ broken" mark for a moment, on the table itself too.
  - Mahjong (0.4 MB), sideways phone at 2× (its biggest tiles; a computer's window shows the whole
    wall, tiles a third smaller): three computers discard around us, we draw and discard, no
    points, no claim calls. Hand tiles come out about 13 px wide in the card: tiles, not
    characters. Our flower tile under the "Ann" tag is half cut off at the bottom; the sideways
    design does that itself at 720 × 405, so it may be a layout bug to look at.
  - River Game (1.1 MB), filmed at 1× by screencast for smooth boats: a helper boat, Rosie, joins
    so two boats pick up litter (6 and 5 pieces), no end screen. Boats about 22 px in the card;
    the "You" and "Rosie" labels can't be read at that size. Its look was being changed while it
    was filmed; if it changes again, refilm with `npm run clips -- river`. Refilmed 2026-12-06 at
    the user's ask, for River's new look (a kayak and a swan with paddlers in them, new litter):
    1.2 MB, first take, both boats picking up litter.
  - Tanks (1.0 MB), at 2×, camera held still, the game's own buttons hidden: Ann's tank aims and
    fires, the shell lands on the neighbour's hill (explosion, crater, the tank slides in), a
    computer's shell lands next to Ann, the neighbour fires again. The script needs the dev build
    (it aims with the game's own physics) and starts new tables until the shots line up, so a run
    takes a few minutes.
  - The switch, built: the new clip waits under the old one from 0.8 s in (`CLIP_LEAD` in
    lobby.ts; the filming script refuses a clip whose opening runs past it) and cuts in once it's
    playing, within 2 s or it shows the still; taps that are overtaken drop their download. Checked
    by filming the card through all eight games with quick double-taps: no white frame anywhere.
    Arrival, built after: the clip's spot is the card's white until the clip fades up (no still
    first, which had shown for a moment before the white); the still shows only if the clip won't
    play or isn't playing in 2 s, and a clip that starts after the still cuts in. On a slow line
    (1 Mbit/s) the old clip can stay about 4 s before the new one cuts in.
    On a computer 1280 × 900, the "Play Tanks" strip covers the bottom 45 px of the clip until you
    scroll.
  - In the repo since 2026-12-05: `npm run clips -- <game>` (scripts/clips, one scenario file per
    game; its header says how to add a game), with a unit test that games marked `clip: true` and
    the files in `packages/client/public/clips` match.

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

## Built 2026-12-05

Game Choice (order C), Game Setup and the 15-second countdown, on `game-choice-setup`. The agent's
choices, not yet seen by the user: the strip's second line is the game's players line from
`games.ts` ("4 seats · computers fill in"; "bots" became "computers", and Three Thirteen's became
"2 to 4 players"); until a game's clip exists (`clip` in `games.ts`), its rectangle shows the
game's felt with its icon; the menu's Game Rules between games shows the game on the page; a tile
tap makes no sound, Play makes the join sound; new Messages lines "X started Tanks.", "Hearts is
starting." (the count ran out) and "X went back to pick another game."; `/tanks` opens on Game
Choice showing Tanks. River Game got a Game Setup page (its round length lives there).

Found once built (pictures `31` to `33` in the scratch `build` folder, not in the repo):

- Game Setup without name tags: invite, who's here and who's on the mic are only in the menu;
  in seated games, people who haven't sat down aren't shown anywhere; Jigsaw's Game Setup is
  nearly empty (Change game, the heading, the strip).
- On a phone held sideways the strip takes about a third of the screen and covers the first row
  of games (and on Game Setup, the choices).
- The white Game Rules button lies on the white card ("a piece shouldn't lie on its own colour"
  is a habit, decided on purpose or not).
- Game icon sizes (44 on tiles and Game Setup's heading, 36 in the card, 88 in the clip's
  placeholder) aren't on any list in DESIGN.md.

The user's answers (2026-12-05), and what was built from them the same day:

- Game Setup gets the name tags and the + invite tag, under the game's heading: built. People who
  haven't sat down show, and Jigsaw's Game Setup is no longer nearly empty.
- "It starts as soon as you're ready" goes, and the strips lose their second line at every size:
  built. The Play strip is the game's name and Play; the ready strip the game's name and I'm ready.
  The countdown line shows only while it counts ("Bo is ready. Starting in 14 seconds.", wrapping
  to two lines on a phone), and "Starting…" once everyone is ready.
- Who plays a game goes in the card under its description: built, at Note size (15) in soft ink,
  6 px under the description. "computers fill in" became "computer players fill in" (user: "I
  might try 'Computer players fill in'"). Three Thirteen's "2 to 4 players" stays.
- Icon sizes: fine as listed (DESIGN.md section 1); the clip's placeholder icon is now a fixed
  88 × 88.
- New Messages lines and River Game's Game Setup page: "great". River Game will need computer
  players one day, and with them a number-of-players setting.
- Sideways phone, after the change: the strip is about 84 px of 360 (was a third); it still covers
  the first row of games on arrival, and the bottom of the name tags on Game Setup.

## The user's answers (2026-12-06)

- Change game: first "Lets try it beside" (mock C in `10a`). Built, it didn't fit beside the
  longer names on an upright phone ("Three Thirteen" and "River Game"; "Dominoes" at 360 px),
  so I mocked always-under-the-name and then, at the user's ask, at the bottom of the page. The
  user: "I think put it at the bottom, but make it the full width like it was before." In
  DESIGN.md's Game Setup line.
- Jigsaw's Game Setup is its puzzle picker (user, browsing the dev site: "Jigsaw is setup
  incorrectly. The 'Game Setup' page should be the page where you pick the puzzle. I'm inclined
  to say take that entire UI and put it in the game setup. The puzzle doesn't need everyone to
  say ready as it kind of just flows."). No I'm ready or countdown; Start puzzle starts it for
  everyone. Browsing stays each person's own (my call, as before). Built 2026-12-06: the picker
  stays in the game (`setup: 'game'` in games.ts), dressed as a Game Setup: heading, who's here
  with the +, Continue a puzzle, How many pieces?, Choose a puzzle, the picked puzzle's line,
  Change game, and the strip "Jigsaw" with Start puzzle. `/jigsaw` opens on it; Change game there
  takes everyone back to Game Choice. Left as they were, to look at later: at 360 px the six
  piece counts wrap ("500" on a second row; a 6 px gap instead of 8 would fit them), and they're
  still Jigsaw's round pills rather than the buttons "How many players?" uses.
- The clip card stays white: "White sounds great". Nothing to change.
- "Ready" stays on both the name tag and the seat (each with the word and a check mark), as built.
  Shown a picture of the two, the user said: "Oh, those two spots are fine. I like the
  consistency".

## Still open

- The sample clips: how they look in the card, on a phone; the Dominoes clip shows the table's own
  Scores button; whether a 1.5 MB download on arrival at Game Choice is all right on mobile data.
- Parked, not for now: a "roulette" when people pick different games.
