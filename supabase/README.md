# Supabase backend

Function code, migrations, pgTAP tests, and [`config.toml`](config.toml) are authoritative. Never copy SQL or keys from docs into remote projects.

## Layout

- `config.toml`: local Auth templates and per-function `verify_jwt` settings.
- `functions/`: Deno Edge Functions; `_shared/` holds code shared by >=2 functions (keep feature logic inside its handler).
- `migrations/`: ordered schema/RLS/RPC history.
- `rollbacks/`: manual down scripts (never run by `db push`; copy into `migrations/` under a new timestamp to apply).
- `proposed/`: destructive SQL awaiting explicit authorization (see [`proposed/README.md`](proposed/README.md); never run by `db push`).
- `tests/`: pgTAP database and privilege tests.

## Function boundaries and traps

- **`ai` & `ai-stream`:** authenticated AI endpoints (`_shared/model-catalog.ts` 9-model Basic/Pro catalog, retired-ID successor map, Anthropic BYOK pinning in `_shared/provider-routing.ts`, OpenRouter **Shared capacity fallback** must be set to "Never"). `ai` supports `stream: true` SSE with `EdgeRuntime.waitUntil` and `ai_run_results` recovery via `resultKey`. Both load `debateContext` IDs server-side filtered by caller + debate (404 before quota reservation). See [`docs/architecture.md`](../docs/architecture.md#ai-pipeline-streaming-and-150-s-worker-limit).
- **`voice`:** authenticated TTS for voice rounds. Accepts <=1,000-char segment + HMAC token signed by `ai`; returns `voice_unavailable` without `ELEVENLABS_API_KEY` (before reserving quota); consumes `daily_voice_clips` via `consume_daily_quota` (kept even on ElevenLabs error); calls `eleven_v4` (Sparring) or `eleven_v4_turbo` (Crossfire).
- **`import-source`:** authenticated public-URL import with pinned-IP SSRF protection on every redirect (`pinned-fetch.ts`), 10 s total deadline, 1 MB cap, daily quota.
- **`share`:** authenticated share-code creation (`verify_jwt = true`), 512 KB payload cap, fixed 30-day expiry, 50/day quota.
- **`export-gdoc`:** short-lived Google access token only (rejects refresh tokens).
- **`demo-rebuttal`:** unauthenticated `/ai-debate` mini round. Off unless `DEMO_ENABLED=true` AND `TURNSTILE_SECRET_KEY` is set. Enforces allowed origins, Turnstile token, and `claim_demo_round_turn` RPC: 3 sessions/IP/UTC day (uses `CF-Connecting-IP`; right-most `X-Forwarded-For` is a changing internal hop), 2 turns/session, `DEMO_DAILY_LIMIT` (default 500) calls/day globally. Stores only salted daily IP hashes, never visitor text.
- **`demo-code-login`:** bounded pre-session login with fail-closed limits, atomic use consumption, server-owned `app_metadata` bindings; never grants admin.
- **`admin`, `announcements`, `redeem-promo`, `account`:** authenticated with server role/caller checks. `admin` no longer edits `rate_limits`/`global_prompts` (change limits via SQL). `redeem-promo` claims `discount` codes atomically (`config.stripe_promotion_code`). `account` ignores any body user ID and cancels Stripe before deleting data.
- **`create-checkout`, `create-portal`, `stripe-webhook`:** server-controlled prices and validated redirects; `create-checkout` claims discount codes via `redeem_promo_code_atomic` (`p_discount_only`, never enables Stripe's own promo box) and writes `stripe_customers` before opening Checkout; `stripe-webhook` claims events in `webhook_events` (`completed_at` column required), fetches state from Stripe, and allows retry takeover after 10 min.
- **`workspace-invites`:** hidden Workspace only (kept off staging; auto-deploy on merge publishes it to prod, where it still rejects unauthenticated requests). Email relay must deduplicate by `idempotencyKey`.

## Authentication and CORS

- `verify_jwt = false` in [`config.toml`](config.toml) does **not** make a function public: handlers verify bearer tokens, admin roles, Stripe signatures, Turnstile, demo codes, or Google tokens themselves. Never remove handler auth or flip `verify_jwt` without verifying all callers and tests.
- Every new function must have an explicit `[functions.<name>]` block in `config.toml` (auto-deploys on merge turn off `verify_jwt` for unlisted functions).
- CORS allowlists live in handler code (never use `*`). Protected staging requires `http://127.0.0.1:18080` on `demo-code-login`, `ai`, `ai-stream`, `admin`, and `announcements`.

## Migrations and database rules

- Never edit an applied migration; add a forward migration.
- Tables and sequences created in `public` default-deny `anon` and `authenticated` (`20261016120000_security_preship_hardening.sql`): grant explicit table/sequence privileges alongside RLS in the same migration. Functions still inherit Postgres `PUBLIC EXECUTE` — add `REVOKE ... FROM PUBLIC` on every new function (`supabase/tests/client_grants_test.sql` enforces both).
- Destructive changes go in `supabase/proposed/`, never auto-applied. `private.purge_legacy_debate_material` (`20260926090100_legacy_debate_cleanup.sql`) is intentionally not called by its migration and requires explicit authorization to run.
- Test locally with `scripts/dev/db-gate.sh --db-only` (or `scripts/agent-stack.sh`).

## Adding an Edge Function

1. Add `[functions.<name>]` with explicit `verify_jwt` to [`config.toml`](config.toml).
2. Add it to the readiness loop in [`scripts/dev/db-gate.sh`](../scripts/dev/db-gate.sh) and [`.claude/skills/verify-debatelab/bin/verify.sh`](../.claude/skills/verify-debatelab/bin/verify.sh) if full-stack tests call it.
3. Teach [`e2e/full-stack/fake-openrouter.mjs`](../e2e/full-stack/fake-openrouter.mjs) any new upstream provider call (it rejects unknown requests).
4. Add any new env var to `--allow-env` in `package.json` (`test:edge`), below, and `EXPECTED_SECRETS` in [`scripts/backend-status.mjs`](../scripts/backend-status.mjs) if required on every deployed project.
5. Import shared code only from `_shared/` (merge auto-deploys skip functions importing from sibling function folders).

## Environment and secrets

Document names only, never values. `npm run backend:status -- --project-ref <ref>` reports missing expected names.

- **Injected by Supabase:** `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- **Required on production (and staging except Stripe/ElevenLabs):** `OPENROUTER_API_KEY` (also used by Jev), `EXA_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` / `STRIPE_PRICE_LOOKUP_KEY`, `ELEVENLABS_API_KEY` (optional `ELEVENLABS_VOICE_ID`; without key, falls back to browser voice).
- **Optional / feature secrets:** `DEMO_CODE_PEPPER` and `SPARRING_INTEGRITY_SECRET` (fall back to service-role derivation; `demo-code-login` logs a warning when pepper is missing), `DEMO_ENABLED` (`true` enables `/ai-debate` mini round), `DEMO_DAILY_LIMIT` (default 500), `TURNSTILE_SECRET_KEY`, `PUBLIC_WEB_APP_ORIGIN`, `WORKSPACE_INVITE_SECRET`, `WORKSPACE_INVITE_MAILER_URL`, `WORKSPACE_INVITE_MAILER_TOKEN`, `WORKSPACE_INVITE_BASE_URL`, `WORKSPACE_INVITE_ALLOWED_ORIGINS`, `WORKSPACE_INVITE_SERVICE_ROLE_KEY`.
- **Local gate only (leave unset on staging/prod):** `OPENROUTER_API_URL`, `STRIPE_API_URL`, `LOCAL_GATE_APP_ORIGINS`, `WORKSPACE_INVITE_MAILER_FORMAT=mailpit`.

For remote deployment procedure and rollback, see [`docs/operations.md`](../docs/operations.md#supabase-deploy-order-and-drift-check).
