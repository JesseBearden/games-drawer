# Things to try

A running list of changes that need a hands-on check. Claude adds to it whenever something
changes and removes items once you've tried them. Tell me what was wrong (or just "all good")
and I'll update it.

_Last updated: 2026-12-05 (Game Choice and Game Setup, with the countdown)_

## Getting set up

- On the PC: `npm run dev`, then open http://localhost:5173.
- For phones (and anything with voice): `npm run dev:https`, open the **https** Network URL it
  prints, and accept the certificate warning once.
- Each browser tab is its own player, so two tabs (or a phone plus the PC) make a two-player table.

## Game Choice work, branch game-choice-setup (2026-12-05)

- [ ] **Straight to the table**: on a phone that already knows your name, tap Start a table on
      home. You should land on Your table with the mic off, without seeing the Start a table page.
      From a game's own page (`/dominoes`) you land on that game's Game Setup instead.
- [ ] **First visit**: in a private window (no saved name), Start a table still asks for your name.
- [ ] **Change your name** from your own tag in the menu at the table, leave, then Start a table
      again: the new name is used.
- [ ] **An invite link** still shows the invite page (who's at the table) even with a saved name.
- [ ] **No internet**: turn on airplane mode, tap Start a table. Start a table should show with
      "Couldn't reach Games Drawer", and work once you're back online.
- [ ] **Game Choice on your phone:** who's here, the games three across, a flat white card (its
      clip, its line, who plays it, Game Rules), and a strip at the bottom with the game's name
      and Play. Tap a few games: only the card and strip change. Does the strip covering the last
      row of games feel OK, and is it obvious the clip card is below?
- [ ] **The clips on an iPhone:** all eight games' clips play by themselves, silent, and loop with
      a soft fade. Do they read at that size (the card games' small writing, River's "You" label)?
      In Low Power Mode a still picture shows instead. Jigsaw's clip (1.5 MB) loads as soon as you
      reach Your table: fine on mobile data?
- [ ] **Switching games on a computer:** tap from game to game, quickly too. The card should cut
      straight from one clip to the next, with no white flash between them, and on arrival fade
      in once from white (no picture first).
- [ ] **Two phones (or tabs):** a game one person taps doesn't change the other's screen. Play
      takes both to Game Setup; Change game takes both back.
- [ ] **Game Setup:** the game's name, everyone's name tags with the + to invite, its choices and
      seats, then Change game at the very end (full width), and I'm ready in the strip. Is Change
      game easy enough to find when you've picked the wrong game? Tap I'm ready with someone else
      there who doesn't:
      "Starting in 15 seconds" counts down in both strips, then the game starts with them seated.
      Changing Mahjong's game type (or how many play) starts the count again; Change game stops
      it.
- [ ] **Play Tanks** starts Tanks straight away, for everyone at the table. Tanks' card says its
      full name, Tank You for Being a Friend (two lines on a phone); its tile and strip say Tanks.
- [ ] **Play Jigsaw** takes everyone to the puzzle picker (Jigsaw's Game Setup): no I'm ready.
      Each person browses on their own; whoever taps Start puzzle starts it for everyone. Your
      own photo and Continue a puzzle still work from there.
- [ ] **Game Rules** on the card shows that game's rules, for any game you tap.
- [ ] **iPad and computer:** both pages are the phone's column in the middle. Too small on an
      iPad, or fine?
- [ ] **Phone held sideways:** both pages scroll; the strip at the bottom is one line now but
      still covers the first row of games when you arrive. Workable?

## Game Rules, rewritten (2026-12-06)

- [ ] Open Game Rules for each game on a phone: short parts with bold headings and lists, easier
      to scan? Every rule you know from playing should be in there, and nothing wrong.
- [ ] River Game's card starts "An action puzzle game from the creative mind of James Janning."
      and its lines wrap evenly, with no short first line.

## River Game, live for everyone (2026-12-06)

j10five's new game. It's switched on for the live site now, and its tile no longer says
"Work in Progress".

- [ ] On gamesdrawer.com (once this has gone live): River Game is on Your table with no
      "Work in Progress", and gamesdrawer.com/river opens a table with it picked.
- [ ] Play it on a phone held sideways, alone and with someone else (2, 3 or 5 minute rounds).
- [ ] **On the design lists**: green felt under the tabs instead of grey; the
      scoreboard's labels are bigger (nothing under 15 px), so on a phone held sideways the river
      is a little smaller. Does it still feel roomy enough? Everyone else's tag in the corner is in
      their own felt; the tags over the boats stay cream.
- [ ] **Smoother with two**: play 2p with one player on a phone over Wi-Fi.
      Boats and litter should glide without hitches. Taps should still feel quick: the river is
      now drawn a tenth of a second behind the server, to ride out late updates.
- [ ] **Felt litter**: the floating pieces are your Raised Felt art. Do they
      read at a glance on a phone held sideways, and in the "Last piece" box? (To try Flat Cut
      instead, it's one command: ask me.)
- [ ] **No flashing on resize**: drag a computer window's edge around while playing. The river
      should resize without blinking.
- [ ] **Swipe up for fullscreen**: on a phone held sideways in Safari (and
      Chrome on Android), with the browser's bars showing, swipe up on the river: the bars tuck
      away and your boat doesn't move. Before that, a tap still sends your boat (when you lift your
      finger); after, taps feel as quick as ever. On an iPhone "Swipe up for fullscreen" shows
      across the river for about 3 seconds first.
- [ ] **Computer players**: on Game Setup, "How many players?" 1 to 4 (it
      starts at just the people here). Pick 4 on your own: three computers with robot names and a
      small computer screen on their tags race you. Are they fun to race, and beatable? Mom
      playing at her own pace should have a race on, and sometimes win. A friend joining partway
      takes over a computer's boat, even when the river isn't full (pick 2 on your own: still two
      boats once they're in). When someone leaves, the computers keep their colours. With three
      others on a phone held sideways (or a computer with Messages open), their tags fit beside
      your scoreboard instead of running over it: a long name ends in "…".
- [ ] **Felt boats**: every boat is your layered felt art, with a rider
      (no hat) whose clothes are in their own felt, the colour of their tag in the corner. With
      two or more on a phone held sideways: can you tell whose boat is whose at a glance? Peach
      sits close to the skin tone. Play a few games to see other boats (everyone gets a
      different one at random).
- [ ] **A slow connection**: play on a phone while its connection gets worse (walk away from the
      Wi-Fi). The river should slow for a moment, then glide on, rather than jumping in steps
      for a few seconds. And if a picture is slow to arrive, the piece or boat appears within a
      few seconds rather than staying missing.

## The design system branch (2026-12-05)

Merged into main 2026-12-05, not live yet. On the dev server, `/layouts.html` shows the site at
all four layouts at once (phone upright, phone sideways, tablet, computer).

- [ ] **Card tables are four fixed designs, scaled to fit** (Hearts, Spades, Three Thirteen,
      Dominoes), as Mahjong is. On each of your devices: is anything blurry, cut off or crowded?
      On a big screen the pieces get bigger.
- [ ] **Name tags on a phone held upright:** the other players' tags are one thin line, all the
      same length; a long name ends in "…". Is there room to breathe now? Names are 15 px (13 on
      the live site): big enough, or do the tags still take too much room?
- [ ] **Long names** (try 15 letters) on a phone held sideways and on a computer: a second line
      where the tag has room, never cut to two letters.
- [ ] **Hearts, passing:** a yellow band sits on whoever still has to pass and comes off when
      they have; no "Passed" word. On a computer: smaller name tags, bigger cards in the middle.
- [ ] **"♥ broken" and "♠ broken"** have their own line under "Your turn". On a phone held
      sideways the mark sits right of the cards played: is that all right there?
- [ ] **Spades bidding on a phone held upright:** no "Bidding…" on the tags; Nil first, then 1 to
      13, centred in the felt. Less crowded?
- [ ] **The bar in Spades and Three Thirteen:** a strip of cream felt over your name holds the
      game's news and Scores (Spades: Us | Them; Three Thirteen: what's wild and the round | left
      over). On a computer it sits beside your name. Phones leave Spades' bags to the score
      sheet, and an upright phone says "Qs are wild". Held sideways it's left of your cards, and
      Three Thirteen keeps the round over the piles with only "Left over" in the bar: does that
      read well? Your cards sit a touch closer together there than in Hearts, to make the bar
      room: still easy to tap? Hearts and Dominoes have no bar and should look as they did.
- [ ] **Three Thirteen's piles** sit level with the players at your sides (on a phone held
      upright, in the middle of the felt), with Go out right under "you can go out!": centred
      enough now?
- [ ] **Card backs:** in Three Thirteen the pile is the same size as the face-up card beside it,
      and centred, whichever back the table has (a new game picks a new back), with the same
      soft shadow. When you can take from the pile, its yellow band looks like the one on the
      discards, with no dark line inside it. Just after a go-live a phone can show the old backs
      for about 10 minutes.
- [ ] **Score sheets** (every card game and Mahjong): "Hand" or "Round" is written once, over the
      names, and each column has just its number. Play Three Thirteen past round 8 on a computer
      or tablet: every name whole, totals inside the sheet, nothing scrolling sideways. With a
      screen reader, each column should still be read as "Round 3". On a small phone, with a
      15-letter name at the table: the names stay full size, and only the long one ends in "…".
      Mahjong's sheet too: do its bold names sit well beside its smaller numbers?
- [ ] **Scores on a phone held sideways:** the sheet runs up under the tabs. At game over a long
      heading ("Jesse & Rusty Bolts win!") takes two lines between the tabs, not hiding under
      the mic tab.
- [ ] **Scroll bars on a computer:** wherever something scrolls (a score sheet, the menu in a
      short window, Messages, Privacy, Your table) the bar is one raised strip of kraft felt, no
      groove; drag it. On a Mac the strip shows all the time: does that bother you? Firefox
      shows a plain strip. Phones and iPads show no bar.
- [ ] **A short upright window** (under 500 px tall): the game stays below the tabs, so the mic
      tab doesn't cover the top player's tag.
- [ ] **Sentences on the way in** (home, Start a table, an invite page) are 16 px, the same as at
      the table: comfortable on a real phone, or too small? Start a table says "A table is your
      own private space to invite your friends to play games, hang out and chat." On a phone
      held sideways these pages may scroll.
- [ ] **The Talking ring** glides out and fades evenly, with no jerk at the end. The menu's
      dividers are narrow cuts in the felt.

## Counts in CloudWatch (2026-11-26)

These need the push, a `cdk deploy`, and a go-live first. Then open CloudWatch → Dashboards →
**GamesDrawer** in the AWS console.

- Sit at a table on the site: within two or three minutes "At a table" shows 1, and your game
  shows in "People by game".
- Open the same table in a second tab on the same phone: still 1.
- A table on staging.gamesdrawer.com doesn't change any number.
- Turn the mic on with someone else at the table: "In voice" shows 2.
- The next day: "Different devices each day" has a point for the day before.
- The privacy page has a new "Counts" item and says "Last updated November 26, 2026".

## Fixes from the third code review (2026-11-26)

- [ ] **Coming back in a new tab while someone watches:** two-player Dominoes (or Three Thirteen)
      on two devices, and a third person joins and watches. Close the first phone's tab and open
      the link again: it gets its seat and its tiles back, and the watcher keeps watching.
- [ ] **Two players sit across:** Dominoes for 2, the one person picks the seat on the right (or
      left). The computer sits across from them, not beside them.
- [ ] **Mahjong Learning Mode, a phone drops:** two people learning, one locks their phone while
      the other is being asked about a discard. Within about 20 s the game moves on (it used to
      wait for good).
- [ ] **Tanks:** hold an aim key (or the power button) while your tank is knocked out. The
      helicopter no longer drops you the moment it appears; tap to drop as usual. Hold D through
      a knock-out on a level 4+ tank: it moves again as soon as it lands. Unlock a phone mid-game:
      one "You have your place back" note, not two.
- [ ] **Jigsaw:** a photo from a phone on a weak signal (one bar) still goes through instead of
      "couldn't be checked". Late in a big puzzle, placing pieces feels the same (each drop now
      sends a few pieces, not the whole frame).
- [ ] **Tanks with five or six at the table:** with four already playing, a fifth person (or one
      coming back) sees the whole battlefield, "Watching: you'll get a tank when one frees up",
      and a greyed Fire button. When someone leaves (or has been gone 20 s), the watcher gets a
      tank within a second or two: "A tank is free: it's yours."
- [ ] **A watcher takes a computer's seat:** two-player Dominoes or Three Thirteen with a third
      person watching. Lock one player's phone: about 20 s later the watcher has that seat (and
      its hand); the locked phone, back, watches instead.
- [ ] **Three Thirteen name tags:** no card count any more, just the score ("Went out" when someone
      does). Late in a game on an upright phone, your own name has room again.
- [ ] **Three Thirteen, between rounds:** when someone's phone locks, the line says "Waiting for
      Liz (dropped out)…" until the computer takes over, not "Everyone else is ready".
- [ ] **On a computer:** Tab to "I'm ready" (or a menu button) and press Enter: it presses the
      button instead of opening Messages.
- [ ] **Next staging box (Claude can check):** `systemctl list-timers games-drawer-journal-vacuum.timer`
      shows the daily journal clean-up. At the next go-live, the old box gets
      `/run/systemd/system/games-drawer@<slot>.service.d/retiring.conf` and powers off when its
      games end (within 3½ hours at most).

## The new bar (2026-11-25)

- [ ] **Every screen:** the mic tab top left; Messages and the menu as two tabs top right. Is it
      clear that the speech bubble is Messages and the three lines are the menu? Does a tomato dot
      show on Messages when someone writes while it's closed?
- [ ] **The menu:** a raised kraft header with Close that stays put while only the body scrolls;
      New puzzle (in Jigsaw), Switch game and Leave table; then, with no heading, everyone's name
      tag in their own colour, you too, each with a mic mark (struck through when off; yours
      tomato when muted), and a white tag with a big + to invite someone (on Your table too).
      With two people talking, do both tags ripple (yours too)? With four or more on a phone, do
      the tags wrap neatly? Thin kraft strips between the parts; Game Rules at the bottom opens
      with the same header.
- [ ] **Your name:** tap your own tag in the menu (it has a pencil), change the name, Save or
      press Enter. Cancel leaves it as it was.
- [ ] **Message filter** is now the funnel in Messages, beside Close: None / Hide / Block open
      under the heading.
- [ ] **A phone held sideways,** in every game: nothing sits under the two right-hand tabs (Tanks'
      wind sits beside them). Jigsaw's picture picker has its top corners under the tabs, as its
      left corner already was under the mic.

## Mahjong scaled to fit (2026-11-25)

- [ ] The table is now one fixed design, scaled to the screen. On your phone upright and sideways,
      an iPad both ways, and the computer (Messages open and closed): does anything look too
      small, or too big? Is there too much empty green round it anywhere?
- [ ] Drag your tiles into a new order, and watch a Pung or Chow: the tile should still slide into
      the set, and the word pop up by the name.
- [ ] **Your strip:** your name tag is on the green above it, and Scores is with your buttons. On
      a phone upright: two rows of tiles, then Mahjong, Kong, Scores, Discard in one row. On a
      narrower window, an iPad and the computer: the block of four beside your tiles. Does it
      look calmer? Is "Your turn"-style news in the middle easy enough to notice?
- [ ] **The table holds still:** on the iPhone upright and sideways, play a hand. Nothing should
      shift as people draw and throw away, as "Waiting for the others…" comes and goes, or when the
      first flower shows, or (on a phone) the wall as the dice are rolled and the deal starts;
      only a Pung or Kong being laid down changes sizes. The discards now fill
      from the left (or the top), with room kept for the rest: does that look right?
- [ ] **Dominoes for 2 or 3:** pick Dominoes and 2 (or 3) players. Two sit across; the empty
      seats don't show. When nothing fits, "Draw a tile (13 left)" takes one tile a tap until
      something fits. Does the count under the board ("Boneyard: 13") read clearly enough?
- [ ] **Six at a table (Jigsaw):** with five or six people (tabs or phones), only Jigsaw can be
      picked; the others are faded with "Up to 4". Build a puzzle with six: are the cursors and
      names clear? With six on the mic, can everyone hear everyone (try an older phone)? While
      four play Hearts, a fifth person's join page should say the table is playing Hearts, and let
      them in once the table is back picking a game.
- [ ] **Dealer's first move:** when you deal, the moment the deal ends a yellow note says "It's
      your turn. Choose a tile to discard." and fades after about 2 s. Long enough to read?
- [ ] **iPhone sideways:** your tag and the buttons sit in the middle of the cream strip, and the
      buttons are a little taller. Tap Discard and Scores near the bottom edge: do they work
      without the home bar getting in the way? Does a flower under your tag fit? The tiles left
      now sits under All discards, and the discards make a square round it (columns at the sides).

## New sounds made with ElevenLabs (2026-11-24)

- [ ] **Tanks:** the cannon is now a crack and thump, a tank landing is a heavy crate thump, and a
      shell hitting is a short cartoon boom and puff (the old one felt too big). In a real game,
      do they sit well with the rest? Is the explosion still too loud, now that it's smaller?

## Jigsaw frame sunk into the table (2026-11-24)

- [ ] The cream frame has no dashed line now; it sits a touch below the grey felt, with a soft
      shadow inside its top edge. On a phone and zoomed all the way in and out: does it still read
      as "the picture goes here"? Is the shadow too faint, or too strong?

## Mahjong Learning Mode (2026-11-24)

- [ ] **Game type:** at your table pick Mahjong: one choice, Learning / No points / Points
      (How long? shows only with Points). Do the three lines under it read well?
- [ ] **The card (new layout, 2026-11-25):** every tile a computer throws away brings up the
      card: the tile and its name at the top, the four plays two by two, "Make a play or pass to
      continue". Tap each play: "To make a Pung" with your tiles (missing ones dashed) + the
      discard, and a sentence. Does the picture make sense for a beginner? Does the card stay
      the same size as you tap around? The play you pick wears a blue ring; tap it again to put
      it down. When you can make it, Pass becomes Confirm. With two runs you could make, pick one,
      then Confirm. Upright, sideways and on an iPad: does it all fit without scrolling?
- [ ] **Pass:** pass on a tile you could have taken for a set: a yellow note over your tiles
      says what you could have made (tap it to close it). On your winning tile, Pass asks first.
- [ ] **Your own turn:** Mahjong and Kong are always there; tapping one you can't use explains
      it in the yellow note. Try throwing away a finished hand: it asks first.
- [ ] **Phones:** upright and sideways, everything on the card fits without scrolling.
- [ ] **With two people** (two tabs): both get the card for each discard; the game waits for both.

## Mahjong table changes (2026-11-24)

- [ ] **Side players' sets lie sideways** like their tiles when there's room (upright rows when
      not). Do they read well, turned the way the name reads?
- [ ] **The opening holds still:** through the shuffle, wall and deal nothing on the table moves
      (only flowers appearing at the end can nudge a side player).
- [ ] **Someone else makes a Pung:** the table no longer jumps up. Does the side player's column
      shifting a little as their set appears bother you? (It can be held still.)
- [ ] **Alone with the computers:** the claim bar runs a whole minute.
- [ ] **iPad windows:** go full screen and back with the Learning card up: it fits without
      scrolling. Narrow the Safari window slowly: the buttons shrink with your tiles, and when it
      switches layout you get your name, one row of tiles and the buttons (three rows), never
      tiles under the buttons.
- [ ] **A narrow laptop window:** make the window narrow slowly. Below 640 px wide the bar
      folds to the phone's mic tab and caret menu; widen it and the bar comes back.
- [ ] **A very small window** (under 500 px wide or tall, on the laptop): it looks just like a
      phone. Try Tanks short and wide: the top row and the controls down the right side, as on a
      phone held sideways. Send a message: Messages closes so you see the game.
- [ ] **Your strip stays one size** on your turn and off it, on the iPad, a phone upright and a
      phone sideways (Mahjong and Kong now sit beside Discard). Sideways they're small: easy
      enough to tap?

## Fixes from the code review (2026-11-24)

- [ ] **Mahjong, double tap:** on your turn, double-tap a tile quickly, the way your wife did.
      It should only lift; a single tap on it after that throws it away. Does half a second feel
      right, or too long?
- [ ] **Mahjong, your order stays:** drag your tiles into an order, lock the phone (or switch
      apps) for a bit, come back. Same order? Also while dragging: hold a tile still while the
      computers play on; it shouldn't jump out from under your finger.
- [ ] **Mahjong, the claim bar** (two people): when you both could take a tile and the other
      passes, your bar keeps running down smoothly instead of jumping ahead.
- [ ] **Mahjong, after a hand:** See the table, then All discards: the sheet opens; Close goes
      back to the table, and nothing pops up over the next hand's shuffle or dice.
- [ ] **Mahjong, long names:** a long name in the line saying what's happening ("… threw away")
      ends in "…" rather than breaking over two lines.
- [ ] **Mahjong with points, the computers:** play a round with points. The computers should win
      more often now (before, about one hand in four ended with nobody winning; now about one
      in eight), and they should take fewer Chows that leave them nothing to score.
- [ ] **Mahjong with points, the list at the end:** the points listed always add up to the total.
      A hand worth more than 10 shows a last line, "Over the limit", taking off the extra; two
      limit hands at once share one line worth 10.
- [ ] **Talking rings** (two devices with mics): while someone talks steadily, do the rings flow
      on through the pauses between words instead of restarting? They should stop soon after
      they finish.
- [ ] **Tanks on an Android phone held sideways** (or Windows at 125%): the battlefield eases
      to follow you again, without jumping each time the ground changes height.

## Newest: Mahjong (2026-11-23)

- [ ] **Your table:** pick Mahjong. Game type (Learning / No points / Points) and, with points, How long
      (One round / Full game) show above the seats, and the seats go round the other way (the
      next player on your right). Do the words make sense?
- [ ] **The opening** (a phone upright): on an empty table the tiles swirl round in rings without
      ever landing on each other, with a clatter (sound on); then they gather up and the wall
      is built from them; Roll the dice if you're East. Your tiles now
      appear one by one with a click, a short drop, never from above your name. Too long?
- [ ] **iPhone held sideways, in Safari:** swipe up on the table: Safari's tabs and address bar
      tuck away and the table grows. Your strip is one row (your name at the left, Discard at the
      right); Scores and the news line ("Botley threw away…") are on the table under All discards. Are
      your tiles still big enough?
- [ ] **The deal:** four tiles at a time round the table (then one each, and one more for the
      dealer); the wall opens as it goes and everyone's tiles appear as they're dealt.
- [ ] **The wall on a laptop:** a pinwheel square like your photos, with each player's last 5
      discards inside it (the one on offer a little bigger). Nothing should overlap your tiles, the wall or anyone's
      tiles. Are the small discards readable? Every discard and set taken clicks.
- [ ] **No "Your turn" words:** whose turn it is shows only by the yellow tag; the line under
      your name (or under All discards sideways) only has news: a discard you can take, "You
      can go Mahjong!", "Waiting for the others…".
- [ ] **Your tiles:** two rows of 7 upright, one row sideways (on an iPhone in Safari too: nothing should overlap, and the side players keep clear of the mic and caret tabs). Tap a tile to lift it, then
      Discard (or tap it twice). Drag one to move it. The tile you drew says New. Big enough?
- [ ] **Claims:** when a discard is yours to take, the buttons and a 15-second bar appear (it was
      5), with the tile beside "Robin threw away". Is 15 seconds right?
- [ ] **Claims stand out:** when anyone makes a Pung, Chow or Kong, the word pops up by their
      name, the tile slides from the middle into their set, and the set lifts for a moment; the
      computers wait 2.5 s meanwhile. Clear enough? Too slow?
- [ ] **Messages:** every Pung, Chow and Kong (yours and the computers') shows as a grey line,
      like "Sprocket took Jesse's 5 dots for a Pung." Easier to follow?
- [ ] **The felt tiles:** the blue sliver under each face, the kraft strip under face-up sets
      (kraft is the nearest felt to the rust I suggested). Do they look like real tiles?
- [ ] **With points:** the end of a hand lists what it scored and why. Readable for learning?

## Tanks on an iPhone held sideways, in Safari (2026-11-23)

- [ ] **Swipe to tuck Safari away** (works; it was a bit jittery): the battlefield now follows
      the screen frame by frame as Safari's bars slide away, instead of stretching and then
      zooming to catch up. Smoother? If it still shakes, is it the battlefield, the buttons and
      tags, or the whole page? Turn the phone upright and back: does everything still line up?
      From the home screen icon nothing should scroll.
- [ ] **No black at the ends** (iPhone, upright): on Your table, pull past the top and the bottom.
      It should just stop, with no black band or flashing. Same in the menu, invite and scores
      sheets, and on Start a table with big text.
- [ ] **Typing on the iPad, keyboard attached:** the message box now sits well up from the
      bottom (about 130 points), with felt under it. Tap it: nothing should move or jump, and the hovering bar comes up below
      the box. Type and send a few: does it stay put? Does the space under the box look odd?
      Try a name box too (Change on Start a table). Without the keyboard attached, the box
      should still slide up above the keyboard, smoothly.
- [ ] **Turn upright and back, then swipe up** (Tanks and Mahjong): swipe Safari's bars away,
      turn the phone upright, then sideways again. One swipe up should tuck the bars away again,
      with no swipe down first. Also try tapping the shrunken address bar to bring the bars back,
      then swiping up.
- [ ] **"Swipe up for fullscreen":** in Tanks or Mahjong, start with the phone sideways and Safari's bars showing:
      the hint shows faintly across the middle for about 3 seconds (and goes as soon as you swipe).
      Readable but not in the way? It shouldn't show with the bars already tucked away, or from
      the home screen icon. Start upright, then turn the phone: it shows then instead.
- [ ] **The controls hold still:** tap Power + and − a few times: the box stays the same width as
      the ".5" comes and goes.
- [ ] **Only the Drop button drops you:** on the helicopter, tapping or swiping the battlefield
      no longer drops you; the Drop button does.
- [ ] **One row along the top:** the mic tab is a little shorter, with your hearts and "LV · kills"
      on one line beside it, and the wind beside the caret tab. Nothing overlaps (try "Turn on
      mic", and Mute once it's on). Is the text big enough to read?
- [ ] **One message at a time:** who knocked out whom, "Your mic is on" and chat messages take
      turns in the top row between your lives and the wind, a couple of seconds each (a long chat
      message a bit longer, on two lines). Nothing pops up anywhere else, except "Jesse wins!"
      in the middle. Too quick, too slow?
- [ ] **No "Protected" line** (every device): the blue bubble round a new tank blinks for its
      last 3 seconds, faster in the last one. Clear enough?
- [ ] **Controls closer to the edge:** hold the phone with the Dynamic Island on the left; the
      Angle / Power / Fire panel should sit near the right edge instead of a thumb's width in.
      Turned the other way it stays clear of the island. Nothing clipped by the rounded corner?
- [ ] **The battlefield fits:** it runs from the left edge to the controls, under the top row, with
      no hills behind the controls. Is any tank hidden under anything?
- [ ] **The aim line** (every device): short at low power, about four tank-widths at full. Does it
      feel right?
- [ ] **A very wide computer window:** the faint background mountains carry on across the greyed
      sides past the battlefield, with no straight edges where they used to stop.

## Talking ripples from every name tag (2026-11-23)

- [ ] **Two tabs (or a phone) with mics on, at Your table and in a game:** while someone talks,
      rings of their tag's colour ripple out from their name tag and their seat on Your table,
      and from their tag in Hearts, Spades, Three Thirteen and Dominoes (the three little bars
      are gone from tags). Easy to see who's talking? The Ready tick still sits on the corner.
      In Dominoes on a phone held upright, the side tags ripple too. The mic list in Menu still
      has the bars.

## Only buttons stand up, colours that stay with the name (2026-11-22)

- [ ] **Flat felt:** anything you can't tap lies flat on the table or page (a thin shadow, no
      rounded lit edge): name tags in every card game, the people and taken seats on Your table,
      messages in Messages, Jigsaw's "how far along" chip and
      tools strip, Tanks' score panels, Three Thirteen's counters. Buttons still stand up. Does
      anything that IS a button now look flat, or the other way round?
- [ ] **Whose turn** no longer lifts the tag in Hearts, Spades and Three Thirteen (it just turns
      yellow). Still easy to spot?
- [ ] **Your table, two tabs:** each person's name tag at the top is in their own colour, and
      the seat they pick turns that colour too. Open seats are white buttons that stand up.
      "Ready" is a blue tick on the tag's corner. Start Dominoes: each person's tag in the game
      is the same colour as on Your table.

## Card games like Dominoes (2026-11-25)

- [ ] **Hearts, Spades and Three Thirteen on a phone held upright:** the players on your left and
      right sit up the sides on thin one-line tags, as in Dominoes; the player across is one line
      along the top. Is the trick (Hearts, Spades) or the piles (Three Thirteen) comfortable
      between them?
- [ ] **Held sideways:** the side tags turn on their side; your name and Scores sit to the left
      of your cards (in Spades and Three Thirteen, the bar and your name).
- [ ] **A colour each** in every card game: each tag is its player's own felt, the same as on
      Your table; whose turn it is, a band of yellow. Spades' lilac team tags are gone: is it
      still clear who your partner is (always the one across)?
- [ ] **Three Thirteen's end of a round, phone held upright:** everyone's cards are as big as
      when the phone is held sideways (the sheet scrolls a little more). Scrolling any score
      sheet, the paper moves with the words.

## Dominoes on a phone (trials, 2026-11-22)

- [ ] **Held upright:** the players on your left and right sit up the sides of the board on thin
      one-line tags ("Robo-Bob · 5 pts · 5 tiles"), the left reading upward, the right downward.
      The player across and your own tag are one line too, all four the same length. Yours says
      just your points. "Ends add up to …" sits just above your name and Scores. Is it easy to
      read, and is the board comfortable late in a hand?
- [ ] **A colour each:** every tag is its player's own light felt; the computers take the
      colours nobody has. Whose turn it is: a band of yellow round the tag. Talking: rings of
      their colour ripple out (now on every tag). Too busy, or nice?
- [ ] **Held sideways:** the player across is one line along the top; left and right are turned
      on their side halfway up the edges, the name on one line and "pts · tiles" beside it. Your
      tiles (a fifth smaller) run along the bottom, your name over Scores to their left and "Ends
      add up to" to their right. Are your tiles easy to tap? With Safari's address bar showing,
      your tiles, Scores and the total should all be on screen. At the end of a hand all four
      scores and both buttons fit.

## Your table

- [ ] **Start a table** (first visit only) asks only for your name and the mic. From `/dominoes`
      (or another game's page) its sentence names the game ("…to play Dominoes, hang out and
      chat.").
- [ ] **Seats on Game Setup**: tap a seat to sit, another to move. Someone else's seat says "Liz
      is sitting there." Spades: "Partners sit across from each other…"
- [ ] **The Ready strip** stays on screen as you scroll. When the last person is ready everyone
      goes in where they sat, and Messages says "Everyone's ready: Spades is starting." Menu →
      Switch game ends a game and brings everyone back to Game Choice.
- [ ] **Someone whose phone drops** doesn't hold up the start. Leave table gives up the seat for
      good. Four at the table and one just closes the tab: a fifth person is turned away for 10
      seconds ("full"), then gets in, taking that seat. Leaving and coming back over and over
      never makes "Jesse 3" or a full table.
- [ ] **Someone who left a while ago** (over 20 seconds): pick Three Thirteen with 2 players and
      it's the two of you, not three. Hearts, Spades and Dominoes show a named computer instead.
- [ ] Every game name sits inside its tile on the iPad and a computer. The browser tab says
      "Table" and the code.
- [ ] **Tapping fast** (game, seats, ready, a dozen times in a few seconds): after about 12
      changes in 10 seconds a line says to give it a few seconds.

## The way in, invites and coming back

- [ ] **Home**: the felt hands-and-puzzle picture (never cut off), Start a table on screen without
      scrolling, the game tiles two across with felt icons, a clean white code box. On the iPad,
      phone and computer, nothing zooms or jumps going to Start a table or an invite page. On the
      iPad on its side, each of those pages fits on one screen; where a page does scroll, the
      felt moves with the words. The front picture looks sharp everywhere.
- [ ] **Names**: stop at 15 letters ("First name, like Mike or Mike B"); the dice gives a silly
      one. A name of only dots asks for a letter (emoji are fine), 'Admin' gets a made-up name,
      a look-alike of someone already there gets a 2, and accents work.
- [ ] **Codes**: a new table's code and link have 6 letters and Home says "6 letters". Typing one,
      or pasting a whole invite link, joins. A wrong or old code says "This table has closed",
      centred, with just Back to home.
- [ ] **Invite**, type a name (try your mom's), **Send the invite**: the share sheet opens with
      "Liz, come play a game with us!" (on a computer the link is copied). On another device the
      link shows "Jesse invited you to play" with Liz filled in. The sheet also shows the code.
- [ ] **Who's there, before you join**: the join page names everyone ("Join Jesse, Sam and Mory
      for a puzzle") and catches up within about 8 seconds as people come and go.
- [ ] **Back in a new tab**: close your tab at a table of four and open the link again. For a
      moment "You're already at this table", then "Welcome back, Jesse". Join: your own seat and
      cards, not "Mom 2". From a different device it works once the table has said you left
      (about 10 seconds). Someone else opening the link meanwhile sees "Jesse stepped away and
      may come back." Two tabs side by side are still two people. Tanks gives a fresh tank.
- [ ] **Another table's link** in a tab that's at a table gives the new table's join page; a plain
      reload puts you back in your seat. **Duplicate the tab**: the new one stays, the old says
      "Opened in another tab".
- [ ] **Back to home while it says Joining**: you stay home, even if the table answers late. On a
      dead network Joining gives up in about 10 seconds and says why.
- [ ] **Quiet tables**: after 9 minutes with nobody playing or talking, "Still playing?" comes up
      (Keep playing, or a tap, resets it; someone arriving closes it). Through the warning:
      home with "This table closed after 10 minutes…". Two people just talking keep it open.
- [ ] **A closed table**: alone at a puzzle, lock the phone 2 minutes, unlock: it says the table
      has closed, not "Reconnecting…" forever. After a deploy, an invite link to a table from
      before says closed within about 2 seconds.

## The bar, Menu and Messages

- [ ] **Sound slider** in the menu: a cobalt groove with a white knob, end to end. Privacy and House
      rules open in a new tab. On a phone held sideways the menu scrolls with the words, its
      heading and Close staying put.
- [ ] **Full screen on an iPhone** opens "Play full screen" with the Add to Home Screen steps.
      From the home screen icon it's full screen and the button is gone.
- [ ] **iPhone home screen icon, turning the phone** (first delete the icon and add it again):
      the page sits below the time and reaches the bottom; after turning two or three times
      every button works where you tap; Jigsaw and Dominoes still take one finger to move and
      two to zoom; typing a message doesn't leave the page shifted.
- [ ] **Messages**: a cream felt sheet; others' notes white, yours cobalt. On a computer it starts
      closed when every mic is on, open when someone's is off; phones always start closed.
- [ ] **Pop-ups**: "Miranda is here." with the join sound when someone arrives (no red dot); a
      message while Messages is closed pops up with the name in bold.
- [ ] **Coming and going**: a reload or a few seconds asleep says nothing; away over 10 seconds:
      "Liz left.", then "Liz is back."; Leave table: "Liz left." at once.
- [ ] **After locking the phone**: Messages still has everything, with what came meanwhile marked
      unread. A new table starts with no unread mark.
- [ ] **Ctrl+F or Cmd+F** at a table only finds (no full screen).

## Mic and voice (two devices)

- [ ] **Mic on** asks inside the tap; Mute mic turns red as Unmute mic. **Mic off**: a red Turn on
      mic and a red strip at the table. **Don't Allow**: the table's Turn on mic and the Menu's
      both open the steps to allow it.
- [ ] **Through a reload**: a muted mic stays muted, mic off stays off, and someone muted just for
      you stays muted.
- [ ] **Unplug a headset** (or AirPods on an iPhone): the mic carries on with the device's own, or
      shows Unmute mic and one tap brings it back.
- [ ] **Leave while the browser is asking** for the mic, then Allow: the recording light goes off.
- [ ] **iPad in the background** a minute while someone talks: they still hear you. **iPhone**:
      do you hear people straight away, or only after a tap?
- [ ] **Connecting**: same Wi-Fi as quick as before; cell data against home Wi-Fi connects both
      ways (about 6 seconds if it needs the relay); Wi-Fi off and on mid-call comes back every
      time; a locked iPhone for a minute still works both ways.
- [ ] **Through the relay** (`?relay=1` on the page address): two phones on cell data, one an
      iPhone, still hear each other after 11 minutes. Three or more on one home Wi-Fi all connect.
      The admin page's Voice section says 100% relayed (0% on home Wi-Fi without it).
- [ ] **Firefox and Safari voice** sound clear. Echo or game sound in your mic, with and without
      headphones?
- [ ] **A friend in another house** joins your table and you talk while playing.

## The felt look

- [ ] Words look pressed into the felt; words straight on a table are near-white. Buttons lift
      under the pointer and sink when pressed, with no blue outlines. Scores, Menu and Invite dim
      the table under a warm shadow.
- [ ] White felt (Join on home, the Ready strip, others' messages) is calm: still felt, not dirty?
- [ ] **Long names:** on a name tag a long name shrinks a little, then takes a second line
      where the tag has room. Score sheets, the mic list, Messages, Tanks scores, and lines like
      "takes the trick" and "wins!" keep a name whole on one line, then "…".
- [ ] **Reduce motion** (phone setting): cards and sheets don't slide, the nuke doesn't shake,
      talking still shows (a steady ring round the tag).
- [ ] **Quicker second visits**: reload at a table and the felt and card backs are there at once;
      a puzzle opened before starts quickly; new art after a deploy shows within ten minutes.
      "Łukasz" looks right on the join page and name tags.
- [ ] **Switching games**: each appears promptly the first time, also on cellular.
- [ ] **Link preview**: a fresh invite sent in Messages shows the felt share picture.

## Hearts and Spades

- [ ] Phone upright: everyone on their own side of the table, big cards. Sideways: yours left
      of your hand, the middle cards don't overlap. Turning mid-hand keeps your hand centred.
- [ ] One tap lifts a card, a second plays it. Play one from the middle: the rest glide together.
      The cards look like thin card stock; a picked card and the winning card lift.
- [ ] Close the tab mid-hand: a computer plays your seat. Reopen and you get it back. Lock the
      phone on your turn 10 seconds: nothing played for you; over 20 seconds: the computer plays.
- [ ] Scores mid-hand covers all your cards, and Close works wherever you tap.
- [ ] Hearts: computers hold their passes until every person has passed; 100 ends the game with
      New game and Switch game; Menu → Leave works.
- [ ] Spades: the first two people are opponents, a third partners the first; bid buttons (Nil,
      1–13); spades can't be led until broken (tapping says why); Us and Them are in the bar ("Us
      120", and under it "3 of 5 won"); after a hand, bids, tricks, points, nils and bags.
- [ ] The computers feel fair (Spades bots make about 79% of bids; a game takes about 10 hands).
      Their robot names and small computer-screen mark: can your mom tell who's a person?
- [ ] **Score sheets** (all four games): one row per player, you first, a narrow bold Total; on a
      narrow phone (or Display Zoom, Larger Text) names readable and "Ready for round N" in sight.
- [ ] Card sounds, and the tile sounds in Dominoes.

## Three Thirteen

- [ ] **How many players?** 2 · 3 · 4. With two of you, pick 2: "just the people here, no
      computers", and you're across from each other.
- [ ] Round 1 deals 3, "3s are wild". Take from the pile or the discards, tap a card to lift it,
      tap again to throw. The card you took from the discards says "Taken".
- [ ] Drag cards into any order, phone and computer; a reload keeps it. Melds tint light green,
      wilds wear a star every round; the bar says "7 pts left over" or "All in melds".
- [ ] **Go out** appears when you can; everyone else gets one last turn, then the hands and the
      score sheet. Still dragging a card when the round ends: the sheet appears when you let go.
- [ ] A late round (10+ cards) on an upright phone fits in one row. Lowest after 11 rounds wins.

## Dominoes

Your family's rules: double-six, 4 players, 7 tiles each (all 28 dealt), first to 250
(`DOMINOES_RULES` in packages/shared/src/dominoes.ts).

- [ ] The 6-6 leads hand 1; then the last hand's winner leads.
- [ ] Tap a tile: dashed spots show where it goes; tap a spot to play, tap the tile again to put
      it back. No text under the board while you play, only when it says something.
- [ ] Open ends adding to 5, 10, 15… score ("+10" floats up; two in a row both show). The
      spinner opens all four sides once both main sides have tiles. Tiles that don't fit go grey
      (in line, whole, on the iPad). Nothing fits: you pass. If there's drawing, the board may
      shrink but the lines don't fold differently.
- [ ] Going out scores the leftover pips rounded to 5 (the winner's total includes them); 250
      ends the game even mid-hand.
- [ ] Hand over: the scores stay until every person taps "Ready for hand 2", saying who you're
      waiting for. "See the board" turns Scores into a blue "Back to scores"; it works after the
      game too.
- [ ] **Zoom**: pinch or drag on a phone or iPad, the wheel on a computer, the shoulder buttons
      on a controller. Dragging never plays a tile. A new hand starts zoomed out. The tiles fade
      softly at the edges, under the side name tags.
- [ ] **Lines**: east and west bend down at the edges like a table's sides, a turn is an L just
      past the end, never at a double; the spinner's up line bends east at the top. Nothing
      overlaps, and never a pinwheel.
- [ ] Matte ceramic tiles: the one you pick lifts, ones you can't play are darker with faded pips.
- [ ] iPad and computer: every name tag the same width; yours lines up with Scores.
- [ ] Still guesses, worth asking the family: teams or everyone for themselves? Who leads after
      the first hand? What does a blocked hand score (now: the lowest scores the others' pips)?

## Jigsaw

- [ ] **Picker**: a new order each time, "Continue a puzzle" on top. Sizes 6 · 20 · 50 · 100 ·
      250 · 500; small pictures stop lower (Noodle at 100). Any of the 56 pictures you'd swap
      out? Sailboat (portrait) looks right at 100. On the iPhone only the tick moves as you tap.
- [ ] **Playing**: pieces all a bit different; your drag shows to others with your name; "X has
      that piece"; pieces snap together and lock into the frame; zooming and looking around stop
      at the table's edge; Picture, Edges, Tidy. Others' pointers move smoothly and ripple when
      they talk.
- [ ] **The felt**: light grey table, a small shadow under every loose piece, a cream felt frame;
      joined seams have no shadow; locked pieces lie flat; the cloth zooms with the pieces.
- [ ] **On a phone**: Picture, Edges, Magnifier, Tidy and Fit on one row; New puzzle is in the
      Menu. The starting view fits between the progress chip and the tools. 500 pieces: "Cutting
      pieces… 40%", then smooth dragging. Upright or sideways: which do you prefer?
- [ ] **Magnifier**: single pieces only; near the top it slides off rather than moving the table;
      the Magnifier button turns it off and on and is remembered. A piece held on an iPhone or
      iPad keeps its soft shadow, also in the magnifier.
- [ ] **Edges**: pull a joined strip off the side: the whole strip stops there. Holding a piece at
      the screen's edge scrolls the table.
- [ ] **iPad trackpad**: a pinch zooms the puzzle (and the domino board), not the page.
- [ ] **Wi-Fi off mid-drag**: once it reconnects, the piece rests where it was.
- [ ] **Tidy** tapped a few times: spreads once, one line in Messages; again after 3 seconds.
- [ ] **Saves**: leave or start a new puzzle and it's under Continue with its progress, back
      exactly as it was; still there after starting another. Nothing placed: not kept. Finished:
      not kept. The red bin removes it from your list only (asks first if started). 30 days
      untouched: deleted. The percentage counts pieces joined or in the frame.
- [ ] Not built yet: turning pieces, controller support for the puzzle.

## Your own photos in Jigsaw

On your computer the check is pretend: every photo passes except one exactly 404 pixels wide.
The real check (Amazon Rekognition) only runs on the site.

- [ ] **Your photo** (the first tile) explains that only this table sees it, it's deleted with the
      table and it's checked first. Choose a photo: the panel shows a small copy, "Getting your
      photo ready…", "Sending…" with a moving bar (on an iPhone too), "Checking it's family
      friendly…", then closes with it picked. Others get it in their picker, not picked.
- [ ] **Cancel** while sending and while checking: nobody gets it. **A turned-away photo** says
      why, with "Try another photo" and "Not now".
- [ ] Upright and sideways iPhone photos come out the right way up; a very wide panorama says
      it's too small. Putting it away warns it can't be continued. The table closing deletes it.
- [ ] **On the site**: an everyday family photo and a beach photo pass, on Wi-Fi and cell data.
      Tell me and I'll read the timings in the admin logs (`photo_added`) with you.

## Tanks

- [ ] **The felt battlefield**: muted sky, slate mountains, layered ground that craters cut
      through cleanly; past the map's edges the hills carry on faded. Tanks, helicopters,
      parachutes, hearts, windsock and clouds are your felt art, each tank its player's colour (a
      no-wind windsock is still the old paper one).
- [ ] **Controls**: one strip along the bottom; on a phone held sideways they run down the right
      edge (Angle, Power, Fire). Held upright it says "Turn your phone sideways" ("iPad" on an
      iPad), with Menu and Messages still opening on top.
- [ ] **Phone held sideways**: the whole battlefield fits; if it's too short the map shrinks; in
      the helicopter the view keeps it in sight.
- [ ] The ladder ends at 10 (3 faster shells, 4 movement, 5 triple every 3rd shot, 6 extra life,
      7 death blast, 8 faster movement, 9 quintuple, 10 nuke). More than 3 / 6 / 9 kills shows a
      +2 / +3 / +4 bounty. A win posts "X won!" and the nuke fills the screen. Knock-outs say
      "Liz hit Sam", names underlined in their colour.
- [ ] Helicopters don't drop you next to another tank; driving climbs steeper hills.
- [ ] Someone taps Leave: their tank gets a computer's name and drives itself.
- [ ] Back from another tab after a minute: no freeze, no pile of explosions. Nobody touching
      anything 10 seconds, then someone fires: it starts at once. Wind and helicopter sounds
      work and go quiet back at a card table.
- [ ] Tanks a second time (Switch game, Tanks again): no Move or TRIPLE READY until earned.

## Chat, privacy and the admin page

- [ ] **Chat filter**: every table starts on Hide (****); the funnel in Messages switches None,
      Hide, Block, and chat says who changed it; slurs stay blocked on None; names with swearing
      are refused; Send greys out for a caught word right after joining. Tell me any harmless
      message it stops.
- [ ] **Chat stays at the table**: `logs/chat-<date>.jsonl` lines say `delivered` or `blocked`
      with no words or names; a reported message's line has the words and sender.
- [ ] **Privacy and House rules**: linked under home, Start a table and invite pages, and in the
      Menu. Read both: anything wrong? (Recent changes: chat, voice, your own photos, the device
      number, and the address a table was started from.)
- [ ] **Admin** (`/admin`, locally and on the site from your phone): signs in the first time; a
      wrong password says so; five wrong locks 15 minutes; Today / 7 / 30 days; people counted
      by device, not tab; signed in for a week; Sign out works.

## Controller (an Xbox controller)

Press any button once the page is open.

- [ ] Home and Your table: the d-pad moves a green highlight, A presses, B goes back; Menu opens
      the menu anywhere. It can pick a game and get to I'm ready.
- [ ] Tanks: the left stick aims and sets power, the d-pad steps, A fires, bumpers drive, View
      shows scores. Hearts and Spades: left and right move through your hand, A plays, Y passes.
- [ ] It wakes on the first or second press, also after unplugging. Try it paired with the iPad.

## Deploys

- [ ] **Approve from your phone**: when a push is on staging, open CodePipeline's Approve there.
- [ ] **During the next deploy**: stay at a table with voice on; nobody gets knocked off. A Jigsaw
      table started before the deploy still takes a new photo afterwards.
