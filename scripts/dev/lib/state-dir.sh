# Where every worktree on this machine keeps its shared locks and port numbers.
# Compatibility: branches cut before December 2026 lock under ~/.superset, so
# new checkouts must use the same path or two stacks could claim one slot. Move
# it only when no worktree still has a .superset/ folder.
DEV_STATE_DIR="$HOME/.superset"
