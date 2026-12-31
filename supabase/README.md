# Supabase backend

Function code, migrations, pgTAP tests, and [`config.toml`](config.toml) are authoritative. Never copy SQL or keys from docs into remote projects.

## Layout

- `config.toml`: Auth templates and per-function `verify_jwt`.
- `functions/`: Deno Edge Functions; `_shared/` for code shared by >=2 functions.
- `migrations/`: ordered schema/RLS/RPC history.
- `rollbacks/`: manual down scripts (never run by `db push`; copy into `migrations/` under a new timestamp to apply).
- `proposed/`: destructive SQL awaiting authorization ([`proposed/README.md`](proposed/README.md); never run by `db push`).
- `tests/`: pgTAP database and privilege tests.

## Function boundaries and traps

- **`ai` & `ai-stream`:** authenticated AI endpoints (`_shared/model-catalog.ts` 9-model catalog, retired-ID map, Anthropic BYOK pinning in `_shared/provider-routing.ts`, OpenRouter **Shared capacity fallback** = "Never"). Loads `debateContext` IDs filtered by caller + debate before quota (404 if missing/unowned). See [`docs/architecture.md`](../docs/architecture.md#ai-pipeline-streaming-and-150-s-limit).
- **`voice`:** authenticated TTS (<=1,000 chars + HMAC token from `ai`); answers `voice_unavailable` without `ELEVENLABS_API_KEY` before reserving `daily_voice_clips` (kept even on error); calls `eleven_v4` (Sparring) / `eleven_v4_turbo` (Crossfire).
- **`import-source`:** authenticated public-URL import with pinned-IP SSRF checks on every redirect (`pinned-fetch.ts`), 10 s deadline, 1 MB cap, daily quota.
- **`share`:** `verify_jwt = true`, 512 KB cap, fixed 30-day expiry, 50/day quota.
- **`export-gdoc`:** short-lived Google access token only (rejects refresh tokens).
- **`demo-rebuttal`:** unauthenticated `/ai-debate` mini round; off unless `DEMO_ENABLED=true` and `TURNSTILE_SECRET_KEY` set. Checks origin, Turnstile, and `claim_demo_round_turn` RPC: 3 sessions/IP/UTC day (`CF-Connecting-IP`; right-most `X-Forwarded-For` is an internal hop), 2 turns/session, `DEMO_DAILY_LIMIT` (default 500) globally. Stores salted daily IP hashes only, never visitor text, unless the visitor publishes the round (below).
  - **Publishing (`publish.ts`):** `action: "publish"` stores a finished round as the public page `/ai-debate/round/<slug>`. It takes only turns this function signed. Claude Sonnet then reads the round for private people (`privacy-check.ts`): it refuses one that targets somebody, and otherwise removes the names, schools and classes it finds and reads it again until nothing is left. Any doubt (model error, cut-off answer, a piece that is not in the text) means no page. `redact.ts` patterns run last, and search engines are asked to skip thin or redacted rounds. `claim_demo_publish_reading` reserves each paid reading: 6 per session, counted toward `DEMO_DAILY_LIMIT`. The visitor gets a delete token (only its SHA-256 is stored) for `action: "unpublish"`, which also works while the demo is off. An admin removes any round in `/app/admin` -> Public rounds (`remove_published_demo_round`), which also bars its session from publishing again. Clients read through `get_published_demo_round` and `list_published_demo_rounds`, never the table.
- **`demo-code-login`:** bounded pre-session login with fail-closed limits, atomic use consumption, server-owned `app_metadata`; never grants admin.
- **`admin`, `announcements`, `redeem-promo`, `account`:** server role/caller checks. `admin` no longer edits `rate_limits`/`global_prompts` (use SQL). `redeem-promo` claims `discount` codes (`config.stripe_promotion_code`). `account` ignores body user IDs and cancels Stripe before deleting data.
- **`create-checkout`, `create-portal`, `stripe-webhook`:** server prices + validated redirects; `create-checkout` claims discounts via `redeem_promo_code_atomic` (`p_discount_only`, Stripe's promo box stays off) and writes `stripe_customers` first; `stripe-webhook` claims events in `webhook_events` (`completed_at` required), fetches Stripe state, allows 10-min retry takeover.
- **`workspace-invites`:** hidden Workspace only (kept off staging; merge auto-deploy publishes it on prod, where it still requires login). Mailer relay must deduplicate by `idempotencyKey`.

## Auth, CORS, and migrations

- `verify_jwt = false` in [`config.toml`](config.toml) does **not** mean public: handlers verify bearer tokens, admin roles, Stripe signatures, Turnstile, demo codes, or Google tokens. Give every new function an explicit `[functions.<name>]` entry (unlisted functions lose `verify_jwt` on merge auto-deploys).
- CORS allowlists live in handler code (never `*`). Protected staging needs `http://127.0.0.1:18080` on `demo-code-login`, `ai`, `ai-stream`, `admin`, `announcements`.
- Never edit applied migrations. New `public` tables/sequences default-deny `anon`/`authenticated` (`20261016120000_security_preship_hardening.sql`): add explicit grants with RLS. Functions still get `PUBLIC EXECUTE`: add `REVOKE ... FROM PUBLIC` (`supabase/tests/client_grants_test.sql` checks both).
- Put destructive SQL in `supabase/proposed/`. `private.purge_legacy_debate_material` (`20260926090100_legacy_debate_cleanup.sql`) is not called by its migration and needs explicit authorization. Test locally with `scripts/dev/db-gate.sh --db-only` or `scripts/agent-stack.sh`.

## Adding an Edge Function

1. Add `[functions.<name>]` with explicit `verify_jwt` to [`config.toml`](config.toml).
2. Add it to readiness loops in [`scripts/dev/db-gate.sh`](../scripts/dev/db-gate.sh) and [`.claude/skills/verify-debatelab/bin/verify.sh`](../.claude/skills/verify-debatelab/bin/verify.sh) if full-stack tests call it.
3. Teach [`e2e/full-stack/fake-openrouter.mjs`](../e2e/full-stack/fake-openrouter.mjs) any paid upstream call.
4. Add new env vars to `--allow-env` in `package.json` (`test:edge`), below, and `EXPECTED_SECRETS` in [`scripts/backend-status.mjs`](../scripts/backend-status.mjs) if required everywhere.
5. Import shared code only from `_shared/` (merge auto-deploys skip sibling-folder imports).

## Environment and secrets

Document names only (`npm run backend:status -- --project-ref <ref>` reports missing expected names):

- **Injected:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- **Required on prod (and staging except Stripe/ElevenLabs):** `OPENROUTER_API_KEY` (also Jev), `EXA_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` / `STRIPE_PRICE_LOOKUP_KEY`, `ELEVENLABS_API_KEY` (optional `ELEVENLABS_VOICE_ID`; without key, uses browser voice).
- **Optional/feature:** `DEMO_CODE_PEPPER` and `SPARRING_INTEGRITY_SECRET` (fall back to service-role derivation; `demo-code-login` warns if pepper missing), `DEMO_ENABLED`, `DEMO_DAILY_LIMIT` (default 500), `TURNSTILE_SECRET_KEY`, `PUBLIC_WEB_APP_ORIGIN`, `WORKSPACE_INVITE_SECRET`, `WORKSPACE_INVITE_MAILER_URL`, `WORKSPACE_INVITE_MAILER_TOKEN`, `WORKSPACE_INVITE_BASE_URL`, `WORKSPACE_INVITE_ALLOWED_ORIGINS`, `WORKSPACE_INVITE_SERVICE_ROLE_KEY`.
- **Local gate only (unset remotely):** `OPENROUTER_API_URL`, `STRIPE_API_URL`, `LOCAL_GATE_APP_ORIGINS`, `WORKSPACE_INVITE_MAILER_FORMAT=mailpit`.

Remote deploys and rollback: [`docs/operations.md`](../docs/operations.md#supabase-deploy-order-and-drift).
