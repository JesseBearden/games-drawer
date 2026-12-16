# The way in: land at your own table

Plan and decisions for a new way into the site, worked out with the user on 2026-12-14 on the
branch `design-refresh`. It's built (below), and `DESIGN.md` ("At the table") and `README.md` ("How
a table works") now describe it.

**Why (user, 2026-12-14):** most people come in and play on their own. Today they type a name and
choose the mic before they see a single game. Instead, people land right among the games and can get
moving at once. The name and the mic wait until they're needed: when you invite someone, and when
someone arrives. "If people just want to check out the site, they're likely not inviting friends."

This came out of a design review (Impeccable's critique, 2026-12-14, 24/40). Its biggest finding was
that the way in shows none of the games and none of the people. That review is kept in
`packages/client/.impeccable/critique/` on this branch.

## Built (2026-12-14)

On this branch, not yet committed or on the site:

- **The landing** as agreed: Join a friend in the corner, the picture and the welcome,
  Your table (your tag says You, then + Invite a friend), the games, and the links. No table opens
  on the server until Start or Invite.
- **A game's page for every game:** the ‹ tab, the name in words, the card, How to play in a fold,
  the choices most people change, who's here, and the strip: Start on your own, Play … with
  everyone with friends, which takes the whole table to Game Setup (since 2026-12-14 the game's
  own page: one page per game, `docs/design/one-page/`). Solitaire, Spider and FreeCell
  still go straight in from their addresses.
- **Invite:** your name only while you have none, their name (Optional), Send the invite, and the
  code with Copy (it waits for your name), to type at `/join`.
- **Names:** a made-up name until you choose one, shown to you as You. It never reaches anyone: no
  invite from it, the join page says the table has closed, no lines in Messages name it, and a
  game's lines about it aren't kept for whoever comes later.
- **When the first friend arrives:** the sheet (once per table), then the mic tab and Messages.
- **Leaving:** Leave table is hidden while you're alone and asks first; leaving friends takes you to
  the landing.
- **Switching games by vote** (from Later, below): stepping out, Back to Hearts, Propose, the vote
  sheet and its sky pie, the count, Cancel (tapping outside your own is Cancel too), and the
  minute's wait.
- **Nothing shows beneath the strip** at the bottom of a page.
- The landing’s welcome (user, 2026-12-14): the title stays **Play a game together.** (“I want it to still say ‘Play a game together.’ and then the updated text below it”), then “From across the couch or across the country. Share a link and catch up over a game with built-in voice chat. It’s free: no apps, no logins, no ads.” (“It’s free” was my addition, which the user took: “no ads” alone can read as paid). The same words are the search description (`index.html`); link previews keep theirs (“Tap to join”, for the person invited), and so does the share picture.
- The words: `README.md`, the FAQ, `DESIGN.md`; the unit tests and the browser tests.

**Still open:**

- The seat choice for someone arriving mid-game (on hold).
- Maybe a line under Your table.
- The table cap's new number, or what it counts.
- The countdown's length for each game.
- Each game's rarer options, in a second fold.
- An Invite button at the top that stays, during games too.
- A new way to list the games.

## The pages

### Landing (`/`)

From the top (user's sketch, 2026-12-14):

1. **Games Drawer** at the top left, with a **Join a friend** tab hanging in the top-right corner
   beside it, going to `/join` (user: "Join a friend at the top is great actually", and it mustn't
   push the title down).
2. The hero picture and a short description of what the site is. Not "Your table" first: for
   someone new, this is the front page. The words in the pictures were placeholders; the user
   wrote them on 2026-12-14 (see the list above).
3. **The table:** your own tag and the **+ Invite a friend** tag (user: "Invite a friend maybe? Or
   Add a friend"). Inviting people stays up near the top on purpose: "Our main goal for the site is
   still getting people to play together." No line of explanation under "Your table" for now (user:
   "some explanation might be a good idea, I'll think on that later").
4. **The games.** Tap one to go to its page.
5. The footer links (Privacy, House rules, FAQ).

No menu tab on the landing (user: "It feels out of place and I'm not sure there's anything to hide
there"). Alone, the menu holds nothing you need there: no game, nothing to leave, and the links are in
the footer. Proposed: the menu tab comes back once a game starts or a friend arrives, when Leave table,
sounds and people's volumes matter.

"+ Invite a friend" fits a tag on a 390-wide phone with a smaller + (22) and the name tags' type
size. On the narrowest phones (360 wide) it's a few pixels too long, so there it would lose the +.

No table opens on the server yet. Looking around costs nothing: no table slot, no "table opened"
in the logs, no idle warning.

### A game's page (`/hearts`, `/jigsaw`…)

Every game gets one, even a game with nothing to set up; those pages are just shorter (user,
2026-12-14). This is now the page with the clip, not the landing.

- The game's name as the title, in words only: no icon beside it (user: "It blends too much into
  the felt. Just have it say 'Hearts'").
- The clip and the short description.
- The rules, in a fold (new). Choices most people change stay in view (Spider's suits, Mahjong's
  points, Jigsaw's pieces). Rarer ones go in a second fold, so people can set the game up their way
  (user: Solitaire's draw 1 or draw 3, Dominoes' draw 5 / double 9 / double 12, Three Thirteen's).
  Those get settled game by game once the fold works.
- Seats, where the game has them; who's here, with the + Invite tag.
- At the bottom, held in view as you scroll: the main button.
- Back goes to the landing: a **‹** tab in the top-left corner, like the corner tabs (user: "It might
  just be a < button in the upper left"). When the mic tab shows, it moves over to sit beside it.

**The fold (user, 2026-12-14):** closed, a white felt button the width of the page, standing up,
with its name and a ▾. Open, it lies down as one flat piece of white felt: the name and a ▴ on top,
a score line cut in under them, then the words.

**Who moves (user, 2026-12-14: "Let's try that"):**

- **Alone:** tapping a game goes straight to its page. The main button is **Start** (computers play
  the empty seats). The real table opens on the server at that moment.
- **With friends, looking:** tapping a game opens its page for you alone. The main button is
  **Play Hearts with everyone**, and the strip says nothing else (user, 2026-12-14: no "Only you
  are looking").
- **Solitaire (Klondike, Spider, FreeCell) from its address** still goes straight into a game (user,
  2026-12-14: "I'd like the solitaire games to go straight into the game still"). The table runs
  behind the scenes, since the game is played on the server, but nothing shows it: no mic or
  Messages tab until a friend arrives. Its tile on the landing opens its page, like every game.
- **With friends, picked:** that button brings the whole table to Hearts' page, and everyone's screen
  says "Jesse picked Hearts." Seats, choices and **I'm ready** work as on Game Setup today. Back is
  Switch game, for everyone. (Replaced 2026-12-14 by one page per game, `docs/design/one-page/`:
  seats belong to the table, Play is your I'm ready, and ‹ takes only you back.)
- The countdown stays at today's 15 seconds to start. It may need to be longer for some games.

### Invite

The sheet, from the top (user, 2026-12-14):

- Heading: **Invite a friend**, as on the tag.
- **Your name**, required, only while you don't have one. Once you have a name, the whole part is
  gone (user: "If you have a name entered, it should just hide that whole section").
- **Their name**, marked **Optional** (instead of "you can leave it blank").
- **Send the invite.**
- "Or have them join you at **www.gamesdrawer.com/join** with this code:" (a link), then the code in
  a box with a **Copy** button.
- **Done.**

Until there's a name, the code box says "Add your name first" and Copy is off. Send stays blue;
tapped without a name, it points to the name box. So nothing appears or jumps while you type, and
one letter is enough (proposed; the user asked whether showing things at the first letter is fine).

There's no extra screen: the sheet itself makes sure there's a name (user asked, 2026-12-14). Inviting
also opens the table on the server, if Start hasn't already.

### Names

- Everyone starts with a made-up name (Solitaire's "Ace Pancake" kind). On your own screen your tag
  just says **You** (user: "I like the idea of showing them the wrong name so they want to change it,
  but we don't have a way to change that everywhere, so I say just 'You'").
- A made-up name never reaches a friend. The code and link come only from Invite, where your name is
  required, and the join page never shows a made-up name ("Join the table · 1 person here").
- The join page never fills in a made-up name for the person joining, either.

### When the first friend arrives

- A sheet over the dimmed page, until you choose (user: "it can have its own blue button… slightly dim
  the background until a choice is made. Start there"): **Samantha is here.**, "Turn on your mic to
  talk while you play.", a blue **Turn on mic** and **Not now**. The browser asks about the mic then,
  not at Invite (user: "I like your idea better"). Nobody has a live mic at an empty table.
- The mic tab and Messages appear then, and stay even if they leave. Messages starts closed, on
  computers too. Computer players don't count as a friend arriving.

### Joining

- `/join`: the hero, the code box ready to type, and Join. An address easy to say over the phone.
- `/r/CODE` (an invite link): the join page as today. It names who's there first and asks the name
  and the mic, because people are waiting.

### Arriving while a game is on

**Today:** someone who arrives mid-game is put in the first seat a computer is playing, within about
a second, and carries on with that computer's cards (`watchersTakeSeats`, server
`games/types.ts`). They don't choose.

**To build (user, 2026-12-14):** they choose a seat, then play at once. The new way in makes this
common: you start Hearts on your own, invite your mom, and she arrives partway through a hand.

### Leaving

- Leave table is hidden while you're alone, since there's nothing to leave.
- Leaving friends takes you to the landing.
- Leave table asks first (picked from the review).

## The server

- A table opens on the first Start or Invite, not on landing.
- Today at most 50 tables are open at once (`MAX_PRIVATE_ROOMS`). With solo play the main use, that
  cap needs raising, or changing to count what costs the server: games running, with computer
  players doing the work. "Total players" would undercount someone alone with three computers. The
  numbers come from the 2026-12-07 load test (250 mixed tables ≈ 45% on a c7g.medium).

## Built along the way: fixes from the review

These were agreed on 2026-12-14 and are built into the pages as they're made:

- Every fix that fits `DESIGN.md` as it is.
- Rule changes the user approved:
  - The invite tag has words: **+ Invite a friend** (first "+ Invite", then the longer words from the landing pictures).
  - **Leave table** asks first.
  - **Mic off by choice isn't red.**
  - **Switch game** everywhere, not "Change game".

## Pictures (2026-12-14, second round)

Made by rearranging the live site with its own pieces. Phones are 390 wide. The landing's words are
placeholders, and the Dominoes choices are only examples.

- `landing.webp`: the landing as agreed (Join a friend in the corner beside the title, no line under
  Your table), and scrolled to the games.
- `landing-computer.webp`: the landing on a computer, with Join a friend in the corner and Messages closed.
  (Later the same day the landing and the games' pages went wide on a computer with room: see
  `docs/design/wide/`. This one-column picture is still how it looks with Messages open beside it.)
- The game page pictures still show the game's icon beside its name; it's dropped (words only).
- `game-page.webp`: Hearts on your own with the ‹ tab and the folds closed, How to play open,
  Dominoes' More rules open, and with Samantha here.
  - With Samantha here your tag reads "Jesse · You", because Invite asked your name.
- `invite-and-join.webp`: the invite sheet with no name yet and with a name already set, the sheet
  when a friend arrives, and `/join`.

The first round's three fold designs (A, B, C) were dropped once the user picked "A, but with C opened".

## Open, to settle with pictures

- The fold is picked (above); it goes into `DESIGN.md` on purpose before it's built.
- Maybe a line explaining Your table.
- Whether the menu tab shows on a game's page before the game starts (proposed: only once a game starts or a friend arrives).
- The invite sheet before your name: the code box waiting with "Add your name first" (proposed).
- Arriving mid-game: what the computer does while the new person picks a seat.
- The countdown's length for each game.
- The table cap's new number, or what it counts.

## Later

- **Switching games by vote** (user, 2026-12-14; picture `vote.webp` (3b is the chosen timer); approved, to build after the arrivals).
  - **Stepping out:** Switch game in a running game with friends takes only you to the landing. The
    game goes on; your turns wait the usual 20 seconds before the computer plays them (user: playing
    them at once "is a bit too fast"). The landing's strip says "Hearts" / "Still going" with
    **Back to Hearts**. Another game's page has a two-button strip: Back to Hearts (plain) beside
    **Propose Spades** (main). Words are the user's (2026-12-14).
  - **The ask:** everyone else gets a sheet over their game: "Jesse wants to play Spades." / "This
    game of Hearts would end.", a 15-second pie of **sky blue felt** (user's pick, 2026-12-14, kept 'for now' after seeing peach, mint and butter; Tanks' real orange
    is another option if it's revisited; sky is also a
    person's tag colour, so DESIGN.md gets this use added on purpose; sunflower stays whose turn), **Okay** and Keep playing Hearts. **No answer counts
    as Okay** (user: "You might be switching games to fix a person who is leaving"). The asker counts
    as Okay; computers don't vote.
  - **Counting:** more than half of the people at the table must be Okay; a tie keeps the game (user
    agreed; two people: the other must agree, or not answer).
  - **The asker** sees "You proposed Spades" with the pie and a mark on each tag (tick Okay, cross Keep playing),
    and Cancel.
  - **Yes:** everyone lands on the Spades page to pick seats, as Play Spades with everyone does
    between games. **No:** a line above the strip, "Most want to keep playing Hearts. You can propose
    again in 48 seconds.", with Propose Spades off; the same person can propose again after
    **1 minute** (user).
  - Only while a game runs; between games Play Spades with everyone works as now.
  - Build note: a toast on a game page sits above the Start strip (today it lands on it).
- A new way to list the games: "We're getting too many games for a unique felt button on each."
- An Invite button at the top that stays, during games too.

## Order of work

1. Pictures (phone and laptop): the landing, a game's page with folds, the invite sheet, `/join`,
   and the note when a friend arrives.
2. The landing and the game pages, with no server table until Start or Invite. This is the biggest
   piece: Game Choice and Game Setup expect a live table behind them today.
3. Invite and names: "You", the name required in Invite, Copy, the `/join` note, and no made-up
   names on the join page.
4. Arrivals: Messages and the mic tab appear, the mic note, and the seat choice mid-game.
5. The table cap, the words (README, FAQ, `DESIGN.md`, a privacy-page check) and the tests.

## Solitaire on this branch

Commit 4542137 copies the Solitaire, Spider and FreeCell work from the main folder as it stood at
15:30 on 2026-12-14, before its playtest. That work is still uncommitted in the main folder:

- Anything changed there later needs copying over again.
- Before this branch goes back to `main`, the main folder's uncommitted copy has to be committed or
  cleared first.
