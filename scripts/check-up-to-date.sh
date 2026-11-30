#!/usr/bin/env bash
# Refuses to package from a checkout that is behind origin/main (T-1198: a zip built from an old
# local main shipped the old «Kam vozíme» with Ulice + Vzdálenost although GitHub had PSČ + Obec).
#
#   scripts/check-up-to-date.sh            exit 0 = HEAD contains origin/main (or it can't be checked)
#                                          exit 1 = HEAD is behind origin/main, says how to update
#   PACKAGE_ALLOW_STALE=1                  only warns (e.g. packaging an older version on purpose)
#
# No git, no origin remote or no network: a warning, not an error, so a zip download of the source
# or an offline machine can still build.
set -uo pipefail

warn() { echo "⚠ $*" >&2; }

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  warn "Not a git checkout: can't check that this is the newest main."
  exit 0
fi
if ! git remote get-url origin >/dev/null 2>&1; then
  warn "No 'origin' remote: can't check that this is the newest main."
  exit 0
fi
if ! GIT_TERMINAL_PROMPT=0 git fetch --quiet origin main 2>/dev/null; then
  warn "Couldn't fetch origin/main (offline?): can't check that this is the newest main."
  exit 0
fi
if git merge-base --is-ancestor FETCH_HEAD HEAD 2>/dev/null; then
  exit 0
fi

behind="$(git rev-list --count HEAD..FETCH_HEAD 2>/dev/null || echo '?')"
branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo HEAD)"
echo "This checkout ($branch at $(git rev-parse --short HEAD)) is $behind commit(s) behind origin/main ($(git rev-parse --short FETCH_HEAD))." >&2
echo "A package built from it would ship old code. Update first, e.g.:" >&2
echo "  git checkout main && git pull --ff-only" >&2
if [ "${PACKAGE_ALLOW_STALE:-}" = 1 ]; then
  warn "PACKAGE_ALLOW_STALE=1: building anyway."
  exit 0
fi
echo "(To build this older version on purpose: make package PACKAGE_ALLOW_STALE=1)" >&2
exit 1
