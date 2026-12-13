# Jigsaw: design decisions

What every game shares is in [DESIGN.md](../../DESIGN.md). This file holds what is Jigsaw's own,
including the places where it departs from the shared rules on purpose.

**Jigsaw** is played on calm light-grey felt. Every loose piece casts a small shadow; joined
seams have none; pieces locked into the frame lie flat. The frame is a patch of cream felt sunk
a touch below the table (a soft shadow inside its top edge), with no edge line. The tools are a strip along the bottom, one row on phones. Chosen options are
cobalt. The tools are ordinary buttons (the 12 px corner, words in Text), one row even on a
360 px phone, on a strip with the 18 px corner (user, 2026-12-06: they were pills).

- **Everyone else's pointer** is a dot in their colour with their name beside it. It fades a
  few seconds after they stop. **While they talk, rings ripple out from it** and it stays, so
  you can see who's talking and where. With less motion asked for, it's a steady ring. The
  pointers are page elements over the table, so the pulse doesn't redraw the puzzle.
- **The magnifier** (touch screens) shows a single piece straight above the finger and slides
  off the top rather than moving the table. Nothing auto-scrolls except the screen-edge scroll.
- **On a touch screen the table keeps 24 px from the sides** (6 px elsewhere): a swipe that starts
  at a phone's edge is Back, so a piece lying there couldn't be picked up (user, 2026-12-07, from
  the Android test).
- **A touch that just misses a piece still picks it up** when pieces are smaller on screen than a
  fingertip: within 10 px of a piece, if no other piece is nearly as close (then it moves the
  table, as before). A touch on a piece always gets that piece, and the mouse is always exact
  (user, 2026-12-12: people struggled to grab pieces on small phones; a bigger target for every
  piece was ruled out, as it would start grabbing the wrong one).
- **Tidy** gathers the loose single pieces as near the parts of the frame still empty as they'll
  fit, close in to the frame before further out: at the start they ring it, and near the end
  they gather by the gap that's left. The pieces take their turns in a shuffled order, so where
  one lands doesn't give away where it goes (user, 2026-12-12). They lie about rather than in
  rows (user, 2026-12-12: "not so even on the grid"). **No piece touches another**, tabs and
  all, or a group, or a held piece, or the frame: when the room near the gaps runs out, the rest
  go further out (user, 2026-12-12: "I'd rather they were more distant from the puzzle than have
  overlap"). A table too full for the usual air between them (a 20-piece upright picture with
  every piece loose) is laid again packed closer, still with none touching. The deal can still
  lay a tab on a neighbour.
- **The picker**: sizes 6 to 500, the pictures in a new order each time with the first picked,
  and picking only moves the tick. Finished puzzles leave "Continue a puzzle". The sizes are a
  row of buttons the same width (48 tall, at most 80 wide), one row even on a 360 px phone; a
  picture's name is Note on one line, a long one ending in "…" (user, 2026-12-06).
- **Putting a puzzle away** asks first, saying what happens to it: a puzzle of a photo can't be
  continued later; any other is saved. One that isn't a photo, with no piece moved yet, just goes
  (user, 2026-12-06: "Just put it away. Them not losing anything makes this fine."). Pieces moved
  but not joined count as started: it asks, and it's saved (2026-12-07).
- **Smaller pictures offer fewer pieces**: every piece keeps at least 60 of the picture's pixels
  across (`MIN_PIECE_PX`). Bigger sizes are greyed out. The server holds to it too.
- **Your own photos**: a "Your photo" tile first in the grid opens a note (only this table sees
  it, deleted when the table closes, checked first), then the file picker. The phone shrinks it
  to 2048 px and re-saves it, which leaves location and camera details behind; the server
  strips any that remain, has Amazon Rekognition check it, and keeps it in the table's memory
  only. Anyone at the table can add one (4 a table). Puzzles of photos are never saved. Off
  unless the server has a check (`PHOTO_CHECK`).
