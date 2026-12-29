# Solitaire, Spider, FreeCell and Pyramid: design decisions

What every game shares is in [DESIGN.md](../../DESIGN.md). This file holds what is the solitaire
games' own, including the places where they depart from the shared rules on purpose.

**Solitaire** (Klondike), **Spider** and **FreeCell** (user, 2026-12-13), and **Pyramid**
(2026-12-14: "can you also add pyramid solitaire?"): a table of up to six where everyone plays
their own deal; the table is for talking. All four are under construction.

- **Names:** the tile and the strip say Solitaire, Spider, FreeCell and Pyramid; Spider's card says
  Spider Solitaire, Pyramid's Pyramid Solitaire. /solitaire and /klondike both open Solitaire.
- **Straight in:** a game's address starts a table and deals you in at once, mic off (the mic tab
  is one tap away). With no name on the device yet, it makes one of a card word and a snack
  ("Ace Pancake", `randomCardName`) and keeps it until they pick their own. Someone invited goes
  through the join page as usual. From its address a game has its first rules (below: Spider
  one suit), or goes on with the one you have saved; its page has the choices.
- **It runs on your device** (user, 2026-12-28: "Build it all"): the page deals, plays and saves
  your game, by the rules in shared/solitaire.ts and solPlay.ts (`SolPlayer` in solPlayer.ts). The
  server decides nothing: it passes on what a page says its game looks like, to anyone watching,
  and counts deals and wins. So with no service you can play, take back, win and deal again. What
  that needs comes with the game: the bank of deals (its own file, 98 KB zipped, only with these
  four), the faces, the felts of the win's sheet, and three card backs nobody has seen yet
  (solArt.ts holds them; a browser asks for a picture's file again after ten minutes, and with no
  signal that left holes). A deal with no signal picks from the backs that are here.
- **Saved after every move** (`solSaved.ts`), one place for each of the four: the cards, the
  rules it was dealt with, and up to 200 moves to take back. No time limit. **Deal again**, and
  **New game** on its page, take its place; winning clears it. Junk, a full disk or storage that's
  off is "not saved", and the game lasts as long as the page does. Nearly full, it saves fewer moves
  to take back. The saved form has a version (`SOL_SAVE_VERSION`), and each step is a whole
  board, so an update can't make a saved game come back wrong.
  - Two tabs with the same game: each looks at what's saved before it changes anything. The one
    that's behind shows the newer game first, and your next tap plays on from there.
  - On its page, a saved game gives the strip **New game** and **Rejoin your game** (the main
    one). Choices made there are for the next deal, and the page says so when they differ. Undo
    and Hints are the exceptions: they apply to the game you go back to (the hints it's given count).
  - It's only in that browser on that device. On an iPhone, Safari and the home screen icon are
    separate, Safari can clear it after about 7 days of use without a visit, and private browsing
    doesn't keep it (the user knew all this before saying yes).
- **The table behind it:** one still opens as you play, for Invite. If it closes, nothing is said
  and the next move opens another. With friends there, their row has a small chip with
  crossed-out signal bars and "Reconnecting…" while they can't be reached (the bars alone where
  the row is tight), and their tags fade. On your own nothing shows.
- **Everyone's own deal:** Deal again (in the menu, on the win sheet and on the no-moves strip)
  deals only you. Each deal has its own random card back (DESIGN.md says one per table, a new one
  each game; here every deal is its own game). Deals come from a bank the deal finder proved can
  be won (`scripts/solitaire-deals.ts`, `solitaireDeals.json`); each deal's suits are swapped
  round, so one proved deal plays as several. Solitaire has a bank for each draw and limit on trips
  through the pile (Draw 3 once through: only 2.7% of deals can be won; Draw 1 or Draw 3 with no
  limit share the first bank, as turning one can do all that turning three can), Pyramid one for
  once through (only 3.9% can be won) (`winnableSeeds`). 1000 deals in each new bank.
- **Rules agreed:** Solitaire turns three at a time with no limit on trips through the pile. No
  scores: a win goes in Messages ("Penny won Spider (2 suits)!").
- **Optional rules** (user, 2026-12-15: "Can you add some optional rules to solitaire? Draw 1 vs.
  Draw 3. Total trips through the deck. Undo: On / Off."), on each game's page under How to play,
  the way Spider's suits are (`solHtml` in lobby.ts, `solChoices.ts` in shared):
  - Solitaire: **How many cards to draw?** Draw 1 or Draw 3. **How many times through the pile?**
    No limit, 3 times or Once.
  - Pyramid: How many times through the pile? (3 times to start, as before). Spider: its suits.
  - All four, FreeCell too: **Undo** On or Off, and **Hints** Off, 1, 3, 5 or No limit a game. These are
    in the **Additional Settings** fold (user, 2026-12-28: "Let's move hint and undo into additional
    settings and make a hint limit feature that is 1, 3, 5 or infinite"; one row for on, off and how
    many is Claude's call). Closed, a line under it says what isn't the usual ("Changed: no Undo, 5
    hints.").
  - Each starts as it was before there was a choice (Draw 3, no limit; Pyramid 3 times), with
    Undo **on** (Claude's call, for the user's review: the old "no undo" was for now, and most
    people expect it) and **no limit** on hints (user, 2026-12-28: "change the default number of hints
    to unlimited"; first it was 3). From a game's address, those first rules.
  - A line under each says what it means ("Tap the pile to turn over one card at a time: the
    easier game.", "When the pile runs out, you can turn it back over twice.", "**Undo** takes
    back your last move, as many times as you like." / "Every move stands: no taking it back."). Hints
    has none (user, 2026-12-28: "It's pretty self explanatory").
  - At a table too they're **your own**, Spider's suits included (user, 2026-12-28, with each
    person at a game of their own). They stay on your page, so Messages says nothing about them;
    with friends there the page says "These are just for you. Everyone picks their own." When a
    game starts for everyone, each page deals by its own (or goes on with the game it has saved).
  - With a limit, the empty pile shows how many more times it can be turned back over: a turning
    arrow pressed into the cloth with the number inside (no number with no limit), and a plain cut
    once it can't. Before there was nothing to tell Pyramid's last time through.
- **Undo** (with it on): **Undo**, white felt in the bottom-left corner over the felt, takes back
  your last move or tap on the pile, and again, back to the deal (`SOL_UNDO_STEPS`, 200 at most).
  Everyone plays their own deal, so it only ever takes back your own move, in your own game,
  whoever else is at the table; someone watching you sees it go back. Greyed (felt.css's disabled
  look) until there's something to take back. A column under it closes up to end above it
  (`measureTools`), so no card hides behind it (on a phone on its side, Spider's first columns).
  At a win, while the game finishes itself, and with no moves left it steps out of sight but
  keeps its place, so nothing moves; the no-moves strip then has its own Undo beside Deal again.
  Not while watching someone. Nothing past a win or once it's finishing by itself.
- **Hint** (user, 2026-12-28; it replaces "no hint for now"), unless Hints is Off: a second white
  felt button beside Undo. A tap points out a good move, the card and where it goes, and never makes it. With
  nothing on the table worth doing it points to the pile. Tapped again with nothing moved, it shows
  the next best, and in the end the first again (FreeCell has just the one). It goes once you move. While it shows, tapping a card it has lifted
  sends it where the hint points (Claude's call: a tap alone would send it where it goes best, which
  can be somewhere else).
  - *How many* (user, 2026-12-28): no limit to start with. With a limit the button counts down,
    "Hint (3)", and at "Hint (0)" it's greyed, keeping its place. Each new thing it points out is one
    of them. These aren't (Claude's calls): one it's already shown you with the table just as it is
    (tapped round again, or after Undo), and finding no good moves. Undo doesn't give one back, nor
    does closing the page: how many it's given is saved with the game. A new deal has them all.
  - *How it looks* (Claude's call): the card to move, and what's on it, lifts on a band of
    sunflower and leans twice towards where it goes; that place, a card or an empty spot, lies on
    a band too. No turns here, so sunflower isn't whose turn it is; it's "this one", as on the
    card that would go out in Three Thirteen. Leaning, the card and its band pass over the place
    and its band (user, 2026-12-28), and a band does whatever its card does (user, 2026-12-28): when
    the screen changes size, when one is picked up in Pyramid, or when the place it goes shakes its
    head. A hinted card dragged and let go has its bands back once it's home. In Pyramid,
    where a lifted card is one you've picked up, it lifts only as it leans and then lies back down,
    still in its band (user, 2026-12-28: left lifted, it looked selected). With less motion asked for, it doesn't lean. A
    screen reader hears it said ("Hint: the Jack of spades onto the Queen of hearts.").
  - *Where it is:* side by side with Undo in the bottom-left corner. On a phone on its side the
    two stand one over the other, clear of the cards; Spider's ten columns reach that corner, so
    there they stay side by side, and the columns under them end above them. No card is ever
    under either (a browser test looks at all four designs). Never while watching someone.
  - *Nothing left:* the usual strip, "No moves left.", and no Hint button. When cards can still be
    moved about but none of it helps, a tap says so on the same strip: "No good moves left."
    (Claude's words).
  - *It only knows what you know* (`solSeen`): face-down cards, and the pile until it's been through
    once, are blanked out before anything looks at the table. So it can't promise a win, and the
    same table always gets the same hint, whatever's under it (a test turns the hidden cards round).
  - *How it thinks* (`solHint.ts` in shared): Solitaire and Pyramid list everything worth aiming for
    (a card turned over, one from the pile played, one home, the next card of the pile), try each in
    24 made-up deals that fit what's in view, and pick the one that can still be won in the most.
    Once everything's been seen they look for the way to win and keep to it, as FreeCell does from
    the start. Spider looks for the tidiest table it can reach (`solver/spiderPlans.ts`), and deals
    a row when nothing's tidier. The solvers are the deal finder's, moved to shared. On a Mac most
    hints are instant and the slowest took a third of a second; on a slow phone it stops at half a
    second and goes by what it has.
  - *No going round in circles:* a hint begins a plan and keeps to it while you follow it, and every
    plan ends in something that's never undone (a card turned over, gone from the pile or home, a row
    dealt) or, in Spider and FreeCell, a tidier table.
  - *How often it wins*, taking every hint from the deal on, on the site's winnable deals it wasn't
    tuned on (`scripts/solitaire-hints.ts`, 2026-12-28; 30 to 100 deals each, so give or take 10 or
    so; no game went on for ever):

    | Game | Won |
    | --- | --- |
    | FreeCell | 100% |
    | Pyramid: no limit, 3 times, once through | 97%, 93%, 27% |
    | Spider: one suit, two, four | 92%, 57%, 10% |
    | Solitaire, Draw 1: no limit, 3 times, once through | 70%, 67%, 13% |
    | Solitaire, Draw 3: no limit, 3 times, once through | 53%, 17%, 13% |
- **Words** (2026-12-15, for DESIGN.md's word list): **Draw 1** and **Draw 3** for the choice
  (not "Turn 1"); tapping the pile still turns cards over. **the pile**, and **times through the
  pile**: No limit, 3 times, Once (not trips, passes, rounds, recycles or the deck). **Undo**, with
  On and Off for the choice, and **Hints**, with Off, 1, 3, 5 and No limit; the button says
  Undo (not Take back, Go back, or an arrow on its own).
- **Playing:** tap a card to send it where it goes best (home first, then a column; Spider, a
  card of its own suit first; FreeCell, then a free cell); a card with nowhere to go gives a small
  shake. Or drag it, and what's on it, where you want. Tap the pile to turn cards over (Spider:
  to deal a row; with an empty column it says to fill it first). Once every card can just go home
  (Solitaire: the pile used up and everything face up; FreeCell: every column running downward),
  the game finishes itself, a card at a time. With nothing left that gets anywhere, a strip at
  the foot says "No moves left." with Deal again. It looks one move further than that
  (`solHasMove`, after the review of 2026-12-15 found winnable deals told to deal again): a move
  that gets nowhere by itself counts if it makes room for one that does (FreeCell, cells full: a
  card onto its twin so the one under it can move on its own; Spider: a run onto another of its
  rank so the card under it can come off a face-down one; Solitaire: a card back down off its
  foundation so one from the pile can go on it). Deal again is ignored for a moment after the last
  one, so a double tap deals once (`DEAL_GAP_MS`).
- **FreeCell runs play out** (user, 2026-12-14: "the version I'm used to playing shows each card
  moving really quickly"): a run tapped across a card at a time, as the rules count it
  (`freecellSteps`): the top cards into the free cells, the bottom one across, the rest back onto
  it; a run longer than the cells hold parks part of itself in an empty column first. 70 ms a
  card, a long run in about 1.4 s (`STEP_MS`, `RUN_MS`). Someone watching sees the same. A run you
  drag lands where you put it, without playing out; a press while one plays finishes it at once.
  None with less motion asked for.
- **Pyramid's rules** (mine, as the version most people know, Microsoft's; for the user to judge):
  take off two cards that make 13 (Ace 1, Jack 11, Queen 12), a King on its own; only a card with
  nothing lying on it can be used. The pile turns one card at a time, and only the top turned-up
  card plays; once it runs out it can be turned back over twice (three times through, unless
  another number is picked: `solTurnsLeft`). Clearing the pyramid wins, whatever is left in the pile. Tap a card to pick it up (it
  lifts), then the one that makes 13 with it; tap it again to put it down, or another to pick that
  instead. Or drag one onto the other. A King comes off with one tap. "No moves left" once no card
  free in the pyramid can ever meet one that makes 13 with it (`pyramidHasMove`). Its deals come
  from the bank too, proved by `packages/shared/src/solver/pyramid.ts` (3,000 at first; about 63% of deals
  could be won).
- **Pyramid's and FreeCell's icons** (user's picks, 2026-12-15) were drawn by Codex in the felt
  icons' style, three options each. Pyramid's is six cards stacked as the game deals them (one,
  two, three), all face up: K♥; Q♠ J♦; A♥ Q♣ J♠ (the user picked a pyramid of card backs under a
  King, then: "redo Pyramid #1, but make all cards face up"). FreeCell's is the Ace of hearts
  dropping into a blue felt pocket. The full-size originals are kept whole in `scripts/art/pyramid-icon.webp`
  and `scripts/art/freecell-icon.webp`, as River Game's is; cut out, trimmed and fitted inside 172
  px on the 176 px square like the rest. They replace Pyramid's stand-in (the phone Ace of hearts)
  and FreeCell's frames over a King, Queen and Jack (`scripts/art/future-icons/freecell-faces.webp`).
  Pyramid's tile stays on Spades' lilac (no felt left over is light enough for ink: DESIGN.md;
  user, 2026-12-14: "Lilac is fine for now").
- **Each at a game of their own** (user, 2026-12-28: "players can freely switch their own table
  between solitaire games. So I could play pyramid and Samantha could play spider. We could still
  drop in to view each other's games, but if anyone tries to move to a non solitaire game, everyone
  would need to move together."): with friends, **Switch game**, then another solitaire's page and
  **Start Spider**, moves only you, at once. No vote, no countdown, and nothing in Messages. The
  strip there is **Back to Solitaire** beside Start Spider, or New game and Rejoin your game when
  one is saved, as on your own; so the game you left is there when you go back to it. Any game
  that isn't solitaire is proposed and voted on as ever, and the sheet says "You’d leave Spider.
  Your game is saved on this device."
  - The table keeps the game it was started with: whoever joins starts there, and can then switch,
    and an invite's preview names it. Your own Rejoin, reload and Back to are for the game you were
    playing. With people at different ones, Invite's message says "We're playing solitaire."
  - The server keeps which game each person is at (`sol-game`, and `playing` in who's here). Play
    time, deals and wins count for the game they were in.
- **Watching:** with others at the table, their name tags (in their own felt) run along the top,
  each with the game they're playing under the name; tap one to watch their game as it happens,
  drawn as that game whatever you're playing (Game Rules is that game's meanwhile), and **Back to my
  game** to return. A tag is a
  button here, so it stands up (unlike name tags in other games, which lie flat). Names on the
  tags have one line, since the game has the other (`fitStrip`): Text, then Note, then "…"; on a
  phone Note to start. With four or five others on a phone the tags sit closer, so "Solitaire"
  still fits. Watching someone, the chip says **Watching**
  on a line of its own with the name under it, so the name has the chip's whole width. It isn't a
  button, so it lies flat (user, 2026-12-28), as the Reconnecting… chip does. The strip
  is never under 40 px tall on the screen (`STRIP_MIN_PX`), and on a phone on its side it sits
  between the bar's tabs, measured from table.css's `--tabs-l` and `--tabs-r` (the review,
  2026-12-15: at 568 x 320 it ran under the mic tab).
- **The board** is drawn at a fixed size for each of the card table's four designs and scaled
  to fit (`CardStage`), on olive felt (user, 2026-12-14, over the green card table): a row along the top (Solitaire: the pile, the
  turned-up cards, the four foundations; Spider: the runs put away, then the pile on the right;
  FreeCell: the four free cells, then the four foundations) and the columns under it. Pyramid has
  no columns: its seven rows each step half a card across and half a card down (`PYR_ROW`); held
  upright the pile, the turned-up card and the cards taken off are the row along the top, over the
  pyramid's ends; held sideways (and on a computer) there isn't the height for both, so the pile
  and the turned-up card stand down the left and the cards taken off on the right
  (`pyramidLayout`). On a phone
  held sideways the row starts under the bar's tabs, the cards smaller to make the room (user,
  2026-12-14: "The four blocks need to be across the top in this case, above the face up cards.
  I'd rather shrink the cards a bit than separate out the blocks"). Wherever else the game runs
  up under the tabs (a short window on its side), everything starts below them ("At a certain
  size Klondike pops up into the bar"). The cards never come nearer the sides than 16 px of the
  design (`SOL_EDGE`): on an iPhone a swipe in from the edge is Back, and dragging a card from an
  outside column almost at the edge started one; Safari has no way to turn it off. A long column
  closes up its cards to fit (`columnSteps`). Sizes are in `SPEC` and `solLayout` in
  `solitaireView.ts`.
- **Leaving, by mistake or not** (user, 2026-12-14 and 2026-12-28): the game is saved, so nothing is
  lost. The home page's **Rejoin your Solitaire game?** offers the one you last played, days later
  too, and the others wait on their own pages. If its table is still open (10 minutes with nobody
  there, `SOL_KEEP_LEFT_MS` in shared/tableTimes.ts; 5 for the other games) you're back at that
  as well, with the game as this device has it; if not, you play on your own. Friends at a table come
  first: then the button is for their game. It isn't offered while a solitaire game is open in
  another tab. Back asks **Leave your game?** with **Leave game** (Claude's call: "End" would say
  it's lost), and Leave table says "Your game is saved on this device." Both keep it.
- **Card faces** (user, 2026-12-14, from their own design): on phones (the two small designs)
  the phone face, `phoneFaceSvg`: the rank big in the top-left corner with its flat suit right
  beside it, all in the top fifth of the card, the user's papercraft suit big in the middle (a
  picture at their word, 2026-12-14; DESIGN.md), and the Jacks, Queens and
  Kings from the user's phone card art (`public/art/cards/phone`, cut by
  `scripts/phone-royals.cjs`; the whole set is kept at `scripts/art/phone-cards/`). Code draws
  the rank and suits, as for every card (DESIGN.md): "A is fine. So long as it matches". The
  "10" keeps the site font's slashed zero. On tablets and computers, every card game's usual face
  (`cardFaceSvg`), the columns spaced out so each card's corner suit shows ("separate out the
  cards a little more so you can see the suits better"). This replaced the first version's
  big-rank face (2026-12-13).
- **Backs in a column** are drawn as the card's own shape with the card's own shadow, not with
  `.felt-back`'s drop shadow: a deal can have 40 backs, and a filter each would be slow.
- **Empty places** are a card's shape cut into the cloth; a foundation's has a faint A.
- **A win:** the cards on the foundations hop one after another, then a sheet says "You won!"
  with Deal again (someone you're watching: "Penny won!"). To iterate on (user, 2026-12-13).
  Under it, "Every card is home."; Pyramid's says "The pyramid is cleared.", since its win can
  leave cards in the pile. The whole table dims behind the sheet, the strip under the tabs too,
  so no band stays bright along the top (user, 2026-12-15: on a computer "the whole screen grays
  out except the top row"; Hearts' Scores sheet does the same).
- **Tile colours** (for the user to judge): Solitaire white, Spider mist, FreeCell orange (mat
  was tried first, but ink on it is only 3.45:1).
