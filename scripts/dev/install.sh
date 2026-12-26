#!/usr/bin/env bash
# Worktree setup: installs node_modules by hard-linking a snapshot of an
# earlier `npm ci` for the same package-lock.json (about 1s instead of 40s, and
# about 20 MB of extra disk instead of 835 MB). A new lockfile runs `npm ci` once
# and becomes the next snapshot; share-modules.mjs links what it has in common
# with the older ones. To rebuild one, delete ~/.cache/debatelab-node-modules.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

# macOS cp cannot hard-link a tree.
if [ "$(uname)" != Linux ]; then exec npm ci; fi

store="$HOME/.cache/debatelab-node-modules"
snapshot="$store/node$(node -p 'process.versions.modules')-$(sha256sum package-lock.json | cut -c1-16)"
mkdir -p "$store"

# Two worktrees on the same new lockfile: the second waits for the first's snapshot.
exec 9>"$store/lock.${snapshot##*/}"
flock 9

if [ ! -d "$snapshot" ]; then
  npm ci
  staging="$(mktemp -d "$store/tmp.XXXXXX")"
  mv node_modules "$staging/"
  # Linked files are shared by every worktree, so an in-place edit must fail
  # rather than change them all. Replacing or deleting a file still works.
  find "$staging" -type f -exec chmod a-w {} +
  mv -T "$staging" "$snapshot"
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

# Keep the four most recently used: they share files, so an extra one is small.
# Deleting a snapshot never breaks a worktree. An interrupted run leaves a tmp.*.
ls -1dt "$store"/node*/ | tail -n +5 | xargs -r rm -rf
find "$store" -maxdepth 1 -name 'tmp.*' -mmin +60 -exec rm -rf {} +
echo "Dependencies ready."
