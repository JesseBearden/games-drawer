# Dominoes: design decisions

What every game shares is in [DESIGN.md](../../DESIGN.md). This file holds what is Dominoes' own,
including the places where it departs from the shared rules on purpose.

**Dominoes**: the places you can play are dashed (they don't pulse). Lines turn at the edge of
the table as an L (the turning tile just past the end of the line), but never at a double or
right after one, which would look like a spinner: those run on a little past the edge instead.
East and west mirror each other (never a pinwheel).

- **Two, three or four players** (user, 2026-11-25): the table picks how many, as in
  Three Thirteen (two sit across from each other; the empty seats don't show, and aren't on the
  score sheet). Everyone always gets 7, so two leave 14 in the boneyard and three leave 7; four
  take all 28. Nothing fits: "Nothing fits: draw a tile" and a Draw a tile (13 left) button, one
  tile a tap, until something fits; with nothing left to draw, you pass. The boneyard shows
  only as its count, on the Ends add up to chip's second line ("Boneyard: 13"): no pile, the
  phone has no room for one.
- **Playing:** tap a tile, then tap its spot. Tapping the picked tile again puts it back. No
  hint text while you play: the yellow shows whose turn it is, the dashed spots where a tile
  can go. The line under the board appears only when there's news ("Nothing fits: you pass").
- **The board zooms** with a pinch, the mouse wheel (or a trackpad pinch, Safari's own gesture
  on an iPad), or a controller's shoulder buttons; no zoom buttons. Drag to look around; a drag
  is never a tap. The green cloth zooms with the tiles, and tiles fade near the screen's edges,
  under the side tags.
- **The table** (2026-11-30) is the fixed card table every card game shares (DESIGN.md, "Card
  and tile games"): the same four designs, tag places and sizes, your tag and Scores as Hearts,
  Spades and Three Thirteen. Where each piece sits in each design is in the Dominoes part of
  `cardTable.css`. What's Dominoes' own:
  - **The middle is the board**, from under the player across to above your tag (on a tablet or
    computer, the column between the side tags). Unlike the card games' middle, it takes the
    window's spare height: the board is felt, so a taller table gives the tiles room instead of
    leaving felt above and below them. Everything the board does is in the design's px: it fits
    the line to its own room in the design, never the window's, and a finger, the mouse wheel or
    a pinch is turned into the design's px (`CardStage.point`) before it moves or zooms the
    board, so the board follows the finger exactly on a table drawn bigger or smaller.
  - **Under the board**, only when there's news: the line, and Draw a tile when you have to. On
    a phone held sideways the middle is too short for one over the other, so they share a row.
    The lines bend from the shape of the whole middle, so the tiles only shrink when these come,
    never refold.
  - **Ends add up to** is a chip (`.ct-chip`), 136 px wide (the only chip left on the card
    table: Spades' Us and Them and Three Thirteen's Left over moved into the bar on 2026-12-05,
    and the bar was tried here and dropped, user: "I don't think the bar is working there"). Its
    places: held upright (phone or tablet) at the foot of the middle, over your tag,
    with the board stopping short of it; on a computer, left of your tag and as tall as it. On a
    phone held sideways it sits right of your tiles, as tall as your tag (as before the fixed
    table: user, 2026-11-22), since the middle there is the board's alone. In a game with a
    boneyard its second line says how many are left, "Boneyard: 0" too once it's empty, so the
    chip, and the board beside it, keep their size all hand. Between hands there's no chip.
  - **Name tags** show the points and how many tiles each player holds ("120 pts · 7 tiles");
    yours shows only your points, in every design (your tiles are right there). The longest a tag
    says, "· 250 pts · 14 tiles", is longer than Hearts' points, so on a phone a name on the other
    players' lines has 99 px before it takes a second line (Hearts' is 111): room for an 11-letter
    word like "Bartholomew" in Note. To make that room, the across tag keeps 8 px at its ends
    there, as the side tags always have, not 10.
  - **Your tiles** stand in a row in the middle of your hand, their tops where the card games'
    cards have theirs: 44 px wide on a phone held upright, 56 on a computer, 60 on a tablet held
    upright, and 28 on a phone held sideways (a size smaller there, as before, to leave the chip
    room). Seven always fit at full size; more than fit share the row evenly, smaller (a hand only
    grows by drawing: 14 is as many as a starting 7 can grow to with two or three playing).
  - **After a hand** you can put the sheet away and look at the board (See the board): the line
    says the hand is over, and Scores becomes the cobalt Back to scores, on two lines, in Scores'
    own place and size (`CardTable.scoresButton`).
  - **The sheet** is the box every card game shares: how the hand went, the scores (you first,
    only the seats in the game), who the table is waiting for, then Ready for hand 5 and See the
    board; after the game, New game, See the board and Switch game.

**Waiting for the user's say** (2026-11-30, from moving onto the fixed table):

- On a tablet held upright the board is the middle column between the side tags, 240 px of the
  design's 600, with felt beside it above and below the side tags. Moving the side tags up to the
  table's top corners for Dominoes would give the board the whole width, but the seat places are
  the card games' own, so they stay for now.
- The board takes the spare height (the card games' middle doesn't); the side tags stay centred
  on it.
- The tile just played was drawn in the old Cut Paper look's card stock under its sunflower edge
  (an old rule that outranked the ceramic); it's ceramic now, like every other tile.
- "Boneyard: 0" stays on the chip once it's empty (it used to go).
- "The first tile goes here." is Text in the near-white of words on the table, 400 (it was bold).
