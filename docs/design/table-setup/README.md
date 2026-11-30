# Table set-up: mocks and decisions

Pictures and decisions for the new way of starting a table and picking a game. Nothing here is built
yet. It comes after the remaining card games move to the fixed table. `DESIGN.md` ("The table comes
before the game") still describes the flow as it is today.

The mocks were made on 2026-11-27 by rearranging the live page, so they show the real pieces, but no
site code was written for them.

## The pictures

| File | What it shows |
| --- | --- |
| `5a-start-flow-today.webp` | The flow as it is today: home, Start a table, Your table. |
| `5b-table-options-today.webp` | Today's Your table, with each game's options popping in at the bottom. |
| `6a-two-page-flow-mock.webp` | First mock: pick on one page, the clip and choices on a second. **Superseded.** |
| `6b-set-up-pages-mock.webp` | First mock's set-up pages. **Superseded**: the get-ready page below has no clip. |
| `7a-clip-on-your-table-mock.webp` | Second mock, phone. **The one to build from** (user: "Oh, I like the look"). |
| `7b-clip-on-your-table-laptop-mock.webp` | Second mock, Your table on a laptop. **Superseded** by `8`. |
| `8-your-table-laptop-mock.webp` | Mock "D" (2026-11-30, drawn in the MacBook session), Your table on a laptop, 1280 × 800 with Messages open. **The one to build from** on a laptop. Mahjong's clip is a still. |

Where the second mock is out of date:

- It shows a get-ready page for Tanks. Tanks gets none: Play Tanks starts the game.
- It shows the red "Turn on mic" inside the page. That one goes for now; the one in the menu stays.
- Its laptop picture (7b) puts the clip card beside the tiles. The laptop layout decided on
  2026-11-30 is different: see `8-your-table-laptop-mock.webp`.

## The stages

1. **Start a table.** Asks for a name and the mic, as today. Skipped when the name is already known:
   straight to Your table with the mic off.
2. **Your table.** The only page with the clip.
   - On a phone: the bar, the heading, the name tags ending in the + tag. Then one clip card: a
     short clip of the game, its icon and name, two lines on how to play, a main button
     "Play <game>" and a "Game Rules" button. Under it, "Games": compact tiles, three across, the
     tapped one marked with a check.
   - On a laptop: the bar, "Your table", the line under it, and the name tags with +. Then "Games":
     all seven as square tiles in one row (icon over name), the picked one with the check. Under the
     tiles, one wide white card: the clip on the left (16:9), and on the right the game's icon and
     name, two lines on how to play, "Play <game>" (main, big) and "Game Rules" (plain, big),
     stacked. It fits in 1280 × 800 with Messages open.
   - Tapping a tile changes only your own clip card. Browsing is yours alone.
   - A game is always selected, so the card never pops in. Jigsaw by default.
3. **Get ready**, after anyone taps "Play <game>". Everyone at the table moves there together, and
   someone who joins during it lands on the same page. A "Change game" button, the game's icon and
   name, the game's choices, "Pick your seat" where seats matter, then the ready strip with
   "I'm ready". No clip on this page, on a phone or a laptop.
   - On a laptop it is taken to be the phone layout in the centred column, unless the user says
     otherwise. (The MacBook session's reading, not the user's words.)
   - Games with choices or seats get this page: Jigsaw, Dominoes, Hearts, Spades, Three Thirteen and
     Mahjong. Tanks does not.
   - Countdown: about 15 seconds, starting when the first person taps I'm ready. Anyone who hasn't
     tapped gets a seat (or whatever is unset) given to them, and the game starts. This replaces
     waiting for everyone. Change game cancels it. Changing a choice the whole table shares starts it
     again from the top.
4. **The game.**

## Decided

2026-11-27 (user):

- Skip Start a table when the name is known.
- The clip sits on Your table, "so you could click through them quickly".
- When one person picks, everyone moves together: "the team should stick together".
- The countdown, because "I've had a few people drift off at that point".
- No get-ready page for Tanks: it's an ongoing game, and fine if someone jumps in after.

2026-11-30 (user, in the MacBook session):

- Changing a table-wide choice on the get-ready page resets the countdown.
- Clips are video, not gif: about 10 seconds, with a small fade out and in as it loops.
- The clip is on the game-choice screen (Your table) only, never on the get-ready page: "I actually
  think we only need the video on the game choice screen ... Same goes for portrait. no video on
  the second screen."
- Laptop Your table is mock "D": the games in one row, and under them one wide card with the clip on
  the left and the game's name, blurb and buttons on the right (see The stages).
- Turned down: the games on the left with the clip card on the right, and any get-ready page with a
  clip.
- "Game Rules" shows the same as the menu's Game Rules. The instructions and rules will be looked at
  again later; they stay as they are for now.
- The red mic ask inside the page is removed for now. The one in the menu stays.
- Someone who joins during the get-ready page or the countdown lands where everyone else is.

## Still open

- The clips themselves: none exist yet. They must be served from the site itself, because `/privacy`
  says the browser contacts nobody else.
- Parked, not for now: a "roulette" when people pick different games.
