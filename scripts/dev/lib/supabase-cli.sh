# Puts the repo-pinned Supabase CLI (the exact `supabase` devDependency in
# package.json) first on PATH. Every worktree then runs one CLI version, so
# Docker keeps one Supabase image set instead of one per CLI version.
# Tests point DEBATELAB_SUPABASE_BIN_DIR at a stub directory instead.
#
# usage: use_pinned_supabase_cli <repo root>
use_pinned_supabase_cli() {
  local bin="${DEBATELAB_SUPABASE_BIN_DIR:-$1/node_modules/.bin}"
  if [ ! -x "$bin/supabase" ]; then
    echo "The repo-pinned Supabase CLI is missing ($bin/supabase). Run npm ci first." >&2
    return 1
  fi
  export PATH="$bin:$PATH"
}

# Prints why `supabase start` failed: the end of its log without Docker's pull
# progress and the CLI's closing "--debug" hint, which hide the real error.
#
# usage: show_supabase_failure <log file>
show_supabase_failure() {
  { grep -vE '^[0-9a-f]{12}: |^Retrying after |--debug|^[[:space:]]*$' "$1" || true; } | tail -n 12 | cut -c1-400
}

# Refuses to go on when the home disk or Docker's has under
# DEBATELAB_MIN_FREE_GB (default 8) GB free. A cold start downloads gigabytes of
# Supabase services or images, and a full disk breaks everything on the machine.
require_free_disk() {
  local min="${DEBATELAB_MIN_FREE_GB:-8}" path free
  case "$min" in
    *[!0-9]*) echo "DEBATELAB_MIN_FREE_GB must be a whole number, not $min" >&2; return 2 ;;
  esac
  for path in "$HOME" /var/lib/docker; do
    # Docker Desktop keeps its data under $HOME, so the second path may be missing.
    [ -e "$path" ] || continue
    free="$(df -Pk "$path" | awk 'NR == 2 { print int($4 / 1048576) }')"
    [ "$free" -lt "$min" ] || continue
    cat >&2 <<EOF
Not starting Supabase: ${free} GB free on the disk holding $path, and a cold start needs $min GB.
Free some space first. These are caches that get rebuilt when needed:
  rm -rf ~/.supabase/cache/stack   # agent-stack.sh services, 1.6 GB; only while no agent stack runs
  docker builder prune             # Docker build cache
If everything is already downloaded, lower the limit with DEBATELAB_MIN_FREE_GB.
EOF
    return 1
  done
}
