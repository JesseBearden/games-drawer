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
    seats, messages, status and score chips, the strips that hold buttons, the clip card on Game
    Choice, the little green table on Game Setup. A thin piece of felt lying on what's under it:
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
  felt (`--cut-in`), so the shadow falls inside. A line between two groups is cut in too, a
  shallow groove (`--cut-line`): under who's here on Game Choice and every Game Setup (Jigsaw's
  puzzle picker too), and over Under construction (user, 2026-12-07).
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
  way. (The user saw the old white dip as "a subtle flash" on a computer, 2026-12-05.)
- **Game icons come in three sizes** (user, 2026-12-05): 44 px on a game tile and beside the game's
  name heading Game Setup, 36 px beside a game's name in its card on Game Choice, and 88 px in the
  middle of a clip's place until that game's clip exists. The one on the little green table under
  the seats is a share of that piece, like a card's corner.
- **Home and the join page fit one screen:** their main button shows without scrolling on every
  device, so sizes there follow the screen's height as well as its width. The one exception is a
  phone held sideways, where a way-in page may need a scroll (user, 2026-12-03).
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
| Sunflower | Whose turn it is (while Hearts passes cards: everyone who still has to pass) |
| Tomato | Something is off: mic muted, unread messages, mic blocked, leaving |

The rest: paper (cream, the page), white, mat (grey), the green card table (`--baize`), dove
(the light grey Jigsaw table), sky, mint, butter, lilac, peach, blush, kraft and grass, River
Game's two waters, river (the shallows) and deep (the channel), and Tanks' battlefield: mist and
slate (the mountains), olive, orange and rust (the ground's layers, with kraft) and charcoal (the
deepest ground); its sky is sky. The exact
colours are the user's swatch sheet, in `felt.css`; `/felt-swatches.html` on the dev server lays
ours out like it. Add a colour when something needs it; each one needs its own felt sheet (see
"Where things live").

- **One colour for one job across games** (user, 2026-12-08: "we have a lot of shades of blue").
  Sky is one blue halfway between the swatch sheet's sky and Tanks' old muted sky (air): Jigsaw's
  tile, a person's felt, Tanks' sky and River Game's ripples. A colour stays apart only where the
  difference does a job: Tanks' far mountains (mist) against the sky ("we lose the depth in
  tanks" if they're one), and olive, Tanks' grass, which suits the ground under it better than
  grass ("leave olive in for now").

- **Each game has its own colour**, used for its tile: Jigsaw sky, Dominoes mint, Hearts butter,
  Spades lilac, Tanks peach, Three Thirteen blush, Mahjong kraft, River Game dove (user,
  2026-12-05, over grass, baize and mat: its icon's green banks were lost on green, and white
  words on mat fall short of 4.5:1).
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
  also let the tags get shorter). Ready on Your table is a cobalt tick on the tag's corner.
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
| Start a table | create, host |
| Join | enter, connect |
| mic | voice, voice chat, audio. Exception: help for allowing the microphone says "microphone", because that's the word in the browser's own prompt. |
| Mute mic / Unmute mic | an icon on its own |
| Messages | chat |
| Invite | share, send link |
| Switch game | change game, back to lobby |
| Leave table | exit, quit, disconnect |
| the computer (in a sentence that needs it: "the computer plays the empty seats"). On a player's name tag, just a robot name and a small computer screen, since a word there takes room the tag doesn't have. | bot, AI, CPU |
| Away (someone who dropped out) | disconnected, offline |
| Your turn / Liz's turn | waiting for Liz… |
| Under construction (user, 2026-12-07: the heading over games still being built, on Game Choice) | Work in Progress, beta, still being built |

Game names are exactly as in the catalog: Tanks, Hearts, Spades, Dominoes, Jigsaw, Three Thirteen,
Mahjong, River Game.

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
  tag grew; the zzz beside the mic broke "Maximilian" mid-word). So "You" never adds a line, and
  your own long name ends in "…" a little sooner, to keep "· You" in view. Mahjong's tags join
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
  wrong, say what to do: "Your mic is blocked." with a button: "Show me how".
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
  | Strong, `--type-strong` | 18 | the big main button, a game's name on its tile, the line over a game, the line under the home page's title (on every device: at 16 it looked out of place under the big title on a MacBook; user, 2026-12-07, from pictures), the label beside a box, Under construction on Game Choice (a group inside Games, so smaller than a section's heading: user, 2026-12-07, from pictures) |
  | Subheading, `--type-sub` | 22 | a sheet's title, a section's heading, Games Drawer at the top of the way in, the table code in the invite |
  | Heading, `--type-head` | 28, and 40 on a large layout | a page's heading (Your table, Start a table) |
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
  showing, Start a table's main button runs a little past the bottom at 700 × 360.

## 5. Motion

- **Pieces slide and drop into place, with a tiny settle at the end.** No fading pieces in and
  out, no spinning, no endless bouncing.
- **Notes may fade; pieces don't** (user, 2026-12-06). A note that's there for a moment can fade
  away: Dominoes' "+10" floats up and fades, Mahjong's New and its tips fade. A card, tile or
  tag never does.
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
  (2026-11-30). Jigsaw and Tanks are decided when we get to them. Ordinary pages (home, Your
  table, sheets) stretch.
- **Use one column on phones.** A desktop gets more room, not more things.
- **Never arrange four things in a rotating pinwheel** (it can look like a swastika). Mirror them
  instead, the way a domino cross has mirrored arms. The one exception is Mahjong's wall (user,
  2026-11-23): a closed square whose four sides interlock at the corners, like a real table's.

## At the table

- **The table comes before the game** (user, 2026-11-20; reworked 2026-12-05). Between games a
  table has two pages, called **Game Choice** and **Game Setup** in notes and code (on screen,
  Game Choice is still headed "Your table"). Decisions and pictures: `docs/design/table-setup/`.
  - **Game Choice** (no game picked): who's here (with the + to invite), then "Games", the tiles
    three across (games still being built below the rest, under a cut line and a small heading,
    Under construction: Mahjong and River Game, user 2026-12-07; they can still be played), then one card lying flat with the game's clip, its name, its one line and Game
    Rules (Tanks' card has its full name, Tank You for Being a Friend, while its tile and strip
    say Tanks: user, 2026-12-06), and at the bottom a strip held up over the page with the game's
    name, its players line and **Play <game>**, the page's main button (on a phone held sideways,
    a slim band 56 tall flush with the bottom edge, with a 44 button: user, 2026-12-06). Tapping a tile changes
    only your own card and strip: browsing is yours alone. Jigsaw is shown first; after a game, the game just played.
  - **Play** picks the game for the whole table, and everyone moves to Game Setup together (anyone
    who joins lands there too). **Tanks has no Game Setup**: Play Tanks starts it at once.
  - **Game Setup** (a game picked): the game's name as the heading, who's here (with the +), its
    choices, and for Hearts, Spades, Dominoes, Three Thirteen and Mahjong four seats round a small
    piece of green table (tap to sit; nearest you at the bottom, then round the way play goes).
    Last on the page, **Change game** (everyone goes back to Game Choice), a plain button the full
    width: at the end so it doesn't read as the next step (user, 2026-12-06, after trying it beside
    the name, which didn't fit the longer names on a phone: "put it at the bottom, but make it the
    full width like it was before"). The ready strip at the bottom says who's ready, with
    **I'm ready**. No clip on this page.
  - **Jigsaw's Game Setup is its puzzle picker** (user, 2026-12-06: "The 'Game Setup' page should
    be the page where you pick the puzzle"): Continue a puzzle, how many pieces and the pictures
    (your own photo too), laid out like every Game Setup. No I'm ready and no countdown ("The
    puzzle doesn't need everyone to say ready as it kind of just flows"): anyone can pick, and
    **Start puzzle** in the strip starts it for everyone.
  - **The countdown** (user, 2026-11-27: "I've had a few people drift off at that point"): the
    first I'm ready starts 15 seconds; at the end the game starts, anyone without a seat gets a
    free one and the computer plays the rest. Everyone ready sooner starts it at once. Change game
    cancels it; nobody ready stops it; changing a choice the whole table shares starts it again.
  - On tablets and computers both pages are the phone's column, centred, at most 480 px wide,
    who's here included: its tags are two to a row, as on a phone (user, 2026-12-07: "It feels
    like we should constrain this to the same width and use the same rules as a phone"; they had
    spread up to four across). On a phone held sideways the pages scroll. A game's own page
    (`/dominoes`) opens the table on Game Setup with that game picked (`/tanks` on Game Choice,
    showing Tanks). Switch game in the menu ends a game and brings everyone back to Game Choice.
- **A known name goes straight to the table** (user, 2026-11-27, built 2026-12-05). Start a table
  is shown only when this device doesn't know your name yet. With a saved name, Start a table (or
  a game's own page) opens the table at once with the mic off. If that fails (the server is full,
  no internet), Start a table shows after all, with the reason. An invite page always shows,
  because it names who's at the table before you join. You change your name from your own tag in
  the menu. This replaces "Home → Start a table → Your table stays three pages" (2026-11-20).
- **Six at a table, for Jigsaw** (user, 2026-11-25). A table holds as many as the game being
  played takes (`maxPeople` in shared/games.ts: Jigsaw 6, the rest 4 so far), and six while it's
  picking a game. So a fifth or sixth person can only come in while the table is picking or doing
  a puzzle; mid-game the join page says the table is playing that game, which is for up to 4, and
  lets them in by itself once there's room. With more here than a game takes, its tile is laid
  flat and faded with "Up to 4" on it and can't be shown or played. A
  fifth person arriving lets go of a four-person game the table had picked (a line in chat says
  so). Voice is a mesh, so six people means five streams each way per phone; the relay holds 60
  slots, 20 per household (deploy/turnserver.conf).
- **The way in keeps still from page to page** (user, 2026-11-20): home, Start a table and a
  table's invite page show the hands-and-puzzle picture at exactly the same size, and their buttons
  at the same width, so going from one to the next doesn't zoom. Each fits one screen, down to an
  iPad mini on its side in Safari; a phone on its side may need a scroll (user, 2026-12-03). Where a page scrolls, its felt moves with it, and it stops at
  its ends instead of stretching past them: a phone shows black in that gap (2026-11-23), and a
  still felt behind it looked off.
- **The words on the way in** (user, 2026-12-03): Start a table says what a table is, because a new
  player doesn't know the word yet: "A table is your own private space to invite your friends to
  play games, hang out and chat." From a game's page the game's name stands in for "games". A
  centred sentence (home's welcome, a table you can't join) has its lines evened out; one that
  starts at the left fills each line and only avoids a last word left on its own, since evening
  out a left-hand sentence breaks it early and leaves a ragged edge. The foot of each page is just
  the two links, Privacy · House rules: the line about chat being erased went, because those
  pages say it, and more exactly.
- **Typing on an iPad with a keyboard attached** (user, 2026-11-23): nothing moves, as in an
  app. Safari slides the whole page up whenever the box you pick sits where its little hovering
  bar comes or within 50 points above it, and a page can't stop that (we tried; putting it back
  afterwards jumps). So on a tablet the message box sits about 130 points up, clear of all that. With a whole keyboard on the
  screen, the box still slides up into view.
- **The bar** (user, 2026-11-25), the same on every screen: your mic as a felt tab hanging from
  the top-left corner, and two paper tabs the same size in the top-right corner, Messages (a
  speech bubble; a tomato dot means unread messages) and the menu (three lines). **Invite and Help
  are in the menu**: once a game is going, few people invite anyone or look at Help. The game sits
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
- **The mic button says what it will do:** Mute mic, or Unmute mic / Turn on mic (tomato).
- **Everything else opens as a felt sheet over the dimmed table** (a warm shadow), one at a time:
  the menu, the invite, help. Tapping the dimmed table closes it. Sheets always open scrolled to
  the top.
- **Back at a table asks first** (user, 2026-12-07, from the Android test): Android's back swipe,
  an iPhone's edge swipe or the browser's Back opens **Leave the table?** ("Going back takes you
  away from this table."), with cobalt **Stay at the table** and tomato **Leave table** under it.
  A swipe from a phone's edge is easy to make by accident, mid-drag. Staying (the button, the
  dimmed table or Esc) asks again next time; the game is paused while it's open, as under the
  menu. Leaving through the menu doesn't ask: that tap already meant it.
- **The menu is the same at every game:** the game's own "change what we're doing" actions (like
  Jigsaw's New puzzle) go at its top, above Switch game and Leave table, not in the game's tools.
  Under them, with no heading (user, 2026-11-25): everyone's name tag as on Your table, in their
  own felt, you included, rippling while they talk, two to a row and all one size. Each tag
  has a mic mark (on, or struck through: grey when off, tomato when muted, anyone's (user,
  2026-12-13: to see on the fly who's muted; it was only your own before); a
  small "zzz" in its place while someone is away), so who's on the mic is part of who's here, not
  a second list. **Tap your own tag to change your
  name** (it's a button there, standing up, with a pencil before the mic mark). **Invite is the
  next tag along**: an empty white one with a big cobalt +, here and on Your table. Then turning
  your mic on or off; then sound (user, 2026-12-06): a column of labels, **Game sounds** (the
  games' sound effects and background sounds, never anyone's voice) and, while you're on the mic
  with others, each person you can hear, each with a slider; all the way left is off (no Turn
  sound off button; M still turns game sounds off and on). A person's slider goes from off to
  normal, never louder, is yours alone and is kept on your device by their name. Someone muted
  from a message has no slider until you unmute them. Then full screen and **Game Rules** (it was Help). No headings
  for those: **a thin strip of kraft felt** lies between the menu's parts. Muting someone else
  just for you (their messages and their voice) isn't offered there (user: it might confuse); it's
  still in a message's Mute. A slider all the way left only silences their voice.
- **The menu and Game Rules have a header:** the title and Close on a raised strip of kraft felt.
  Only the body under it scrolls.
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
  show no bar. (The menu's older bar, a flat strip in a groove, is gone.)
- **The message filter is in Messages:** a funnel beside its Close opens None / Hide / Block under
  the heading (user, 2026-11-25).
- **Game tools stay on one row**, even on a 360 px phone (smaller text before a second row).
- **Messages is a cream felt sheet.** Others' notes are white felt, yours are cobalt.
- **Messages starts closed when everyone at the table has their mic on** (user, 2026-11-20):
  talking, nobody needs it. Otherwise it starts open where there's room beside the game and
  closed on phones. Once you open or close it yourself, it stays as you left it.
- **Little notes pop up over the game** and go by themselves: someone arriving ("Miranda is
  here.", with the join sound), and other people's messages while Messages is closed, which also
  count on the red dot. Arrivals and leavings are never counted as unread, and leavings don't pop
  up.
- **Before you join, the join page names everyone at the table:** "Join Jesse, Sam and Mory for a
  puzzle." That way you can back out first. The list refreshes while the page is open.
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
[Tanks](docs/design/tanks.md) and [River Game](docs/design/river.md). Hearts and Spades have nothing of their own beyond the card table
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
    words looked small); a phone's are their own size. Held sideways on a phone, your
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
  - **Name tags** are felt laid flat on the table (they aren't buttons); whose turn it is gets
    sunflower. **Every tag is the same size, whatever the name** (user, 2026-11-20); how a long
    name fits is under How to write. Tags never grow a third line: someone who dropped out
    gets a small "zzz" after their name, and computer players a small computer screen; both stay
    in view when a long name is cut, and score sheets leave them off.
  - **Computer players** have made-up robot names (`ROBOT_NAMES`; never robots from films, shows
    or toys, and no two that look alike). No "Computer" or "Partner" label on the tag.
  - **Spades:** every tag is its player's own colour (the team colour went, user 2026-11-25:
    your partner is always the one across), and says their bid and, once play starts, the tricks
    they've won ("Bid 3 · 2 won"). Until a player has bid, their tag says only their name (user,
    2026-12-05: "Bidding…" on all four tags helped make bidding look very crowded on a phone; the
    sunflower band and the line already say whose turn it is). Us and Them are the bar's two
    cells (user, 2026-12-05; they were a chip each in the table's corners, where the eye had to
    leave the cards to find them): the score ("Us 120") and, once play starts, under it the
    tricks the team has won of those it bid ("3 of 5 won"). On tablets and computers the score
    line also says the team's bags once it has any ("Us 120 · 2 bags"); a phone leaves them out,
    since they're on the score sheet, one tap away behind Scores. While it's your
    turn to bid, the bid buttons (Nil, then 1 to 13, plain white buttons) sit in the middle under
    "How many tricks will you take?": five across held upright, seven across held sideways. Nil
    stays first (user, 2026-12-05). Held upright on a phone, the question and the buttons sit in
    the middle of the room between the player across and the bar, the buttons 8 px apart (user,
    2026-12-05: they sat hard against your tag, with empty felt above the question).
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
    the line and Draw a tile. A tag says the player's points and tiles ("120 pts · 7 tiles"),
    yours only your points. Ends add up to is a chip 136 px wide, with the boneyard on a second
    line when there is one: held upright, phone or tablet, at the foot of the middle over your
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
  - **`entry.css`** lays out the way in (home, Start a table, join, Privacy and House rules).
  - **`table.css`** styles the table around the games: the bar, the menu and sheets, Messages,
    toasts, and Your table (Game Choice and Game Setup).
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
  `scripts/felt-textures.cjs` to match the user's swatch sheet. Don't recompress them: it smooths
  the grain away.
- **`packages/client/public/art/`:** the card royals and backs, the hero picture, game icons, app
  icons and the link-preview card.
  - The hero picture is cut out of its background (transparent WebP).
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
    An icon is cut out (a transparent background), trimmed to the felt, and fitted inside 172 px,
    centred on the 176 px square.
- **`docs/design/`:** one file per game, for that game's own decisions.
