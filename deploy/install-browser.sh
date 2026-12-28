#!/usr/bin/env bash
# The browser for the browser tests, with the system packages it needs. The package lists come from
# servers that aren't ours, and one of them being mid-update stopped a push once ("Mirror sync in
# progress", 2026-12-07), so a failure waits and tries again before it counts.
#
#   bash deploy/install-browser.sh
set -u
tries=4
for i in $(seq 1 $tries); do
  npx playwright install --with-deps chromium && exit 0
  [ "$i" -lt $tries ] || break
  echo "The browser didn't install (try $i of $tries). Trying again in $((i * ${RETRY_SECONDS:-20})) seconds."
  sleep $((i * ${RETRY_SECONDS:-20}))
done
echo "The browser didn't install after $tries tries."
exit 1
