# Computer players: Easy, Medium and Hard

The user's decisions (2026-12-28):

- Every game with computer players has an **Easy / Medium / Hard** choice on its page. One choice
  covers all the computers at the table.
- In Tanks, the computers as they were are **Hard**; Medium and Easy are new and gentler. In every
  other game, the computers as they were are **Medium**; Easy is new and weaker, Hard new and
  smarter.
- It starts at how the computers played before (Hard in Tanks, Medium elsewhere), so nobody's game
  changes unless they choose.
- **They never cheat, at any level.** They use only what a person in that seat could see or
  remember. Hard gets better by playing better: counting, planning, holding back the leader.
- **Easy is a friendly beginner**, making the mistakes a person learning the game makes, never
  moves at random.
- River Game's "Don't make the opponents too good" (2026-12-06) still goes for its Medium. Hard may
  go past it, since people choose it.

How the choice looks and works is in DESIGN.md (At the table).

## How it's built

- `packages/shared/src/levels.ts`: the levels, the games that have them and each game's default.
- `packages/client/src/levelChoice.ts`: the heading, the buttons and the line under them.
- Each game's computers are in a file of their own (`heartsLevels.ts` and so on). Medium there is the
  code as it was before. `packages/server/test/levelsDefault.test.ts` plays whole games at the
  default level and checks every move against prints taken before there were levels.
- **Fair play is tested**: `packages/shared/test/fairLevels.test.ts` plays games through and, at
  every choice, swaps the hidden cards round between the other hands. The computer must choose the
  same, since nobody in that seat could tell the difference.
- **How a Hard card player thinks:** it deals itself hands the others could be holding, given
  everything it has seen (who couldn't follow suit, what it passed), plays each of its choices out in
  each of them with quick, sensible play all round, and takes the one that comes out best on average.
  Nothing is stored between moves.
- **What it costs:** the server is one small machine running many tables, so a move is kept to
  about 1 ms on average on a Mac laptop (4 or 5 times that on the server). `scripts/levels-sim.ts`
  prints it. The computers wait as long before moving at every level.

  | ms a move, on average (99 moves in 100 are under) | Medium | Hard |
  | --- | --- | --- |
  | Hearts | 0.001 | 0.18 (1.2) |
  | Spades | 0.001 | 0.1 (0.5) |
  | Dominoes | 0.002 | 0.05 (0.2); Uncle Matt 0.75 (3.3) |
  | Three Thirteen | 0.23 (1.6) | 0.42 (3.2) |
  | Mahjong, points | 0.32 (1.2) | 0.48 (1.9) |
  | Mahjong, no points | 0.23 (0.8) | 0.44 (1.9) |

  Easy costs about what Medium does. River Game's and Tanks' levels only change a few numbers, so they cost the same.

## How often each level wins

One of the first against a table of the second, whole games, from `npx tsx scripts/levels-sim.ts
<game>`. The last column matters most for people: how someone of Medium's skill gets on at a table of
Hards. (An early Hard in Hearts beat three Mediums 94% of the time by shooting the moon, but three of
them lost to one Medium, because they overreached. Look at both.)

| Game | Even | Hard against Medium | Medium against Easy | Medium against Hard |
| --- | --- | --- | --- | --- |
| Hearts | 25% | 78% | 46% | 13% |
| Spades (a team of each) | 50% | 91% | 85% | 8% |
| Dominoes, four play | 25% | 35% | 56% | 20% |
| Dominoes, two play | 50% | 59% | 85% | 40% |
| Three Thirteen | 25% | 31% | 44% | 20% |
| Mahjong, points | 25% | 41% | 40% | 15% |
| Mahjong, no points (most of 8 hands) | 25% | 27% | 61% | 24% |
| River Game, 3 minutes | 25% | 73% | 50% | 2% |
| Tanks | 25% | 78% | 66% | 3% |

Uncle Matt (Dominoes, below) against Hard: 43% with four playing (25% would be even), 71% with two
(50%). One Hard against three of him wins 10%.

## By a table's Additional Settings

The optional rules of Hearts, Spades, Dominoes and Three Thirteen (2026-12-28,
[optional-rules.md](optional-rules.md)) reach the computers at every level: they read them off the hand
they're playing. With the usual rules they play exactly as they did, card for card
(`levelsDefault.test.ts`).

- **Shorter games:** how close someone is to winning, which Hard (and Uncle Matt) plays by, is measured
  against the table's number.
- **Hearts, They lose 26:** Hard goes for the moon more, as it can't lose the game by it.
- **Spades, No penalty for bags:** nobody ducks a trick to save a bag; past their bid they keep taking them.
- **Spades, Nil off:** nobody bids 0, however bad the hand.
- **Dominoes, Pass:** nobody draws, so all there is to learn is from who passed at what. The tiles left over
  could be any that haven't been seen.
- **Dominoes, Draw 1:** Hard and Uncle Matt play their imagined hands out drawing one tile a turn. Someone who
  draws and then passes has shown that what they drew doesn't fit either.
- **Three Thirteen, No jokers:** Hard never imagines one in the pile or a hand.

| Changed | Even | Hard against Medium | Medium against Easy | Medium against Hard |
| --- | --- | --- | --- | --- |
| Hearts: 50, no passing, They lose 26 | 25% | 53% | 39% | 10% |
| Spades: 250, no penalty, Nil off | 50% | 95% | 56% | |
| Dominoes, two play: 100, Pass | 50% | 57% | 76% | |
| Dominoes, three play: 100, Pass | 33% | 36% | 56% | |
| Dominoes, two play: Draw 1 | 50% | 55% | 82% | |
| Dominoes, three play: Draw 1 | 33% | 37% | 67% | |

Uncle Matt against Hard, passing to 100: 64% with two playing (50% would be even), 49% with three (33%).
Drawing one, to 250: 75% and 54%. In Three Thirteen without jokers, Hard ends a game 5.5 points better off
than Medium, and Medium 26 better than Easy.

## Hearts

- **Easy** passes its three highest cards, whatever they are. Two times in five it slips as a
  beginner does: leads something high to be rid of it, takes a trick it could have ducked because
  there's nothing in it yet, or throws its highest card and forgets it could have thrown a heart or
  the queen. Otherwise it plays its lowest card, wasting its good ducks.
- **Medium** passes the queen and other high spades, ducks as high as it can, drops the queen when it
  can't follow suit, and never tries to shoot the moon.
- **Hard** remembers every card, holds back whoever is winning (points given to the leader count for
  more), and tries to shoot the moon when it looks worth it, expecting to be seen coming 3 times in 4.
  It stops others doing it too.

## Spades

- **Easy** bids its aces, its kings with another card beside them and its fifth spade on, sometimes a
  trick shy or hopeful; it forgets queens and short suits, never bids nil and pays no attention to
  bags. It leads its aces and kings straight away, takes what it can with its biggest card, and
  forgets to trump about a third of the time. **As a partner it's no trouble** (user: not maddening):
  it never takes a trick from you or trumps yours, it saves you when you've bid nil, and since it bids
  low, your team misses its bid less often with it (13% of hands) than with a Medium partner (21%). It
  costs you bags instead.
- **Medium** bids what its cards are worth, bids nil with a hand of nothing, covers a partner's nil and
  ducks once the bid is made.
- **Hard** remembers every card and plays for the team's score: bags, nils, and who's about to win. It
  bids nil about once in ten hands and makes three in four of them. (An early Hard bid nil every other
  hand: fine against Medium, who never tries to break one, and a dreadful partner against anyone who
  does.)

## Dominoes

The tiles you're dealt count for a lot, so the levels are closer together here than in the card games.

- **Easy** misses half the plays that score, and then plays its smallest tile that fits, holding on
  to its big ones (and gets caught with them).
- **Medium** takes points when it can, gets rid of heavy tiles and doubles, and tries not to leave the
  next player an easy score.
- **Hard** knows which tiles are still out and who had to draw or pass at what, imagines 8 hands the
  others could be holding, and plays each of its choices out in them.
- **Uncle Matt** (user, 2026-12-28: "Easter egg"): on Hard, 1 game in 10, one of the computers is
  named Uncle Matt and is extra good: the same thinking as Hard about 100 hands instead of 8, seeing
  which tiles lead to more plays, and holding back whoever's ahead. He never sees hidden tiles either.
  - The server rolls for him as each game starts, Play again too, and only when a computer is playing.
  - **It's a surprise:** nothing in Game Rules, on the page or in Messages says he might come. He's
    just there, with his name on the tag.
  - He stays away when someone at the table goes by his name (however it's written), and leaves if
    someone takes it mid-game. Someone who sits down in his seat gets the seat, and he's gone: if they
    leave, an ordinary computer has it. A computer covering for a person is never him.

## Three Thirteen

Mostly the cards: a round lasts three to five turns each, so there isn't much time to play well in.
Hard ends a game about 7 points better off than each Medium at its table, and Medium 26 better than
Easy. Trying harder (more imagined turns, further ahead, watching what the next player picks up) came
out no better.

- **Easy** misses a discard that would finish a set or run two times in five, never thinks about what
  its loose cards could still become, and throws its highest one even when that breaks up two Kings.
- **Medium** keeps the hand with the fewest points, holding on to pairs and near-runs, and takes a
  discard that goes straight into a set or run.
- **Hard** remembers every card it has seen, imagines 32 ways its next turn or two could go, and throws
  (or takes the discard) by which hand comes out best on average.

## Mahjong

- **Easy** plays as Medium does, but three times in ten throws away a loose tile without thinking
  what it could have become, misses three in ten of the tiles it could take for a set it needs, and
  often takes a Pung just because it can. It never misses going Mahjong.
- **Medium** keeps its hand as close to complete as it can, with the most tiles that would help, and
  with points leans towards what scores.
- **Hard with points** weighs up every kind of hand it could go for (one suit, all Pungs, all Chows,
  a Pung of dragons, staying concealed): how far off each is, how many tiles would help, and what it
  would pay. It takes a discard only when that leaves it better off, and wins about 30 points more
  over a game than each Medium at its table.
- **Hard without points** can only be a little better, because there Medium already finishes a hand
  about as fast as anyone could. Hard looks a tile further ahead and avoids throwing what someone
  might be waiting for. The most there is to gain from that is small: a test computer that could see
  exactly what everyone was waiting for (which none of ours can) won 27.4% of hands. Hard wins 26.7%.
  So without points, Easy is the choice that changes the game.
- Learning Mode's advice is the same at every level: it comes from the player's own tiles and what's
  on offer, never from what a computer would do (`packages/server/test/mahjong.test.ts` checks).

## River Game

They all see the river as a person does and paddle like anyone; the levels differ in how soon they
choose the next piece after a pickup, and how often they slip (take a piece that ends their run).

- **Easy** chooses 1.8 to 5.2 seconds after a pickup and slips 1 time in 10.
- **Medium** 1.1 to 4.2 seconds, and 1 in 16.
- **Hard** 1 to 3.2 seconds, and 1 in 33, and nearly always goes for the nearest piece it may take.
  Planning for the piece after next was tried, and made no difference.

How often someone who never slips wins, against three of each, by how quickly they choose:

| They choose within | Easy | Medium | Hard |
| --- | --- | --- | --- |
| 0.8 to 1.3 seconds | 100% | 100% | 99% |
| 1.3 to 2.5 seconds | 100% | 100% | 32% |
| 2.5 to 5 seconds | 92% | 28% | 1% |

## Tanks

Hard is how the computers always were. Medium and Easy think the same way, and choose who to fire at the
same way, but miss by more, get less from each try at the same tank, and wait longer before they aim
and fire (`BOT_SKILLS` in `packages/shared/src/bot.ts`, tuned with `scripts/bot-accuracy.ts`).

| | Easy | Medium | Hard |
| --- | --- | --- | --- |
| Shots for each hit | 16 | 11 | 8.5 |
| Hits a minute, each | 0.35 | 0.6 | 0.9 |

Tanks starts at once, with no countdown, so the choice goes with whoever presses Play. Nobody else has
seen it, so when it isn't Hard, Messages says: "Jesse started Tanks with Easy computer players."
