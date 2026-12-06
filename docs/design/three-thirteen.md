# Three Thirteen: design decisions

What every game shares is in [DESIGN.md](../../DESIGN.md). This file holds what is Three Thirteen's own,
including the places where it departs from the shared rules on purpose.

**Three Thirteen** (user, 2026-11-20), with the user's family rules: two decks with their
jokers, 11 rounds (3 cards up to 13), jokers and the round's own rank wild, Ace low with no
wrapping, any number of wilds in a meld, one last turn each after someone goes out, no adding to
other people's melds. Unmelded cards: Ace 1, number cards their number, J/Q/K 10, jokers 20;
lowest total wins. You can't throw back the card you just took from the discards.

- **The table picks how many play**, 2 to 4 (never fewer than the people there), so two people
  can play without a computer going out on them. Seats come into play across from the first
  seat picked, then its sides (Dominoes too).
- **The table** (2026-11-30) is the fixed card table every card game shares (DESIGN.md, "Card
  and tile games"): the same four designs, tag places, hand and Scores as Hearts and Spades.
  What's Three Thirteen's own is below; where each piece sits in each design is in the Three
  Thirteen part of `cardTable.css`.
- **Name tags** show the name and the score: no card count (user, 2026-11-26), since everyone
  holds the round's number. Whoever went out has "Went out" in place of their score during
  everyone's last turn (their score can't change until the round is over, and the two together
  would leave a name too little room). The longest a tag says, "· 999 pts" or "· Went out", is
  short, so a long name has room here.
- **The middle:** the pile (a felt card back, its count on a white chip over its corner) beside
  the top discard, then the line saying what's happening, and **Go out** right under it when you
  can (on a phone held sideways, to the right of the piles). The piles sit level with the side
  players' tags; on a phone held upright, in the middle of the room between the player across and
  the bar (user, 2026-12-05: with the round line gone from over them they'd slid up, and "should
  be more centered vertically"). The pile you can take from, or the discards when you've lifted a
  card to throw, has a band of sunflower. With no discards, the table is a little darker where
  they go. Nothing in the middle moves when Go out comes and goes. The pile is exactly the size
  of the card beside it (user, 2026-12-05: the card backs' pictures had a see-through border, so
  the pile looked smaller and off centre; all 30 were recut, DESIGN.md "Backs").
- **The bar** (user, 2026-12-05; DESIGN.md, "Your name and Scores") holds the round's news next
  to your cards, with Scores at its end. Two cells:
  - **What's wild, over the round:** "7s are wild" in bold Text over "Round 5 of 11" in Note.
    What's wild comes first because it's what you play by; the round is the detail. Jacks, Queens
    and Kings are written out where they fit ("Queens are wild": tablets and computers) and as
    "Js", "Qs", "Ks" on a phone held upright, where they don't (user, 2026-12-05: "If 'Queens are
    wild' doesn't fit, it's fine to put 'Qs are wild'"). These used to be a line of near-white
    words over the piles ("Round 3 of 11 · 5s are wild").
  - **Left over:** the points still loose in your hand, "14 pts" in bold Text over "left over" in
    Note; or "All in melds", which turns the cell mint like the cards in a meld. When there's
    nothing to say (you're watching, or it's between rounds) the cell stays where it is, empty, so
    the bar never changes shape.
  - **A phone held sideways** has room for one cell beside Scores (the bar is 260 wide there,
    left of your hand). So the round and what's wild stay on their line over the piles ("Round 5
    of 11 · 7s are wild", Text, near-white like every word on the table), and the bar's one cell
    says "Left over: 14 pts" on one line.
- **The line** stays within two lines on the narrowest table (a phone held upright) with a
  15-letter name: "Your turn: take a card from the pile or the discards", "Your turn: tap a card
  to throw away", "Your turn: you can go out!", "Sam's turn". Once someone has gone out it says
  "Last turn: …" for you and "Sam's last turn" for the others; who went out is on their tag.
- **Left over was a chip of its own** until 2026-12-05 (cream felt, 136 px wide, in a different
  place in each design: at the foot of the middle held upright, left of the piles on a phone held
  sideways, left of your tag on a computer). It's a cell of the bar now, in one place.
- **Your hand:** drag cards into any order (no sort buttons; the server keeps your order). Tap
  a card to lift it, tap it again (or the discards) to throw it. Cards in a meld are tinted
  mint all over; this round's wild rank wears a small sunflower star on its top-left corner,
  sticking out past it a little (user, 2026-11-25); the card you just took from the discards
  wears a sunflower "Taken" sticker up its strip, as the cards passed to you in Hearts wear
  "New". The card that would go out has a band of sunflower. A hand of 13 and the card drawn fits
  every design, each card showing a strip at least 21 px wide.
- **Between rounds:** the score sheet's box every card game shares: everyone's hand (you first),
  melds first, then the score sheet (headed Round), who the table is still waiting for, and
  Ready for the next round.

**Waiting for the user's say** (2026-11-30, from moving onto the fixed table):

- The round line's "5s are wild" was sunflower; it's near-white now, since words on the table are
  near-white and sunflower means whose turn it is. *Since 2026-12-05 that line only shows on a
  phone held sideways; everywhere else what's wild is ink on the bar's cream felt.*
- "All in melds" was white words on grass felt (4.4:1, under the 4.5:1 DESIGN.md asks); it's ink
  on mint now, matching the meld tint. The chip itself went from white felt to Spades' cream.
  *Since 2026-12-05 it's a cell of the bar, which is the same cream felt, mint for "All in
  melds".*
- The line no longer says "Sam went out!": with a 15-letter name that and whose turn it is made
  three lines on a phone. The tag says "Went out", and the line says whose last turn it is.
- Between rounds the waiting line now also says who's already ready ("Sam is ready."), as
  Dominoes' does, since both use the one shared line.
