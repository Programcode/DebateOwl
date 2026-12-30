# Staging

Staging is Supabase project `brifeyypjauyusmkptkx`; production is `uziwdtkzofptihahfooo`. Scripts identify projects by ref only (display names can change). Staging has isolated users, data, and secrets. Production is never a fallback — if staging fails, stop.

## Access

- **Hosted site:** `https://debatelab-staging.vercel.app` (deployed from `main` at most every 3 hours by the VPS sync).
- **PR preview:** request an opt-in `debatelab-staging` Vercel preview ([operations.md](operations.md#vercel-hosting-and-previews)). Behind Vercel login; CI/agents pass `VERCEL_STAGING_BYPASS` in `x-vercel-protection-bypass`.
- **Uncommitted changes:** `npm run dev:preview` on the tailnet ([development.md](development.md#dev-servers-and-tailnet-previews)).
- **Sign in:**
  - Owner: **Continue with Google** (`STAGING_OWNER_EMAIL`, seeded as Pro admin with 3 debates).
  - Agents/tests: demo code `STAGING_SEED_PRO_CODE` in `~/.config/debatelab/staging-access.env` on the VPS (mode 600; never paste into GitHub, docs, or screenshots).
  - Production and staging accounts, demo codes, and email codes do not cross over.

## Seeded data and missing secrets

`node scripts/staging/seed.mjs` ([`fixtures.mjs`](../scripts/staging/fixtures.mjs)) is idempotent (`5eed*` IDs) and reruns after each `main` sync: `seed-admin` (Pro admin), `seed-pro` (Pro, 3 debates, `STAGING_SEED_PRO_CODE`), `seed-trial` (5-day trial), `seed-expired` (expired), `STAGING_OWNER_EMAIL` (Pro admin, 3 debates) — all `@staging.debatelab.test` except owner.

- Demo codes grant lifetime Pro, so trial/expired accounts have none:
  - Owner: `node scripts/staging/seed.mjs --owner-tier trial|expired|pro` on VPS, reload (next sync resets to Pro).
  - Agents: `node scripts/staging/seed.mjs --session admin|pro|trial|expired|owner > "$tmp/session.json"` (mode 600, delete after) -> load into localStorage `debate-auth-staging` ([`e2e/staging/auth.setup.ts`](../e2e/staging/auth.setup.ts)).
- Staging deliberately lacks Stripe and ElevenLabs secrets (billing/Stripe account-deletion fail; voice falls back to browser speech). Has its own OpenRouter and Exa keys.

## VPS sync timer

`debatelab-staging-sync.timer` runs [`ops/staging-sync/run.sh`](../ops/staging-sync/run.sh) every 5 min in `~/ops/debatelab-staging-sync/repo` (no `npm install`): runs [`scripts/staging-sync.mjs`](../scripts/staging-sync.mjs) (refuses unless ref is `brifeyypjauyusmkptkx`, applies migrations, deploys changed functions by git or byte diff skipping hidden `workspace-invites`), reruns `seed.mjs`, sets `staging-sync` commit status (opens/closes **Staging is out of sync with main** issue on failure), and deploys `debatelab-staging` via Vercel CLI if >=3 h since `last-site-try`.

Rechecks drift and retries failures hourly. Stops on extra staging migrations or removed deployed functions (`supabase functions delete <name> --project-ref brifeyypjauyusmkptkx`). Pauses while `Protected staging E2E` runs. PRs touching `supabase/` test against `main`'s backend on staging until merge; use `verify-debatelab` locally first.

### Credential blast radius

Currently uses `~/.supabase/access-token` (classic PAT reaching prod too); ref checks are not a security boundary against a bad merge to `main`. Mitigation: replace with a staging-scoped `SUPABASE_ACCESS_TOKEN` (`brifeyypjauyusmkptkx` Database + Edge Functions RW).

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
