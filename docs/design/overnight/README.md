# Overnight, 2026-12-15: design pass, code review and fixes

Nothing is committed or pushed. Everything below is in the working tree on top of 63f58f4, together with the solitaire chat's work.

## What happened

1. **Your seven changes were built:**
   - the join page without the dice or "See the games";
   - ask to swap;
   - the mic tab rule A;
   - the "Your name" sheet;
   - Surprise me;
   - New puzzle leaves nothing picked;
   - the Invite icon tab in running games. (Morning, your word: not on the pages, which have their own big Invite a friend.)
2. **impeccable critique:** two reviewers, one judging the design and one running the detector and a browser. The score is **30/40, up from 24/40 last night.**
3. **Code review:** seven reviewers covered the server, the client, Jigsaw, solitaire, layouts at 11 screen sizes, speed and security.
   - They found about 45 problems, almost all in tonight's new work.
   - Every one is fixed except the handful listed below for you.
   - Each fix has a test where one makes sense.
4. **Design polish:** 18 of the critique's findings were fixed. The rest are your calls (questions at the end).
5. **Jigsaw search:** three directions are mocked in [../jigsaw-search/README.md](../jigsaw-search/README.md).

## What changed, in plain words

**Bugs people would have hit**
- **Weak signal after a reload.** Before, a reload with a weak signal (or during a deploy) dropped you from your friends' table with no message. Now it keeps trying with "Reconnecting…".
  - While it's reconnecting, tapping Invite waits for it rather than opening a second table.
- **Phone unlock.** Unlocking your phone between games no longer rebuilds the page. Before, it lost your Jigsaw pick, closed folds and jumped to the top.
- **Photo uploads.** A photo upload survives a reconnect, which matters for an iPhone's camera.
- **Seat swaps:**
  - An ask is cleared properly after a reconnect.
  - A second quick tap no longer loses your open ask.
  - Asks and votes wait for an open sheet to close instead of sweeping it away. That covers your half-typed name, Invite and Leave.
- **Vote switches:**
  - A vote to switch games is called off if more people arrive than the new game takes. Before, the table got stuck at "starting in 0".
  - A vote ended by someone's phone dropping now runs the usual countdown, so they can come back.
- **Seats after a new tab.** A friend reopening the link in a new tab no longer shows as an empty seat to everyone else.
- **Arriving mid-game.** Friends who arrive mid-game play in the seat the table shows them.
- **Tanks.** Stepping out of Tanks hands your tank to the computer after 20 s. It used to sit there as a target.
- **Invite name typo.** Fixing a typo in Invite's "Your name" box now really renames you. Before, "Jesee" stuck.
- **Made-up names.** Made-up names ("Dealer Nugget") no longer leak into photo titles or Jigsaw's lines in Messages.
- **Jigsaw on your own.** If a puzzle can't start (a save that's gone, too many puzzles this hour), it now says so on screen. Before, nothing visible happened.
- **Solitaire** (fixed by the solitaire chat):
  - "No moves left." no longer shows when a two-step move still works.
  - The watching strip no longer sits under the tabs on small sideways phones.
  - Names in the strip follow DESIGN.md.
  - Pyramid's win says "The pyramid is cleared."

**Abuse limits** (details stay out of the repo)
- A few new messages could be repeated fast enough to fill the logs, or to pop the vote and swap sheets over and over on everyone's screen. Each now has a limit:
  - **Proposals:** at most 3 a minute. **Cancel still turns Propose on again at once, as you decided.**
  - **Swap asks:** you can ask the same person again after 15 s.
- Votes and swap asks from someone you've muted no longer open a sheet. /rules offers mute as the remedy, and now it works for these too.
- "You" and "Computer" can't be used as names, because the pages use those words.
- Nothing let anyone inject code, act for someone else or crash the server. /privacy and /rules still match the code.

**Speed**
- **Landing on a slow phone:** tonight's build had made the landing's picture much slower to show. Now it shows in **about 1.9 s**. Measured on a slow phone (1.6 Mbit/s, CPU slowed 4×) over HTTP/2, the way the real site serves it:
  - The picture is requested from the page's head on `/`, at the right size for the screen. Before, it waited for the script to draw the page.
  - The two hidden copies of it no longer download on phones and computers.
  - Game tiles show their felt's colour first. They fetch the felt sheet once the picture is in and the tile is on screen.
  - The page itself now draws 0.1–0.5 s later, with the picture already in it.
  - **Left over:** on tablet-sized screens (1024×768 and the like), one hidden copy still downloads (53–170 KB). It's a small separate fix.
- **First page's script:** 214 KB down to about 191 KB. The Jigsaw picker now loads only on Jigsaw's page.
- **Scrolling** a game's page no longer restyles the bottom strip on every frame.
- **The countdown** no longer redraws the whole page five times a second.

**Layout**
- River's page at 360 no longer scrolls sideways.
- Invite's Send button and the vote sheet's Cancel stay on screen on sideways phones.
- Notes no longer hide under Messages.
- On sideways phones, only one note shows at a time.
- The strip's corners no longer show what scrolls under them.

## Design polish (pictures: before on the left, after on the right)

**Not ready after ‹.** If you're ready and look at another game's page, the strip says so and offers Not ready (F3/F4). **Answered (afternoon):** the line stays, Not ready goes from those strips ("I think we can drop it"); it's only on the game's own page.

![Ready strip on another game's page](ready-other-A.webp)

**A wrong code** keeps you on /join with the code in the box and one honest line (F2). Before, it said "This table has closed". "Closed" now appears only when the page saw the table open.

![Wrong code](join-wrong.webp)

**The first blocked-mic tap** opens "Your mic is blocked" with Try again, Show me how and Not now, as PRODUCT.md promises (F22).

![Mic blocked](mic-blocked-A.webp)

**Jigsaw:**
- The strip names the choice: "Surprise me · about 100 pieces" or "Reef fish · 99 pieces" (F10).
- The question is "About how many pieces?" (F12).
- Your photo's dashed outline became a sky felt tile with the camera (F18). **The sky felt is my call.**

![Jigsaw picker](jigsaw-alone-surprise.webp)

**A swap** tells both people "You and Samantha swapped seats." (F15).

![Swap note](swap-done-A.webp)

**The Tanks win banner** sits on a laid paper plate instead of a paper glow, which DESIGN.md doesn't allow (F33).

![Tanks win](tanks-win.webp)

**Also:**
- Spades on your own says "You and a computer partner play against two computers." (F13).
- Hearts on your own says "Tap an empty seat to move there; the computer plays the rest." (F14).
- The menu's mic button follows the tab's rule A (F7).
- Footer links are 44 px tall to tap (F21).
- Placeholders meet 4.5:1 contrast (F31).
- /privacy has no lone last words (B3).
- The phone's browser bar matches the paper (B7).
- **Screen readers:**
  - The countdown and ready changes are spoken: once at the start, at 5 s, and on each change (F23).
  - A seat you can swap with says "Penny: ask to swap seats" (F24).

## Your calls

**1. "· You" on a narrow tag (F5).** DESIGN.md says "You" never adds a line and your own long name ends in "…" sooner. At 360/390, where the pencil and mic share the tag, that turns "Samantha" into "Sama… · You" (right). Before, it was "Samantha" with "· You" on a second line (left). The second line only grows the tag when Ready needs that line too.

![You on a narrow tag](two-landing-B.webp)

Keep the rule as written, or let "· You" take the second line when nothing else needs it?

**Answered (morning):** keep the cut. Recorded in DESIGN.md.

**2. The critique's bigger items:**
- **F1 (P1):** a friend who joins lands on the front page with no sign you're on Hearts. Should an invite made from a game's page land them on that page? Or should the landing show "Jesse is looking at Hearts" with Go to Hearts?
  **Answered (morning):** fine where it is; each person could be looking somewhere else.
- **F6:** error notes look like tomato buttons (see the wrong-code picture). Should they become a note under the box with ink words?
  **Answered (morning, from a comparison):** keep the tomato felt; it looks better than the note.
- **F8:** Leave table is the first and loudest thing in the menu. Should it become a plain button with tomato words?
  **Answered (morning):** moved to the bottom of the menu, tomato as before. Done.
- **F9:** on a computer, a seated game page leaves the left column empty under the clip. Should How to play move there?
  **Answered (morning):** no, keep the pages consistent.
- Smaller ones:
  - F16: Messages at 360 leaves an 85 px live strip.
  - F17: notes land on what they're about, like the swap note above.
  - F19: "Game Rules" opens "How to play".
  - F20: the "Mike" placeholder.
  - F25: a faded "invited" tag.
  - F28: empty seats outrank people.
  - F30: a line on the join page saying what Games Drawer is.
  - F33: the Tanks banner's size is off the five sizes.
  - B5: felt files over 200 KB.
  - B8: the code box's cut-in reads as a thin outline.

  **Answered (afternoon):** your word, "do your recommended unless I say otherwise". F16 Messages full width on narrow phones; F17 left as is; F19 the sheet is titled Game Rules; F20 "like Penny or Penny B"; F25 dropped (the site never knows who you invited); F28 empty seats get the small computer screen beside Computer (your idea, instead of softer ink); F30 one line on the join page from the landing's own words; F33 the banner at Heading size; B5 felts re-saved under 200 KB by eye; B8 every box you type into loses its grey rim (before/after shown), Solitaire's spots keep theirs.

**3. Solitaire (SOL-2):** Spider on a phone held sideways cuts card ranks once a column passes about 10 face-up cards. Both fixes go against your wish to keep the row across the top: move the pile to the side margins, or use smaller cards, which buys only about 2 cards. Which way?

**Answered (afternoon):** leave it. ("Cuts" meant the cards in a long run overlap so far that their corner numbers are partly hidden; the bottom card is always whole.)

**4. Jigsaw search:** directions A, B and C are in [../jigsaw-search/README.md](../jigsaw-search/README.md). Also there: the tag names, and Show more vs pages on a phone.

**5. My calls to check:**
- A friend arriving at a game you're playing alone sits across from you, not beside you.
- Votes and swap asks from someone you muted are answered for you: Keep playing, Stay here.
- The swap re-ask wait is 15 s. Proposals are capped at 3 a minute.
- A photo added before you've named yourself is titled "Photo you added".
- Tile felts load as they scroll into view, so a tile may show plain colour for a moment.
- On a sideways phone the vote sheet's Cancel sticks to the bottom. With 6 people a third row of tags peeks under it.
- At 568×320, with the red "type your name" note, Invite's Send is still partly off the screen, and the sheet scrolls.

**Answered (afternoon):** keep them all. On tile felts loading as they scroll: "I've seen this happen. I think I just need to keep an eye on it. It's definitely fine for now."

## Checks

These ran on the final tree, at about 05:45 on 2026-12-15:
- typecheck: clean.
- Unit tests: 89 files, 1,396 passed.
- Release build: built.
- Full browser suite: 197 passed, 0 failed, 53 skipped. The skips are the usual phone-only and computer-only splits.
- `package-lock.json`: unchanged.

The solitaire chat's work is in the same tree and passed with it.
