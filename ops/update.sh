#!/usr/bin/env bash
# Installs the newest version of main, once its tests have passed on GitHub. A timer runs this every few minutes
# (see ops/setup-updates.sh). If the new version doesn't start, the previous one is put back.
set -uo pipefail
cd "$(dirname "$(readlink -f "$0")")/.." || exit 1

REPO="${UPDATE_REPO:-LJ-Web-Management/cei-admin}"
STATE="${UPDATE_STATE:-/var/lib/cei-admin-updates}"
IMAGE=cei-admin
MAX_WAIT=21600 # seconds an update waits for courses that are being made

say() { echo "$*"; }
# Git runs as the owner of the folder, so files never end up belonging to root.
repo() {
  local owner; owner=$(stat -c %U .)
  if [ "$(id -u)" = 0 ] && [ "$owner" != root ]; then runuser -u "$owner" -- git "$@"; else git "$@"; fi
}
tests_passed() {
  local reply; reply=$(curl -fsS --max-time 20 "https://api.github.com/repos/$REPO/commits/$1/check-runs?check_name=test&filter=latest") || return 1
  grep -q '"conclusion": *"success"' <<<"$reply" && ! grep -qE '"conclusion": *(null|"(failure|cancelled|timed_out|action_required|stale|skipped|neutral)")' <<<"$reply"
}
start() { docker compose up -d --wait --wait-timeout 180 "$@"; }

# Everything is inside a function, so bash has read the whole file before git replaces it.
main() {
  mkdir -p "$STATE" || return 1
  exec 9>"$STATE/lock"; flock -n 9 || { say "Another update is still running."; return 0; }

  [ "$(repo rev-parse --abbrev-ref HEAD)" = main ] || { say "This folder isn't on the main branch, so it isn't updated."; return 1; }
  repo fetch -q origin main || { say "GitHub can't be reached. Trying again later."; return 1; }
  local old new tries=0 bad=""
  old=$(repo rev-parse HEAD); new=$(repo rev-parse origin/main)
  [ "$old" = "$new" ] && return 0

  # Three failed builds, or one version that didn't start, and it is left alone until there is a newer one.
  [ -f "$STATE/failed" ] && read -r bad tries <"$STATE/failed"
  [ "$bad" = "$new" ] || tries=0
  [ "$tries" -ge 3 ] && return 0

  repo merge-base --is-ancestor "$old" "$new" || { say "main was rewritten or this folder has its own commits. Update by hand once."; return 1; }
  [ -z "$(repo status --porcelain --untracked-files=no)" ] || { say "Files here were changed by hand, so nothing is updated. See them with: git status"; return 1; }
  tests_passed "$new" || { say "Version ${new:0:7} is waiting for its tests to pass."; return 0; }

  # The waiting file holds when the wait began, or 0.
  if [ "$(docker compose exec -T admin node server/busy.js 2>/dev/null)" = busy ]; then
    local since=0; [ -f "$STATE/waiting" ] && read -r since <"$STATE/waiting"
    [ "$since" -gt 0 ] || { since=$(date +%s); echo "$since" >"$STATE/waiting"; }
    if [ $(($(date +%s) - since)) -lt "$MAX_WAIT" ]; then say "A course is being made. The update waits for it."; return 0; fi
  fi
  echo 0 >"$STATE/waiting"

  say "Updating from ${old:0:7} to ${new:0:7}."
  local running extra=()
  running=$(docker compose ps -q admin | head -1)
  [ -n "$running" ] && docker tag "$(docker inspect -f '{{.Image}}' "$running")" "$IMAGE:previous"
  repo diff --quiet "$old" "$new" -- Caddyfile || extra=(--force-recreate) # the web server only reads this file when it starts
  repo merge -q --ff-only "$new" || return 1

  if ! docker compose build; then # the running panel hasn't been touched yet
    repo reset -q --keep "$old"; echo "$new $((tries + 1))" >"$STATE/failed"
    say "Version ${new:0:7} could not be built. The panel keeps running ${old:0:7}."; return 1
  fi
  if start "${extra[@]}"; then
    docker image prune -f >/dev/null; docker builder prune -f --filter until=168h >/dev/null
    say "Now running ${new:0:7}."; return 0
  fi

  say "Version ${new:0:7} did not start. Its last messages:"; docker compose logs --tail 40 admin
  repo reset -q --keep "$old"; echo "$new 3" >"$STATE/failed"
  [ -n "$running" ] && docker tag "$IMAGE:previous" "$IMAGE:latest"
  if start --no-build "${extra[@]}"; then say "Went back to ${old:0:7}."; else say "Going back to ${old:0:7} failed too. The panel needs a look."; fi
  return 1
}
main "$@"; exit $?
