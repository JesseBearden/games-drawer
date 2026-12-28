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
- **The picker**: sizes 6 to 500, three rows of three pictures (user, 2026-12-15: "Having 5
  makes it jump around a little more than I'd like"): Your photo and Surprise me, then the
  table's photos, then the gallery's, **in a new order each visit** (user, 2026-12-28: a different
  picture first each time, not Penny Pickles always; it was the gallery's own order from
  2026-12-15). They're shuffled once, as you come to the page: nothing moves while you look, pick,
  search or the page is drawn again, and All pictures and a search have the same order. ‹ and
  back, or back from a puzzle, is a new visit. The order is yours alone, and `PUZZLE_IMAGES` keeps
  its own. Surprise me is picked as the page opens (user,
  2026-12-15; it was a picture picked at random), and picking only moves the tick. Finished puzzles leave "Continue a
  puzzle". The sizes are a
  row of buttons the same width (48 tall, at most 80 wide), one row even on a 360 px phone; a
  picture's name is Note on one line, a long one ending in "…" (user, 2026-12-06).
- **Finding a picture** (user, 2026-12-15: A's search on the page with no tags, "'Search, like
  dogs, animals, flowers, paintings'", and Show more pictures opening C's window, no tags, ideally
  scrolling on and on; the directions are in jigsaw-search/): the search box under Choose a puzzle
  shows only the gallery pictures it finds (9 at most, three rows) while something's typed, and
  hides Your photo and Surprise me; Continue a puzzle stays (user, 2026-12-15: it disappearing
  "makes it all jump up"); Show more pictures opens All pictures, a sheet with the
  same search (one search, two boxes) and every picture it finds, 24 drawn at first and 24 more
  each time the end comes near (`jigsawPicker.ts`). Searching is yours alone; tapping a picture
  in the sheet picks it, closes the sheet and shows it on the page. The picked picture is always
  on the page: one further along (yours or a friend's) comes first, in the last one's place, and
  stays there while you look. On a large layout All pictures is as wide as the page, six across
  (user, 2026-12-15: "The original mock had it wider"). Matching is `findPictures` in `packages/shared/src/puzzle.ts`: the title
  and each picture's hidden `tags` (Photo or Painting first, then README's Dogs, Animals, Flowers,
  Places, Bright, Space, and Cats, then plain words that are true of it by looking, like birds,
  boats, water, fall, farm, buildings, houses, trees, sky, people, nature, Christmas), and its
  colour words, ignoring case and accents, singular or plural, the start of a word (so it finds as
  you type), and a short list of words that mean the same (puppy and pup find the dogs, art and
  picture the paintings, garden and blossom the flowers, sea, ocean and lake the water, forest
  the trees, home the houses, landscape and scenery nature); every word must match. New
  pictures need their tags: the unit test checks each has its kind. Claude's calls are in
  DESIGN.md's Jigsaw part.
- **Colour words** (user, 2026-12-15: "Is there a way to analyze all of the photos and come up
  with more search terms? 'Green', 'Buildings', 'Blue', 'Nature', etc?"): red, orange, yellow,
  green, blue, purple, pink, brown, white and black come from each picture's pixels:
  `scripts/puzzle-colors.ts` sorts them into those colours and gives a picture a colour's word
  when it covers enough of it (bright colours from about 5%, green 20%, blue 15%, white 30%,
  black 35%, brown 45%, so "blue" finds the sea and sky, not a speck), plus a few corrected by
  looking (autumn leaves are orange, flamingos pink). It writes `packages/shared/src/puzzleColors.ts`;
  run it again (`npx tsx scripts/puzzle-colors.ts`) whenever a picture is added or changed.
- **The gallery** (155 pictures since 2026-12-15: the user's 8, the 48 picked 2026-11-16/17 and
  99 more picked from docs/design/jigsaw-photos/, every one public domain or CC0, credited in
  CREDITS.md): in `PUZZLE_IMAGES` the first 12 are the user's choice and stay as they are; after them each kind
  (dogs, cats, birds, other animals, flowers, food, seasons, towns, harbours, places, bright
  things, paintings, prints, space) is spread evenly, so neighbours differ. (The page shuffles a
  copy each visit, since 2026-12-28.) A picture's shape must
  let every piece count cut it into nearly square pieces (puzzle.test.ts): a nearly square one
  can't make 6 (it's 2 by 2 or 3 by 2), so the quilts, the Tiffany window and a few others were
  cropped a little to a shape that works (each crop is in CREDITS.md).
- **Putting a puzzle away** asks first, saying what happens to it: a puzzle of a photo can't be
  continued later; any other is saved. One that isn't a photo, with no piece moved yet, just goes
  (user, 2026-12-06: "Just put it away. Them not losing anything makes this fine."). Pieces moved
  but not joined count as started: it asks, and it's saved (2026-12-07).
- **One saved puzzle can be open at two tables** (friends who did it together each carry on at
  home), and nobody's work is lost: when a table is about to save and finds the other has saved
  since, it keeps its own as a separate save and goes on with that one (Claude's call, 2026-12-28;
  the last to save used to wipe out the other's). Nobody is refused or told. The two are then two
  puzzles: the new one goes on the Continue list of everyone at that table, beside the first.
- **Smaller pictures offer fewer pieces**: every piece keeps at least 60 of the picture's pixels
  across (`MIN_PIECE_PX`). Bigger sizes are greyed out. The server holds to it too.
- **Your own photos**: a "Your photo" tile first in the grid opens a note (only this table sees
  it, deleted when the table closes, checked first), then the file picker. The phone shrinks it
  to 2048 px and re-saves it, which leaves location and camera details behind; the server
  strips any that remain, has Amazon Rekognition check it, and keeps it in the table's memory
  only. Anyone at the table can add one (4 a table). Puzzles of photos are never saved. Off
  unless the server has a check (`PHOTO_CHECK`).
- **Your photo's tile** (Claude's call, review 2026-12-15, not the user's): sky felt with the
  camera on it in ink, where a picture would be, as Surprise me has lilac and a die. It was a
  dashed cobalt outline, and DESIGN.md's felt has no outlines. Sky is Jigsaw's own felt and sits
  quietly beside lilac and the pictures; the small square beside a photo being added matches it.
- **Surprise me** (user, 2026-12-15): a tile after Your photo, in lilac felt with a die on it
  (the die that was beside the join page's name box), picked like a picture. The line under the
  picker says "Surprise me: a picture picked when the puzzle starts, about 100 pieces." When the
  puzzle starts, the server picks from the gallery only (never a table's photo or a saved
  puzzle), only pictures that have the pieces chosen (500 at most), and one this table hasn't
  done yet while there are any; Messages names it as it names any picture. The pick is just
  "surprise" travelling like a picture's name, so searching, filtering and pages of pictures
  later don't change it.
- **New puzzle** (user, 2026-12-15) puts the puzzle away with nothing picked, as leaving a game
  does: everyone lands on Jigsaw's page with the picture and pieces they had still marked
  (Surprise me stays Surprise me, so the next one is a new surprise; a saved puzzle isn't marked,
  since it's been put away), and starts the next as from any game's page.
