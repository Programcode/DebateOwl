#!/usr/bin/env bash
# Worktree setup: installs node_modules by hard-linking a snapshot of an
# earlier `npm ci` for the same package-lock.json (about 1s instead of 40s, and
# no extra 835 MB per worktree). A new lockfile runs `npm ci` once and becomes
# the next snapshot. To rebuild one, delete ~/.cache/debatelab-node-modules.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

# macOS cp cannot hard-link a tree.
if [ "$(uname)" != Linux ]; then exec npm ci; fi

store="$HOME/.cache/debatelab-node-modules"
snapshot="$store/node$(node -p 'process.versions.modules')-$(sha256sum package-lock.json | cut -c1-16)"
mkdir -p "$store"

if [ ! -d "$snapshot" ]; then
  npm ci
  staging="$(mktemp -d "$store/tmp.XXXXXX")"
  mv node_modules "$staging/"
  # Linked files are shared by every worktree, so an in-place edit must fail
  # rather than change them all. Replacing or deleting a file still works.
  find "$staging" -type f -exec chmod a-w {} +
  # Losing this race to another worktree is fine: use the winner's snapshot.
  mv -T "$staging" "$snapshot" 2>/dev/null || rm -rf "$staging"
fi

touch "$snapshot"
rm -rf node_modules
if cp -al "$snapshot/node_modules" node_modules; then
  # npm rewrites this file in place, so each worktree needs its own copy.
  cp -p --remove-destination "$snapshot/node_modules/.package-lock.json" node_modules/
  chmod u+w node_modules/.package-lock.json
else
  npm ci
fi

# Keep the two most recently used. Deleting a snapshot never breaks a worktree.
ls -1dt "$store"/*/ | tail -n +3 | xargs -r rm -rf
echo "Dependencies ready."
