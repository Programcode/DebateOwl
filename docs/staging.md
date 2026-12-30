# Staging

Staging is Supabase project `brifeyypjauyusmkptkx`; production is `uziwdtkzofptihahfooo`. Scripts identify projects by ref only (display names can change). Staging has isolated users, data, and secrets. Production is never a fallback — if staging fails, stop.

## Access

- **Hosted site:** `https://debatelab-staging.vercel.app` (deployed from `main` at most every 3 hours by the VPS sync).
- **PR preview:** request an opt-in `debatelab-staging` Vercel preview ([operations.md](operations.md#vercel-hosting-and-opt-in-previews)). Behind Vercel login; CI/agents pass `VERCEL_STAGING_BYPASS` in `x-vercel-protection-bypass`.
- **Uncommitted changes:** `npm run dev:preview` on the tailnet ([development.md](development.md#preview-on-the-tailnet)).
- **Sign in:**
  - Owner: **Continue with Google** (`STAGING_OWNER_EMAIL`, seeded as Pro admin with 3 debates).
  - Agents/tests: demo code `STAGING_SEED_PRO_CODE` in `~/.config/debatelab/staging-access.env` on the VPS (mode 600; never paste into GitHub, docs, or screenshots).
  - Production and staging accounts, demo codes, and email codes do not cross over.

## Seeded data and missing secrets

`node scripts/staging/seed.mjs` (fixtures in [`scripts/staging/fixtures.mjs`](../scripts/staging/fixtures.mjs)) is idempotent with fixed `5eed*` IDs and reruns after each `main` sync:

- `seed-admin@staging.debatelab.test` (Pro, admin), `seed-pro@staging.debatelab.test` (Pro, 3 debates, `STAGING_SEED_PRO_CODE`), `seed-trial@staging.debatelab.test` (5-day trial, 1 debate), `seed-expired@staging.debatelab.test` (expired trial, 1 debate), `STAGING_OWNER_EMAIL` (Pro, admin, 3 debates).
- Demo codes turn an account into lifetime Pro, so trial/expired accounts have none. Test those tiers with:
  - Owner: `node scripts/staging/seed.mjs --owner-tier trial|expired|pro` on the VPS, then reload (next sync resets to Pro).
  - Agents: `node scripts/staging/seed.mjs --session admin|pro|trial|expired|owner > "$tmp/session.json"` (mode 600, delete afterwards) and load into localStorage key `debate-auth-staging` before app load (see [`e2e/staging/auth.setup.ts`](../e2e/staging/auth.setup.ts)).
- Staging deliberately has **no Stripe or ElevenLabs secrets**: checkout, billing portal, `stripe-webhook`, and the Stripe step of account deletion fail there; voice rounds fall back to browser speech. Staging has its own OpenRouter and Exa keys.

## VPS sync timer

`debatelab-staging-sync.timer` on the VPS runs [`ops/staging-sync/run.sh`](../ops/staging-sync/run.sh) every 5 minutes using dedicated clone `~/ops/debatelab-staging-sync/repo` (never runs `npm install`):

1. Runs [`scripts/staging-sync.mjs`](../scripts/staging-sync.mjs): refuses unless ref is `brifeyypjauyusmkptkx`, applies pending migrations, deploys changed functions (by git diff or downloaded byte diff, skipping hidden `workspace-invites`), and verifies nothing remains pending.
2. Reruns `seed.mjs`.
3. Sets the `staging-sync` commit status and opens/comments on **Staging is out of sync with main** on failure (closed on next pass).
4. Deploys `debatelab-staging` via Vercel CLI if at least 3 hours passed since `last-site-try`.

Synced commits are rechecked hourly (catching hand-deploy drift) and failed commits retry hourly. The sync stops if staging has a migration the commit lacks, or a deployed function removed from the commit (delete manually with `supabase functions delete <name> --project-ref brifeyypjauyusmkptkx`). Sync pauses while `Protected staging E2E` is running. PRs touching `supabase/` test against `main`'s backend on staging until merged; use `verify-debatelab` locally before merging.

### Credential blast radius

The timer currently uses `~/.supabase/access-token` (a classic PAT that also reaches production). Script ref checks are not a security boundary against a malicious/broken merge to `main`. Mitigation: replace it with a staging-scoped `SUPABASE_ACCESS_TOKEN` limited to `brifeyypjauyusmkptkx` (Database + Edge Functions RW).

### Operate it

```bash
systemctl --user list-timers debatelab-staging-sync.timer
journalctl --user -u debatelab-staging-sync -n 100 --no-pager
systemctl --user start debatelab-staging-sync.service
node scripts/staging-sync.mjs --dry-run
npm run backend:status -- --project-ref brifeyypjauyusmkptkx
bash ops/staging-sync/install.sh
```

- The unit's `PATH` hardcodes `~/.nvm/versions/node/v24.20.0/bin`; if nvm removes that version, update the unit and rerun `install.sh`.
- State lives in `~/ops/debatelab-staging-sync/state/` (`last-ok`, `last-failed`, `last-site`, `last-site-try`). Delete `last-site-try` and `last-ok` and start the service to force an immediate site deploy.
- When running `npm run test:e2e:staging` locally, use `STAGING_SEED_PRO_CODE` as `STAGING_DEMO_CODE` and rerun `seed.mjs` afterwards to restore that account's Current Debate.
