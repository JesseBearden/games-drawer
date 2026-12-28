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

## How often each level wins

One of the first against a table of the second, whole games, from `npx tsx scripts/levels-sim.ts
<game>`. The last column matters most for people: how someone of Medium's skill gets on at a table of
Hards. (An early Hard in Hearts beat three Mediums 94% of the time by shooting the moon, but three of
them lost to one Medium, because they overreached. Look at both.)

| Game | Even | Hard against Medium | Medium against Easy | Medium against Hard |
| --- | --- | --- | --- | --- |
| Hearts | 25% | 78% | 46% | 13% |
| Spades (a team of each) | 50% | 91% | 85% | 8% |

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
