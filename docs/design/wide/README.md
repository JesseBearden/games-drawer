# The wide pages (2026-12-14)

On a computer the landing and each game's page were the phone's 480 column in the middle of a wide
screen. The user picked, from pictures, a "double width" layout for those two pages: two phone
columns side by side. Phones don't change. The rules are in DESIGN.md (At the table, The wide
pages); this file records what was decided and where the pictures are.

## Decided

- **When:** the page itself has 1040 px or more across (`WIDE_PX` in `packages/client/src/lobby.ts`),
  measured on the page, not the window. A computer has it, and so does an iPad held sideways
  (1180). An iPad held upright (820), a narrow window and every phone keep the one column. With
  Messages open beside the page on a 1280 laptop about 900 is left, so the page goes back to the
  one column rather than squeezing two.
- **960 px across:** two 480 phone columns side by side.
- **The landing:** a new, wider picture across the whole column (two hands meeting with a yellow
  and a red puzzle piece, cards and cocoa on the left, dominoes and a smiling tank on the right;
  about 4.3 to 1, so about 224 tall: the six games show on a 1440 × 900 screen without scrolling),
  then everything as before at 960:
  Your table's tags four across (Invite a friend following in the grid) and the games four across,
  Under construction too. The one column keeps the first picture, and share links keep it too.
- **A game's page**, top to bottom: the game's name at the top left over both columns (Heading's
  40, the large layout's size). Left: the clip, alone in its card, then Who's here, two tags to a
  row so "Jesse · You" stays on one line; both stay in view while the right side scrolls. Right:
  the game's own one line and who plays it (the same words as before: the user kept the old
  lines, not the longer drafts in the mocks), How to play, any choices (Spider's suits, Mahjong's
  and River Game's), and the strip last. The strip is held at the bottom of the window with the
  page's felt under it when How to play makes the column longer than the screen, and sits under
  the choices when it's short. No cut over Who's here.
- **Unchanged width:** Game Setup (and Jigsaw's puzzle picker), `/join`, the closed and full join
  pages, sheets (invite, arrival, the vote) and the games themselves.

## Pictures

- `wide-landing-4.webp`: the landing at 1440, games four across (the approved one).
- `wide-game-page-3.webp`: Hearts and Spider on your own (the approved arrangement; its long
  descriptions were drafts, and the old one-line taglines were kept).
- `wide-game-page-3-scroll.webp`: How to play open with friends, and scrolled to the end.
- `hero-compare.webp`: the wide landing with the first wide picture the user tried (four hands
  round a jigsaw) and with the one picked, two puzzle pieces meeting, trimmed. The first was
  dropped the same evening (it has AI mistakes; the user is still working on it), so the other
  pictures here still show it.
- `wide-landing.webp`, `wide-game-page.webp` and `wide-game-page-2.webp` are earlier rounds (six
  across; the clip alone on the left), not what was built.

## The picture's files

The source, 2000 × 667 with a transparent background, is kept whole at
`scripts/art/hero-wide-pieces.webp`. `node scripts/hero-wide.cjs` makes
`packages/client/public/art/together-wide-960.webp`, `-1440` and `-1920` from it with sharp: it
finds the art's band (rows 116 to 550), trims the empty rows above and below to 16 px of margin,
keeping the full width (2000 × 467), resizes to each width (960 × 224, 1440 × 336, 1920 × 448) and
saves `webp({ quality: 86, effort: 6 })` with the transparency kept. It prints the trimmed shape;
the page follows it (`HERO_WIDE_HTML`'s width and height in `lobby.ts`, the wide hero's
`aspect-ratio` in `table.css`). The page asks for one size by the screen's sharpness
(`sizes="960px"`). Another source can go through the same script:
`node scripts/hero-wide.cjs <source>`.
