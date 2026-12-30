# DebateOwl documentation

Open only the file that owns your task.

- [Root README](../README.md): product overview, stack, local quick start, license.
- [Architecture](architecture.md): non-obvious boundaries, Current Debate, AI/streaming, voice, billing/quotas, account deletion, PWA.
- [Coding standards](../CODING_STANDARDS.md): repo-specific rules and localization glossary.
- [Development](development.md): worktree install, tailnet staging preview, local Supabase slots, agent stack, troubleshooting.
- [Testing](testing.md): local checks, guards, full-stack/live/agentic suites, canary, protected staging.
- [Operations](operations.md): CI schedules, Vercel hosting/previews, Supabase deploy order, DNS/email, secrets, rollback, incidents.
- [Staging](staging.md): staging access, seed accounts, VPS sync timer.
- [Supabase backend](../supabase/README.md): Edge Function boundaries, CORS, migration/grant rules, secret names.
- [Shared core](../packages/core/README.md): `@debatelab/core` no-DOM rules.
- [Collaboration service](../services/collaboration/README.md): hidden Workspace service.
- [Verify skill](../.claude/skills/verify-debatelab/SKILL.md): local full-stack browser verification and feature selectors.
- [Plans](../plans/README.md): open plans (not current code truth).

Single owners: scripts in [`package.json`](../package.json), routes in [`src/App.tsx`](../src/App.tsx), CI in [`.github/workflows/`](../.github/workflows/), hosting in [`vercel.json`](../vercel.json), schema/RLS in `supabase/migrations/`. `npm run docs:check` checks local links, retired checkout paths, and plan status lines.
