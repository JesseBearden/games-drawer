# One page for a game: its page and Game Setup together

Decided with the user on 2026-12-14, from the pictures in this folder:

- `today.webp`: the two screens as they were.
- `merge-a.webp`: the option picked.
- `merge-b.webp`: the option not picked (no seat picking).
- `jigsaw-phone.webp` and `jigsaw-wide.webp`: Jigsaw's page with its puzzle picker folded in.

## Why

A game's page (`/hearts`) and its Game Setup were "kind of one and the same outside of the second one needing everyone's input". On Game Setup, ‹ and the Switch game button also did the same thing: both took the whole table back to choosing.

## What changes

**One page, before and after.**
- A game's page is the same page whether you're looking on your own or the table has picked it: the name, the clip, the tagline, How to play, its choices, Who's here, and the strip.
- There's no separate Game Setup any more.
- The user OK'd keeping the clip on the shared page. This replaces the 2026-11-30 "no clip on Game Setup".

**Play <game> with everyone is one tap.**
- It picks the game for the table, counts as your I'm ready, and starts the countdown (READY_COUNTDOWN_MS, 15 seconds) straight away.
- Everyone else at the table is brought to that page. Their strip says who's ready and how long is left, with I'm ready.
- Those 15 seconds are their time to pick a seat. The game starts when the countdown runs out, or sooner once everyone is ready.

**Who's here is the table** (games with seats: Hearts, Spades, Three Thirteen, Dominoes, Mahjong).
- The people tags and the seat ring were the same information twice, so the ring is now Who's here. There's no "Pick your seat" heading.
- **Everyone has a seat as they arrive, across from each other first:** the order 0, 2, 1, 3, so two people face each other.
  - Seats belong to the table, not the game: they stay from game to game.
  - A person who leaves frees their seat.
  - (In Spades, two people across from each other are partners.)
- Each seat shows its person in their own felt, with the ready check, the talking ripple and the mic mark, as name tags do.
- An empty seat says **Computer**, with "Tap to sit" under it. Tapping it moves you there. "Computer" is a word-list addition.
- **+ Invite a friend** comes after the table. Then one line: "Everyone has a seat. Tap an empty one to move there; the computer plays the rest."
- **The ring is drawn from your own seat** (you at the bottom, as in the game itself). This was suggested with the plan; the user can change it from the pictures.

Games without seats (Jigsaw, River Game, Tanks, Klondike, Spider, FreeCell) keep Who's here as name tags, with the ready check on them.

**Jigsaw's puzzle picker is part of Jigsaw's page too.** The user asked for this on 2026-12-14. Pictures: `jigsaw-phone.webp` and `jigsaw-wide.webp`.
- There's no separate picker screen any more. Jigsaw's page holds, after How to play:
  - Continue a puzzle (when you have one saved).
  - How many pieces?
  - Choose a puzzle (Your photo and the pictures).
  - The line about the picked puzzle (its pieces and its credit).
  - The strip, with **Start puzzle**.
- **On a phone**, Who's here comes before the picker (after How to play). There are about 60 pictures, and below them, Who's here and Invite would be buried.
- **On a computer**, the picker sits in the right column, like other games' choices. The clip and Who's here stay on the left, and the strip stays at the bottom of the window as you scroll the pictures.
- **On your own**, Start puzzle starts it at once: one tap, where it used to be Start Jigsaw and then Start puzzle.
- **With friends**, the button is "Play Jigsaw with everyone". The user confirmed (2026-12-14) that it works like every other game:
  - It picks the puzzle you chose and starts the 15-second countdown.
  - Everyone is brought to Jigsaw's page with the pictures in view, the picked one marked.
  - Anyone can change the picture or the pieces in those seconds; the picker already says "Anyone at the table can pick". A change doesn't restart the countdown.
  - I'm ready starts it sooner.
- The picker's code (pictures, your own photo, saved puzzles, the table's pick) moves from `jigsawView.ts`'s `renderSetup` to Jigsaw's page in `lobby.ts`, or is shared by both. Its privacy promises stay as they are: your photo is seen only at the table and deleted when the table closes, and saved puzzles live in your own browser, as now.

**Brought to the page from somewhere else.** When someone else's Play <game> with everyone brings you here, the page opens with the seats in view: on a phone it scrolls so the table and the strip can both be seen. Those seconds are for picking a seat. Opening the page yourself starts at the top as usual.

**On a computer (the wide layout, docs/design/wide).**
- The table sits in the **right column**, between the options and the Start strip, not on the left under the clip.
- In the user's words, it "stays in the right column probably over the left in the split view", so check this in pictures.
- The left column then holds the clip, and Who's here for games without seats.

**‹ is the only way back.**
- The Switch game button goes.
- ‹ takes only you back to the games, as it does everywhere else. The table's pick and the countdown carry on. The landing shows a strip to go back to <game>, like the one for a running game you stepped out of.
- Before the game starts, anyone can open another game's page and press Play <game> with everyone. That moves the table to it, with ready and the countdown starting over and the seats kept. It needs no vote: the vote is only for switching a game that's running.

## Unchanged

- The vote to switch a running game.
- Back to <game> / Propose <game>.
- The 20 seconds before a computer takes a stepped-out seat.
- Tanks going straight in.
- The Solitaire addresses going straight into the game.

## Built (2026-12-14)

- **Seats:** `seatForNewcomer` (`games.ts`) gives the next seat in the order 0, 2, 1, 3; the room
  seats people as they arrive and frees a seat when they leave. Someone past four waits as a tag
  under the table and gets the next seat that frees. Seats carry over from game to game. A seat
  tap is the same `sit` message as before, now on the game's page.
- **Play is ready:** `pick` carries the page's choices; the server sets them, marks the picker
  ready and starts the countdown. It never starts the game on its own, even when everyone is
  already ready, so the countdown always shows. On your own, Start is still `start`.
- **Re-pick:** picking another game before the start moves the table there, keeps the seats, and
  clears ready (the new picker is ready).
- **‹** calls `goTo(null)` for you alone. The landing and other games' pages show **Back to
  <game>** for the picked game; another game's page has it beside Play <game> with everyone.
- **Jigsaw:** the picker is `jigsawPicker.ts`, on Jigsaw's page. Saved puzzles are looked up by a
  plain `GET /api/puzzles?ids=…` (at most 30 ids, 20 asks a minute), and the table's photos come
  in a `photos` message, so the picker works before any game starts. Play Jigsaw with everyone
  sends the puzzle with the pick; `puzzle` changes it during the countdown without restarting
  it. A puzzle too big for its picture is cut down to the most it allows. New puzzle in the menu
  brings everyone back to Jigsaw's page with the last puzzle still marked.
- `PROTOCOL_VERSION` 6.
