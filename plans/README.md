# Plans

**Status:** Plan index. Plans describe intended work, not current implementation truth. Reconciled against `main` at `e527477f` on 2026-12-26.

Every plan lives in this folder and opens with a `**Status:**` line; a plan listed under Shipped must say Shipped (`npm run docs:check` enforces both). When you split a plan across several agent threads, commit it first and put its path in each thread's prompt: an uncommitted plan exists only in one worktree. Before executing one, recheck its paths, assumptions, product decisions, and verification commands against current source.

## In progress

- **Native iOS app.** An Expo app for iPhone and iPad that replaces the Capacitor shell. Work happens on `feat/native-ios` (23 merged PRs, with #277 open as a draft), not on `main`. Plan: [2026-10-08 native iOS app](2026-10-08-native-ios-app.md).

## Backlog

- **Next 15.** What is left of the October list: operational safety, code health and product polish. Plan: [2026-10-01 next 15](2026-10-01-next-15.md).
- **Security follow-ups** are tracked privately.

## On hold

- **Collaborative Workspace.** Hidden in production. Its plans were removed from the tree on 2026-10-29; git history keeps them.

## Shipped

Finished plans are removed from the tree and git history keeps them. Recent ones: leaner CI and per-PR previews (#95), staging that tracks `main`, Design audit (#124, #126), missing translation keys, Voice Sparring and Crossfire (#84), debate-aware AI modules (#75), and the Current Debate foundation (#72).
