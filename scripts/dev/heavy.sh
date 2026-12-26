#!/usr/bin/env bash
# Serialize memory-heavy local work. CI and hosts without flock run normally.
set -euo pipefail
if [ -z "${CI+x}" ] && command -v flock >/dev/null 2>&1; then
  source "$(dirname "${BASH_SOURCE[0]}")/lib/state-dir.sh"
  mkdir -p "$DEV_STATE_DIR"
  # -o: detached children (the collaboration server) must not keep the lock.
  exec flock -o "$DEV_STATE_DIR/debatelab-heavy.lock" "$@"
fi
exec "$@"
