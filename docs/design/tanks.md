# Tanks: design decisions

What every game shares is in [DESIGN.md](../../DESIGN.md). This file holds what is Tanks' own,
including the places where it departs from the shared rules on purpose.

**Tanks** is a felt scene: a muted blue sky, slate felt mountains, and ground in layers of olive,
tan, orange and rust over charcoal; craters cut cleanly through the layers. Past the map's edges
the hills carry on as a faded mirror.

- **Sprites** are the user's felt art (`scripts/art/felt-sprite-sheet.webp`, cut by
  `scripts/felt-sprites.cjs`). The tank's player-coloured parts are recoloured per player.
- **Controls** are one felt strip along the bottom; on a phone held sideways they run down the
  right edge instead. Their type is on DESIGN.md's lists (user, 2026-12-06, from pictures): the
  Angle and Power labels and the level line are Note, the readings Strong, and the Drop or Fire
  word and the turn and ± marks Subheading. The wind is Subheading (Strong on a phone or a
  narrow window, Text on a phone held sideways). The names over the tanks are drawn on the
  battlefield and are never under Note.
- **Drop and Fire keep their own colours, on purpose** (user, 2026-12-06: "Keep sunflower", over
  the main button's cobalt): Drop, and Spread when it's ready, are sunflower and Fire is tomato,
  where every other main button on the site is cobalt.
- **A computer window too narrow for the controls** (user, 2026-12-06, from pictures): with a
  mouse, under 500 px wide (user, 2026-12-07; it was 480, where "Press any key to drop" lay on
  the level line), the game dims under a card saying "Make this window wider to play", like the
  card asking an upright phone to turn. The strip stays one row; it fits down to about 470 px,
  and never wraps onto a second. From 500 to 639 px the status ("Press any key to drop") sits at
  the right, above the knock-out notes, rather than centred on top of the lives tag.
- **A phone held sideways** (user, 2026-11-23): one slim row across the top. The mic and caret
  tabs are a fifth shorter than in other games; your lives tag (small hearts, then level and
  knock-outs on the same line) sits beside the mic tab, and the wind beside the caret tab, above
  the controls. In the phone's browser a swipe up on the battlefield tucks the browser's tabs
  and address bar away; on an iPhone with them showing, "Swipe up for fullscreen" shows for a
  few seconds across the middle of the battlefield, faint, and taps go through it. Whenever the
  bars come back (the phone turned upright and back, say), the page quietly returns to the top
  once no finger is down, so the next swipe up always works (tuckBars.ts). So a swipe
  can't drop you, on a touch screen only the Drop button drops you from the helicopter (not a
  tap on the battlefield). Messages (knock-outs, the table's notes, chat) take turns one at a
  time, a couple of seconds each: while one shows it has the whole row between the mic tab and
  Messages to itself, on one line ending in "…" if it's longer, and the lives tag and the wind
  step aside until it's gone (user, 2026-12-07: a long one used to wrap over the level line).
  Only the winner's banner takes the middle. The controls hug the right edge when the notch is
  on the left.
- **Spawn protection** is shown only by the bubble round the tank, which blinks in its last 3
  seconds and faster in the last one; there's no "Protected" line.
- **Framing:** the whole battlefield always fits from a little sky above the highest hill down
  past the deepest valley, clear of the controls (and, on a sideways phone, under the top row):
  better smaller than covered. On short, wide screens the map shrinks and the ground past its
  edges shows dimmed, but never behind the controls. Your helicopter stays in view while you
  ride it, with your mark (your level and the chevron over it) below the buttons along the top,
  never under Messages: on a short, wide screen the view shows a little more sky while you ride
  in (user, 2026-12-07).
- **Coming in** (user, 2026-12-07: "randomize the side they come in on, the height where
  possible and give them all delays"): tanks starting a battlefield together each wait their own
  short delay, come in from a random side (the other side if one just came in on that one), at a
  height of their own, so they arrive spread out instead of in one stack. Everyone is in within
  about 1.3 seconds; the server decides it all.
- **Dropping in never kills you** (user, 2026-12-07: a parachute steers away from other tanks,
  and that could take you over a cliff to a fatal fall): from the drop until your tank first
  comes to rest, no fall can knock it out. After that, falls count as usual.
- **Back in a new tab** (user, 2026-12-07): someone who comes back to the table in a new tab
  (or after a reload) gets their own tank back, as it was: level, knock-outs, lives, spread,
  shield, and where it was. Leaving the table gives it up.
- **Colours by name:** the chevron over your tank, the talking bars and the spawn bubble are
  cobalt; gold touches (the bounty tag's edge and float, your row in the scores, the spread
  pips, the explosion's glow) are sunflower (user, 2026-12-07: "snap to sunflower").
- **The aim line** grows with power in step with the tank: about a tank's width at the lowest
  power, four at full.
