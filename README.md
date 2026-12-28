# Games Drawer

A place to hang out with family and friends and play small games together, with voice and text
chat that keep going from one game to the next. It's made for people who aren't technical (it
started as a way to play with a mom and a brother), so it works the same on a phone, a tablet
or a computer, with big buttons, plain words and nothing to install.

Eleven games so far: **Hearts**, **Spades**, **Dominoes** (All Fives), **Three Thirteen** (rummy in 11
rounds, with jokers), **Mahjong** (Hong Kong style, with points if you like), a co-op **Jigsaw**
puzzle, **Tanks** ("Tank You for Being a Friend"), **River Game** (float down the river and pick
up litter, but never two alike in a row), and **Solitaire**, **Spider**, **FreeCell** and **Pyramid**, where
everyone at the table plays their own deal, all in a felt look, like a games table.

![The home page: Games Drawer, with Join a friend in the corner, felt hands fitting two puzzle pieces together, Your table with Jesse's name tag and Invite a friend, then the games as felt tiles, three across](docs/screenshots/home.webp)

<table>
  <tr>
    <td><img src="docs/screenshots/hearts.webp" alt="Hearts on a green felt table: Samantha, Penny and Judy's name tags around the edge, two cards in the trick, and Jesse's hand along the bottom" /></td>
    <td><img src="docs/screenshots/dominoes.webp" alt="Dominoes: a line of ivory tiles through a spinner double on green felt, with Jesse's five tiles at the bottom" /></td>
  </tr>
  <tr>
    <td align="center"><b>Hearts</b> (and Spades): you and up to three friends, computer players in any empty seats</td>
    <td align="center"><b>Dominoes</b>: All Fives, first to 250</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/jigsaw.webp" alt="A new jigsaw puzzle of a balloon festival on grey felt: an empty frame with the loose pieces all around it" /></td>
    <td><img src="docs/screenshots/tanks.webp" alt="Tanks: felt hills in layers of green, tan, orange and rust, with tanks on the hills and one coming down by parachute" /></td>
  </tr>
  <tr>
    <td align="center"><b>Jigsaw</b>: build it together, from 6 to 500 pieces, and pick it up again later</td>
    <td align="center"><b>Tanks</b>: angle, power, wind and fire</td>
  </tr>
</table>

## How a table works

1. **Look around**: the home page is your own table, with the games under it. Tapping one opens
   its page (`/hearts`, `/dominoes`…): what it is, How to play, the choices most people change,
   and who's here (for a game with seats, the table itself, with you at the bottom). Nothing asks your name or about the mic first: until you choose a name, your
   own screen just says **You**.
2. **Play on your own**: **Start Hearts** starts it at once, and the computer plays the empty
   seats. Solitaire, Spider and FreeCell's own addresses (`/klondike`, `/spider`, `/freecell`)
   deal you in straight away.
3. **Invite a friend**: the tag beside your own asks your name (once), then sends an invite link
   (it says who sent it, and can name who it's for), or gives the table's six-letter code to type
   at `/join`. Before joining, the join page says who's already at the table, and your friend
   joins with the mic on or off.
4. **Play together**: when a friend arrives, a note offers to turn on your mic, and Messages
   appear. Everyone at the table has a seat from the moment they arrive; tapping an empty one
   moves you there. A game's page then says **Play Hearts with everyone**, which picks it for the
   whole table and brings everyone to its page, and counts as your **I'm ready**. The game starts
   15 seconds later, or as soon as everyone taps **I'm ready**. Someone whose phone drops doesn't
   hold it up, and the computer plays any empty seat.
5. **Switch game**: on your own, **Switch game** in the menu ends the game. With friends, it
   takes only you out to look at the other games while yours goes on (the computer plays your
   turns after 20 seconds): **Back to Hearts** takes you back in, and **Propose Spades** asks
   everyone. It switches if more than half say **Okay** within 15 seconds, and no answer counts
   as Okay.

Up to six people can be at a table: four play the card and tile games, Tanks and River Game, and
six play Jigsaw, Solitaire, Spider and FreeCell. Messages are erased when the table closes.

## Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:5173. Each browser tab is a separate person, so two tabs make a
two-person table. To play from a phone on the same Wi-Fi, open the "Network" URL Vite prints
(allow Node through Windows Firewall the first time). Phones only allow the microphone on https
pages: for voice on a phone, run `npm run dev:https`, open its https Network URL and accept the
certificate warning once (it's a self-signed development certificate).

```bash
npm test            # rules, rooms, security, live server, deploy tool and AWS stack tests
npm run typecheck   # everything
npm run e2e         # build a release and play it in Chrome at computer and phone sizes
npm run e2e:stress  # play browser tests over and over, slowly, before pushing them (e2e/README.md)
npm run start       # build a release and run it in production mode on :8787
npm run stats       # summarise logs/events-*.jsonl
npm run -s admin-password   # make the admin page's password hash (see "Admin page" below)
npm run dev:https   # dev server over https (needed for voice chat on phones)
```

## The look

Everything is made of felt: pieces lie on the table in layers with real thickness and soft
shadows, words look pressed in, card and tile games are played on green baize, and the puzzle
on calm grey. [DESIGN.md](DESIGN.md) has the rules (words, sizes, layouts, what goes where).

- `packages/client/src/felt.css` holds the named values (colours, felt sheets, text sizes,
  corners, heights) and the pieces every screen shares; `page.css` (the page under it),
  `entry.css` (the way in), `table.css` (the table around the games) and a file per game do the
  rest ([DESIGN.md](DESIGN.md#where-things-live)).
- The felt sheets are drawn by `scripts/felt-textures.cjs` (fibre by fibre, matched to a
  photographed swatch sheet; `/felt-swatches.html` on the dev server shows them side by side).
- Tanks' felt sprites are cut from `scripts/art/felt-sprite-sheet.webp` by
  `scripts/felt-sprites.cjs`. Felt icons for games not built yet wait in `scripts/art/future-icons/`.

## Deploying

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) tests every pull request
and push. Each push to `main` also starts the `games-drawer` pipeline inside the AWS account
([deploy/README.md](deploy/README.md#the-pipeline)): it runs every test, browser tests too, puts
the build on staging and **waits for someone to approve it**; a push never goes live by itself.
Approved, that same build gets a new box and 10% of new tables for 10 minutes. If it stays
healthy, it takes all new tables and the front door; the old box finishes its games and shuts
itself down, so a deploy doesn't cut anyone off (a table still going after 3 hours gets a
10-minute warning). If it isn't, the new box is removed. The AWS side is code in
[infra/](infra/README.md).

## Adding a game

1. Add it to [packages/shared/src/games.ts](packages/shared/src/games.ts) with
   `offered: true` (`false` hides it everywhere: no tile, no page). If where people sit matters, add it
   to `SEATED_GAMES` too: its page then shows the table's seats in place of the name tags.
2. Rules and computer players go in `packages/shared`; the server side in
   `packages/server/src/games/` (a `ServerGame`), hooked into `makeGame` in `room.ts`.
   With computer players, add it to `LEVEL_GAMES` in `levels.ts` and its three lines to
   `levelChoice.ts`: how good they are is the table's choice
   ([docs/design/computer-levels.md](docs/design/computer-levels.md)), and
   `npx tsx scripts/levels-sim.ts <game>` plays the levels against each other.
   Optional rules for the table to choose (Additional Settings on its page) go in `tableRules.ts`, with
   their words in `rulesChoice.ts` ([docs/design/optional-rules.md](docs/design/optional-rules.md)).
3. The screen goes in `packages/client/src/` (a `View`), with its
   container in `index.html`, listed in `FETCH` in `gameViews.ts`.
4. Give it a felt icon at `packages/client/public/art/games/<id>.webp` and a felt colour and a
   place among the games on the home page (`GAME_PAPER` and `ORDER` in `lobby.ts`).

## Layout

- `packages/shared` — game rules and computer players (Hearts, Spades, Dominoes, Three Thirteen, Mahjong, the solitaire games, the jigsaw's
  cutting, and the deterministic tank simulation), the WebSocket message contract, names and
  the chat filter. The server runs them; the client reuses what it needs.
- `packages/server` — the authoritative Node server. A room (`room.ts`) is the table: the people,
  chat, voice, invites and getting everyone ready; the game it's playing (`games/*.ts`) holds
  seats and rules. Abuse limits, JSONL logs and the admin page. Chat text stays in the room's
  memory and goes when the table closes; the log only counts messages, except a reported one,
  which is saved for review.
- `packages/client` — the Vite + TypeScript client. `main.ts` is the way in (the pages'
  addresses, Join a friend at `/join` and a table's join page); `shell.ts` is the table (bar,
  menu, messages, voice, the vote to switch games). The views it swaps in: `lobby.ts` (the home
  page and each game's page, Jigsaw's puzzle picker in `jigsawPicker.ts`), `heartsView.ts`, `spadesView.ts`, `dominoesView.ts`, `threeThirteenView.ts`, `mahjongView.ts`, `jigsawView.ts`, `solitaireView.ts` and
  `tankView.ts` (Canvas 2D).
- `e2e/` — browser tests (Playwright) that play the site like people do, at computer and phone
  sizes.
- `deploy/` — deploys: the fleet tool (launches, promotes and retires boxes) and what runs on
  each box (machine setup, Caddy routing between boxes, coturn, the rollout tool).
- `infra/` — the AWS stacks (CDK): DNS, the boxes' launch template, shared disk, firewall, the
  pipeline, budgets, kill switch, and CloudFront for later.
- `scripts/` — releases, stats, the admin password, and the felt art (`mahjong-tiles.cjs` cuts the
  Mahjong tiles from `scripts/art/mahjong/` into one sprite sheet).
- `docs/screenshots/` — the pictures in this README.

## Server settings (environment variables)

| Variable | Default | Purpose |
| --- | --- | --- |
| `GAME_PORT` | 8787 | Listen port |
| `HOST` | 0.0.0.0 | Bind address |
| `NODE_ENV=production` | | Serve the built client, lock down `/stats` |
| `SESSION_SECRET` | random per boot | Signs reclaim credentials, and (with the password hash) the admin page's sign-in cookie |
| `ALLOWED_ORIGINS` | same origin | Comma-separated origins allowed to open sockets |
| `TRUST_PROXY=1` | off | Read client IPs from CloudFront's `CloudFront-Viewer-Address`, else `X-Forwarded-For` (only behind our own Caddy) |
| `STATS_TOKEN` | none | Required as `?token=` for `/stats` in production |
| `EMPTY_ROOM_MS` | 5 minutes | How long a table stays open after its last person leaves (shorten to test). Solitaire, Spider, FreeCell and Pyramid stay 10 minutes whatever this says, and a table only automated tests used closes within a minute |
| `IDLE_ROOM_MS` | 10 minutes | Close a table after this long with nobody playing or talking (after a minute's warning) |
| `MAX_PRIVATE_ROOMS` | 50 | Most tables open at once |
| `LOG_DIR` | `./logs` | Where the JSONL logs go. Files more than 30 days old are deleted, here and in every `ADMIN_LOG_DIRS` folder (the privacy page promises it) |
| `VOICE_ICE_SERVERS` | our relay's STUN, or Google's public STUN without a relay | JSON list of STUN servers for voice chat |
| `TURN_URLS`, `TURN_SECRET` | none | Our own voice relay (coturn); players get expiring credentials. See [deploy/README.md](deploy/README.md) |
| `TURN_TTL_SECONDS` | 86400 | How long each player's relay credentials last |
| `GAME_CONFIG` | none | JSON gameplay overrides for playtests, e.g. `{"winLevel":3}` |
| `LIMITS` | none | JSON overrides for the abuse limits in `server.ts`, e.g. `{"privateRoomsPer10Min":50}` |
| `SLOT`, `RELEASE` | none | Set by deploys: this box's slot letter (a-d; its table codes all name it) and its git commit, shown on `/healthz` |
| `DRAIN_MAX_MS` | 3 hours | On `SIGUSR2`, finish games for at most this long, then exit |
| `CLIENT_DIST`, `BLOCKLIST_PATH` | in the repo or release | Where the built client and the server-only blocklist are |
| `PUZZLE_DIR` | `./data/puzzles` | Where jigsaw saves go (one small JSON file each; deleted once nobody has played it for 30 days) |
| `ADMIN_PASSWORD_HASH` | none (no admin page) | Turns on `/admin`. A one-way hash from `npm run admin-password`, never the password |
| `ADMIN_LOG_DIRS` | `LOG_DIR` | Comma-separated log folders `/admin` adds up, with the folders directly inside them (one per box on AWS) |

## Admin page

`/admin` shows who's playing what: games ranked by person-hours, how often each has two or more
people at once, chat per hour of play, and a day-by-day table. It's served by the game server
(nothing of it is in the browser bundle), behind a password, and only exists when
`ADMIN_PASSWORD_HASH` is set. Neither the password nor its hash is ever committed: this repo is
public.

- **Locally:** `npm run -s admin-password > .env.local` (type the password; git ignores
  `.env.local`), restart `npm run dev`, then open http://localhost:5173/admin.
- **On AWS:** store the hash in Parameter Store; each deploy fetches it (see
  [deploy/README.md](deploy/README.md#admin-page)).

It looks back at most 30 days, since logs are deleted after that.

Each game logs one `game_session` line when it ends (back to the table, or the table closing), so
a game still going shows up once it's over. Five wrong passwords from one address (or 30 in
total) lock sign-in for 15 minutes. Signing in lasts a week; changing the password signs everyone
out. The sign-in cookie is keyed on `SESSION_SECRET` as well as the hash, so the hash alone can't
sign anyone in (without a `SESSION_SECRET`, as locally, the hash alone keys it).

## Tuning and content

- **Tanks** gameplay (fall distance, wind, crater size, collapse rules…) is in
  `packages/shared/src/config.ts`.
- **The chat filter** is in `packages/shared/src/chatFilter.ts`, shared by the browser (which
  greys out Send) and the server (which has the final say). A table chooses None, Hide (****) or
  Block in the menu, and starts on Hide; slurs are blocked everywhere. Add harmless words that
  get caught to `ALLOWED_WORDS` there; extra words to block go in `EXTRA_BLOCKED`, or in
  `packages/server/blocklist.txt` for a server-only list. Three caught messages in a minute pause
  that person's chat for 30 seconds.
- **Jigsaw pictures** are listed in `PUZZLE_IMAGES` in `packages/shared/src/puzzle.ts` and live in
  `packages/client/public/puzzles/` (only pictures we own or that are public domain / CC0; credit
  them in [CREDITS.md](CREDITS.md)). Each puzzle's piece shapes come from a random seed, so every
  edge is different but everyone at the table cuts the same pieces.
- **Robot names** for computer players are `ROBOT_NAMES` in `packages/shared/src/names.ts` (our
  own names only, and no two that look alike).

## License

The code is under the [MIT License](LICENSE): anyone may use, copy, change and share it.

That doesn't cover everything in this repository:

- The font, sound effects and jigsaw pictures listed in [CREDITS.md](CREDITS.md) come from other
  people and keep their own licenses.
- Four jigsaw photos were shared only for use on Games Drawer and aren't licensed for any other
  use: `dog.jpg`, `sailboat.jpg`, `milli.jpg` and `cricket.jpg` in `packages/client/public/puzzles/`
  (and their thumbnails).
- The name "Games Drawer" isn't licensed.
