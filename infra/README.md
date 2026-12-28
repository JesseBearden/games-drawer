# AWS setup (CDK)

Three stacks, all code in [lib/](lib) and all in Ohio (the AWS account's organization keeps it
to that region):

- **GamesDrawerDns** ([edge.ts](lib/edge.ts)): the domain's DNS zone (Route 53), on its own
  and created first, because the registrar has to point the domain at it before HTTPS
  certificates can be issued. Its records say the domain sends no email, and which certificate
  authorities may issue it certificates ([below](#which-certificate-authorities-may-issue)).
- **GamesDrawerGitHub** ([github.ts](lib/github.ts)): the link from AWS to the GitHub repo
  (a CodeConnections connection, through AWS's own GitHub app), on its own because you approve
  it once on GitHub before deploys can use it.
- **GamesDrawer** ([stack.ts](lib/stack.ts)): everything else.
  - **The front door:** with `"frontDoor": "cloudfront"` in [config.json](config.json), the
    HTTPS certificate (asked for in us-east-1, the only region CloudFront takes them from) and
    CloudFront, which passes players through to whichever box `origin.<domain>` points at. It's
    `"direct"` now, as CloudFront isn't enabled on the account yet: the domain points straight at
    the boxes, with Caddy doing HTTPS. Switching is in
    [deploy/README.md](../deploy/README.md#the-front-door).
  - **The game server boxes and what outlives them:** a launch template that deploys start
    boxes from, a shared disk for Jigsaw saves and logs (EFS), a bucket for release bundles.
  - **The pipeline** (CodePipeline, with three CodeBuild projects): each push to main gets every
    test, goes to staging, and waits for approval to go live. It's all inside the account; GitHub
    never signs in to AWS. GitHub Actions tests every push and pull request too.
  - **The nightly refresh** (a fourth CodeBuild project, `games-drawer-refresh`, started by
    EventBridge at 12:00 UTC): a fresh box on the live release when the live one needs a restart
    for security updates ([deploy/README.md](../deploy/README.md#security-updates-the-nightly-refresh)).
    It runs the deploy tools each go-live leaves in the releases bucket, so until the first
    go-live after setup it has nothing to run and each night is quiet (no email).
  - **The spending guardrails.**
  - **Watching the site** ([below](#watching-the-site)): the GamesDrawer dashboard (CloudWatch),
    the every-minute site check, the problem feed's log group, and the email alerts.

How a deploy moves from box to box is in [deploy/README.md](../deploy/README.md).

| Piece | Why | Rough cost |
| --- | --- | --- |
| A `t4g.micro` box (Ubuntu 24.04, ARM) | Runs the game, Caddy and the voice relay | ~$6.10/month (two for a little while during a deploy) |
| Its public address | The voice relay is reached directly | ~$3.65/month per box |
| Its 12 GB encrypted disk | | ~$1/month per box |
| Shared disk (EFS) | Jigsaw saves and logs outlive the boxes | pennies (a few MB) |
| Route 53 hosted zone | The domain's DNS | $0.50/month |
| CloudFront (once enabled) | HTTPS, the front door that never changes | free up to 1 TB and 10 million requests a month |
| A private bucket for release bundles | Deploys fetch releases from here | pennies |
| Voice relayed through a box | | free for the first 100 GB a month, then $0.09/GB |
| The pipeline (CodeBuild and CodePipeline) | Tests each push, deploys staging, then the site | free for 100 build minutes and 100 pipeline minutes a month, then about half a cent and a fifth of a cent a minute. The tests use a machine with twice the cores at twice the price, for half the time (10 minutes, not 20: 2026-12-28). Roughly 40¢ a push that goes live |
| A staging box | The release being tried, until it's live or taken down | about 1.4¢/hour |
| The nightly refresh | Security updates that need a restart, without ending games | the nightly check is 2–3 build minutes (30–45¢ a month); each refresh about 23¢ (35 build minutes and a second box for up to 3½ hours): about $1–2 a month |
| Budgets, the kill switch, the GitHub connection | Guardrails and deploy access | free |
| CloudWatch counts, health and the dashboard | How busy the site is, and whether it's well | 30¢ a month per number for the hours it's sent. The 8 health numbers and `SiteUp` send all the time: about $2.70 a month (a little more during a deploy, when two boxes send). People counts aren't sent as zeros, so about 50¢–$1 a month. Sending is one request a minute, inside the free million a month. The dashboard is free as one of the account's first three |
| The alerts | Email when the site is down, a box is unwell, or the nightly refresh fails | 10¢ a month per number an alarm watches: the CPU, memory, game server memory and disk alarms each watch the 4 slots, so about $1.90 a month in all |
| The CAA record | Only Let's Encrypt (and Amazon, with CloudFront) may issue the site certificates | free |
| The site check and the problem feed | Is the site up; what went wrong | the check fits in Lambda's free tier; the feed's few lines a day cost pennies |

No load balancer or NAT gateway: either one costs more than the server. With the `direct` front
door, game traffic goes straight from the box: free for the first 100 GB a month across AWS, then
$0.09/GB. Behind CloudFront it would count against CloudFront's free terabyte instead.

## Spending guardrails

- **Alerts:** an email at 50% and 80% of $75 in a month, and when AWS forecasts the month going over $75 (raised from $30 on 2026-12-08: a busy day of pushes made the forecast jump).
- **Kill switch:** when actual spend for the month reaches $140, AWS Budgets emails you and
  triggers a small function that stops every game server box (it finds them by their
  `project=games-drawer` tag, since boxes change with every deploy), then deletes the A records
  deploys point at boxes: a stopped box's address goes back to AWS, which may give it to someone
  else, who would then get our visitors (and could get a certificate for our name). Its role may
  delete only those records' A records, in the site's own zone. While a box stands stopped, no
  deploy launches a new one, so a push can't start the spending again. Billing data lags by a few
  hours, so it's a backstop, not a hard cap.
- **No surprise CPU bills:** boxes use "standard" CPU credits, which can't bill extra.
- **Bandwidth caps in the software:** at most 50 tables at once per box, of up to 4 people (6 for
  Jigsaw) (`MAX_PRIVATE_ROOMS` in [deploy/setup.sh](../deploy/setup.sh)), and the
  voice relay is capped at 60 slots and 930 KB/s out per box
  ([deploy/turnserver.conf](../deploy/turnserver.conf), [deploy/relay-firewall.sh](../deploy/relay-firewall.sh)).
  Web traffic itself (pages, pictures, game connections) has no cap of its own.
  A table closes 5 minutes after its last person leaves (10 for the solitaire games, and at most
  one for a table only automated tests used), and after 10 minutes with nobody playing
  or talking (`IDLE_ROOM_MS`), with a minute's warning.
- Change the amounts in [config.json](config.json).

These budgets watch the whole AWS account, so they work best in an account used only for this.
The organization the account belongs to also has its own hard limit at $75; the kill switch is
set lower so the boxes stop (and stop costing) before that locks the account.

## Watching the site

The plan is [docs/metrics-plan.md](../docs/metrics-plan.md); what the boxes send is in
[deploy/README.md](../deploy/README.md#counts-in-cloudwatch). Everything goes in the
`GamesDrawer2` namespace (the old `GamesDrawer` one ages out on its own).

- **The GamesDrawer dashboard** (CloudWatch → Dashboards), from the top: right now (people at a
  table, in voice, tables, the share of voice through the relay); people at a table and by game
  (every game in `GAME_IDS`, River Game too); phone, tablet and computer; tables and people per
  table (`People` ÷ `Tables`); each game's share of play time; voice and the relay; devices per
  day (Pacific days, the last 30). The "People at a table" graph has the average at once and each
  minute's count for the whole site (both boxes added together during a deploy): its highest
  point is the busiest minute. Then each box's health by slot (CPU, memory, the game server's
  memory as a share of its 450 MB limit, disk, lag, connections, data sent out, relay slots of
  60), whether the site is up, the alerts, and the problem feed: the latest 50 problems and a
  count of each kind.
- **The site check:** a small function (`SiteCheck`, Lambda) loads `https://<domain>/healthz`
  every minute from outside, as a visitor would, and records `SiteUp` (1 if it answered ok
  within 10 seconds, else 0) straight away. Then it asks EC2 about the running boxes (so a slow
  answer there can't make the site look down) and records
  `BoxesFailingStatus` when any fails a status check, leaving out a box being tried (staging)
  while another takes players. (Route 53 health checks would need us-east-1, which the account
  blocks.)
- **The problem feed:** the `games-drawer-problems` log group, kept 30 days. The boxes' role
  may write to it.
- **Email alerts**, to `ALERT_EMAIL` (confirm the subscription from the first email; an alert
  also emails when it clears): the site down for 3 minutes (no answer counts as down), a box's
  CPU over 80% or memory over 85% for 10 minutes, the game server over 80% of its memory limit
  for 5 minutes (at the limit systemd stops it, ending every table on the box), the disk over
  80%, or a box failing EC2's status check for 2 minutes. Boxes change with every deploy, so the
  box alarms watch the worst of the 4 slots. None for errors or the relay: the dashboard shows
  those. None for staging: its box sends no health numbers and isn't counted by the site check.
  The nightly refresh emails only when one fails, through its alarm, `games-drawer-refresh-failed`
  (not when it starts one: user, 2026-12-12; nor when the next night is quiet).

**If the kill switch fires:** the site goes down. Check the bill first; then
[deploy/README.md](../deploy/README.md#after-the-kill-switch) says how to bring it back.
Nothing is lost: saves and logs are on the shared disk.

## Which certificate authorities may issue

The zone's CAA record lets only Let's Encrypt issue HTTPS certificates for the domain and every
name under it (Caddy uses it; it would fall back to ZeroSSL only if the Caddyfile gave an email
address, and it gives none), plus Amazon with `"frontDoor": "cloudfront"` (CloudFront's
certificate comes from Amazon). Nobody may issue a wildcard certificate (`issuewild ";"`). Should
the Caddyfile ever get an email address, add ZeroSSL's own authority (`sectigo.com`) first, or
renewals could fail once Let's Encrypt has trouble.

It can also name the Let's Encrypt account(s) allowed to issue (CAA `accounturi`), so that nobody
else's Let's Encrypt account could get a certificate for the domain even by passing its checks.
That's left off, and best left off: after a failed attempt, Caddy tries Let's Encrypt's staging
service, whose account is a different one, and an account change on the shared disk would also
stop renewals until the record is updated. If you want it anyway, read the accounts Caddy has
from a box (a shell through Session Manager:
[deploy/README.md](../deploy/README.md#handy-commands)):

```bash
sudo find /mnt/games-drawer/caddy/acme -path '*users*' -name '*.json' -exec grep -ho '"location": *"[^"]*"' {} +
```

then give each (`https://acme-v02.api.letsencrypt.org/acme/acct/<number>`, comma-separated) when
deploying the DNS stack: `npm run infra -- deploy GamesDrawerDns -c letsEncryptAccountUris=<uri>,<uri> --profile games-drawer`
(or put `"letsEncryptAccountUris"` in [cdk.json](cdk.json)'s context, so every later deploy keeps
it). Deploying without it takes the pin off again.

## First-time setup

Done once, from your computer, to build the AWS side in a ready AWS account.

1. Install the AWS CLI and sign in (opens a browser):

   ```bash
   winget install Amazon.AWSCLI
   aws configure set region us-east-2 --profile games-drawer
   aws login --region us-east-2 --profile games-drawer
   ```

2. The domain is `gamesdrawer.com` (`"domain"` in `config.json`). Staging is
   `staging.gamesdrawer.com`, and `www.` redirects to the plain domain.

3. One-time CDK set-up for the account (a small bucket and roles CDK uses to deploy):

   ```bash
   npm run infra -- bootstrap aws://<account id>/us-east-2 --profile games-drawer
   ```

4. Create the domain's DNS zone, and move the domain to it:

   ```bash
   npm run infra -- deploy GamesDrawerDns --profile games-drawer
   ```

   It prints `NameServers`: four names. Enter them at Squarespace, where the domain is
   registered: **Domains → gamesdrawer.com → DNS → Nameservers → Use custom nameservers**. The
   domain stays registered at Squarespace; only its DNS moves. The change usually spreads within
   an hour; this shows the Route 53 names once it has:

   ```bash
   nslookup -type=NS gamesdrawer.com 8.8.8.8
   ```

5. Create the link to GitHub, and approve it:

   ```bash
   npm run infra -- deploy GamesDrawerGitHub --profile games-drawer
   ```

   It starts out pending. Open the link it prints (`ApproveItHere`), pick
   **games-drawer-repo**, then **Update pending connection**. That has two parts, and both are
   needed:
   - **Authorize** the **AWS Connector for GitHub** app (signing in with GitHub).
   - **Install** it: under **GitHub Apps**, choose **Install a new app**, pick your account, then
     **Only select repositories** → `games-drawer`, and **Install**. Back on the AWS page, the
     new installation fills in the box; choose **Connect**.

   The connection then shows **Available**. (Authorizing alone also shows Available, but the app
   then can't see the repo or set up the push webhook. On GitHub, the app should be listed under
   **Settings → Applications → Installed GitHub Apps**, not only under Authorized.)

6. Create the rest. The alert email is passed in, never committed, because this repo is public:

   ```bash
   ALERT_EMAIL=<your email address> npm run infra -- deploy GamesDrawer --profile games-drawer
   ```

   It can take up to 20 minutes (CloudFront and its certificate are the slow parts) and prints
   `LaunchTemplateName`, `ReleaseBucket` and `PipelinePage`. No box runs yet; the first deploy
   starts one. AWS emails that address asking you to confirm the site alerts
   ([below](#watching-the-site)): choose **Confirm subscription**, or no alert arrives.

7. Set the admin page's password hash ([deploy/README.md](../deploy/README.md#admin-page)).

8. Push to `main` (or choose **Release change** in the pipeline, which also runs by itself when
   it's created). The first deploy launches the first box and points the front door at it (with
   no site yet, that's the Staging step), and installs Node, Caddy and coturn on it, which takes
   a few minutes. Then approve it ([deploy/README.md](../deploy/README.md#the-pipeline)). Each
   step's log is linked from the pipeline. The canary's share and watch time are
   `CANARY_PERCENT` and `CANARY_MINUTES` on the go-live project (stack.ts).

9. Optional: pin the machine image, so boxes keep the same Ubuntu image until you choose to
   move on. Put the launch template's image id into `config.json` as `"amiId"`, then deploy the
   stack again:

   ```bash
   aws ec2 describe-launch-template-versions --launch-template-name games-drawer-box --versions '$Latest' --query "LaunchTemplateVersions[0].LaunchTemplateData.ImageId" --output text --profile games-drawer
   ```

   Unpinned, each stack update picks up Ubuntu's latest image for boxes launched after it.
   Either way, each new box installs every update before it starts, and running boxes install
   security updates themselves (with the nightly refresh for the ones that need a restart).

## Day to day

- `ALERT_EMAIL=… npm run infra -- diff GamesDrawer --profile games-drawer` shows what a change
  would do; `deploy GamesDrawer` applies it. A change to the launch template (instance size,
  image, first-boot script) takes effect with the next deploy's box; nothing running is replaced.
  Machine setup lives in [deploy/setup.sh](../deploy/setup.sh), which every new box runs.
- **A bigger box:** change `"instanceType"` in `config.json` (for example `t4g.small`, or
  `c7g.medium` for steady CPU) and deploy the stack; the next deploy's box is the bigger size.
- `npm test` checks the stacks (no AWS account needed); `ALERT_EMAIL=… npm run infra -- synth`
  prints the CloudFormation templates.
- **Shutting it all down:** `npx tsx deploy/fleet.ts status` to find the boxes and terminate
  them, then `ALERT_EMAIL=… npm run infra -- destroy --all --profile games-drawer`. The DNS zone,
  the shared disk and the releases bucket are kept so a slip can't lose them; delete them in the
  console if you really mean it.
