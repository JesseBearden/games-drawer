# Metrics plan

_Drafted 2026-12-06 from the user's answers; built 2026-12-07. The new namespace is `GamesDrawer2`.
What goes where, as built, is in deploy/README.md ("Counts in CloudWatch") and infra/README.md
("Watching the site")._

What it's for: see how many people play and what they play, see when the site is unwell, and keep
a feed of problems people run into. All of it has to stay true to the privacy page.

## Rules that stay

- People are counted by device, never by internet address. Only numbers go to CloudWatch.
- Player counts send nothing when nobody's there (no zeros). Health numbers are different: they
  send every minute, even with nobody on, so a gap means trouble.
- Only the live site sends. Staging sends nothing, not even health or problems (user, 2026-12-06).
  Automated tests are never counted.
- Keep the admin page as it is.
- The privacy page's "Counts" item changes in the same commit as the metrics.

## Two places

- **CloudWatch** holds what changes minute to minute: people right now, health, and whether the
  site is up.
- **The admin page** holds the daily totals (user, 2026-12-06). It already adds up its numbers
  from the servers' own logs, so daily totals there cost nothing. In CloudWatch, every metric is
  billed.

## People right now (CloudWatch)

| What | How | Status |
|---|---|---|
| ~~Devices today so far~~ | `DevicesToday`, a running total | **Drop** |
| People at once, and per game | `People`, and `People` by `Game` | Have. River Game goes on the dashboard |
| In voice, through the relay | `InVoice`, `OnRelay` | Have |
| Devices per day | `DevicesPerDay`, sent once a day | Have. The day moves to Pacific |
| Phone, tablet, computer | `People` by `Kind` | New. The browser has to say "tablet": today it only says touch screen or not |
| Open tables | `Tables`: tables with someone at them, each minute | New |
| People per table | `People` ÷ `Tables` | New graph, no new metric |

## Daily totals (admin page)

Days run midnight to midnight Pacific (user, 2026-12-06). Today the page's days are UTC, one log
file per UTC day, so it will read the neighboring file too and sort lines by their Pacific day.

| What | Status |
|---|---|
| Devices (different devices at a table) | Have, labeled "players" today: rename it to devices |
| Tables started | Have |
| Games started | Have |
| Joins: someone sitting down at a table (coming back to your own seat in a new tab doesn't count) | New |
| Games started per table | New: games ÷ tables |
| Average table length: first person in to last person out, not counting the wait before an empty table closes | New |
| Minutes played per game, each day | New: today the page shows play hours per game for the whole range, not per day. Per-game breakdowns live here (user, 2026-12-06) |
| Phone, tablet, computer | New: the join line notes the kind |

The one daily total that stays in CloudWatch is **devices per day** (`DevicesPerDay`, user,
2026-12-06). It's called devices, not players. It keeps its 30-day chart, and it costs about 1¢ a
month, because it only gets data for one hour a day.
- Its day moves to Pacific. It's sent just after midnight Pacific, stamped at that day's noon, so
  each one-day bar holds exactly one value.
- Its label on the dashboard changes from "Different devices each day" to "Devices per day".

## Health

Per server (`Box` is slot a or b, so both show during a deploy), every minute:

- CPU %
- Memory %
- Game server memory, as a % of its own limit (450 MB, `MemoryMax` in its systemd unit; at the
  limit systemd stops it and every table on the box ends). Added 2026-12-07 (user), with an alert.
  It leaves out file cache the kernel can drop, so it's what counts toward the limit.
- Disk % (built as the box's own disk: logs and saved puzzles are on EFS, which can't fill)
- Lag: how long the server takes to get round to things. Slow when the CPU is busy
- Connections open
- Data sent out (bandwidth costs money)
- Relay slots in use, out of 60. This may come from the relay firewall's list of members. To check

## Is the site up?

**Agreed (user, 2026-12-06): the every-minute function below.** The usual AWS ways to check from
the outside, and why not:

- **Route 53 health checks.** Their alarms live in us-east-1, which this account blocks.
- **CloudWatch Synthetics.** AWS's own check, run as a scripted browser. It costs about a tenth of
  a cent a run, so about $10 a month for a check every 5 minutes.

The plan instead:

- **A small scheduled function** (Lambda, every minute) loads `https://gamesdrawer.com/healthz`
  from outside the servers, the way a player would. It records each success as `SiteUp`.
- That catches the server down, the web certificate broken, or DNS pointing at the wrong place.
- It's a cut-down version of what Synthetics does, and it fits in Lambda's free tier.
- **EC2's own status checks** are added too. They're free, and they tell a broken box apart from a
  broken site.

## Problem feed

These are **logs, not metrics**: one line per problem, in a CloudWatch log group kept for 30 days.
The dashboard shows the latest ones and a count by kind.

**From the server:**
- Errors and crashes
- Tables turned away when full
- Failed voice connections
- Photo and puzzle-save failures
- Players who drop and don't come back

**From people's browsers:**
- Page errors
- Couldn't connect, or kept reconnecting
- A game that didn't load
- Mic blocked or not found

Each line says what went wrong, which game, phone/tablet/computer, the browser and its version,
and the release. It never includes a name, chat text, a device number or an internet address.
Each browser sends a limited number of reports.

This is new data leaving people's devices, so the privacy page gets a new item for it.

## Alerts

By email to the same address as the budget alerts. The first email asks to confirm the
subscription.

- Site down: `SiteUp` missing or failing for 3 minutes
- CPU over 80% for 10 minutes
- Memory over 85% for 10 minutes
- Game server memory over 80% of its limit for 5 minutes (user, 2026-12-07)
- Disk over 80%
- A box failing EC2's status check
- The nightly refresh for security updates failing (deploy/README.md; 2026-12-07)

There are no alerts for errors or for the relay (user, 2026-12-06), and none for staging (user,
2026-12-07): its box sends no health numbers, and the status check count leaves it out.

## Not now

- The mic funnel
- New devices
- A "Report a problem" button
- Whether games are finished
- How long games last
- Computer players' seats
- Picked vs. played
- Starting a table vs. joining one

## Cost

A rough guess is about $5 a month:

- **Metrics.** Each metric is a name plus its labels, so `People` for Hearts and `People` for
  Spades count as two. The first 10 are free. After that each costs 30¢ a month, charged only for
  the hours it gets data.
  - The 9 health numbers send every hour, so they're the steady cost: about $2.70.
  - Player counts only cost while someone is playing.
- **Alarms** cost 10¢ for each number one watches; the box alarms watch all 4 slots, so about
  $1.90.
- **The site check** fits in Lambda's free tier.
- **The problem feed** costs pennies.
- **Daily totals** cost nothing, because they're on the admin page.

## A fresh start

The user asked (2026-12-06): when this is built, clear out anything from before this week, if
that's possible. "This week" means from Monday 2026-11-30. Confirm the date at build time.

- **CloudWatch can't delete metric data.** It only ages out: minute values after 15 days,
  5-minute values after 63 days, hourly ones after 15 months. So the new metrics go in a new
  namespace, which the dashboard and the servers' permission switch to. The old `GamesDrawer`
  namespace stops getting data. It costs nothing while it ages out, and it never shows on the
  dashboard again. As a bonus, devices per day doesn't mix the old UTC days with the new Pacific
  ones.
- **The admin page:** delete the log files from before the cutoff (user, 2026-12-06). These are
  the `events-*.jsonl` and chat files on the shared disk, in every box's folder.
  - They also hold the old chat reports and moderation lines, which go with them.
  - Deleting early keeps the privacy page true, because it promises a longest time, not a
    shortest.
  - Before deleting, list the files and their dates for the user, and get a yes. It can't be
    undone.

## Where it goes

| Part | Where |
|---|---|
| Server counts and health | `packages/server/src/metrics.ts` |
| Daily totals, Pacific days | `packages/server/src/adminStats.ts` and the admin page |
| Problem lines | new, beside `eventlog.ts` |
| Browser reports | a new message in `packages/shared/src/protocol.ts`, sent from the client |
| Tablet in the hello | the client's `device`, and `protocol.ts` |
| Dashboard, alarms, log group, site check, email topic | `infra/lib/stack.ts` |
| Privacy page | `packages/client/index.html`, and `privacy.test.ts` |

Going live takes a release (Approve) and a `cdk deploy`. Ask before both.
