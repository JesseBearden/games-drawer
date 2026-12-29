# Games Drawer design rules: Felt

Games Drawer is for hanging out with family and friends, some of them not technical. It works on
phones, tablets and computers, and people should be able to jump in and out easily. Every screen has
to make sense to someone seeing it for the first time.

The look is **wool felt**, like a card table and a puzzle mat. These rules keep it consistent. When
a mock or a new screen disagrees with them, the rules win, or we change the rules on purpose.

**Being adopted (from 2026-11-27, on the `design-system` branch):** the short lists below (five
text sizes, three corners, one shadow colour, colours by name, four layouts) are agreed, and the
code is being moved onto them. Until that's done some screens still use older values; the design
page on the dev server (`/design.html`) shows the lists and every shared piece as built.

**Who it's built for** (user, 2026-11-28): not only the family's own devices. Any phone built in
the last three years should be able to use the site, as well as tablets and computers. In practice
that means a phone as narrow as 360 px, an iPhone in Safari with its bars showing, and both ways up.

**No quiet exceptions** (user, 2026-11-28): the aim is few or no exceptions to these lists. If
something that's asked for doesn't fit them (a size between two on the list, a new colour, a
corner of its own), whoever is building it says so before building it, and we work out a fix
together: use the nearest value, change the layout so the listed value fits, or change the list on
purpose. An exception is never added quietly. The one standing exception is Mahjong, pinned as it
was until its own fixes. Its tags, names, phone buttons and sheet titles moved onto the lists on
2026-12-06; what it still pins is in [its notes](docs/design/mahjong.md).

## 1. Everything is felt

- **Every coloured shape is its own piece of felt.** It has a palette colour, the felt's grain, and
  a shadow that shows what it lies on. No flat boxes, gradients, glows, frosted glass, or outlines
  drawn as thin lines.
- **Warm, not kiddy.** It should feel inviting and easy, never like a site only for children.
- **Light comes from above, and there is one shadow colour.** Shadows fall downward. Every
  shadow, shaded edge and dimmed table uses `--shade` (the warm dark measured from the user's
  felt mock) at whatever strength it needs; no other shadow colour is typed in by hand (user,
  2026-11-27: one type of shadow; 2026-12-06: "We should use just one shadow color"). That goes
  for what's drawn on a canvas too (Jigsaw's pieces, Tanks' hills, River Game): `shade()` in
  `html.ts` reads `--shade`. The light is `--light` the same way (pure white at a strength: a lit
  top edge, the lip under pressed words; `light()` on a canvas). A piece sits at one of five heights:
  - **Laid down** (`--laid`): felt that isn't a button (user, 2026-11-22): name tags, taken
    seats, messages, status and score chips, the strips that hold buttons, the clip card on a
    game's page, an open fold, the little green table on a game's page. A thin piece of felt lying on what's under it:
    no rounded, lit edge, just a fine dark line where it meets the felt below. **Only buttons
    stand up** off the table (an open seat is a button: tap it to sit), so you can tell what to
    tap. Whose turn it is shows by colour, not by lifting the tag. Things that pop up over
    everything else (sheets, notices, Messages, the Ready strip) are still held up.
  - **Pressed** (`--lift-0`): a button while it's being pressed (it sinks into the felt).
  - **Resting** (`--lift-1`): buttons, cards, tiles.
  - **Lifted** (`--lift-2`): the thing you picked, hover.
  - **Held** (`--lift-3`): a card or piece you're dragging, and pop-up panels.
- **Depth comes from shadow**, like the user's mock: a lit top edge and a dark shadow hugging the
  piece, not a visible side band.
- **No blue outlines.** Something picked lifts or turns cobalt.
- **Words look pressed into the felt.** Words straight on a table (green or grey) are near-white (`--table-words`).
- **A piece shouldn't lie on its own colour.** It needs to differ from what's under it, not just by
  its shadow. Treat this as a strong habit, not a law: if you do stack a colour on itself, decide
  that on purpose. Game tiles are each their game's colour.
- **Tap or type:** things you tap stand up and cast a shadow; boxes you type into are cut into the
  felt (`--cut-in`), so the shadow falls inside: along the top wall, soft all round, with light
  on the lower lip, and no darker rim, which read as a thin grey outline (user, 2026-12-15, from a
  before/after of the critique's B8). A spot pressed deep into the cloth where something goes
  (Solitaire's empty spots, the vote's timer) keeps the rim (`--cut-deep`): on the green table
  the spot doesn't show without it. A line between two groups is cut in too, a
  shallow groove (`--cut-line`): between the parts of the landing, over Who's here on a game's page
  (on Jigsaw's, under it, over the puzzle picker), and over Under construction when a game is
  under it (user, 2026-12-07).
- **The fold** (user, 2026-12-14, picked from pictures: "A, but with C opened"): words you can
  open and close in place, such as How to play on a game's page. Closed, it's a
  white felt button the width of the page, standing up, with its name at the left and a ▾ at the
  right. Open, it lies down as one flat piece of white felt (laid, the large corner): its name and
  a ▴ on top, which you tap to close it, a score line cut in under them (`--cut-line`), then the
  words. Folds start closed. A fold can hold choices too (Additional Settings, user, 2026-12-28): the
  page's usual buttons, standing on the flat felt, each under a heading the size How to play's are
  (Text, not the page's Subheading, so it doesn't outgrow the fold's own name: Claude's call).
- **Pictures sit straight on the page, not in a box:** cut them out (a transparent image) rather
  than blending a white background away, which iPad Safari doesn't do inside scrolling pages.
  Never crop them; they keep their own shape.
- **A game's clip is the one rectangle:** a short video of a game can't be cut out, so it's a plain
  rectangle with the medium corner (12 px), lying flat in its card with no frame or shadow of its
  own. The card is laid down (it isn't a button), with the large corner like a strip (user,
  2026-12-05: "We'll see how it looks in real life"). A clip fades through the card's white only
  where it loops and when the page first shows it. Tapping another game cuts straight to that
  game's clip once it's playing, starting just past its opening fade, with the old clip left up
  until then: no white between them and no fading one into the other (section 5). Once any
  picture is up there (the game's still or its clip), white never follows it: the still shows only
  when the clip won't play or is slow to start, and a clip that starts after it cuts in the same
  way. (The user saw the old white dip as "a subtle flash" on a computer, 2026-12-05.) A clip
  keeps going (user, 2026-12-28: they sometimes stopped): one the browser pauses goes on by itself
  while the page is in view, or once it's back. One the browser won't play (an iPhone in Low Power
  Mode) keeps its still, tried once more only when the page comes back into view.
- **Game icons come in two sizes** (user, 2026-12-05): 44 px on a game tile, and 88 px in the
  middle of a clip's place until that game's clip exists. A game's name heading its page and Game
  Setup is words only (user, 2026-12-14: "It blends too much into the felt. Just have it say
  'Hearts'"); the 36 px one beside the name in Game Choice's card went with that card.
  The one on the little green table under the seats is a share of that piece, like a card's
  corner.
- **Join a friend and the join page fit one screen:** their main button shows without scrolling
  on every device, so sizes there follow the screen's height as well as its width. The landing
  scrolls (user, 2026-12-14): it's the front page, with the games under the welcome. The one
  exception is a phone held sideways, where a way-in page may need a scroll (user, 2026-12-03).
- **Never rotate a piece to change its orientation**, because its shadow would turn with it. Draw the
  vertical version instead, as with dominoes. (Writing can run sideways: see Dominoes on a phone.)
- **Three corners** (user, 2026-11-27), so pieces of a kind are cut alike:

  | Corner | Size | For |
  | --- | --- | --- |
  | Small, `--corner-s` | 6 px | marks and the smallest pieces |
  | Medium, `--corner-m` | 12 px | buttons, boxes you type into, name tags, chips, game tiles, the bar's tabs, a game's clip |
  | Large, `--corner-l` | 18 px | sheets and strips |

  A piece takes the nearest of the three to what it had (up to 8 px small, 9 to 14 medium, 15
  and over large), which is what the user picked from pictures as "tidy today". A tab hanging
  from an edge is rounded on its free side only. Dots and pills are fully round
  (`--corner-round`). Cards, dominoes and Mahjong tiles keep a corner that is a share of their own
  width, so it grows and shrinks with the piece.

## 2. Colours

Use as many felt colours as make sense. Only the **signal colours** are strict: each one means
exactly one thing, so nobody has to guess.

| Signal | It means |
| --- | --- |
| Cobalt | The main button (one per screen), the words on other buttons, links, something picked |
| Sunflower | Whose turn it is (while Hearts passes cards: everyone who still has to pass). In the solitaire games, which have no turns: what a hint points to (Claude's call, 2026-12-28) |
| Tomato | Something is off: a mic the table can't hear (not on yet, turned off, muted, or not working: blocked, or none found), unread messages, leaving, and what's wrong (a wrong code, a name that's missing: a strip of tomato felt laid flat on the page, white words; user, 2026-12-15, from pictures: kept over ink words beside a small tomato mark, "The current looks better"). The mic tab is cobalt only while the table hears you (user, 2026-12-15; a mic off because you chose was white, 2026-12-14) |

The rest: linen (the pages, and every sheet's body), paper (cream: a sheet's header or title band, Messages, the bar's tabs), white, mat (grey), the green card table (`--baize`), dove
(the light grey Jigsaw table), sky, mint, butter, lilac, peach, blush, kraft and grass, River
Game's two waters, river (the shallows) and deep (the channel), and Tanks' battlefield: mist and
slate (the mountains), olive, orange and rust (the ground's layers, with kraft) and charcoal (the
deepest ground); its sky is sky. The exact
colours are the user's swatch sheet, in `felt.css`; `/felt-swatches.html` on the dev server lays
ours out like it. Add a colour when something needs it; each one needs its own felt sheet (see
"Where things live").

- **Linen is the pages** (user, 2026-12-15, from pictures of paper, white and one between: "lets
  try the in between"; "It probably needs a name and needs to be added to design if we stick
  with it"): the landing, a game's page, Join a friend, Privacy, House rules and the FAQ,
  the browser's bar and the colour before the page loads. Messages and
  the bar's tabs stay paper; sheets became linen under paper (Sheets are paper over linen). The user wasn't sure paper was right: "I don't think
  it's the right color, but I'm not sure that I know how to fix it yet." From pictures of steps
  from halfway on to white (25%, 50%, 75%) and a less-yellow cream as light as 25%, the user
  picked 25%: "25% was the one that was feeling closest to me", then "Use 25%". So linen is five
  eighths of the way from paper to white in colour and grain (`felt-textures.cjs`): light enough
  that paper's heaviness is gone, warm enough to stay felt, and white buttons and panels still
  stand off it. Less yellow at the same lightness read grey next to the white felt and the
  paper tabs.
- **Sheets are paper over linen** (user, 2026-12-15, from pictures of the menu with a kraft
  header on paper, a paper header on paper, and a paper header on linen: "I think the linen body,
  paper top"). The menu, Game Rules and Jigsaw's pictures sheet: a linen body under a header of
  paper (it was kraft). Messages stays paper (user: "I actually hadn't checked messages, but it
  looks good sticking to paper. It gives it more distinction"). The user, for the rest: "The
  other dialogs should follow the paper over linen look of this going forward"; then, from
  pictures of Invite, a friend arriving and Leave the table? with a linen body and the title where
  it was, or with the title on a band of paper: "Lets go with B". So every other sheet is linen
  with its title on a **band of paper** across its top, edge to edge, raised a little off the
  linen (`--lift-1`), and scrolling with the sheet: Invite, a friend arriving, the vote, Swap
  seats, Play full screen, Still playing?, Leave the table, the mic help, Your name, the score
  sheets (the card games, Dominoes, Mahjong), Spades' bid sheet, Solitaire's win and River Game's
  results. On a phone held sideways the score sheet runs up level with the tabs, so its band runs
  under them, and its words keep to the room between them (Claude's call). Spades' bid sheet on a
  phone held sideways: the band across both columns, the bids so far beside the bids (Claude's
  call, to keep in its room). Not a sheet: Mahjong's card for a tile someone discarded (in
  Learn), which stays paper (Claude's call).
- **One colour for one job across games** (user, 2026-12-08: "we have a lot of shades of blue").
  Sky is one blue halfway between the swatch sheet's sky and Tanks' old muted sky (air): Jigsaw's
  tile, a person's felt, Tanks' sky and River Game's ripples. A colour stays apart only where the
  difference does a job: Tanks' far mountains (mist) against the sky ("we lose the depth in
  tanks" if they're one), and olive, Tanks' grass, which suits the ground under it better than
  grass ("leave olive in for now"). Olive is also the table under Solitaire, Spider, FreeCell and
  Pyramid (user, 2026-12-14: "move the solitaire games to olive background instead of baize"); near-white
  words on it are only 3.7:1, so nothing is written straight on it (who you're watching sits on a
  cream chip).

- **Each game has its own colour**, used for its tile: Jigsaw sky, Dominoes mint, Hearts butter,
  Spades lilac, Tanks peach, Three Thirteen blush, Mahjong kraft, River Game dove (user,
  2026-12-05, over grass, baize and mat: its icon's green banks were lost on green, and white
  words on mat fall short of 4.5:1), and for the user to judge, Solitaire white, Spider mist and
  FreeCell orange (2026-12-13; ink on mat is only 3.45:1). Pyramid (2026-12-14) shares Spades'
  lilac for now (user: "Lilac is fine for now"), because every felt left over is too dark for ink
  (river 3.86:1, slate 4.40:1) or is the page itself (paper); its icon is a stand-in too, the phone Ace of hearts
  ("You can just use a generic icon for now. Like the Ace of hearts").
- **Ink on any felt needs a contrast ratio of at least 4.5:1.** On the deeper colours use full ink,
  even for small notes.
- **One cobalt main button per screen.** Other buttons are white felt with cobalt words.
- **Player colours** where you tell people apart on the board (Tanks, Jigsaw pointers) come from
  `packages/shared/src/palette.ts`: cobalt, tomato, sunflower and grass first. Names in the Tanks
  notes are ink, underlined in the tank's colour (coloured text is hard to read).
- **Each person's own felt** (a trial, user 2026-11-22; `felts.ts`): a light felt that stays with
  the name. Their name tag on Your table, the seat they pick there, and their name tag in
  every card and tile game (Dominoes first; Hearts, Spades and Three Thirteen since 2026-11-25)
  are all in it, and so are River Game's riders' clothes and the tags in its corner (2026-12-06),
  and in Dominoes the "+10" when they score and the edge of the tile they just played (2026-12-06);
  the computers take the colours nobody has. They're sky, lilac, peach and mint first, then blush, kraft, white and dove. Never sunflower or butter (whose turn it is),
  tomato (something's off), cobalt (a button) or grass (it vanishes into the green table). In
  a game whose turn it is shows as a band of sunflower round that person's tag. While Hearts
  passes cards it's everyone's turn at once, so the band is on everyone who still has to pass and
  comes off as each one does; no tag says "Passed" (user, 2026-12-03: a mark, not a word, which
  also let the tags get shorter). Ready on Your table is a cobalt tick on the tag's corner. In a
  vote to switch games, the same corner carries each answer on the proposer's sheet (user,
  2026-12-14): the cobalt tick for Okay, an **ink cross** for Keep playing (ink, not tomato:
  wanting to keep playing isn't something wrong), and nothing for no answer yet.
- **The time left to answer a vote is a pie of sky felt** (user, 2026-12-14, picked from pictures
  over sunflower): sky felt cut into the sheet, masked down as the seconds go. Not final: the
  user is also looking at peach, mint and butter, so its felt is named once (`--vote-felt` in
  `table.css`). Sky is also a
  person's own felt; it's used here on purpose, on a sheet away from the tags, and it means
  nothing more than "time left". Sunflower stays whose turn it is.
- **Talking shows as rings** of the tile's own colour rippling out from a person's tile: their
  name tag and seat on Your table and their name tag in every card game (user 2026-11-23), as
  round a Jigsaw pointer. With less motion asked for, it's one steady ring. Only a list (who's on
  the mic) uses the three little bars. Someone counts as talking until 0.4 s after their voice
  drops, so the rings carry on through the pauses between words instead of starting over, and
  each ring is its own layer, so it never redraws the felt under it (2026-11-24).
- **Playing cards are ivory card stock**, thin (a soft shadow close under them, no thick edge).
  - **Code draws everything that has to be exact:** corners, numbers, suit marks, the layouts of the
    number cards, and the layered Aces. Generated pictures get pips and corners wrong, so never
    take card mechanics from them.
  - **The Jacks, Queens and Kings** are the user's portraits, one per card, in
    `public/art/cards/`, with their shadows baked in. Don't put SVG filters on cards: they made
    frames slow enough to drop controller presses.
  - **Jokers** are the user's art, as whole card faces (`joker-black.webp`, `joker-red.webp`).
  - **The phone face** (user, 2026-12-14, their own design): the rank big in the top-left corner
    with its flat suit beside it, one big papercraft suit in the middle, and its own Jacks,
    Queens and Kings (`public/art/cards/phone/`, cut from the user's art by
    `scripts/phone-royals.cjs`). Code draws the rank and the corner suit (`phoneFaceSvg`). The
    big middle suit is the one suit mark that's a picture, not code: the user's papercraft suits
    (`scripts/art/papercraft-suits/`, `suit-<S>.webp`), at the user's word ("You can use these
    for the hero images in the middle of the card"). Its red is theirs, `--card-red-paper`, a
    touch deeper than `--card-red`, and the corner uses it too so the two match. For cards that
    overlap on phones: Solitaire, Spider, FreeCell and Pyramid use it on the two small designs.
  - Suits are classic red and black.
  - **Backs are the user's felt card backs**: 30 of them, `public/art/backs/back-01` to
    `back-30.webp`. A game picks one at random for the whole table, a new one each new game
    (`CARD_BACK_COUNT`). Each picture is cut tight to its card, with no
    see-through border, so a pile is exactly the size of a face-up card beside it and sits square
    on its place (user, 2026-12-05: the pile looked smaller than the card next to it, and off
    centre). `scripts/card-backs.cjs` cuts all 30 from the two sheets in `scripts/art/`; a new
    back goes on a sheet and through the script, never in by hand. A back casts the same shadow
    as a face-up card (2026-12-05; it was a little heavier and wider). It's drawn from the art's
    own shape (`.felt-back`), since the art's corners are a touch rounder than a card's and a
    card's own shadow would stand off them; while the pile wears its sunflower band, the band
    and lift are the card's own, exactly as on the discards.
- **Dominoes are matte ceramic**: clean warm white, pressed-in pips, a crisp middle line.
- **Illustrations** can use any colours they need, like skin tones.
- **A colour is used by its name** (user, 2026-11-27). Nothing is typed in as a hex or rgb value
  outside the palette in `felt.css`, apart from the black and white of a cut-out mask. Two
  colours a hair apart are one colour: use the named one, or name it once if it's new. Beside
  the felts, `felt.css` names what isn't felt: ink and soft ink, `--table-words` (also the boxes
  you type into), `--light`, `--shade`, the card stock, and the dominoes' and Mahjong tiles' own
  colours (`--domino-…`, `--mahjong-…`). On a canvas, `named()`, `tint()`, `light()` and
  `shade()` in `html.ts` read them.

## 3. Words

Use one word for each thing, everywhere.

| Say | Don't say |
| --- | --- |
| table | room, party, lobby, session |
| table code, or code for short | room code, PIN, ID |
| Start Hearts (a game's page on your own: the computer plays the empty seats). There's no "Start a table" any more: a table opens when you start a game or invite someone (user, 2026-12-14). | create, host, Start a table |
| Play Hearts with everyone (a game's page with friends here: it picks the game for the table, with your choices, and is your I'm ready; user, 2026-12-14). Jigsaw's on your own is **Start puzzle**. | |
| Join | enter, connect |
| mic | voice, voice chat, audio. Exception: help for allowing the microphone says "microphone", because that's the word in the browser's own prompt. |
| Mute mic / Unmute mic | an icon on its own |
| Messages | chat |
| Game Rules (the menu's button, and the title of the sheet it opens: user, 2026-12-15, agreed from Claude's recommendation; the sheet said "How to play Hearts"). A game's page keeps its **How to play** fold. | Help, How to play (for the sheet) |
| Invite. The tag beside your own and the sheet's title say **Invite a friend** (user, 2026-12-14: "Invite a friend maybe? Or Add a friend"), and so do the Invite tab's label and tooltip (a person with a plus, in the top-right corner: user, 2026-12-15). | share, send link, Add a friend, Invite someone |
| Optional (beside a box you can leave empty, like Their name in Invite: user, 2026-12-14) | (you can leave it blank) |
| Copy (copies the table code, just its six letters) and Add your name first (in the code's box until the table knows your name) | Copy code, Copy link |
| Join a friend (the corner tab on the landing, and its page at /join, for a table code) | enter a code |
| Who's here (the people at the table, on a game's page; for a game with seats, the seats themselves) | players, members |
| Computer, with Tap to sit under it (an empty seat on a game's page: the computer plays it until someone sits there; user OK'd, 2026-12-14), and the small computer screen after Computer, the mark a computer player's tag has in a game (user, 2026-12-15: "Maybe just add the little computer icon?", for the critique's "empty seats outrank people"). In a game, the computer's tag has a robot name instead. | Open seat, Pick your seat |
| Switch game (the menu in a game. A game's page has no Switch game: ‹ takes only you back to the games, 2026-12-14) | change game, back to lobby |
| Back to Hearts (stepped out of a running game: back into it), with Still going under the game's name on the landing's strip (user, 2026-12-14). The same words take you back to a game picked for everyone, from the landing or another game's page (2026-12-14). | |
| Propose Spades (another game's page while you're stepped out: it asks everyone; user, 2026-12-14) | |
| Okay, with Keep playing Hearts (the vote's sheet: user, 2026-12-14). Okay is the user's word, the one button that agrees rather than says what happens. | OK |
| Cancel (the proposer's own vote sheet only: it ends the vote, user 2026-12-14) | |
| Not now (the plain button on the sheet when a friend arrives: the mic tab stays there for later) | Later, Skip, No thanks, Cancel (there) |
| See the games (the one main button on a table you can't join: closed, full, or too many tries. The other way-in pages don't have it: Games Drawer at their top goes to the landing; user, 2026-12-15) | Back to home, start your own table |
| Swap seats, with Stay here (the sheet when someone taps your seat: "Jesse wants to swap seats"; user, 2026-12-15). On the seat you asked, **Asking to swap** until they answer. | Trade seats, Switch seats, Decline, No |
| Your name (the sheet for changing it: from your own tag in the menu, or the pencil on your tag or seat on a game's page; "Everyone at the table sees it.", **Save** and **Cancel**; user, 2026-12-15) | Change name, Rename, Edit name |
| First name, like Penny or Penny B (the hint in the join page's name box, with the site's own example names: user, 2026-12-15, agreed from Claude's recommendation) | like Mike or Mike B |
| Surprise me (Jigsaw's tile for a picture picked when the puzzle starts; user, 2026-12-15) | Random, Shuffle, I'm feeling lucky |
| Show more pictures (under Jigsaw's pictures), opening **All pictures**, closed with **Done** (user, 2026-12-15, from the pictures) | See all, Load more, Browse, Next page |
| Solitaire's and Pyramid's choices (user, 2026-12-15: "Draw 1 vs. Draw 3. Total trips through the deck. Undo: On / Off."; the questions and the pile's words are Claude's call, from the solitaire chat: docs/design/solitaire.md): **How many cards to draw?** with **Draw 1** / **Draw 3**; **How many times through the pile?** with **No limit** / **3 times** / **Once**; **Undo**, with **On** / **Off**, and **Hints**, with **Off** / **1** / **3** / **5** / **No limit** (user, 2026-12-28), in Additional Settings (Spider and FreeCell too). The act is still "turn over" ("Tap the pile to turn over one card at a time"). | Turn 1, trips, passes, rounds, recycles, the deck |
| Undo (the button in a solitaire game, and its line: "**Undo** takes back your last move, as many times as you like."; off: "Every move stands: no taking it back."). At a table it takes back only your own last move, in your own deal. | Take back, Go back, an arrow on its own |
| Hint (the button beside Undo in a solitaire game: user, 2026-12-28; its lines are Claude's: "**Hint** points out a good move, and leaves it to you to make. You get 3 each game."; off: "No hints: every move is yours to find."). With a limit it counts down: "Hint (3)". With nothing worth doing: "No good moves left." | Help, Tip, Show me, a light bulb on its own |
| "These are just for you. Everyone picks their own." (under a solitaire game's choices, with friends at the table: Claude's words, 2026-12-28) | |
| Jesse’s photo (a photo someone added, on Jigsaw's page and in the puzzle: their name as it is now, so it follows a rename). Photo you added (yours, while your name is made up: it never shows; review 2026-12-15). A photo (someone gone who never chose a name). | Your photo (that's the tile that adds one) |
| Leave table | exit, quit, disconnect |
| Rejoin your Solitaire game? (the home page's button back to the table you were at, or to the solitaire game saved on this device, with the game's own name: user, 2026-12-28). **Rejoin your game**, with **New game** beside it, on a solitaire game's own page when one is saved (Claude's call). "Rejoin your River Game?", "Rejoin your Jigsaw puzzle?", and "Rejoin your table?" with friends there between games (Claude's call). | Resume, Continue, Return to |
| End game, with Keep playing (Back while you're playing on your own: "End your game?", user 2026-12-14). In a solitaire game, which is saved: **Leave game**, "Leave your game?", "It’s saved on this device, so you can rejoin it any time." (Claude's call, 2026-12-28). "saved on this device" is how the save is named. | quit, abandon, Leave table (there's nobody to leave) |
| the computer (in a sentence that needs it: "the computer plays the empty seats"). On a player's name tag, just a robot name and a small computer screen, since a word there takes room the tag doesn't have. | bot, AI, CPU |
| Computer players, with **Easy** / **Medium** / **Hard** (how good the computers are, on a game's page; the three names are the user's, 2026-12-28), and "Jesse chose Hard computer players." in Messages when it changes at the table | Difficulty, Skill, Level (Tanks counts levels), Beginner, Expert, Normal |
| Additional Settings (the fold with a game's optional rules, on the pages of Hearts, Spades, Dominoes, Three Thirteen and the solitaire games: user, 2026-12-28; it was Additional Rules for its first morning) | Additional Rules, House rules (the /rules page), Options, Advanced, More choices |
| "Changed: 50 points, no passing." (under that fold while it's closed, naming what isn't the usual; nothing when it all is: 2026-12-28, Claude's call) | Custom, Modified, a dot or a count |
| At this table (the first part of How to play and Game Rules, only when a rule is changed, listing just what's different: "No Nil: the lowest bid is 1."; the rest of the text says the same; 2026-12-28) | Custom rules |
| "Jesse chose Hearts to 50 points." / "…Spades without Nil." / "…Dominoes where you tap Pass yourself." (Messages, when one of those rules changes at a table; `ruleLines.ts`, 2026-12-28) | |
| Pass, with "Nothing fits: tap Pass" (Dominoes with Tap Pass; otherwise "Nothing fits: you pass", and it does it by itself: 2026-12-28) | Skip, Knock |
| Away (someone who dropped out) | disconnected, offline |
| Your turn / Liz's turn | waiting for Liz… |
| Under construction (user, 2026-12-07: the heading over games still being built, on the landing; none since 2026-12-15, when the user moved every game into Games: "You can remove that header when there's nothing under it") | Work in Progress, beta, still being built |

Under the seats on a game's page, once you have one: "Everyone has a seat. Tap someone’s seat to
ask to swap with them." at a full table, and "Everyone has a seat. Tap an empty one to move there,
or someone’s to ask to swap." with seats left to the computer (user, 2026-12-15: a full table said
how to swap; it was "Tap an empty one to move there; the computer plays the rest.", 2026-12-14).
On your own: "Tap an empty seat to move there; the computer plays the rest." (review 2026-12-15,
Claude's call: "Everyone has a seat." isn't news then). Spades' line counts the computers: "You
and a computer partner play against two computers.", "Jesse and Penny play against Samantha and a
computer partner." (review 2026-12-15, Claude's call; it was "the computer" for one or two).

Asking to swap seats (user, 2026-12-15): the sheet's line is "You’d sit where Jesse is now, across
from Samantha." ("across from the computer" for an empty seat; just "You’d sit where Jesse is
now." when Jesse is the one across). After a swap, Messages says "Jesse and Penny swapped seats.",
and each of the two gets a note: "You and Penny swapped seats." (review 2026-12-15, Claude's call).
The one asking gets a note when it doesn't happen: "Penny would rather stay put." (Stay here, or
the sheet closed), "Penny didn’t answer." (30 seconds), "Penny is busy with another swap. Try
again in a moment.", "Penny just said Stay here. Ask again in a little while." (the same pair for
30 seconds) and "Wait a moment, then ask again." (asks 3 seconds apart, or the same person again
within 15 seconds).

The Your name sheet's notes: "Type your name first." (an empty box), and as Invite's: "That name
isn’t allowed. Try another.", "Wait a few seconds, then try again." (names changed too fast) and
"Couldn’t reach Games Drawer. Check your internet connection and try again." (user, 2026-12-15).

A code that finds no table at Join a friend keeps you there, the code still in its box: "We
couldn’t find a table with that code. Check the letters with whoever gave it to you." Its link
says "We couldn’t find this table" ("It may have closed. Ask whoever invited you for a new
link…"), and "This table has closed" only once that page has seen it open (review 2026-12-15,
Claude's call: the server answers a wrong code and a closed table alike, and shouldn't say more).

Jigsaw's search (user, 2026-12-15): the box's hint is "Search, like dogs, animals, flowers,
paintings". All pictures says how many it found under its box: "5 pictures match “flower”.", "1
picture matches “dog”." Nothing found, on the page and in the sheet: "No pictures match “zebra”.
Try another word, like dogs or flowers." (Claude's call, 2026-12-15: say what to do). A screen
reader hears the same, once typing pauses.

The vote's sentences are the user's (2026-12-14), word for word: "Jesse wants to play Spades." and
"This game of Hearts would end." on everyone else's sheet, "You proposed Spades" on the
proposer's, "12 seconds left" (1 second left) over "No answer counts as Okay." on both, and when
most want to keep playing: "Most want to keep playing Hearts." (everyone else's note) and, on the
proposer's page, "Most want to keep playing Hearts. You can propose again in 48 seconds."

Game names are exactly as in the catalog: Tanks, Hearts, Spades, Dominoes, Jigsaw, Three Thirteen,
Mahjong, River Game, Solitaire, Spider (Spider Solitaire on its card), FreeCell, Pyramid (Pyramid
Solitaire on its card).

**How to write:**
- **Buttons say what will happen, starting with a verb:** "Start with mic on", not "OK",
  "Submit" or "Continue".
- **Use sentence case.** No all-caps labels.
- **Use people's names:** "Jesse invited you to play."
- **A name stays on one line where there's room, and takes two where there isn't** (user,
  2026-11-27: "we should probably move to two lines where necessary"; before that a name never
  wrapped). On a name tag the name is Text; a long one shrinks to Note and no further, then takes
  a second line, and only past two lines ends in "…" (`.pc-nm`). A tag is drawn with room for
  both lines, so it keeps its size whoever sits down. Hearts', Spades', Three Thirteen's and
  Dominoes' tables work this way now, and so do the who's-here tags at the table, all one size
  (user, 2026-12-06). On those, your own tag says "· You" on the name's line, at the name's size
  and not bold, as Mahjong's does, and someone away has a small "zzz" in their mic mark's place
  (user, 2026-12-07: "You" on a line of its own gave a long name's tag a third line, and every
  tag grew; the zzz beside the mic broke "Maximilian" mid-word). **After a minute away they go**
  (user, 2026-12-15: "drop them after ~1 minute from the UI… it clutters things up a bit too
  much"; `AWAY_SHOWN_MS`): off who's here, the menu's tags and Solitaire's row of others, and
  their seat at the table shows as an open one (Computer, Tap to sit). The table keeps it for
  them until someone here takes it, by tapping it or arriving at a full table; back, they're
  shown again, in it if it's still theirs. A game's own name tags keep them, with the zzz: their
  seat is in play, the computer playing it. So "You" never adds a line, and
  your own long name ends in "…" a little sooner, to keep "· You" in view, even a short one on a
  narrow tag: "Sama… · You" on a 390 phone with the pencil and mic beside it (user, 2026-12-15,
  from a picture: "keep the cut"). Mahjong's tags join
  the one-size rule (user, 2026-12-06): all four are one length whatever the name (220, 160 on a
  phone held sideways), and the name is one line of Note, never shrunk, ending in "…". Names side
  by side share one size.
  **A score sheet is a one-line place on purpose:** a name there is Text and is never shrunk;
  one too long for its column ends in "…" (user, 2026-12-05, from pictures, over shrinking and
  over two lines: 'Just "…"'). It only bites on phones narrower than about 390 px. Before, one
  long name shrank every name on the sheet to 12 px and was still cut.
  **The card table on a phone is the exception** (user, 2026-12-03, for room to breathe): a name
  there is Note, not Text. Held upright, the tags are one line thick, so a name never takes a
  second line: it uses whatever room the mark and the points leave and ends in "…" when that runs
  out (an ordinary 15-letter name fits whole in Hearts; Spades and Dominoes write more after the
  name and cut a long one sooner, to be eased later). Held sideways, a name is one line of Note,
  then two. Your own tag under the bar (Spades and Three Thirteen) is one line thick on a phone
  held either way, so your name there is one line and ends in "…"; on a tablet or a computer it
  takes a second line like any other.
- **No technical words** (server, connection, permission, sync, host, guest). When something goes
  wrong, say what to do: "Your mic is blocked." with a button: "Show me how". (The first time
  the browser says no to Turn on mic, the sheet has just that line, **Try again** and Show me
  how; after that, the steps for your browser at once: review 2026-12-15, Claude's call.)
- **No emoji in the interface.** They look different on every device. People's own messages can
  have them.

## 4. Type and size

- **One font: Atkinson Hyperlegible Next**, served by the site itself. Use 400 for text and 800
  for headings, buttons and names. Letters that are easy to mix up (I l 1, O 0, b d) look
  different.
- **Five text sizes** (user, 2026-11-27), the same on every device apart from a page's heading,
  and one headline that grows:

  | Size | Pixels | For |
  | --- | --- | --- |
  | Note, `--type-note` | 15 | a name tag's second line (points, Ready; on a seat, You), the name on a card table's tag on a phone (user, 2026-12-03), scores, counts, times, small notes |
  | Text, `--type-text` | 16 | sentences (on the way in too: user 2026-11-27, kept 2026-12-06; but not the line under the home page's title, below), messages (the notes in Messages too, 2026-12-06), boxes you type into, buttons, the name on a name tag (on the card table: tablets and computers), the card table's "broken" mark |
  | Strong, `--type-strong` | 18 | the big main button, a game's name on its tile, the line over a game, the line under the home page's title (on every device: at 16 it looked out of place under the big title on a MacBook; user, 2026-12-07, from pictures), the label beside a box, Under construction on the landing (a group inside Games, so smaller than a section's heading: user, 2026-12-07, from pictures) |
  | Subheading, `--type-sub` | 22 | a sheet's title, a section's heading, Games Drawer at the top of the way in, the table code in the invite |
  | Heading, `--type-head` | 28, and 40 on a large layout | a page's heading (a game's name on its page, Join a friend's table), Tanks' "Liz wins!" on its paper plate (28 on a phone, 40 elsewhere; user, 2026-12-15, agreed from Claude's recommendation: it grew with the window to 60) |
  | Headline, `--type-headline` | grows with the window's width and height | the home page's title only |

- **Nothing is smaller than Note.** A board drawn at a fixed size and scaled to the screen (see
  Layout) counts at its own size, so on a phone narrower than its design the text comes out a
  little under: a 360 px phone shows Mahjong's 15 as about 14. A board always shrinks to fit the
  phone, however small (user, 2026-11-27: there's no alternative), but work to avoid it: draw a
  new small design for the narrowest phone, 360 px wide, so it only ever scales up.
  One exception on purpose: the wind letter on Mahjong's name tags is 12 px (user, 2026-12-06:
  "more like icons than letters").
- **Things you tap are comfortable for a thumb:** about 44 px tall where there's room, with a
  little space between them. A guide, not a rule (user, 2026-11-27: the old "at least 48 px"
  wasn't something they asked for).
- **Every screen works from a 360 px phone up to a desktop.** The page never scrolls sideways.
- **On a phone, the main button is visible without scrolling.** The one exception is a way-in
  page on a phone held sideways, which may need a scroll (user, 2026-12-03): with the name box
  showing, the join page's main button runs a little past the bottom at 700 × 360.

## 5. Motion

- **Pieces slide and drop into place, with a tiny settle at the end.** No fading pieces in and
  out, no spinning, no endless bouncing.
- **Notes may fade; pieces don't** (user, 2026-12-06). A note that's there for a moment can fade
  away: Dominoes' "+10" floats up and fades, Mahjong's New and its tips fade. A card, tile or
  tag never does. A note that pops up near the bottom ("Reconnected.", a message while Messages
  is closed) sits above a strip held at the bottom of the page, such as a game's page's Start
  strip, never on it (user, 2026-12-14: one landed on the Start strip).
- **Turn movement off when the device asks for less motion.**

## 6. Layout

- **Four layouts** (user, 2026-11-27): small or large, each upright or sideways. Small is a phone,
  or a window as small as one; large is a tablet, laptop or desktop. Upright means taller than
  wide, so an iPad held upright is large upright. Where small ends isn't settled: three numbers
  decide it today (600 px in `main.ts`, 500 in `shell.ts`, 600 and 460 in the stylesheets), to
  become one (suggested: the window's shorter side under about 540 px) once it's been tried on
  real phones and tablets. Touch is a separate matter: it decides how tapping, hovering and the
  keyboard behave, never the layout.
- **A board too tight to reflow is drawn at a fixed size and scaled** to the screen, one design
  for each layout, as Mahjong is (user, 2026-11-27: it has been good there). The card and tile
  games are on it too: Hearts first (user, 2026-11-28), then Spades, Three Thirteen and Dominoes
  (2026-11-30). Jigsaw and Tanks are decided when we get to them. Ordinary pages (the landing, a
  game's page, sheets) stretch.
- **Use one column on phones.** A desktop gets more room, not more things. The landing and a
  game's page are the one place a computer gets two columns (the wide pages, below).
- **Never arrange four things in a rotating pinwheel** (it can look like a swastika). Mirror them
  instead, the way a domino cross has mirrored arms. The one exception is Mahjong's wall (user,
  2026-11-23): a closed square whose four sides interlock at the corners, like a real table's.

## At the table

- **You land at your own table** (user, 2026-12-14; decisions and pictures:
  `docs/design/way-in/`). "If people just want to check out the site, they're likely not inviting
  friends." There's no name box and no mic question on the way in any more, and no Start a table:
  the landing (`/`) and each game's own page (`/hearts`) are the table's pages from the first
  load. Your table is there before it exists on the server: it opens there only when you tap
  Start or Invite, and looking around costs nothing (no table, no "a table opened" in the logs, no
  idle warning). This replaces Game Choice, Start a table and "A known name goes straight to the
  table" (2026-11-27).
  - **The landing:** Games Drawer at the top left, Join a friend as a tab hanging in the top-right
    corner beside it (user: "Join a friend at the top is great actually", and it mustn't push the
    title down), the hands-and-puzzle picture and the welcome, its title and line starting at the
    left like everything under them (user, 2026-12-14: the title “Play a game together.”, then the
    line “From across the couch or across the country. Share a link and catch up over a game with
    built-in voice chat. It’s free: no apps, no logins, no ads.”), then **Your table** (your tag, and **Invite a friend** beside it: "Our main goal
    for the site is still getting people to play together"), then **Games**, the tiles three
    across (games still being built below the rest, under a cut line and a small heading, Under
    construction: Mahjong and River Game, user 2026-12-07, Solitaire, Spider and FreeCell,
    2026-12-13, and Pyramid, 2026-12-14; they can still be played), then the links: Privacy, House rules, FAQ and Discord.
    No main button: everything there leads somewhere else. Tapping a tile goes to that game's page.
    The one exception is **Rejoin** (below), when there's a game of yours to go back to.
  - **A game's page** (every game has one, even with nothing to set up): ‹ back to the landing
    beside the game's name as the heading (the tabs sit down in the page at its top: Which tabs
    hang there), its card (the clip, its one line and its players
    line; Tanks' card says Tank You for Being a Friend: user, 2026-12-06), **How to play** in a
    fold, the choices most people change (Spider's suits, Mahjong's type, River Game's length…),
    **Additional Settings** in a fold of their own where a game has them (below), a cut, **Who's here**, and at the bottom a strip held up over the page with the game's name, a
    line, and the page's main button. On your own, the line says who'll play ("You and 3
    computers", "Just you") and the button is **Start Hearts**: the game starts with what you
    chose. With friends here, the page is yours alone while you look, and the strip has just the
    game's name and **Play Hearts with everyone** (user, 2026-12-14). With more here than a game takes, the strip says
    so and has no button. On a phone held sideways, the strip is a slim band 56 tall flush with the
    bottom edge, with a 44 button (user, 2026-12-06). Everywhere else the page scrolls behind the
    strip, and shows round its round corners and below it, down to the screen's bottom edge, on
    every page that has one (user, 2026-12-28: a patch of the page's felt lay under the strip from
    2026-12-14, so nothing showed beneath it, but it cut the pictures off in a straight line at the
    strip's top). At its end the page scrolls clear of the strip. Your choices on a game's page are kept while
    the page is open, never on the device. Once a game is picked, what the table chose for it is
    kept the same way on everyone's page, so whoever picks it next brings that back, and its page
    shows it before then (Claude's call, 2026-12-28; not Jigsaw's picture, nor the solitaire games'
    choices, each person's own). A page opened or loaded again since then shows the usual ones until
    the game is picked, and the table's come back as it is (but for how many play). A choice's heading (How many suits?) has the page's
    usual 10 px before its buttons.
  - **Solitaire, Spider, FreeCell and Pyramid go straight in from their own addresses** (user,
    2026-12-13; kept 2026-12-14: "I'd like the solitaire games to go straight into the game still… no chat
    icon / mic icon until someone is invited"). `/klondike`, `/spider`, `/freecell` or `/pyramid` typed or
    followed deals you in at once, with a made-up name (Spider at 1 suit), or takes you back to the game
    you have saved there. The table opens behind the scenes, for Invite, and nothing shows it: only the menu, as in any
    game on your own; the mic and Messages come when a friend does (the mic also if you turn it on
    from the menu: user, 2026-12-28). Their tiles on the landing
    open their page with Start, like every game's, and Back and Forward never deal you in.
  - **One page per game** (user, 2026-12-14, from pictures: `docs/design/one-page/`): a game's
    page and its Game Setup are one page; there's no Game Setup any more. **Play … with
    everyone** picks the game for the whole table, with the choices on your page, and is your
    I'm ready: the 15-second countdown starts at once. Everyone else is brought to that page
    (anyone who joins lands there too), scrolled, if it has to, so the seats and the strip are
    both in view. Every other page opens at its top, after a game too (user, 2026-12-28). The strip
    then says who's ready, with **I'm ready** (or Not ready), and the
    choices are the table's: anyone can change them (but a solitaire game's, which are each
    person's own: user, 2026-12-28). Picking another game before the start moves
    the table there, with no vote: ready and the countdown start over, the seats stay. **Tanks**
    starts at once, as do Solitaire and the others that go straight in. A game picked, the
    landing and other games' pages have a strip back to it: **Back to Hearts** (beside Play
    Spades with everyone on Spades' page). While its countdown runs, another game's strip says
    so in a line over its buttons ("You’re ready for Hearts. It starts in 9 seconds.", "Jesse is
    ready for Hearts…": review 2026-12-15, Claude's call, as Hearts opened over Spades' page
    unsaid). Not ready is only on the game's own page, never on these strips (user, 2026-12-15:
    "I think we can drop it"): it only takes back your own ready, so with anyone else ready the
    game starts anyway, and Back to Hearts is a tap away. A screen reader
    hears who's ready and the countdown starting, and again at 5 seconds, not every second.
  - **Seats belong to the table** (user, 2026-12-14): for Hearts, Spades, Dominoes, Three
    Thirteen and Mahjong, **Who's here is the table**: four seats round a small piece of green
    table, drawn from your own seat, so you're at the bottom, then round the way play goes.
    People are seated as they arrive, the first two across from each other (so partners in
    Spades), then the sides; leaving frees a seat. Each person shows in their own felt, with the
    ready tick, the talking ripple and the mic mark; your own says You. An empty seat is a button
    saying **Computer**, with Tap to sit: tapping it moves you there. Past four, people wait for a
    seat as tags under the table; then **Invite a friend**, and the line under them (Words,
    above). Seats stay as they are from one game to the next. Where the table chooses how many
    play, a seat that isn't in this game says Empty, Not playing.
  - **Ask to swap seats** (user, 2026-12-15, from pictures: `swap-jesse.png`, `swap-penny.png`):
    with a seat of your own, tap someone else's seat to ask them to swap, full table or not. They
    get a sheet over whatever they're on, like the vote's: "Jesse wants to swap seats"
    (Subheading), the line saying where they'd sit and who'd be across (Mahjong's ring runs the
    other way round, and across is still across), **Swap seats** (the main button, big, wide) and
    **Stay here** (plain, wide); the dimmed page or Esc counts as Stay here. Over another sheet
    (Your name, Invite, the menu) it waits until that one closes, as a friend's arriving does; a
    sheet opening over it (Still playing?) isn't Stay here, and it comes back after. From someone
    you muted there's no sheet: it's Stay here at once (review 2026-12-15, Claude's call, not the
    user's: /rules offers mute as the remedy, and asking over and over popped it up). Your screen says
    **Asking to swap** on their seat, where You and Ready go; tap it again to take the ask back.
    One ask each at a time (a new one replaces yours), at most one every 3 seconds, the same
    person again only 15 seconds after you last asked them (review 2026-12-15: asking and taking
    it back popped their sheet up every 3 seconds), and after Stay here not for 30 seconds. An ask ends when it's answered, when
    either of you leaves, drops out or moves seat, when the game starts or another is picked, or
    after 30 seconds; their sheet closes with it. Swapping keeps each person ready or not as they
    were (being ready is about the game, and you both agreed to the move). Computers and people
    without a name of their own can't be asked. Your own seat stands up with a pencil after your
    name: tapping it opens Your name. Others' seats lie flat as before, but tap.
  - **‹ is the only way back** from a game's page: it takes only you to the games, and the game
    stays picked for everyone else (the in-game menu's Switch game is unchanged).
  - **Jigsaw's page is its puzzle picker** (user, 2026-12-06: "The 'Game Setup' page should be the
    page where you pick the puzzle"; on its page since 2026-12-14): Who's here, a cut, then
    **Continue** a saved puzzle, **About how many pieces?** (the pieces are a grid that fits the
    picture, so 100 can make 96: review 2026-12-15, Claude's call), **Choose a puzzle** (your own
    photo too), the line saying the puzzle's size, and the strip. On your own, **Start puzzle**
    starts it at once, and the strip's line names the puzzle: "Fox kits · 96 pieces", "Surprise
    me · about 20 pieces" (review 2026-12-15, Claude's call). With friends, Play Jigsaw with everyone picks that puzzle and starts the countdown;
    anyone can change the picture or the pieces without starting it again ("The puzzle doesn't
    need everyone to say ready as it kind of just flows": it starts when the time's up, or
    sooner when everyone's ready). **Surprise me** (user, 2026-12-15) is a tile after Your photo:
    picked like a picture, and when the puzzle starts the server picks a gallery picture that
    has the pieces chosen (one this table hasn't done yet, while there are any). **New puzzle**
    in the menu ends the puzzle with nothing picked (user, 2026-12-15: like leaving a game), and
    everyone lands on Jigsaw's page with the last puzzle still marked in the picker.
  - **How good the computers are** (user, 2026-12-28): every game with computer players has
    **Computer players** on its page, with **Easy**, **Medium** and **Hard** and a line saying
    what the one picked means in that game ("The computers will remember every card…"). One
    choice covers every computer at the table, and one filling in for someone who dropped out
    plays at it too. It works like the other choices: anyone can change it once the game is
    picked, that starts the countdown again and Messages says who did. It shows only when
    computers will play (a full table has none; River Game on your own has none). Nobody's game
    changes unless they choose: it starts at **Hard in Tanks and Medium everywhere else**, which
    is how the computers played before. Tanks starts at once, so there the choice is made by
    whoever presses Play, and Messages says so when it isn't Hard ("Jesse started Tanks with Easy
    computer players."). `levels.ts` has the rules, `levelChoice.ts` the words,
    `docs/design/computer-levels.md` how each level plays and how often it wins.
  - **Additional Settings** (user, 2026-12-28, who chose the ten from `docs/design/optional-rules.md`
    and the name, first Additional Rules): Hearts, Spades, Dominoes and Three Thirteen each have a few optional rules, in
    one fold after the computers' level. How many play and how good the computers are stay in view
    outside it. Each is a heading, its buttons, and a line saying what the one picked means. One
    that makes no difference isn't asked (When nothing fits, in Dominoes with four playing: there's
    nothing to draw). When nothing fits has three answers: **Draw until you can play**, **Draw 1**
    (one tile, and if that doesn't fit either, you pass: user, 2026-12-28) and **Pass**; on a phone
    they take two rows, each with its words on one line. The fold sits as far under what's above it
    as How to play does (user, 2026-12-28). They're the table's, as the level is: anyone can change one once the game is
    picked, that starts the countdown again, Messages says who did, and the table keeps each game's
    for the next time. **Nobody's game changes unless they choose:** every rule starts as it always
    was. **Closed, the fold says what's changed** in a line under it ("Changed: 50 points, no
    passing."), so a friend who never opened it knows before saying I'm ready; at the usual rules
    there's no line (Claude's call: words, as a mark on the fold would say something is different
    but not what). How to play and Game Rules then start with **At this table**, the same changes in
    full. `tableRules.ts` has the rules, `rulesChoice.ts` the words. **The solitaire games** have the same
    fold for Undo and Hints (user, 2026-12-28), your own rather than the table's, with what you're
    dealt (the pile, Spider's suits) still in view over it; no At this table there, as their rules say it.
  - **The rules text is always this game's own** (user, 2026-12-28: "update the game rules so they
    real time match what is in the game"): How to play changes as the choices on the page do, and
    Game Rules goes by the game being played (while you watch someone's solitaire, by theirs). In
    every game with choices, not only Additional Settings: Mahjong's type, River Game's players,
    minutes and computers, Spider's suits, and a solitaire game's pile, Undo and Hints. So the text
    never says what another choice would have done, or "picked before you start". `gameRules.ts`.
  - **Finding a picture** (user, 2026-12-15: "Add the search bar from A to the page, but lets get
    rid of the clickable tags. The search box should give enough hints that people can get there.
    'Search, like dogs, animals, flowers, paintings'. 'Show more pictures' should open up the
    search window from C, but again no tags. If it's possible to make the list of pictures there
    infinite scroll that'd be ideal"; pictures in docs/design/jigsaw-search/): under Choose a
    puzzle, a search box with a magnifier and the user's hint, then **three rows** of pictures,
    three across (user, 2026-12-15: "Can we lower that to 3? Having 5 makes it jump around a
    little more than I'd like"; it was 12 pictures): Your photo, Surprise me, the table's photos,
    then the gallery's filling the rest (a row of them at least), in a new order each time you come
    to the page (user, 2026-12-28: a different picture first each time; it was the gallery's own
    order, so always Penny Pickles first), which stays put while you look, pick or search, then
    **Show more pictures** (plain, the column's width). Typing shows only the gallery pictures it
    finds (9 at most, the same three rows) and hides Your photo and Surprise me until it's emptied (Continue a puzzle stays, above the search, so the page doesn't jump up: user, 2026-12-15); it's yours
    alone, and only tapping a picture changes what's picked. Show more pictures opens **All
    pictures**, a sheet as wide as the others with Done, the same search (the two boxes are one
    search) and every picture it finds, three across, more coming as you scroll; tapping one picks
    it and closes the sheet. The picked picture is always on the page: one further along (yours,
    or a friend's) comes first, in the last one's place so the rows don't change, and stays there
    while you look, so picking another
    only moves the tick. Pictures are found by their title, hidden tags (puzzle.ts) and colours
    (red, blue, green…: from each picture's pixels, puzzleColors.ts), whatever the case, accents
    or plural, with a few words that mean the same ("puppy" finds the dogs, "sea" what has
    water); every word typed must match. Claude's calls (2026-12-15): the hint is laid
    over the box rather than being its placeholder, so it's never cut off at "pai"; where the whole
    hint doesn't fit on one line, "animals" goes, then on the narrowest phones "paintings" too
    (user, 2026-12-15: "Can we reduce the hint in that case to make it fit?"; most phones show
    "Search, like dogs, flowers, paintings"); the box keeps its place as you type; Show more pictures
    isn't there when the search found no more than the page shows; the sheet opens with the keyboard in its box on
    a computer, not on a phone or tablet (its keyboard would cover the pictures); All pictures and
    a search are in the page's order. **Surprise me
    is picked when you open the page** (user, 2026-12-15: "I think the default should be
    'Surprise me'"; it was a picture at random), unless you're back from New puzzle, when the
    table's last puzzle is still marked.
  - **The countdown** (user, 2026-11-27: "I've had a few people drift off at that point"): Play
    starts 15 seconds; at the end the game starts, with everyone in their seats, and the computer
    plays the rest. Everyone ready sooner starts it at once. Nobody ready stops it; changing a
    choice the whole table shares starts it again.
  - On tablets and computers these pages are the phone's column, centred, at most 480 px wide,
    who's here included: its tags are two to a row, as on a phone (user, 2026-12-07: "It feels
    like we should constrain this to the same width and use the same rules as a phone"; they had
    spread up to four across), except the wide pages, next. On a phone held sideways the pages
    scroll.
  - **The wide pages** (user, 2026-12-14, picked from pictures: `docs/design/wide/`): with room,
    the landing and a game's page are two phone columns side by side, **960 px** across. Room is
    measured on the page itself, not the window: **1040 px or more** across (`WIDE_PX` in
    `shared/src/landingPicture.ts`). A computer, and an iPad held sideways (1180), has it; an iPad held upright (820),
    a narrow window and every phone don't, and keep the one column above. With Messages open
    beside the page on a 1280 laptop about 900 is left, so the page goes back to the one column
    rather than squeezing two. The join pages, sheets and the games keep their width.
    - **The landing:** everything as above at 960, with its own wider picture across the whole
      column (two hands meeting with a yellow and a red puzzle piece, cards and cocoa on the left,
      dominoes and a smiling tank on the right; trimmed to the art, about 4.3 to 1, so about 224
      tall, and the six games show on a 1440 × 900 screen without scrolling: the first six, of
      twelve since 2026-12-15, when the rest moved up from Under construction), and Your table's
      tags and the games **four across** (Under construction too, when it has any). The one column keeps the first
      picture; so do share links.
    - **A game's page:** the game's name at the top left, over both columns, at Heading's 40 for a
      large layout; both columns start under it. On the **left**, the clip (alone in its card)
      and Who's here, two tags to a row so "Jesse · You" stays on one line. The whole page
      scrolls together, both columns and the paper (user, 2026-12-15: with the left held in view,
      the paper slid under it and looked odd). On the **right**, the game's line and who plays it (the same
      words as the card has in the one column), How to play, the choices (Spider's suits,
      Mahjong's type…), for a game with seats the table (Who's here, on the right: user,
      2026-12-14), Jigsaw's puzzle picker, and the strip **last**: held at the bottom of the window
      while the column runs past it (the page showing round it and below it, as on every page),
      under the choices when it's short. No cut over
      Who's here: it has its own column. Every strip fits there (Start, Play … with everyone,
      Back to Hearts beside Propose Spades, the line after a vote above it), and a note that pops
      up sits over the strip.
  - Switch game in the menu ends a game on your own, and you're back on that game's page. With
    friends, it takes only you out of the game (below). After a game on your own you're back on
    that game's page.
  - **Stepping out** (user, 2026-12-14; pictures `docs/design/way-in/vote.webp`): with at least
    one other person (not a computer) at the table, Switch game in a running game takes only you
    to the landing, and the game goes on for everyone else. Your turns wait the usual 20 seconds,
    then the computer plays them, as for someone away (user: playing them at once "is a bit too
    fast"). You're still at the table: your tag is as always and you count in a vote. The
    landing's strip says the game's name, **Still going**, and **Back to Hearts**. Another game's
    page has two buttons and no name: plain **Back to Hearts** beside **Propose Spades**, half
    and half, side by side on a phone (a long name, Back to Three Thirteen, takes two lines in
    its button, as Play Three Thirteen does). The running game's own page has just **Back to Hearts**,
    the strip's width. The pages take turns on the table's one step in the browser's history, so
    Back from any of them asks Leave the table?. On your own nothing changes: Back asks End your
    game?. Someone who has dropped out but not left (a locked phone) still counts as at the table
    here for 5 minutes, as long as an empty table waits, so neither Switch game nor Back ends the
    game under them (Claude's call, 2026-12-28; in the solitaire games, each person's own, only who's
    here now counts). With nobody here to ask meanwhile, Propose Spades switches at once (but
    not in the minute after Keep playing).
  - **Solitaire games aren't voted on** (user, 2026-12-28: "players can freely switch their own table
    between solitaire games… but if anyone tries to move to a non solitaire game, everyone would
    need to move together"). From one of the four, another's page has **Back to Solitaire** beside
    **Start Spider**, which moves only you, at once; each person's tag there says which game they're
    playing (docs/design/solitaire.md).
  - **Switching games by vote** (user, 2026-12-14). Propose Spades starts a 15-second vote. The
    proposer counts as Okay; computers don't vote; one vote runs at a time, and while it does
    Propose is off for everyone. Everyone else gets a sheet over whatever they're on, nothing
    paused under it: "Jesse wants to play Spades." / "This game of Hearts would end.", the sky
    pie with the seconds left over "No answer counts as Okay.", **Okay** and plain Keep playing
    Hearts. Answering closes it; the dimmed table or Esc closes it without answering, which
    counts as Okay ("You might be switching games to fix a person who is leaving"). Over another
    sheet it waits until that one closes, and comes back after one opens over it. From someone you
    muted there's no sheet, and your answer is Keep playing (review 2026-12-15, Claude's call, not
    the user's: no answer counts as Okay, so at a table of two they could switch your game unseen). The proposer
    gets "You proposed Spades", the same pie, everyone's tags with their answers as they come in,
    and plain Cancel (it ends the vote, and Propose is on again at once). On the proposer's sheet
    only, the dimmed table or Esc is the same as Cancel (user, 2026-12-14: "Outside is same as
    cancel"): so is anything else that takes the sheet away while the vote runs. When everyone has
    answered or the time's up, it switches if more than half of the people at the table are Okay
    (no answer is Okay); a tie keeps the game. Who counts is who was there when it started:
    someone who leaves is dropped, someone who arrives doesn't vote, and the proposer leaving
    ends it with no change. So does more people here by then than Spades is for: Messages says
    "Spades is for up to 4, and there are 5 here." (review 2026-12-15). A phone that drops isn't
    counted either, but its dropping never switches the game: the vote waits for the answers still
    to come, or its 15 seconds (the proposer's sheet stays up, the pie running, even with every tag
    left on it answered). The proposer's own phone dropping ends it with no change, so when a house's
    Wi-Fi goes the game is still there (Claude's call, 2026-12-28). Switched, the game ends and everyone lands on Spades' page, picked
    for everyone, the proposer ready, as with Play Spades with everyone. Kept, everyone else gets the note "Most want to keep playing
    Hearts.", and the proposer's page a line above the strip saying so, with the seconds until
    they can propose again (1 minute; Propose is off till then). One person proposes at most 3
    times a minute, however each ended, closing the page and coming back included; a 4th gets
    "You can propose again in 45 seconds." and Propose is off till then (review 2026-12-15,
    Claude's call, not the user's: proposing and cancelling over and over put a sheet over
    everyone's game each time). Between games there's no vote.
  - **Pages keep their own addresses, and the table lives in the tab** (2026-12-14): `/` and
    `/hearts` are what the address bar shows, at your table or not, and a reload goes back to the
    table you were at. Between the landing and a game's page, while you look, Back and Forward are
    ordinary steps. Join a friend is its own page, `/join`: the picture, the table code box ready
    to type, and Join (an address easy to say over the phone).
  - **Names** (user, 2026-12-14): until you choose one, the page makes one up (Solitaire's "Ace
    Pancake" kind), and your own screen just says **You** wherever it would show, in games too
    ("we don't have a way to change that everywhere, so I say just 'You'"). It's never kept, and
    never reaches anyone: no line in Messages names it, no invite can come from it, and a table
    where nobody has chosen a name can't be joined. You choose your name in Invite (below), or in
    the **Your name** sheet: tap your own tag in the menu (the sheet opens over the menu, which
    is there again when it closes), or the pencil on your tag in Who's here or on your seat
    (user, 2026-12-15: the row that opened under the tags was clunky). The sheet: "Your name"
    (Subheading), "Everyone at the table sees it.", the box (your name in it, empty while yours
    is made up), **Save** (main, big, wide) and **Cancel** (plain, wide); Enter saves and Esc
    cancels, and what's wrong shows in the sheet, as in Invite. From then on your tag says
    "Jesse · You". Choosing one for the first time puts no line in Messages, since nobody saw
    the made-up one.
  - **Invite a friend** (user, 2026-12-14, from pictures): the sheet's title, then **Your name**
    while you haven't chosen one (with one, "it should just hide that whole section"), **Their
    name** marked Optional, **Send the invite**, a cut line, "Or have them join you at
    gamesdrawer.com/join with this code:" (the site's own address, as a link, so staging shows
    staging's), the table code in a box cut into the sheet with **Copy** standing inside it at
    the right (it copies the six letters), and **Done**. Inviting opens the table if Start hasn't.
    The table takes your name before any code or link is given: until then the code's box says
    "Add your name first" and Copy lies flat, and Send stays blue but, with no name typed, points
    to the name box instead of sending. A name is sent when you're done typing it (Enter, or
    leaving the box), not at every letter. A friend who joins lands on the landing, at Your
    table, not on the page the invite was sent from, unless a game is picked for everyone (user,
    2026-12-15, kept: "Each person at the table could be looking somewhere else").
  - **When the first friend arrives** (user, 2026-12-14, from pictures: "it can have its own blue
    button… slightly dim the background until a choice is made. Start there"): a sheet over the
    dimmed page, wherever you are, games included: "Samantha is here." as its heading, "Turn on
    your mic to talk while you play.", **Turn on mic** (the main blue button) and **Not now**
    (plain). The browser asks about the mic then, not at Invite (user: "I like your idea
    better"), so nobody has a live mic at an empty table. Turn on mic does what the mic tab does,
    the help when the browser says no included; Not now just closes it, and the mic tab and
    Messages are there from then on (Messages closed, on computers too). Once per table; not if
    your mic is already on; never for the person arriving, who chose on the join page. Two
    arriving at once: it names the first, one sheet. If another sheet is open (the menu, Leave
    the table?), it waits until that closes; it takes Invite's place, since the invite has
    worked. Nothing pauses under it. Computer players don't count as a friend arriving.
  - **Leaving:** Leave table is at the bottom of the menu, and only once someone else has been
    here (alone there's nothing to leave), and it asks first (user, 2026-12-15: at the bottom,
    tomato there is fine; "people don't normally leave the table, they just turn off their
    phone"). Leaving your friends takes you to the landing, at your own
    table again. A table where you're on your own closes quietly when it's been idle (no "Still
    playing?"), and you carry on where you were.
  - **Going without leaving** (user, 2026-12-28): a phone dies, a tab gets closed, the connection
    goes. Once nobody's there, a table waits **5 minutes, or 10 for Solitaire, Spider, FreeCell
    and Pyramid**, and the same device gets its own seat, hand or deal back, in every game. While
    nobody's there the game stands still, computers and clocks too, so the hand you left is the
    one you come back to (Claude's call; with friends still playing, the computer plays for you
    as ever). That time doesn't count towards the 20 seconds before the computer plays for you, or
    someone watching takes your seat: when a house's Wi-Fi goes, being second back costs nobody a
    turn (Claude's call, 2026-12-28). The home page then has one cobalt button right under Games Drawer, **Rejoin your
    Solitaire game?**, across the column on a phone and two tiles wide on the wide page. It goes
    straight back in, with the mic off. It's there only while the table is open: never after
    Leave table or End game, or while the table is open in a tab, and a table that has closed
    says nothing. Its place is on the page from the first draw and it fades in, so nothing moves.
    This browser remembers which table it was, and which game it was playing.
  - **Solitaire games are on your own device** (user, 2026-12-28, after going through what it can't
    do: "Build it all"): Solitaire, Spider, FreeCell and Pyramid run on the page and are saved in
    the browser after every move. So they go on with no service, once the page is open, and
    "Reconnecting…" never covers one; with friends there, a small sign in the row of their tags
    says they can't be reached. **Rejoin** offers the one you last played, however long ago, and
    going to its table comes second. Leave table and Leave game keep it; winning it or dealing
    again is what takes it away. It's only in that browser on that device (on an iPhone, Safari and
    the home screen icon each have their own), Safari can clear it after about a week without a
    visit, and private browsing doesn't keep it.
- **Six at a table, for Jigsaw** (user, 2026-11-25). A table holds as many as the game being
  played takes (`maxPeople` in shared/games.ts: Jigsaw, Solitaire, Spider, FreeCell and Pyramid 6, the rest 4), and six while it's
  picking a game. So a fifth or sixth person can only come in while the table is picking or doing
  a puzzle; mid-game the join page says the table is playing that game, which is for up to 4, and
  lets them in by itself once there's room. With more here than a game takes, its tile is laid
  flat and faded with "Up to 4" on it and can't be shown or played. A
  fifth person arriving lets go of a four-person game the table had picked (a line in chat says
  so). Voice is a mesh, so six people means five streams each way per phone; the relay holds 60
  slots, 20 per household (deploy/turnserver.conf).
- **The way in keeps still from page to page** (user, 2026-11-20): Join a friend and a table's
  invite page show the hands-and-puzzle picture at exactly the same size, and their buttons
  at the same width, so going from one to the next doesn't zoom. Each fits one screen, down to an
  iPad mini on its side in Safari; a phone on its side may need a scroll (user, 2026-12-03). Where a page scrolls, its felt moves with it, and it stops at
  its ends instead of stretching past them: a phone shows black in that gap (2026-11-23), and a
  still felt behind it looked off. So does every sheet that scrolls, a sheet with a header
  too (its body carries the felt: the menu, Game Rules, All pictures), never words or pictures
  sliding over a cloth that stays put (user, 2026-12-15: "Can the background move with it? In
  general that's preferable for all dialogs that scroll").
- **The words on the way in** (user, 2026-12-03): a sentence starts at the left and fills each
  line, only avoiding a last word left on its own, since evening out a left-hand sentence breaks
  it early and leaves a ragged edge. A table you can't join (closed or full) starts at the left
  too, like Join a friend and the landing (user, 2026-12-14; it was centred). The foot of each page is just
  the two links, Privacy · House rules: the line about chat being erased went, because those
  pages say it, and more exactly.
- **Typing on an iPad with a keyboard attached** (user, 2026-11-23): nothing moves, as in an
  app. Safari slides the whole page up whenever the box you pick sits where its little hovering
  bar comes or within 50 points above it, and a page can't stop that (we tried; putting it back
  afterwards jumps). So on a tablet the message box sits about 130 points up, clear of all that. With a whole keyboard on the
  screen, the box still slides up into view.
- **The bar** (user, 2026-11-25), the same on every screen: your mic as a felt tab hanging from
  the top-left corner, and paper tabs the same size in the top-right corner, **Invite** (a person
  with a plus), Messages (a speech bubble; a tomato dot means unread messages) and the menu (three
  lines). **Invite is in the bar in a game, and only there** (user, 2026-12-15: "I'm overruling my
  11-25 comment and I think the invite button should be on the game page. The reason is that we've
  made it a lot quicker to get into a game."; on 2026-11-25 Invite was in the menu, not the bar,
  since "once a game is going, few people invite anyone"). The pages leave it out (user,
  2026-12-15: "I don't think we need the little invite button in the upper right on the game
  selection or setup screens. They have a big obvious button for inviting friends there."): the
  landing's Invite a friend beside your tag and a game page's + Invite a friend in Who's here. It
  opens Invite, as the menu's and those do. Game Rules is in the menu. On a phone, held either way, the tabs that are
  an icon are 48 wide and 6 apart (64 and 8 elsewhere), and the mic's words have 12 either side,
  so the widest row (‹, Unmute mic, Messages, the menu on a page; Unmute mic, Invite, Messages,
  the menu in a game) fits a 360 phone. Where Invite can't fit it leaves the bar rather than sit
  over anything (it's still in the menu): in a game on a phone held sideways under 600 wide (the
  2016 iPhone SE); and in
  Mahjong held sideways when the player across, moved along as far as it goes, still won't fit
  between the corners (about 740 wide and under). **Which tabs
  hang there goes by where you are** (user, 2026-12-14): on the landing on your own, only **Join
  a friend**, a white word tab in the top-right corner, and the page runs up to the top beside
  it; on a game's page, a paper **‹** tab in the top-left corner (with the mic tab
  beside it once it shows); the mic and Messages once a friend has been at the table (they stay
  if the friend leaves; computer players don't count), and the mic also once you've turned it on
  yourself, from the menu in a game on your own (user, 2026-12-28), staying even if you turn it
  off again; the menu once a game starts or a friend
  has come (alone on the landing "it feels out of place and I'm not sure there's anything to hide
  there"). The pages run up to the top and scroll under the tabs, with no strip of felt of their
  own under them (user, 2026-12-15: "Anywhere that those hang over it shouldn't be on a separate
  strip, but over the actual page. I don't think it matters in games as much"). **On the pages
  the tabs sit down in the page at its top** (a try: user,
  2026-12-15, from pictures of ‹ beside the name: "I think B+, but the menu, messages, mute
  button need to move down too, so it'd need to blend together when you scroll"; then "I'd do with
  a friend for both. Non simple version in each case. Lets see how it looks in action before I
  give up on it."): at the top of the page they're buttons in its first row, 12 below the edge,
  round all round, with ‹ just before the name; as the page scrolls they rise and hang as tabs
  again, moving with the page, not on a timer, their top corners squaring off as they reach the
  edge, and the name fades as it goes up under them. With the mic showing (someone else is here,
  or you've had it on), the mic, Messages and the menu are the first row and ‹ and the name
  the second, on every screen
  (user, 2026-12-15: "if another player is there, then the "< Jigsaw" portion should stay below
  "Turn on mic" even at the top similar to phones"); ‹ rides up with the name, and the mic steps
  aside for it as you start to scroll. Without the mic, one row: ‹ and the name, and the menu at
  its end if it's there. On a phone they hang in the screen's corners once up; on a computer the
  rows are the page's column's width, and once up they hang along the column too, so they only
  rise (user, 2026-12-15: "the buttons should stay constrained to the width of the items on the
  page. When I scroll on a wide screen, they bounce way out"). Most games' pages don't scroll on
  a computer, so they stay put. With
  reduced motion they're in the page at the top and tabs once the name has gone, with nothing in
  between (`dockTabs.ts`). The landing does the same (user, 2026-12-15: "Similarly, for the
  landing page: The control buttons at the top should stick to the width of the columns. Also,
  things should scroll under them"), with Games Drawer in the name's place and no ‹: on your own
  it shares the first row with Join a friend; with the mic showing it's under the mic's row
  (where Join a friend still is, on your own). The
  games are unchanged: each sits below a band of table felt that the tabs hang over. The game sits
  below the tabs, except on a phone held sideways, where it runs to the top and keeps its top
  corners clear for them. Held sideways means 500 px tall or less and wider than tall: a short
  window held upright keeps the bar, and the game shrinks to fit under it (user, 2026-12-03: in a
  window 360 x 500 Hearts' top name tag sat under the mic tab). A card table's Scores sheet does
  as the game does on a phone held sideways: it runs up under the tabs (that height is what lets
  all four players fit above its button), and its heading keeps to the room between them, taking
  a second line when it's too long for that room (user, 2026-12-05: "Jesse & Rusty Bolts win!"
  had its J under the mic tab on a small phone). Names in it are never cut to make two fit on one
  line. The rule goes by the screen, not by whether this sheet reaches the tabs, so a long
  heading on a short sheet (Spades') wraps too (user, 2026-12-05: "fine to keep it simple for
  now"). A window under 500 px either way is as small as a phone, so it's laid
  out exactly as a phone is, every phone style included (Tanks' slim top row and side controls
  held sideways, Messages over the game and closing after you send). Real phones and full-size
  screens are unchanged: what decides is touch only where touch matters (tapping a card to lift
  it, Tanks' touch hints, hover effects, the keyboard, Safari's bars).
- **The mic button says what it will do:** Mute mic, Unmute mic or Turn on mic. It's **cobalt
  only while the table can hear you** (on, not muted: it says Mute mic), and **tomato every other
  way**, not on yet, turned off, muted, blocked or no microphone found, with its mic mark struck
  through as on the name tags (user, 2026-12-15, from pictures: so nobody talks thinking they're
  heard. This undoes 2026-12-14's white felt for a mic off because you chose). The menu's mic
  button is the tab's, words, felt and mark (user, 2026-12-15, decision A), with plain Turn my
  mic off under it while you're on.
- **Everything else opens as a felt sheet over the dimmed table** (a warm shadow), one at a time:
  the menu, the invite, Game Rules. Tapping the dimmed table closes it. Sheets always open scrolled to
  the top. The one exception: Your name opens over the menu when you tap your tag there, and
  closing it leaves the menu open (user, 2026-12-15: "the menu stays open beneath"). Spades' bid
  sheet is the game's own, not one of these: it stays until you bid, and tapping the dimmed table
  does nothing (user, 2026-12-15; [Spades](docs/design/spades.md)).
- **Back at a table asks first** (user, 2026-12-07, from the Android test): with friends, once a
  game is picked or going, Android's back swipe or the browser's Back opens **Leave the table?**
  ("Going back takes you away from this table."), with cobalt **Stay at the table** and tomato
  **Leave table** under it. A swipe from a phone's edge is easy to make by accident, mid-drag.
  Staying (the button, the dimmed table or Esc) asks again next time; the game is paused while
  it's open, as under the menu. On your own in a game, Back asks **End your game?** ("Going back
  ends this game of Hearts."), with **Keep playing** and **End game**, which shows that game's page
  (user, 2026-12-14). On an iPhone or iPad Back doesn't ask (2026-12-10): it goes to the home page,
  and as it's an easy swipe to make by accident, your place is kept and **Rejoin** is there to go
  back (user, 2026-12-28; it left the table, or on your own ended the game). **Leave table in the menu asks first too** (user,
  2026-12-14, picked from the design review; it didn't before): "Everyone else stays at the
  table." 
- **The menu is the same at every game:** the game's own "change what we're doing" actions (like
  Jigsaw's New puzzle) go at its top, above Switch game, not in the game's tools; Leave table is
  last, at the bottom, under Game Rules (user, 2026-12-15).
  Under them, with no heading (user, 2026-11-25): everyone's name tag as on Your table, in their
  own felt, you included, rippling while they talk, two to a row and all one size. Each tag
  has a mic mark (on, or struck through: grey when off, tomato when muted, anyone's (user,
  2026-12-13: to see on the fly who's muted; it was only your own before); a
  small "zzz" in its place while someone is away), so who's on the mic is part of who's here, not
  a second list. **Tap your own tag to change your
  name** (it's a button there, standing up, with a pencil before the mic mark): it opens the Your
  name sheet (user, 2026-12-15). **Invite is the
  next tag along**: a white one with a cobalt + and the words **Invite a friend** (user,
  2026-12-14: it had only a big +), here and on the landing and a game's page. On the
  narrowest phones (under 380 px) the words alone fit, and the + goes. Then turning
  your mic on or off; then sound (user, 2026-12-06): a column of labels, **Game sounds** (the
  games' sound effects and background sounds, never anyone's voice) and, while you're on the mic
  with others, each person you can hear, each with a slider; all the way left is off (no Turn
  sound off button; M still turns game sounds off and on). A person's slider goes from off to
  normal, never louder, is yours alone and is kept on your device by their name. Someone muted
  from a message has no slider until you unmute them. Then full screen and **Game Rules** (it was Help). No headings
  for those: **a narrow trench cut into the felt** lies between the menu's parts (it was a thin
  strip of kraft felt). Muting someone else
  just for you (their messages and their voice) isn't offered there (user: it might confuse); it's
  still in a message's Mute. A slider all the way left only silences their voice.
- **The menu and Game Rules have a header:** the title and Close on a raised strip of paper felt
  over the sheet's linen (it was kraft: Sheets are paper over linen). Only the body
  under it scrolls.
- **One scroll bar for the whole site** (user, 2026-12-05: "make that the standard everywhere
  that we need a scrollbar. If we decide to change it in the future, it should change
  everywhere"). On computers, wherever something scrolls: a raised strip of felt you can drag,
  lying straight on the felt under it, with no groove (from pictures the user first picked
  "Raised, wide groove"; on seeing it built, the same day: "Can you change it to no groove". It
  began with Three Thirteen's end of a round, which always scrolls and showed the browser's
  plain bar: "can we make it raised this time?"). The strip you drag is
  kraft, or the sheet's own line felt where it has one (the menu's looks). What it lies on is
  that place's own felt, so a sheet's corners stay round. The look is written once (the "scroll
  bars" part of `felt.css`); a place may say only which felt its bar lies on and whether that
  strip's outer corners are round, never its own sizes or shadows. Chrome can't give a scroll
  bar a cast shadow, so it's raised by its lit top edge and shaded lower edge alone; it has no
  hover look, and held down it sits 1 px lower. Firefox gets a plain strip; phones and iPads
  show no bar. (The menu's older bar, a flat strip in a groove, is gone.) The tabs on the right
  (Join a friend, Messages, the menu) never sit on it: while the page under them scrolls with a
  bar, they stop at its edge, and on a page that doesn't scroll, or a game, they keep their place
  (2026-12-14, after Join a friend sat on the bar on a computer). The pages keep the bar's room
  whether or not they scroll (user, 2026-12-15: "everything jumps slightly left ... Is there a way
  to ignore the scroll bar width in that so everything doesn't jump?"), so nothing moves sideways
  when How to play opens or you go from a page that scrolls to one that doesn't; their tabs
  always stop at the bar's edge on a computer.
- **The message filter is in Messages:** a funnel beside its Close opens None / Hide / Block under
  the heading (user, 2026-11-25).
- **Game tools stay on one row**, even on a 360 px phone (smaller text before a second row).
- **Messages is a cream felt sheet.** Others' notes are white felt, yours are cobalt. On a phone
  held upright (under 480 wide, and a window as narrow as one) it takes the whole width (user,
  2026-12-15, agreed from Claude's recommendation: the page beside it was a strip 38 to 52 px
  wide, too thin to use but still tappable). Held sideways, and on tablets and computers, the
  page still shows beside it.
- **Messages starts closed, on computers too** (user, 2026-12-14; before, it started open where
  there was room beside the game unless everyone had their mic on). Once you open or close it
  yourself, it stays as you left it.
- **Little notes pop up over the game** and go by themselves: someone arriving ("Miranda is
  here.", with the join sound), and other people's messages while Messages is closed, which also
  count on the red dot. Arrivals and leavings are never counted as unread, and leavings don't pop
  up.
- **Before you join, the join page names everyone at the table:** "Join Jesse, Sam and Mory for a
  puzzle." That way you can back out first. The list refreshes while the page is open.
- **The join page says what the site is** (user, 2026-12-15, agreed from Claude's
  recommendation), for a friend who's never seen it: one line of Text under the heading (after
  the line about who's there, when there is one): "Games to play together while you talk. It’s
  free: no apps, no logins, no ads." Only what the landing already says, with "talk" in place of
  its "voice chat" (Words). A table you can't join is just its message, without it.
- **Invite links name who sent them, and optionally who they're for.** The server keeps those
  names, and the link only carries a random token, so a link can't claim to be from someone it
  isn't.
- **Privacy and House rules** (user, 2026-11-20) are plain reading pages at /privacy and /rules,
  linked under every way-in page and in the menu. Keep the privacy page true to the code: change
  it in the same commit as anything it describes (what's kept, for how long, who else is
  involved), and update its date. **Before every push, read both pages against what's being
  pushed**; `packages/server/test/privacy.test.ts` catches the numbers and outside servers, the
  rest needs reading.

## The games

Each game's own decisions are in its own file, so this one stays about what the games share:
[Dominoes](docs/design/dominoes.md), [Three Thirteen](docs/design/three-thirteen.md),
[Mahjong](docs/design/mahjong.md), [Jigsaw](docs/design/jigsaw.md),
[Tanks](docs/design/tanks.md), [River Game](docs/design/river.md),
[Solitaire, Spider, FreeCell and Pyramid](docs/design/solitaire.md) and
[Spades](docs/design/spades.md) (its bid sheet). Hearts has nothing of its own beyond the card table
below. A rule two or more games share belongs here; a rule only one game has belongs in that
game's file, and so does anything where a game departs from these rules on purpose.

- **Card and tile games (Hearts, Spades, Dominoes, Three Thirteen)** are played on the green card
  table.
  - **The card table is drawn at four fixed sizes and scaled to fit** (user, 2026-11-28; Hearts,
    Spades, Three Thirteen and Dominoes, `cardTable.ts` and `cardTable.css`).
    The four designs are small upright (360 x 500), small sideways (640 x 300), large sideways
    (700 x 500) and large upright (600 x 700), measured in the room the game has under the bar.
    A large design is used when it fits at full size; otherwise a small one; if nothing fits,
    whichever shrinks least. A bigger screen shows the design up to 1.4 times bigger, centred,
    with felt round it; spare height becomes felt between the rows, never bigger gaps inside a
    piece. Past 1.4 on a tablet or computer, what's in the middle keeps growing into that felt, as
    the table would have, up to 2.2 times in all: the cards played, Three Thirteen's piles and
    Dominoes' tiles on the board (user, 2026-12-12: on a big monitor the middle's cards were "too
    small / constrained", but with the whole table bigger your hand and the tags were huge). The
    words and buttons in the middle stay their size and move apart to make room; so the cards
    played are bigger than your hand there. Inside a design every size is a plain number or a
    named value, with nothing worked out from the screen but the table's scale and the middle's
    growth. Sheets that open over the table (the score sheet) are drawn as big as the table on a
    tablet or computer, but never so big they have to scroll, and never smaller than their own
    size (user, 2026-12-12: they stayed their own size beside a table 1.4 times bigger, and their
    words looked small); a phone's are their own size. (Spades' bid sheet is a piece of the
    table instead, laid out in each design, so it grows with the table on a phone too: user,
    2026-12-15, in [its file](docs/design/spades.md).) Held sideways on a phone, your
    tag and Scores sit left of your hand (how is under "Your name and Scores").
  - **Where the card games overlap they're one thing, not a copy each** (user, 2026-11-30): the
    table (`CardTable` in `cardTable.ts`: the stage, the four tags and their places, the line
    saying what's happening, your tag and the one Scores button, which becomes Back to scores
    while you look at the table after a hand, your hand, spread or dragged into a new order), where
    a pointer is in the design's px on a scaled table (`CardStage.point`: Three Thirteen's drag,
    Dominoes' board), a chip of cream felt for a game's own news (`.ct-chip`: Dominoes' Ends add
    up to), the bar for a game with news all hand long (`.ct-bar`, the same cream felt: Spades
    and Three Thirteen; see "Your name and Scores"), a sunflower sticker up a card's
    strip ("New", "Taken"), and the score sheet's box with what goes in it (`scoreSheet.ts`: the
    rows, you first and only the seats in the game; who the table is waiting for between hands;
    Ready; who won; the game-over buttons, with room for a game's own, like Dominoes' See the
    board). A game brings only what's its own: what lies in the middle, the control under the
    line, and any piece of its own on the table.
  - **Name tags** are felt laid flat on the table (they aren't buttons, and nor is a solitaire game's
    Watching chip: user, 2026-12-28); whose turn it is gets
    sunflower. **Every tag is the same size, whatever the name** (user, 2026-11-20); how a long
    name fits is under How to write. Tags never grow a third line: someone who dropped out
    gets a small "zzz" after their name, and computer players a small computer screen; both stay
    in view when a long name is cut, and score sheets leave them off.
  - **Computer players** have made-up robot names (`ROBOT_NAMES`; never robots from films, shows
    or toys, and no two that look alike). No "Computer" or "Partner" label on the tag. **They
    never cheat, at any level** (user, 2026-12-28): they use only what a person in that seat could
    see or remember, and Hard is better by playing better
    (`docs/design/computer-levels.md`).
  - **Spades:** every tag is its player's own colour (the team colour went, user 2026-11-25:
    your partner is always the one across), and says their bid and, once play starts, the tricks
    they've won ("Bid 3 · 2 won"). Until a player has bid, their tag says only their name (user,
    2026-12-05: "Bidding…" on all four tags helped make bidding look very crowded on a phone; the
    sunflower band and the line already say whose turn it is). Us and Them are the bar's two
    cells (user, 2026-12-05; they were a chip each in the table's corners, where the eye had to
    leave the cards to find them): the score ("Us 120") and, once play starts, under it the
    tricks the team has won of those it bid ("3 of 5 won"). On tablets and computers the score
    line also says the team's bags once it has any ("Us 120 · 2 bags"); a phone leaves them out,
    since they're on the score sheet, one tap away behind Scores. (With no penalty for bags,
    neither counts them, and the sheet says "No penalty for bags.") **You bid on a sheet over the
    table** (user, 2026-12-15: "For the bidding on Spades, can we pop that up as a modal dialog?
    I'm realizing we spent a lot of time trying to make it fit the game board, but popping it out
    allows us to make the space a little less cramped."): on your turn to bid, "How many tricks
    will you take?" over Nil (still first: user, 2026-12-05; gone with Nil off) and 1 to 13, plain white buttons,
    and who has bid so far; everything but your cards dims behind it, and it closes when you've
    bid. How it looks and behaves, and where it departs from the sheets' rules, is in
    [its file](docs/design/spades.md).
  - **Three Thirteen** (2026-11-30; the bar 2026-12-05): in the middle, the pile (a felt card
    back with its count on a white chip) beside the top discard, level with the side players'
    tags (on a phone held upright, in the middle of the room: user, 2026-12-05, "more centered
    vertically"), then the line, and Go out right under it when you can. A tag says the player's
    points, or "Went out" during everyone's last turn. The bar has two cells. The first says
    what's wild over the round: "7s are wild" over "Round 5 of 11" ("Queens are wild" where it
    fits, "Qs are wild" on a phone held upright, where it doesn't: user, 2026-12-05). The second
    is Left over: "14 pts" over "left over", or "All in melds", which turns the cell mint; when
    there's nothing to say (you're watching, or between rounds) the cell stays, empty, so nothing
    moves. A phone held sideways has room for one cell, so there the round and what's wild stay
    on a line over the piles ("Round 5 of 11 · 7s are wild", Text, in the near-white of words on
    the table) and the bar says "Left over: 14 pts" on one line. Its own decisions are in [its
    file](docs/design/three-thirteen.md).
  - **Dominoes** (2026-11-30): the middle is the board, which takes the spare height too (it's
    felt, so a taller table just gives the tiles more room); under it, only when there's news,
    the line and Draw a tile, or Pass in the same place when the table taps it (Additional Settings).
    A tag says the player's points and tiles ("120 pts · 7 tiles"),
    yours only your points. Ends add up to is a chip 136 px wide, with the boneyard on a second
    line when there is one to draw from: held upright, phone or tablet, at the foot of the middle over your
    tag; on a computer, left of your tag and as tall as it; on a phone held sideways, right of
    your tiles, which are a size smaller there. Your tiles stand in a row and shrink evenly once
    more than fit. On a tablet or computer the board takes the whole width between the side
    players' tags; on a window wider than the table both spread into the felt beside it, until
    the tags are 1.6 times the window's height apart. You play a tile by tapping it and then its spot,
    or dragging it there; one with only one spot also goes with a double-tap, or a flick on a
    touch screen. Its own decisions are in [its file](docs/design/dominoes.md).
  - **Other players' hands** aren't shown; the tags keep just the name and score.
  - **Your hand is a straight row.** A hand fanned a touch, like a real hand of cards, was tried
    in Hearts and Spades and dropped (user, 2026-12-03).
  - **"Broken"** (Hearts once hearts are broken, Spades once spades are): the suit and the word
    "broken", at Text, on a line of its own under the line saying what's happening (user,
    2026-12-03: at the end of that sentence it read as "smashed together"). The cards played
    never move for it. On a phone held upright, and on tablets and computers on their side, the
    line has room for two lines: the mark takes the second, and while it shows what's happening
    keeps to one, a long name ending in "…" ("Bartholomew … takes the trick"). On a tablet held
    upright the middle is narrow but tall, so the line has room for two lines and the mark, and
    no name is cut. On a phone held sideways the line has room for one line only, so the mark
    sits right of the cards played, level with their middle. Someone watching without a seat
    doesn't see it.
  - **Your name and Scores** come one of two ways, and a game uses the one that fits its news.
    There's only ever one Scores button either way: after a hand, while you look at the board, it
    becomes a cobalt "Back to scores".
    - **Side by side, the same height** (Hearts and Dominoes): your tag, then Scores. These
      games have little to say between hands, so nothing else joins them. The bar was tried in
      both and dropped (user, 2026-12-05: "I don't think the bar is working there").
    - **The bar** (Spades and Three Thirteen, user 2026-12-05; `.ct-bar`, `TableParts.bar`): one
      strip of cream chip felt, 48 tall, holding the game's news in equal cells with a hairline
      between them, and Scores at its right end (40 tall; 80 wide on a phone held upright, 68
      held sideways, 88 on tablets and computers). A cell is one or two lines: the main thing in
      bold Text, the detail under it in Note. These games have news all hand long (the teams'
      scores and tricks; what's wild and what you're stuck with), and it used to sit in chips in
      the table's corners, away from your cards. Where the bar goes:
      - *A phone held upright:* across the table (352 wide) over your tag, which is a slim tag
        one line thick (32) and as wide as the bar, 10 px under it.
      - *A phone held sideways:* left of your hand (260 wide) over the same slim tag; your hand
        gives up 12 px to it.
      - *A tablet held upright:* 404 wide over your usual tag (48 tall, as wide as the bar),
        12 px under it.
      - *A computer:* there's no height to spare, so your tag (260 wide) and the bar (404 wide)
        share the row over your hand, tag first (user, 2026-12-05: "beside in that case").

      The felt between the bar and your tag (10 px on phones, 12 on bigger screens) is there
      for your tag's sunflower ring, which is 5 wide: the ring never touches the bar. A game
      that takes the bar works out the longest thing each cell can say and makes sure it fits in
      all four designs (`expectBarFits` in `e2e/helpers.ts` checks the words stay inside their
      cells); where it can't fit, the words get shorter, as "Qs are wild" does, before anything
      shrinks.
  - **Score sheets** have one row per player (you first): the name with all the room that's left
    (one line of Text; a long one ends in "…", see How to write), then the points each hand
    scored, then a narrow, bold Total. The hand just ended is darker.
    Phones show the last 3 hands, bigger screens 8 (`scoreSheet.ts`). **The word is written
    once:** "Hand" or "Round" sits over the names, and each column is headed by its number alone
    ("Round 1 2 3 … 8 Total"), in Note. With the word over every column, eight rounds left the
    names no room and the totals ran off the sheet on a computer (user, 2026-12-05: "that looks
    wrong"). Mahjong's sheet takes the same heads at its own pinned sizes.
  - **On a phone, every card and tile game** (user, 2026-11-22 for Dominoes, 2026-11-25 for
    Hearts, Spades and Three Thirteen): everyone sits on their own side of the table.
    The players on your left and right have their tags turned on their side up the edges (the
    tops of the letters toward the screen's edge, so left reads upward and right downward:
    mirror images, never a pinwheel), the player across is one line along the top, and your own
    tag (in Dominoes) leaves out your tile count. Held upright, every tag is one line; the other
    players' are 32 thick and 240 long in every game (user, 2026-12-03: they were 44 thick, with
    room for a two-line name, and 264 long, and crowded the table; the room that freed lets the
    cards played in the middle be 70 x 98, as on a tablet held upright), yours is the height of
    Scores in Hearts and Dominoes and the slim tag under the bar in Spades and Three Thirteen;
    and Dominoes' Ends add up to sits above your name; held sideways, the side tags are two lines
    (name, then the score), and your tag sits left of your hand: beside Scores in Hearts and
    Dominoes (Dominoes' tiles are a size smaller there, with Ends add up to on their right),
    under the bar in Spades and Three Thirteen.
  - **On tablets and computers, every card and tile game the same** (user, 2026-12-06 for
    Dominoes, 2026-12-11 for Hearts, Spades and Three Thirteen: "keep the tile layouts the same
    for cards / dominoes"): the side players' tags are turned on their side up the edges, as on a
    phone, one line 40 thick (two lines of a long name fit across it); the player across is one
    line 360 long and 40 thick along the top, so a 15-letter name has room for one line (a name
    like "Lady Jelly Roll" took two lines there, and the points a third). Each tag keeps room
    beside the name for the longest its game writes after one, so a name never changes size
    mid-game. The middle takes the width between the side tags (the cards played, the line, the
    piles, the board); on a window wider than the table the side tags move out into the felt
    beside it, until they're 1.4 times the window's height apart, outer edge to outer edge (1.6
    in Dominoes, whose board spreads with them; user, 2026-12-12: on an ultrawide monitor they
    went to the window's edges, 2.7 times its height apart), and never nearer the window's edge
    than 12 px. Held upright the side tags are centred on the
    middle; on its side they start 44 down, clear of your tag at a table with a bar.
## Where things live

- **The stylesheets** (`packages/client/src/`): one look, each piece styled in one place.
  - **`page.css`** comes first: the page under every screen (box sizing, the page pinned to the
    screen, plain buttons and boxes you type into, `[hidden]`, a controller's focus ring).
  - **`felt.css`** next: the named values (the felt colours and sheets, `--shade` and the five
    heights, the text sizes, the corners, each person's felt), words pressed into the felt, the
    scroll bars, and the pieces every screen shares (headings, buttons, boxes you type into, name
    tags and talking rings, game tiles, sheets). The layouts page (`layouts.html`) loads it alone.
  - **`entry.css`** lays out the way-in pages outside a table (Join a friend, a table's join
    page, Privacy, House rules and FAQ).
  - **`table.css`** styles the table around the games: the bar, the menu and sheets, Messages,
    toasts, the fold, and the table's own pages (the landing and a game's page).
  - **`cards.css`**, **`jigsaw.css`**, **`tanks.css`** and **`river.css`** style each game;
    **`cardTable.css`** (the card table) and **`mahjong.css`** load with their games.
  - **`designTable.css`** (design page only): the older reflowing card table that the design
    page's name tags and phone frame still draw; the games themselves use `cardTable.css`.
- **`packages/client/src/paperArt.ts`:** suits and playing cards, drawn as SVG. Dominoes are
  drawn by `tileSvg` in `dominoLayout.ts`.
- **`packages/client/design.html`** (dev server only, like the sound lab): the design page. It
  shows the colours, text sizes, corners and heights, and every shared piece as built, with a
  mark on each one that is off the lists.
- **`packages/client/layouts.html`** (dev server only): the four-layouts test page (user,
  2026-12-01). It shows the real site four times, one per layout: a phone upright (360 × 560), a
  phone on its side (700 × 360), a tablet upright (834 × 1112) and a computer (1280 × 800), each
  with a list of other sizes to try. It is one player seen four ways: the computer frame holds the one
  connection and the other three are fed the same messages, so a tap, a key or typed text in any
  frame counts once and shows in all four. The phone frames answer as touch screens and the large
  ones as mouse-only, whatever the computer has. The four are arranged however draws them biggest
  on the window, never bigger than life (user, 2026-12-03): on a wide monitor nearly all are life
  size, and nothing is ever cut off. Each frame's label says which design the game picked and at
  what scale; Blow up fills the page with one frame. Its code is `layouts.ts`,
  `layoutsFrame.ts` (which the dev server adds to `index.html` as it serves it, see
  `vite.config.ts`) and `layoutsShared.ts`; none of it is in the site's build. Not repeated across
  frames: scrolling, hover, dragging on Jigsaw's table, choosing a file, and the browser's Back
  button. It can't stand in for a real phone: fingers, Safari and real screen sharpness still need
  one.
- **`packages/client/public/art/felt/`:** one seamless felt sheet per colour, made by
  `scripts/felt-textures.cjs` to match the user's swatch sheet. Don't recompress them blindly: it
  smooths the grain away. Each is under 200 KB (user, 2026-12-15, agreed from Claude's
  recommendation): eight that were over (cobalt, grain, grass, kraft, lilac, mat, olive, tomato)
  were encoded again with WebP effort 6 at quality 80 to 92, each picked by looking at it beside
  the old one at 1:1 and 2× and measuring its grain, and kept only where the two couldn't be told
  apart. Mat came from its exact source (the script still makes it byte for byte); the others
  from the files themselves, since the script no longer remakes their fibres. The script still
  writes quality 92, so a sheet it makes again can come out over 200 KB.
- **`packages/client/public/art/`:** the card royals and backs, the hero picture, game icons, app
  icons and the link-preview card.
  - The hero picture is cut out of its background (transparent WebP): `together(-768|-1024).webp`
    in the one column and the link-preview card, and the wide landing's own,
    `together-wide-960|1440|1920.webp`, made by `scripts/hero-wide.cjs` from the user's
    source, kept whole at `scripts/art/hero-wide-pieces.webp` (2000 × 667; the user's fixed
    copy, 2026-12-14, with the third domino's middle line put in): the empty rows above
    and below trimmed to 16 px, quality 86. The page's sizes for it (in `lobby.ts` and
    `table.css`) follow the trimmed shape the script prints.
  - **River Game's** litter and boats are the user's felt art: the litter the "Raised Felt"
    sheet (2026-12-05, kept whole at `scripts/art/river-litter.webp`), the boats three matching
    layered sheets (2026-12-06: empty boats, riders without hats, and where the riders' clothes
    are, at `scripts/art/river-boats.webp`, `river-riders.webp` and `river-rider-tint.webp`). Its
    river is the `river` and `deep` felt sheets. `scripts/river-sprites.cjs` cuts the sheets into
    `public/art/river/`; the sheets' layout is in the script. The game dyes each rider's clothes
    in the player's own felt as it puts a boat together. There are no drawn stand-ins: a piece or
    boat shows once its picture has arrived (a moment, as the river opens; one that fails is
    asked for again, a little later each time).
  - The game icons (`art/games/<id>.webp`, 176 px) come from the user's felt icon sheet,
    `scripts/art/game-icons.webp`. Icons for games not built yet are in
    `scripts/art/future-icons/`; copy one to `art/games/<id>.webp` when its game is built.
    River Game's came on its own (user, 2026-12-05), kept whole at `scripts/art/river-icon.webp`.
    Pyramid's and FreeCell's were drawn by Codex in the felt-icon style, and the user picked them
    (2026-12-15: Pyramid's six face-up cards stacked one, two, three; FreeCell's Ace of hearts
    dropping into a blue felt pocket), kept whole at `scripts/art/pyramid-icon.webp` and
    `scripts/art/freecell-icon.webp` (more in `docs/design/solitaire.md`). An icon is cut out (a transparent background), trimmed to the felt, and fitted inside 172 px,
    centred on the 176 px square.
- **`docs/design/`:** one file per game, for that game's own decisions, and
  `computer-levels.md` for the computer players in all of them. `optional-rules.md` has the
  optional rules: the ten built, and the ideas not picked.
