# Optional rules

Proposals from 2026-12-15, for the user to pick from. **On 2026-12-28 the user picked ten, and they're
built**, in a fold called **Additional Settings** (the user's name for it, first Additional Rules) on each game's page:

| Game | Rule | Choices (today's rule, the default, in bold) |
| --- | --- | --- |
| Hearts | How long? | 50 points / **100 points** |
| Hearts | Passing | **Pass 3 cards** / No passing |
| Hearts | If someone shoots the moon | **Others get 26** / They lose 26 |
| Spades | How long? | 250 points / **500 points** |
| Spades | Bags | **10 cost 100** / No penalty |
| Spades | Nil | **On** / Off |
| Dominoes | How long? | 100 points / 150 points / **250 points** |
| Dominoes | When nothing fits (2 or 3 players) | **Draw until you can play** / Draw 1 / Pass (Draw 1 was added later that day: user) |
| Dominoes | Passing your turn | **By itself** / Tap Pass |
| Three Thirteen | Jokers | **With jokers** / No jokers |

Everything else below is still only an idea: not picked, not built. How good the computers are (Easy, Medium
or Hard in every game) was built the same day: [computer-levels.md](computer-levels.md).
Solitaire's own options (Draw 1 / Draw 3, times through the pile, Undo) are being built separately; see
[solitaire.md](solitaire.md).

## How a choice looks

- **It works like Spider's suits and Mahjong's Game type do today.** A question as the heading, a row of
  buttons with the chosen one in cobalt, and one line under them saying what it means.
- **Choices belong to the table.** Anyone can change them before the start, and a change restarts the
  countdown, as it does now.
- **The default is always today's rule.** Nobody's game changes unless someone taps.
- **A choice that only matters sometimes only shows then.** River Game's "How long a round?" already works
  this way: it only shows with 2 or more players.
- **A page with more than two choices gets long on a phone.** Suggestion: show the most-changed choice
  openly and put the rest in a closed fold, like How to play. **Decided** (user, 2026-12-28): all ten go in
  one closed fold, **Additional Settings**. How many players and how good the computers are stay outside it. A
  line under the closed fold says what's been changed (DESIGN.md, At the table).
- **Never call them "House rules".** That is the name of the /rules page about behaving at the table.

## How the ten are built

- `packages/shared/src/tableRules.ts`: each game's rules, their usual values and what they can be. Each
  round class takes them (last, and the usual ones if left out), and the computers read them off the round.
- One message, `{ t: 'rule', game, rule, value }`, changes one of them at the table. `GameChoices.rules` and
  `TableSetup.rules` carry a game's whole set.
- `packages/server/src/room.ts` keeps each game's own set for its next game, as it does the level.
  So does each page (`packages/client/src/choices.ts`), as whoever picks a game sends their page's choices with it.
  `ruleLines.ts` has what Messages says.
- `packages/client/src/rulesChoice.ts`: the fold's words and the closed fold's line. `gameRules.ts`: At this
  table, and the rest of each game's rules, written from the rules it's given (user, 2026-12-28), so a new
  option changes the sentences it touches there too (`gameRules.test.ts` fails if it doesn't).
- **Another option for one of these four games** goes in those files, and in the game and its computers.

## Groundwork (once per game, Medium)

This is what Spider's suits took. It's needed for each game that has no choices yet: Hearts, Spades and
Tanks. Dominoes and Three Thirteen already have "How many players?".

- `packages/shared/src/protocol.ts`: add a field to `GameChoices` and `TableSetup`, and check it in
  `parseGameChoices`.
- `packages/server/src/room.ts`: keep the choice (like `riverMinutes`), apply it in `applyChoices`, and pass
  it to the game in `makeGame`.
- `packages/client/src/lobby.ts`: the buttons in `choicesHtml`, and the tap.
- `packages/client/src/gameRules.ts`: How to play and the in-game Game Rules are fixed text ("First team to
  500 wins"). (**Since 2026-12-28 they aren't:** they're written for the game as it's set up.)
  - Change every sentence the choice touches.
  - Add a short first part, "At this table", listing what's different ("No passing. Game to 50.").
- Tests: unit tests in `packages/shared/test/<game>.test.ts`, and one e2e check per game that a choice
  reaches the game.

Hearts, Spades and Tanks have had this since 2026-12-28, for how good the computers are: a new choice there
can follow `level` through the code.

**A changed rule has to reach the computers too.** Medium plays by the game's own file, but Easy and Hard
have files of their own (`heartsLevels.ts`, `spadesLevels.ts` and so on), and Hard has its own quick copies
of the scoring. Where a note below says the computers need nothing, or follow on their own, check Hard.

Once that's done, most options below are Small.

## Build these first

*(The list as proposed. The user picked 1 to 7 on 2026-12-28, with Dominoes' Passing your turn. Mahjong's
Points to win wasn't picked.)*

1. **Hearts, Passing: Pass 3 cards / No passing.**
   - Passing is the step beginners find hardest.
   - Small. The computers need nothing.
2. **How long? in Hearts, Spades and Dominoes (shorter games).**
   - A game that fits an evening call.
   - Small, since each view already carries the target.
3. **Spades, Bags: 10 cost 100 / No penalty.**
   - Players argue about this a lot, and new players find it unfair.
   - Small.
4. **Spades, Nil: On / Off.**
   - One less thing in a first game.
   - Small. Blind nil can come later.
5. **Hearts, If someone shoots the moon: Others get 26 / They lose 26.**
   - Another rule players argue about a lot.
   - Small. Easy and Medium never try to shoot the moon. Hard does, so `heartsLevels.ts` needs the new score.
6. **Dominoes, When nothing fits: Draw a tile / Pass.**
   - The classic Draw vs Block argument.
   - Small. It only shows with 2 or 3 players.
7. **Three Thirteen, Jokers: With jokers / No jokers.**
   - Small. Easy and Medium follow on their own, because they play through `bestMelds`. Hard has its own quick
     way of laying a hand out (`threeThirteenLevels.ts`).
8. **Mahjong, Points to win: 1 point / 3 points.**
   - Makes Points friendlier for a group still learning them.
   - Medium, because the computer's planning has to use the table's number.

Why these: each is a rule families really argue about, the default stays today's rule, and the computers
need little or no change. Items 1 to 5 all ride on the Hearts and Spades groundwork. A natural first piece of
work is the groundwork plus Hearts' Passing, which proves the pattern on one game.

---

## Hearts

**Today:**
- Pass 3 cards: left, right, across, then keep.
- No points on the first trick.
- Hearts must be broken before they're led.
- Shooting the moon gives everyone else 26.
- Game to 100.

### How long?
- **Built** (user, 2026-12-28).
- **Choices:** 50 points / 100 points
- **Line:** "The game ends when someone reaches 100. Lowest score wins."
- **Default:** 100 points, today's game.
- **For:** a game about half as long, to fit a shorter call.
- **Effort:** Small.
  - `HEARTS_TARGET` in `packages/shared/src/hearts.ts` becomes the table's number.
  - `packages/server/src/games/hearts.ts` passes it.
  - The view already has `target`, and the score sheet already prints it.
- **Catch:** none beyond the groundwork.

### Passing
- **Built** (user, 2026-12-28).
- **Choices:** Pass 3 cards / No passing
- **Line:**
  - Pass 3 cards: "Before each hand, pass 3 cards: left, then right, then across, then keep them."
  - No passing: "Everyone plays the cards they're dealt."
- **Default:** Pass 3 cards.
- **For:** a first game becomes just "play a card". Choosing 3 cards and working out who gets them is the
  hardest step for beginners.
- **Effort:** Small. `passDirFor` in `shared/hearts.ts` returns `'none'`. The round already starts straight
  into play then.
- **Catch:** `heartsView.ts` adds "· No passing this hand" on a hand that doesn't pass. It shouldn't say
  that every hand. The computers need nothing.

### If someone shoots the moon
- **Built** (user, 2026-12-28).
- **Choices:** Others get 26 / They lose 26
- **Line:**
  - Others get 26: "Take every heart and the queen of spades, and everyone else gets 26."
  - They lose 26: "…and 26 comes off your score instead."
- **Default:** Others get 26.
- **For:** an old argument. "They lose 26" never ends the game by pushing someone else past 100.
- **Effort:** Small. `result()` in `shared/hearts.ts`. The line "Jesse shot the moon!" stays.
- **Catch:** scores can go below zero. The score sheet already shows minus numbers in Spades. Hard is the
  only computer that tries to shoot the moon, so it had to learn what it's worth now: with They lose 26 it
  goes for it about twice as often (39 times in 400 against 19 when tried).

### Jack of diamonds
- **Choices:** Off / Minus 10
- **Line:** "Whoever takes the jack of diamonds takes 10 off their score."
- **Default:** Off.
- **For:** a favorite family variant. It gives people a reason to want a trick.
- **Effort:** Medium.
  - `cardPoints` and `result()` in `shared/hearts.ts`. The moon is found by "took 26", and the jack would
    throw that count off.
  - `botPlay`, and Easy and Hard in `heartsLevels.ts`, must learn to win the jack.
  - The points on tags can go below zero during a hand.
  - The Scoring part of How to play.
- **Catch:** without teaching, the computers will hand the jack to others.

### The first trick
- **Choices:** No points / Anything goes
- **Line:**
  - No points: "No hearts or queen of spades on the first trick, unless that's all you have."
  - Anything goes: "Anything can go on the first trick."
- **Default:** No points.
- **For:** purists argue about it, but families rarely notice. Lowest priority for Hearts.
- **Effort:** Small. The first-trick case in `legal()` in `shared/hearts.ts`.
- **Catch:** none. The computers use `legal()`.

## Spades

**Today:**
- Partners sit across from each other.
- Nil is worth plus or minus 100.
- Every 10 bags cost 100.
- Game to 500.
- A team at −200 loses.

### How long?
- **Built** (user, 2026-12-28).
- **Choices:** 250 points / 500 points
- **Line:** "First team to 500 wins. A team that falls to −200 loses."
- **Default:** 500 points.
- **For:** 500 is a long evening; 250 fits a call.
- **Effort:** Small.
  - `SPADES_TARGET` and `spadesWinners` in `shared/spades.ts`.
  - `server/games/spades.ts`.
  - The view already has `target`.
- **Catch:** suggestion: keep −200 as the losing line for both, so there's one less number to explain.

### Bags
- **Built** (user, 2026-12-28).
- **Choices:** 10 cost 100 / No penalty
- **Line:**
  - 10 cost 100: "A trick over your bid is a bag. Every 10 cost your team 100."
  - No penalty: "A trick over your bid is just 1 point."
- **Default:** 10 cost 100.
- **For:** bags are the rule new players find least fair.
- **Effort:** Small.
  - `scoreSpadesHand` in `shared/spades.ts`.
  - In `spadesView.ts`: the bar's "· 2 bags", the score sheet's "(10 cost 100)" and "10 bags cost 100" in a
    hand's line.
- **Catch:** the computers duck extra tricks to avoid bags. With no penalty they now take every trick they
  can, at every level.

### Nil
- **Built** (user, 2026-12-28).
- **Choices:** On / Off
- **Line:** "Bid Nil to promise you'll take no tricks: 100 points if you don't, minus 100 if you do."
- **Default:** On.
- **For:** one less thing to learn in a first game.
- **Effort:** Small.
  - The Nil button goes from `spadesView.ts`.
  - `spadesBotBid`, and Hard in `spadesLevels.ts`, must never bid 0.
  - `SpadesRound.bid` must refuse 0.
- **Catch:** the bid buttons are laid out for 14 (Nil, then 1 to 13). 13 buttons leave a shorter last row,
  so check it on a phone held upright and held sideways.

### Blind nil
- **Choices:** Off / On. Shows only when Nil is On.
- **Line:** "Bid nil before you look at your cards: 200 points if you take none, minus 200 if you take any.
  Only when your team is 100 or more behind."
- **Default:** Off.
- **For:** a comeback for a team far behind.
- **Effort:** Large.
  - Your cards stay face down until you choose Blind nil or See my cards. That means new buttons and a new
    step in bidding.
  - New scoring.
  - A computer rule for when to try it.
  - New text in How to play.
- **Catch:** a hidden hand is a new look on the card table, and the "100 behind" rule needs explaining right
  where you bid.

## Dominoes

**Today (the user's family rules):**
- All Fives, with a double-six set.
- 7 tiles each.
- Draw until something fits.
- First to 250.

Bigger sets were set aside by the user on 2026-12-06.

### How long?
- **Built** (user, 2026-12-28).
- **Choices:** 100 points / 150 points / 250 points
- **Line:** "First to 250 wins, even in the middle of a hand."
- **Default:** 250 points.
- **For:** 250 is a long game; 100 fits a short call.
- **Effort:** Small.
  - `DOMINOES_RULES.target` in `shared/dominoes.ts`.
  - `server/games/dominoes.ts`.
  - The view already has `target`.
  - `gameRules.ts` prints 250 from `DOMINOES_RULES` today.
- **Catch:** none.

### When nothing fits
- **Built** (user, 2026-12-28).
- **Choices:** Draw until you can play / Draw 1 / Pass (the user added Draw 1, and its words, later the same
  day; the first was "Draw a tile")
- **Line:**
  - Draw until you can play: "Draw from the boneyard until something fits."
  - Draw 1: "Draw one tile. If that doesn't fit either, you pass."
  - Pass: "Pass your turn. The tiles left over stay out of play."
- **Default:** Draw until you can play.
- **Draw 1, when a hand is stuck:** only once a whole round goes by with nobody playing or drawing, so never
  with tiles still in the boneyard.
- **Shows:** only with 2 or 3 players. With 4, every tile is dealt.
- **For:** the classic Draw vs Block argument. Hands go faster.
- **Effort:** Small.
  - `mustDraw` and `mustPass` in `DominoesRound` (`shared/dominoes.ts`).
  - The chip's "Boneyard: 14" line goes, as it does with 4 players (`dominoesView.ts`).
  - New text in How to play.
- **Catch:** blocked hands become much more common, so the "lowest hand scores" rule decides many more of
  them. The computers need nothing.

### Passing your turn
Asked for by the user on 2026-12-15: "One of the options for dominoes should be whether it auto passes or not".
- **Built** (user, 2026-12-28).
- **Today:** when nothing fits and there's nothing left to draw, your turn passes by itself after about a
  second (`PASS_MS`), with the knock on the table and "Nothing fits: you pass".
- **Choices:** By itself / Tap Pass
- **Line:**
  - By itself: "When you can't play or draw, your turn passes by itself."
  - Tap Pass: "A Pass button shows where Draw a tile goes, and the table waits for you."
- **Default:** By itself (today's rule).
- **Shows:** always. With 4 players, passing comes up most, because every tile is dealt and there's no
  boneyard.
- **For:** you see that you're stuck before the turn moves on. Today a slow look can miss it: the turn has
  already gone round. It's also how it's played at a real table, where you knock to pass.
- **Effort:** Small. Dominoes already has a choice ("How many players?"), so its groundwork is done.
  - A new `{ t: 'pass' }` in `DominoesInput` (`shared/protocol.ts`), taken only when `mustPass`.
  - `step()` in `server/games/dominoes.ts`: with Tap Pass, only the computers, and a computer covering for
    someone who's away, pass by themselves.
  - A Pass button in place of Draw a tile, and "Nothing fits: tap Pass" under the board (`dominoesView.ts`).
  - A line in How to play.
- **Catch:**
  - With Tap Pass, someone who looks away holds up the table. That's no different from any other turn, and
    there's no turn timer (it's on hold).
  - Someone whose connection drops, who steps out to the other games or who leaves doesn't: their turn passes
    by itself, as soon as it does without the rule.
  - It pairs with "When nothing fits: Pass" above, which makes passing much more common.
- **Whose choice:** the table's, like the others here (user, 2026-12-15: "We can make it the table for
  now."). Each player's own, like Jigsaw's Edges, was the other way; it may come back later.

### Partners
- **Choices:** No teams / Partners
- **Line:** "You and the player across from you share a score."
- **Default:** No teams.
- **Shows:** only with 4 players.
- **For:** families often play dominoes in pairs, so a stronger player can carry a newer one.
- **Effort:** Large.
  - Scoring by team: going out, blocked hands and the target.
  - Tags and the score sheet in teams, as in Spades.
  - The words at the end of a hand.
  - Ideally the computers help their partner, but it can start without that.
- **Catch:** the score sheet's rows change shape. This is the biggest change on the Dominoes list.

## Three Thirteen

**Today (the user's family rules):**
- Two decks plus 4 jokers.
- Jokers and the round's card are wild.
- Ace is low only, and runs don't wrap.
- One last turn each after someone goes out.
- No adding to other players' sets.
- A left-over joker costs 20.

### Jokers
- **Built** (user, 2026-12-28).
- **Choices:** With jokers / No jokers
- **Line:**
  - With jokers: "4 jokers, always wild. Left over, a joker costs 20."
  - No jokers: "Only the round's card is wild."
- **Default:** With jokers.
- **For:** fewer wilds make it more a game of planning; more make it friendlier.
- **Effort:** Small.
  - `ttDeck` and `isWild` in `shared/threeThirteen.ts`.
  - Easy and Medium play through `bestMelds`, so they follow on their own. Hard's quick way of laying a hand
    out, in `threeThirteenLevels.ts`, needs it too.
  - New text in How to play.
- **Catch:** none.

### Aces
- **Choices:** Low only / Low or high
- **Line:**
  - Low only: "A, 2, 3 is a run. Q, K, A isn't."
  - Low or high: "A, 2, 3 and Q, K, A are both runs, but never K, A, 2."
- **Default:** Low only.
- **For:** one of the most common rummy arguments.
- **Effort:** Small to medium.
  - `isMeld` and `bestMelds` in `shared/threeThirteen.ts`.
  - The green tint on cards in sets follows on its own, and so do Easy and Medium. Hard's quick way of laying
    a hand out, in `threeThirteenLevels.ts`, needs it too.
  - How to play's "Aces are low".
- **Catch:** a left-over Ace still costs 1. Say so in the line.

### Add to sets and runs
- **Choices:** Off / On
- **Line:** "After someone goes out, your left-over cards that fit their sets and runs don't count against you."
- **Default:** Off.
- **For:** softens a round when someone goes out early. A common rummy rule.
- **Effort:** Medium.
  - It happens by itself at the end of the round, with no new buttons.
  - `shared/threeThirteen.ts` works out which loose cards fit, wilds included.
  - The sheet between rounds shows them (`threeThirteenView.ts`).
- **Catch:** the user's family plays without it. The sheet must show which cards were added, or the scores
  will look wrong.

### After someone goes out
- **Choices:** One last turn / Round ends
- **Line:**
  - One last turn: "Everyone else gets one last turn."
  - Round ends: "The round ends at once."
- **Default:** One last turn.
- **For:** shorter rounds. Lower priority.
- **Effort:** Small. The last-turns list in `shared/threeThirteen.ts`. The "Went out" tag and the "Last turn"
  lines just don't appear.
- **Catch:** none.

## Mahjong

**Already chosen at the table:**
- Game type: Learning / No points / Points.
- With Points, How long?: One round / Full game.

**Today with Points:**
- Hong Kong scoring, at least 3 points to win.
- Special hands allowed, and flowers score.
- The dealer keeps the deal on a win.

### Points to win (Points only)
- **Choices:** 1 point / 3 points
- **Line:** "A hand needs at least 3 points to win."
- **Default:** 3 points, the Hong Kong rule.
- **For:** being told a finished hand can't win is the hardest part for new players. With 1 point, a group
  can use points sooner.
- **Effort:** Medium.
  - `MJ_MIN_FAAN` is used about 12 times across `shared/mahjong.ts` and `server/games/mahjong.ts`, and in
    `shared/mahjongLevels.ts`. Much of
    that is how the computer plans its hand, and all of it must take the table's number.
  - The page already gets `minFaan`.
- **Catch:** the Points line in `lobby.ts` and How to play both say "at least 3".

### Time to take a discard
- **Choices:** 15 seconds / 30 seconds
- **Line:** "When someone throws away a tile you can use, you have this long to take it."
- **Default:** 15 seconds, the time settled on in testing.
- **Shows:** for No points and Points. Learning has no timer.
- **For:** slower players get time to look without having to pick Learning.
- **Effort:** Small. `MJ_CLAIM_MAX_MS` in `server/games/mahjong.ts`. The page's countdown bar already takes
  its length from the server (`claimMs`).
- **Catch:** it slows the game for everyone. Playing alone already gives a minute.

### Flowers and seasons
- **Choices:** In / Out
- **Line:** "Set aside and replaced for you. With Points, they score."
- **Default:** In.
- **For:** a simpler set, the common way outside Hong Kong.
- **Effort:** Large. The wall goes from 144 tiles to 136, so 17 stacks a side instead of 18. The wall
  drawing, shuffle, deal, the fixed designs, the "No flowers" scoring and your flower row all change.
- **Catch:** a lot of work for little change in play, since flowers are already handled automatically.
  Lowest priority.

## Tanks

**Today:**
- No choices.
- Tanks starts at once.
- Wind is set per battlefield.
- Level 10 wins.

Any of these would be the first choices on Tanks' page. They'd be taken when someone presses Play and kept
until the battlefield ends. Someone who drops in later plays by them.

### Wind
- **Choices:** On / Off
- **Line:**
  - On: "The wind bends every shot. Watch the windsock."
  - Off: "No wind."
- **Default:** On.
- **For:** aiming is hardest with wind, so Off makes a first game friendlier.
- **Effort:** Small, once Tanks' page has choices. `windMaxSpeed` in `shared/config.ts`, set per game in
  `server/games/tanks.ts`.
- **Catch:** the computers already aim allowing for wind, so this barely changes how good they are.

### Computer players
Built, 2026-12-28, as Easy / Medium / Hard, starting at Hard: [computer-levels.md](computer-levels.md).

### How long?
- **Choices:** Level 5 / Level 10
- **Default:** Level 10.
- **For:** a short game.
- **Effort:** Small. `winLevel` in `shared/config.ts`, plus How to play's "Level 10 wins".
- **Catch:** at level 5, the later rewards (extra life at 6, death blast at 7, nuke at 10) never come. Lower
  priority.

## Jigsaw

**Already there:** piece counts, Picture, Edges (hides the middle pieces, just for you), Tidy and
Magnifier. Rotation is out, at the user's word on 2026-12-06.

### Faint picture in the frame
- **Choices:** Off / On
- **Line:** "A faint copy of the picture in the frame shows where pieces go."
- **Default:** Off.
- **For:** young kids, and anyone stuck on a big puzzle.
- **Effort:** Small. `jigsawView.ts` draws the picture faintly in the frame, under the pieces.
- **Catch:** it fits better as each person's own button beside Edges than as a table choice. Either way,
  it's a new look on the felt to check against DESIGN.md.

## River Game

**Already there:** How many players? (1 to 4) and How long a round? (2, 3 or 5 minutes).

### Bumping
- **Choices:** On / Off
- **Line:**
  - On: "Bump other boats to knock them off course."
  - Off: "Boats slide past each other."
- **Default:** On.
- **For:** a gentler race for someone who doesn't enjoy being knocked about.
- **Effort:** Small. The bump numbers in `RIVER` in `shared/river.ts`, `server/games/river.ts`, and How to
  play.
- **Catch:** check with River Game's maker first.

## Left out on purpose

- **Dominoes double-nine and double-twelve, and the rule questions.** Set aside by the user on 2026-12-06.
- **Jigsaw rotation.** Out since 2026-12-06.
- **Mahjong Learning with points.** Parked for good.
- **The turn timer.** On hold since 2026-12-11.
- **Card back and tile set choosers.** Dropped.
- **Dominoes scoring only at the end, with no fives.** It would no longer be the "All Fives" its card
  promises.
- **Spades with jokers.** A different deck, and a lot of new explaining.
- **Hearts passing without the hold hand** (left, right, across, then round again). Too fine a point for this
  table.
- **Mahjong extras:** "Any hand" with Points, two winners on one discard, and different payments. Too fine
  for this table.
