# Card table review: pictures and open questions

Spades, Three Thirteen and Dominoes moved onto the fixed card table on 2026-11-30, all on the one
shared `CardTable` that Hearts uses. These are the questions those moves left for the user, and the
pictures that go with them. What has been answered since is in italics after its question. The rest were answered in the run-through with the user on 2026-12-06 (the review page's database had no answers saved).

- The same questions and pictures are on a private review page, where the answers are saved:
  https://claude.ai/artifact/Y9oaCjah4VWPDPwEdB4V1e (only its owner can open it). The answers are in
  the page's database, collection `answers`, one document per question (`spades-1` to `dominoes-11`)
  with `choice` (`keep`, `change` or `unsure`) and `note`.
- The pictures were taken from 94a31bd, at twice the table's size, and shrunk to WebP. Each name says
  the design (small or large, upright or sideways), the window it was taken in, and the moment.

## Spades (commit 5b62b07)

1. **Upright phone, Us and Them chips.** They sit in two corners, Us top-left and Them top-right. DESIGN.md had both in the top-left. At Note size there's only room there for two one-line chips, which would drop bags and "3 of 5 won". Keep the split, or put both top-left and show less? *Settled 2026-12-05: Us and Them are the two cells of the bar, over your tag, in every design (DESIGN.md, "Your name and Scores"). No chips in the corners.*
2. **Chip wording.** The chips say "3 of 5 won". The old "3 of 5 tricks" doesn't fit the 92 px chip on an upright phone, and "Bid 5 · 3 won" is too wide there too. *Settled 2026-12-05: "3 of 5 won" stays, as the second line of each team's cell in the bar.*
3. **Name room.** Each tag keeps room for the longest line, "Bid 13 · 13 won", so long names take two lines a little sooner than in Hearts. For example, "Wendy Woodworth" takes two lines on your own tag on an upright phone. Keeping room only for one-digit bids would keep it on one line, but a two-digit bid could then end in "…". *Changed 2026-12-03 on the upright phone: the other players' tags are one line (32 thick, 240 long), so a long name ends in "…" instead of taking a second line. Writing less after the name in Spades and Dominoes is still open.* *Settled 2026-12-06: the user left name tags as they are ("the name tags are fine for now"), so Spades and Dominoes keep their tag lines.*
4. **A Hearts edge case (unchanged).** On an upright phone, your own Hearts tag is 1 px too narrow for "99 pts Passed" beside a 15-letter name, so the name ends in "…" while passing. *Settled 2026-12-03: no tag says "Passed" any more (a yellow band shows who still has to pass), and on an upright phone a name is one line that uses the room the points leave.*
5. **Partner's bid.** "Your partner bid 3." was dropped from the bidding question for room. It shows on the partner's tag instead. Is that enough? *Settled 2026-12-06: keep. The partner's bid on their tag is enough.*
6. **Bids take one tap.** That's unchanged, but cards on a phone take two taps (lift, then play). Should bids take two as well? *Settled 2026-12-06: keep. Bids stay one tap.*
7. **Chip width.** Each chip is a fixed width per design, sized for its longest words, so "Us 0" sits in a wide chip early on. Should chips fit their words instead? *Settled 2026-12-05: the chips are gone; the bar's cells are equal widths, sized for the longest words.*
8. **"take?" on its own line.** On an upright phone, the word "take?" wraps onto a line by itself. Balanced line-wrapping on the status line would fix this for every game, but it would also change how Hearts' status line wraps. *Settled by later work: "take?" no longer sits on its own line at 360 (checked 2026-12-06).*
9. **Bid buttons.** They're plain white, not cobalt as before, because DESIGN.md allows one cobalt main button per screen. *Settled 2026-12-06: keep the white bid buttons.*

## Three Thirteen (commit ca79022)

1. **"Went out" replaces the points.** During everyone's last turn, the tag of whoever went out says "Went out" instead of "187 pts". Showing both would leave a name about 80 px on an upright phone, so most names would take two lines. Keep the swap? *Settled 2026-12-06: keep the swap.*
2. **The line no longer says "Sam went out!"** With a 15-letter name, that plus whose turn it is takes three lines on an upright phone, and there's room for two. The tag says "Went out" and the line says "Sam's last turn" or "Last turn: …". Enough? *Settled 2026-12-06: keep. "Sam's last turn" is enough.*
3. **"5s are wild" is near-white now, not sunflower.** Words on the table are near-white, and sunflower means whose turn it is. The star on the wild cards is still sunflower. Bring the sunflower words back? *Settled by later work; skipped in the 2026-12-06 run-through.*
4. **"All in melds" is mint, not grass.** White words on grass come to 4.4:1, under the 4.5:1 DESIGN.md asks. Ink on mint matches the tint on cards in a meld. *Settled by later work; skipped in the 2026-12-06 run-through.*
5. **Left over is a cream chip, the same as Spades' Us and Them.** It was white felt. One chip for both games, `.ct-chip`. *Settled 2026-12-05: Left over is a cell of the bar, which is the same cream felt.*
6. **Left over's place differs by design.** Held upright (phone or tablet), it's at the foot of the middle over your tag. On a phone held sideways, it's left of the piles, with Go out on their right. On a computer, it's left of your tag and the same height. Your tag and Scores keep Hearts' places in every design, so there was no one place it fit in all four. *Settled 2026-12-05: it's in the bar in every design, next to your tag.*
7. **The waiting line between rounds now says who's ready** ("Sam is ready."), as Dominoes' does. The two games now share one line. *Settled 2026-12-06: keep.*
8. **Tablet upright: Left over sits well below the middle.** That's at the foot of the middle, over your tag, with felt between it and the line when Go out isn't showing. Move it up under the line instead? *Settled 2026-12-05: it's in the bar, and the piles sit level with the side tags.*

## Dominoes (commit 94a31bd)

1. **Tablet upright: a narrow board.** The board is the middle column between the side tags, 240 of the design's 600 px, with empty felt beside it above and below the side tags. Moving the side tags up into the table's top corners for Dominoes would give the board the whole width (more than twice as wide), but the seat places are shared with the card games, so they stayed. Move them for Dominoes? *Settled 2026-12-06: on tablets and computers the side tags turn on their side, as on phones, and the board takes the width between them; on a window wider than the table, the board and side tags spread into the felt beside it, and a zoomed board stays inside its own edges.*
2. **The board takes the spare height.** In the card games, a taller window adds felt above and below the middle; in Dominoes the board grows into it instead (the board is felt, so it's still felt between the rows). The side tags stay centred on it. On a 393 × 711 phone that's about 100 px more board. Keep? *Settled 2026-12-06: keep.*
3. **Ends add up to is a chip in the places Left over had.** *(2026-12-05: Left over moved into the bar in Three Thirteen; the bar was tried in Dominoes and dropped, so this chip stays as it is.)* Held upright (phone or tablet), at the foot of the middle over your tag; on a computer, left of your tag. On a phone held sideways the middle is the board's alone, so the chip sits right of your tiles, as tall as your tag, as the total did before the fixed table. To leave it room, the tiles there are 28 px wide (a size smaller, as before), and a hand of 10 or more gets quite small. Smaller tiles, or a shorter board? *Settled 2026-12-06: keep the smaller tiles.*
4. **"Boneyard: 0" stays.** The chip's second line used to go when the boneyard emptied; it stays at 0 now, so the chip, and the board above it, don't change size mid-hand. OK, or "Boneyard: empty"? *Settled 2026-12-06: keep "Boneyard: 0".*
5. **Your tile count is off your tag in every design.** It was already off on phones; tablets and computers showed it too. Your tiles are right under your tag. *Settled 2026-12-06: keep.*
6. **Name room on a phone.** Other players' tags keep room for "· 250 pts · 14 tiles", so a name on them has 99 px before it takes a second line (Hearts: 111). To get 99, the across tag keeps 8 px at its ends on a phone (it was 10, as the side tags' 8 already were). "Bartholomew" fits on one line; a longer single word would break inside a second. *Settled 2026-12-06: name tags stay as they are.*
7. **Back to scores takes two lines.** Scores is 80 or 96 px wide in every design, too narrow for "Back to scores" on one. It's in Scores' own place and size, two lines of Text. Or shorten it (just "Scores", cobalt)? *Settled 2026-12-06: keep "Back to scores" on two lines.*
8. **The tile just played is ceramic now.** An old Cut Paper rule was painting it with the card stock under its sunflower edge, outranking the ceramic. It's ceramic like every other tile, with the same sunflower edge. *Settled 2026-12-06: keep.*
9. **"The first tile goes here."** is Text at 400 now (it was bold), in the near-white of words on the table. *Settled 2026-12-06: keep.*
10. **Not changed, but off DESIGN.md's lists (raising, not fixing):** the "+10" that floats up off the board is sunflower felt (sunflower means whose turn it is) and fades in and out (DESIGN.md: no fading pieces); its words are Subheading (22) now, from 22.4. The tile just played's edge is sunflower too. *Settled 2026-12-06: the "+10" is the scorer's own felt (like their tag), still floating and fading: DESIGN.md now says notes may fade, pieces don't. The tile just played takes the colour of whoever played it on its edge, not sunflower.*
11. **Dominoes isn't placed by dragging.** You tap a tile, then tap its dashed spot. Drags only move a zoomed board. The browser test checks that the wheel zooms round the pointer, a drag moves the board exactly as far as the pointer, and a tap on a spot places the tile there, all on a table drawn 1.4 times its size. Should tiles also be draggable onto a spot? *Settled 2026-12-06: yes. Drag a tile onto its spot (tap, then tap, still works); a tile with only one spot plays there on a double-click or double-tap; on touch, a quick flick toward the board throws a one-spot tile onto its spot.*

## The pictures

### spades

- [`spades-large-sideways-laptop-1280x800-bidding.webp`](spades/spades-large-sideways-laptop-1280x800-bidding.webp)
- [`spades-large-sideways-laptop-1280x800-playing.webp`](spades/spades-large-sideways-laptop-1280x800-playing.webp)
- [`spades-large-sideways-laptop-1280x800-sample-longest-words.webp`](spades/spades-large-sideways-laptop-1280x800-sample-longest-words.webp)
- [`spades-large-upright-tablet-834x1112-bidding.webp`](spades/spades-large-upright-tablet-834x1112-bidding.webp)
- [`spades-large-upright-tablet-834x1112-playing.webp`](spades/spades-large-upright-tablet-834x1112-playing.webp)
- [`spades-small-sideways-phone-sideways-700x360-bidding.webp`](spades/spades-small-sideways-phone-sideways-700x360-bidding.webp)
- [`spades-small-sideways-phone-sideways-700x360-playing.webp`](spades/spades-small-sideways-phone-sideways-700x360-playing.webp)
- [`spades-small-sideways-phone-sideways-700x360-sample-longest-words.webp`](spades/spades-small-sideways-phone-sideways-700x360-sample-longest-words.webp)
- [`spades-small-upright-phone-upright-360x560-bidding.webp`](spades/spades-small-upright-phone-upright-360x560-bidding.webp)
- [`spades-small-upright-phone-upright-360x560-playing.webp`](spades/spades-small-upright-phone-upright-360x560-playing.webp)
- [`spades-small-upright-phone-upright-360x560-sample-longest-words.webp`](spades/spades-small-upright-phone-upright-360x560-sample-longest-words.webp)

### three-thirteen

- [`three-thirteen-large-sideways-laptop-1280x800-long-hand-go-out.webp`](three-thirteen/three-thirteen-large-sideways-laptop-1280x800-long-hand-go-out.webp)
- [`three-thirteen-large-sideways-laptop-1280x800-playing.webp`](three-thirteen/three-thirteen-large-sideways-laptop-1280x800-playing.webp)
- [`three-thirteen-large-sideways-laptop-1280x800-round-end-sheet.webp`](three-thirteen/three-thirteen-large-sideways-laptop-1280x800-round-end-sheet.webp)
- [`three-thirteen-large-upright-tablet-834x1112-long-hand-go-out.webp`](three-thirteen/three-thirteen-large-upright-tablet-834x1112-long-hand-go-out.webp)
- [`three-thirteen-large-upright-tablet-834x1112-playing.webp`](three-thirteen/three-thirteen-large-upright-tablet-834x1112-playing.webp)
- [`three-thirteen-small-sideways-phone-sideways-700x360-long-hand-go-out.webp`](three-thirteen/three-thirteen-small-sideways-phone-sideways-700x360-long-hand-go-out.webp)
- [`three-thirteen-small-sideways-phone-sideways-700x360-playing.webp`](three-thirteen/three-thirteen-small-sideways-phone-sideways-700x360-playing.webp)
- [`three-thirteen-small-upright-phone-upright-360x560-long-hand-go-out.webp`](three-thirteen/three-thirteen-small-upright-phone-upright-360x560-long-hand-go-out.webp)
- [`three-thirteen-small-upright-phone-upright-360x560-playing.webp`](three-thirteen/three-thirteen-small-upright-phone-upright-360x560-playing.webp)
- [`three-thirteen-small-upright-phone-upright-360x560-round-end-sheet.webp`](three-thirteen/three-thirteen-small-upright-phone-upright-360x560-round-end-sheet.webp)

### dominoes

- [`dominoes-large-sideways-laptop-1280x800-hand-end-sheet.webp`](dominoes/dominoes-large-sideways-laptop-1280x800-hand-end-sheet.webp)
- [`dominoes-large-sideways-laptop-1280x800-long-line.webp`](dominoes/dominoes-large-sideways-laptop-1280x800-long-line.webp)
- [`dominoes-large-sideways-laptop-1280x800-placing.webp`](dominoes/dominoes-large-sideways-laptop-1280x800-placing.webp)
- [`dominoes-large-upright-tablet-834x1112-long-line.webp`](dominoes/dominoes-large-upright-tablet-834x1112-long-line.webp)
- [`dominoes-small-sideways-phone-sideways-700x360-long-line.webp`](dominoes/dominoes-small-sideways-phone-sideways-700x360-long-line.webp)
- [`dominoes-small-sideways-phone-sideways-700x360-nothing-fits-draw.webp`](dominoes/dominoes-small-sideways-phone-sideways-700x360-nothing-fits-draw.webp)
- [`dominoes-small-sideways-phone-sideways-700x360-two-players-drew-6.webp`](dominoes/dominoes-small-sideways-phone-sideways-700x360-two-players-drew-6.webp)
- [`dominoes-small-upright-phone-upright-360x560-hand-end-sheet.webp`](dominoes/dominoes-small-upright-phone-upright-360x560-hand-end-sheet.webp)
- [`dominoes-small-upright-phone-upright-360x560-long-line.webp`](dominoes/dominoes-small-upright-phone-upright-360x560-long-line.webp)
- [`dominoes-small-upright-phone-upright-360x560-placing.webp`](dominoes/dominoes-small-upright-phone-upright-360x560-placing.webp)
- [`dominoes-small-upright-phone-upright-360x560-see-the-board.webp`](dominoes/dominoes-small-upright-phone-upright-360x560-see-the-board.webp)
- [`dominoes-small-upright-phone-upright-360x560-start-of-game.webp`](dominoes/dominoes-small-upright-phone-upright-360x560-start-of-game.webp)
- [`dominoes-small-upright-phone-upright-360x560-two-players-drew-6.webp`](dominoes/dominoes-small-upright-phone-upright-360x560-two-players-drew-6.webp)
