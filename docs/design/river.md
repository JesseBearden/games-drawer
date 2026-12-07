# River Game: design decisions

What every game shares is in [DESIGN.md](../../DESIGN.md). This file holds what is River Game's
own, including the places where it departs from the shared rules on purpose.

- **Sideways only** (user, 2026-12-05), like Tanks: the river is a wide picture, so a phone held
  upright gets "Turn your screen sideways to play" over the game, with the bar still usable. This
  is the one departure from "four layouts". Also considered: running the river top to bottom on an
  upright phone (pieces about 32 px, a real chunk of work), shrinking the whole river to fit across
  (pieces about 18 px, too small to tap) and a close-up that follows your boat (changes the game).
- **Swipe up for fullscreen** (user, 2026-12-06), as in Tanks and Mahjong: in a phone's browser
  held sideways, a swipe up on the river tucks the browser's tabs and address bar away, with the
  same hint. Tapping the water is the game, so while the bars are showing a finger counts as a
  tap only when it lifts without sliding: a swipe can't send your boat off or pick up a piece.
  Once they're tucked away, a tap counts the moment you touch, as before, and a swipe on the river
  can't bring them back mid-race.
- **Computer players** (user, 2026-12-06: "Don't make the opponents too good"): Game Setup asks
  "How many players?", 1 to 4, starting at just the people here (on your own, as before, until
  someone picks more), and computers make up the number. Two or more players race a timed round,
  so "How long a round?" shows only then. The computers have robot names and the small computer
  screen on their tags (in the corner and over their boats), and take the felts nobody here has,
  keeping theirs all race. Someone who joins partway takes over a computer's boat where it is,
  with their own scoreboard from zero, so the river keeps the number picked. How they play is in `packages/server/src/games/riverBots.ts`: they see the river as
  a person does and paddle like anyone; they choose the next piece 1.1 to 4.2 seconds after a
  pickup (each a little quicker or slower), so only now and then is it quick enough to double;
  they pick one of the nearest three pieces they may take, not always the nearest; about one
  piece in sixteen they slip and take one that ends their run; and they leave a piece alone that
  another boat is nearer to and after. Measured over 30 three-minute rounds against three of
  them: someone choosing within 1.3 seconds, or within 3, won every one; someone taking 2.5 to 5
  seconds won 10 (their median end score about 25; now and then one gets lucky into thousands).
- **Back in a new tab** (user, 2026-12-07), as in Tanks: someone who comes back to the table in
  a new tab (or after a reload) gets their own boat back where it was, with their score, best,
  run and clock as they were. Leaving the table gives it up.
- **Green felt under the bar's tabs** (user, 2026-12-05): the river's grass bank, not the grey mat.
- **The water** is two named felts, river (the shallows) and deep (the channel down the middle).
- **Everyone's colour is their own felt** (`felts.ts`, user 2026-12-06), the same as their name
  tag in every other game: their rider's clothes are dyed in it, and everyone else's tag in the
  corner is in it. **The tag over each boat** ("You" over yours) stays cream, underlined in
  that felt (user, 2026-12-05): in their own felt, sky above all, it blended into the water.
  (Until 2026-12-06 the riders and underlines were in the Tanks colours, cobalt, tomato and so on.)
- **The dashed ring** round the piece your boat is after stays (user, 2026-12-05: it works here).
- **The litter is felt art** (user, 2026-12-05): of three styles made (Raised Felt, Flat Cut and
  Stitched), Raised Felt is being tried first, Flat Cut is the other choice, and Stitched is out.
  The sheet comes 5 × 3 in 400 px cells, columns animal (pool toy), can, ball, food (produce),
  shoe and rows yellow, red, green; `scripts/river-sprites.cjs` maps that to the game's numbering
  and leaves loose specks behind. No shadows on the art: the game adds its own. The green
  produce is called Cabbage in the game and Lettuce on the art sheet.
- **The boats are felt art in layers** (user, 2026-12-06, the "Layered Raised Felt" pack): three
  matching 4 × 2 sheets of 400 px cells, the eight empty boats, a rider for each, and a tint map
  saying where the rider's clothes are. Riders without hats to start (a hat version came too,
  with the hat dyed as well). The cutter keeps every cell whole and at one scale, so the layers
  still line up and every rider is the same size; the game lays the rider in the boat and dyes the
  clothes in the player's felt, using the pack's own recipe. Only the boats on the river are
  fetched.
  - **Each boat's front points right in the art**, and so does every rider; the game turns the
    boat to the way it's going. Seated in five boats, tucked in the inner tube, straddling the
    pool noodle facing forward (user, 2026-12-06), and standing on the paddleboard.
  - No shadows in the art, and even light from straight above: the game adds a shadow under the
    boat and rider, offset down the screen whichever way the boat points.
