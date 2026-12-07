#!/usr/bin/env bash
# deploy.sh <release>                  put it on staging
# GO_LIVE=1 deploy.sh <release>        what's on staging goes live
# REFRESH=1 deploy.sh <release>        what's live goes live again, on a fresh box (security updates)
#
# For a release already uploaded to the releases bucket. The pipeline runs the first two
# (deploy/README.md): the first for each push to main that passes every test, the second once
# someone approves. The nightly refresh runs the third (deploy/refresh.ts). You can run them from
# the repo too, with the games-drawer AWS profile.
#
# Staging:
#   1. turn     wait if a release is going live; close an older release's approval request.
#   2. launch   a new box with the release; staging shows it. Smoke tests against staging.
#               The site itself is unchanged, and nobody on it is sent to the new box.
# Going live:
#   1. check    it must be the release that's on staging.
#   2. launch   a fresh box with it, as above.
#   3. canary   it gets CANARY_PERCENT of new tables. Smoke tests against it through the front door.
#   4. check    every minute for CANARY_MINUTES: any crash or error fails the deploy.
#   5. promote  it takes every new table and the front door; the old box finishes its games and
#               shuts itself down.
# A refresh: the same as going live, except that the first check is that the release is what's
#   live, with nothing on staging (fleet.ts is-live), and the new box is marked as the refresh's,
#   so staging waits for it and a rollback removes only it.
# If anything fails after the first step, or the deploy is stopped (Ctrl+C, Stop), the new box is
# removed and the current one keeps everything. Except at the very end: once the new box has taken
# over it's live, so if only the old box couldn't be told to retire, nothing is removed and the
# deploy fails saying so (npx tsx deploy/fleet.ts retire finishes it).
#
# Needs AWS_REGION, SITE_DOMAIN and LAUNCH_TEMPLATE; CANARY_PERCENT (10) and CANARY_MINUTES (10)
# are optional. SKIP_BROWSER_INSTALL=1 uses the browser already installed (on Windows, where
# Playwright's --with-deps can't run).
set -euo pipefail
rel="${1:?usage: deploy.sh <release (git commit)>}"
: "${AWS_REGION:?}" "${SITE_DOMAIN:?}" "${LAUNCH_TEMPLATE:?}"
pct="${CANARY_PERCENT:-10}"
mins="${CANARY_MINUTES:-10}"
go_live="${GO_LIVE:-}"
refresh="${REFRESH:-}"
if [ -n "$go_live" ] && [ -n "$refresh" ]; then
  echo "Set GO_LIVE or REFRESH, not both." >&2
  exit 2
fi

fleet() { npx tsx deploy/fleet.ts "$@"; }

roll_back() {
  echo "The deploy didn't finish: removing the new box."
  fleet rollback "$rel" ${refresh:+refresh} || echo "Rollback didn't finish; check with: npx tsx deploy/fleet.ts status"
}
if [ -n "$refresh" ]; then
  fleet is-live "$rel"
elif [ -n "$go_live" ]; then
  fleet on-staging "$rel"
else
  npx tsx deploy/pipeline.ts turn "$rel"
fi
# From here, however it ends short of the end, the new box goes: a failed step, or stopped by hand
# or by a time limit (and that clean-up isn't interrupted). Not an ERR trap: that doesn't fire for
# a step that fails inside a function, as fleet's do.
finished=
launch_log=
ended() {
  local status=$?
  trap '' INT TERM
  [ -z "$launch_log" ] || rm -f "$launch_log"
  if [ -z "$finished" ]; then
    roll_back
    [ "$status" -ne 0 ] || status=1
  fi
  exit "$status"
}
trap ended EXIT
trap 'echo "The deploy was stopped."; exit 130' INT
trap 'echo "The deploy was stopped."; exit 143' TERM

echo "== Launching a box with ${rel:0:7}"
# Shown as it happens (it takes minutes), and still there to read if the launch fails.
launch_log="$(mktemp)"
fleet launch "$rel" ${refresh:+refresh} | tee "$launch_log"
slot="$(sed -n 's/^CANARY_SLOT=//p' "$launch_log" | tail -1)"
test -n "$slot"

if [ -z "${SKIP_BROWSER_INSTALL:-}" ]; then npx playwright install --with-deps chromium; fi

echo "== Smoke tests against staging (box $slot)"
E2E_BASE_URL="https://staging.$SITE_DOMAIN" npx playwright test --grep @smoke

if [ -z "$go_live" ] && [ -z "$refresh" ]; then
  finished=1
  echo "${rel:0:7} is on https://staging.$SITE_DOMAIN (box $slot). The site itself is unchanged."
  echo "To go live, approve it in the games-drawer pipeline. To take it down: npx tsx deploy/fleet.ts rollback $rel"
  exit 0
fi

echo "== Canary: box $slot gets $pct% of new tables"
fleet canary "$rel" "$pct"
E2E_BASE_URL="https://$SITE_DOMAIN" E2E_SLOT="$slot" npx playwright test --grep @smoke

for i in $(seq 1 "$mins"); do
  sleep 60
  echo "== Check $i of $mins"
  fleet check "$rel"
done

echo "== Promoting box $slot"
promoted=0
fleet promote "$rel" || promoted=$?
# 3 (EXIT_LIVE_OLD_BOX_NOT_RETIRED in fleet.ts): live on the new box, but an old box couldn't be
# told to retire. Not a rollback: the new box is the site now.
if [ "$promoted" -eq 3 ]; then
  finished=1
  echo "${rel:0:7} is live on box $slot, but an old box still needs to retire (above). Run: npx tsx deploy/fleet.ts retire"
  exit 1
fi
[ "$promoted" -eq 0 ] || exit "$promoted"
finished=1
if [ -n "$refresh" ]; then
  echo "Refreshed: ${rel:0:7} is live on a fresh box (box $slot), with every update; the old box finishes its games and shuts down."
else
  echo "Deployed ${rel:0:7}."
fi
