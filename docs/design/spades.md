# Spades: design decisions

What every game shares is in [DESIGN.md](../../DESIGN.md). Spades is played on the card table every
card game shares, and its tags, the bar's Us and Them, and the rest of what it shows there are in
DESIGN.md's "Card and tile games". This file holds what is Spades' own, including where it departs
from the shared rules on purpose.

## Bidding is a sheet over the table

User, 2026-12-15: "For the bidding on Spades, can we pop that up as a modal dialog? I'm realizing
we spent a lot of time trying to make it fit the game board, but popping it out allows us to make
the space a little less cramped." Pictures of it before it was built, today's table beside the
sheet on a phone held upright, a phone on its side and a computer, are in
[spades-bid/](spades-bid/) (1 to 4), and as built in 5; the user agreed with Claude's
recommendation on each question below.

- **It opens on your turn to bid and closes when you've bid.** It's drawn from the game's state
  every time, so it's there again after a reload or a reconnect if it's still your turn, and gone
  if the computer bid for you while you were away. On anyone else's turn there's no sheet: the
  line on the table says whose turn it is, as before.
- **Your cards stay bright.** Everything else dims behind the sheet, the felt round the table and
  the strip under the tabs too, as behind the Scores sheet; your hand lies over the shade, since
  you bid from your cards.
- **What it says:** its title is the question, "How many tricks will you take?" (Subheading);
  under it Nil and then 1 to 13, plain white buttons with cobalt numbers (Nil stays first: user,
  2026-12-05); and under them, in Note, who has bid so far, in the order they bid: "Samantha, your
  partner, bid 4. Judy bid 2.", or "You bid first." The sheet covers the side players' tags (and
  your partner's on a phone on its side), where the bids show, so it says them itself. Nil isn't
  explained on the sheet: Game Rules does that, and on a phone on its side the line doesn't fit
  (picture 4 in spades-bid/).
  **With Nil off** (Additional Settings, 2026-12-28) there are 13 buttons, 1 to 13, in the same places:
  the last row is one short, or two on a phone held upright.
- **Nothing but a bid closes it** (departs from "Tapping the dimmed table closes it" in DESIGN.md):
  there's no Close, and tapping the dimmed table does nothing, since the game waits on your bid.
  Esc opens the menu over it, as anywhere at the table, and closing the menu leaves the sheet
  where it was. A controller's View still shows the scores over it, and closing them comes back
  to it.
- **It's a piece of the table, not one of the site's sheets** (departs from "a phone's are their
  own size" in DESIGN.md: user, 2026-12-15). It's laid out in each of the four designs, above your
  hand, so it grows and shrinks with the table on a phone too, as the bid buttons did in the
  middle of the table: on a big phone about 10 to 20% bigger than its own size, on the smallest a
  little smaller, and always clear of your cards.
- **Where it sits** (`cardTable.css`, the Spades part, in each design's own px):
  - *A phone held upright:* 336 wide, in the middle of the table above your hand. The question
    on two lines, then five columns of 52, 9 apart, Nil two wide, so 1 to 13 run on in rows of
    five; then the bids so far.
  - *A phone on its side:* the question is too long to fit between the tabs in the top corners,
    so the sheet starts under them. It's 600 wide: the question over two rows of seven, 44
    square, and the bids so far beside them, each on a line of its own.
  - *Tablets and computers:* 500 wide, the question on one line, then two rows of seven, 56
    square and 10 apart, then the bids so far.
- **By touch, mouse, keyboard and controller:** one tap or click bids (as before: the bids are
  big and apart, and nothing is played yet). Tab reaches the bids and Enter bids. A controller's
  first press, or the sheet opening while one is in use, lands on 3; the directions move between
  the bids without leaving the sheet, and A bids.
