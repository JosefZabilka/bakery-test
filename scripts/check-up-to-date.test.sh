#!/usr/bin/env bash
# Tests scripts/check-up-to-date.sh on throwaway git repos (no network): behind origin/main fails,
# up to date / ahead passes, PACKAGE_ALLOW_STALE=1 only warns, no origin remote only warns.
set -euo pipefail

SCRIPT="$(cd "$(dirname "$0")" && pwd)/check-up-to-date.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
fails=0

check() { # name, expected exit code, dir, [env...]
  local name="$1" want="$2" dir="$3"; shift 3
  local got=0
  (cd "$dir" && env "$@" bash "$SCRIPT") >/dev/null 2>"$TMP/err" || got=$?
  if [ "$got" = "$want" ]; then echo "ok   $name"; else echo "FAIL $name (exit $got, want $want)"; cat "$TMP/err"; fails=$((fails + 1)); fi
}

git init -q --bare -b main "$TMP/origin.git"
git clone -q "$TMP/origin.git" "$TMP/ceo" 2>/dev/null
(cd "$TMP/ceo" && git checkout -q -b main && git commit -q --allow-empty -m one && git push -q origin main)
git clone -q "$TMP/origin.git" "$TMP/dev"

check "up to date passes" 0 "$TMP/ceo"
(cd "$TMP/dev" && git commit -q --allow-empty -m two && git push -q origin main)
check "behind origin/main fails" 1 "$TMP/ceo"
grep -q "1 commit(s) behind origin/main" "$TMP/err" || { echo "FAIL message names the gap"; fails=$((fails + 1)); }
check "PACKAGE_ALLOW_STALE=1 only warns" 0 "$TMP/ceo" PACKAGE_ALLOW_STALE=1
(cd "$TMP/ceo" && git pull -q --ff-only origin main)
check "after git pull passes" 0 "$TMP/ceo"
(cd "$TMP/ceo" && git commit -q --allow-empty -m local)
check "ahead of origin/main passes" 0 "$TMP/ceo"
git init -q -b main "$TMP/plain"
(cd "$TMP/plain" && git commit -q --allow-empty -m x)
check "no origin remote only warns" 0 "$TMP/plain"

[ "$fails" = 0 ] && echo "check-up-to-date: all passed" || { echo "check-up-to-date: $fails failed"; exit 1; }
