# Operations and deployment

Workflows, [`vercel.json`](../vercel.json), and [`supabase/config.toml`](../supabase/config.toml) are authoritative.

## Authorization boundary

Reading state and local checks are safe. Prod deploys, data/schema/function/secret/billing changes, and destructive ops (`DROP`, `TRUNCATE`, secret rotation, project deletion) require explicit authorization for target + op. Never fall back to prod.

## CI workflows and schedules

- **PRs:** [`deploy.yml`](../.github/workflows/deploy.yml) (`Quality`: `docs:check`, `lint`, `typecheck`, `npm test`, `test:edge` Deno 2.9.6, `build`, `@smoke` Chromium `:18080`) and [`database.yml`](../.github/workflows/database.yml) (`db-gate.sh --db-only` on db diffs). Vercel deploys; `Quality` does not.
- **Weekly/monthly crons** (staggered for `public.ecr.aws` pull limits; never set `SUPABASE_INTERNAL_IMAGE_REGISTRY`: without it the Supabase CLI falls back from `public.ecr.aws` to `ghcr.io`, then Docker Hub): `live-e2e.yml` (`-f suite=live|model-matrix|both`) Mon 03:17; `browser-weekly.yml` Tue 02:47; `agentic-e2e.yml` Wed 03:47 + 1st 05:13 (bug bash); `database.yml` Thu 05:23 (UTC).
- **Prod/staging:** `prod-canary.yml` after `main` Vercel prod deploy (`CANARY_AI_REQUESTS=false`) + daily 06:41 UTC (2 AI calls); `staging-e2e.yml` daily 07:11 UTC + `main` dispatch (`STAGING_E2E_ENABLED=true`, <=20 min wait for `staging-sync`, no artifacts); `staging-preview-note.yml` warns PRs touching `supabase/`.
- Dispatch on branch: `gh workflow run <workflow>.yml --ref <branch>`. Actions outage (2-5 s fail, no logs): run `npm run verify` + `scripts/dev/db-gate.sh` locally at `HEAD`, record results, never call it green CI.

## Vercel hosting and previews

`main` deploys `debate-navigator` -> `https://debateowl.com` (`debate.pi-stack.org` 301s except `sw.js`; `www.debateowl.com` redirects via Vercel Domains). `debatelab-staging` (`https://debatelab-staging.vercel.app`) is NOT connected to Git — VPS timer deploys it <=every 3 h ([staging.md](staging.md)) to protect Vercel's shared 100 deploys/day cap. Never run `vercel git connect` on `debatelab-staging`.

- **Auto-deploy guard:** `vercel.json` sets `git.deploymentEnabled`: `main: true`, `**: false` (keep `**` — `*` misses slashes; skipped pushes skip the cap; never use `ignoreCommand`).
- **Project pinning (`src/lib/supabase/env.ts`):** prod default unless `VITE_SUPABASE_ENV=staging` (unknown values fail build). Live site cannot switch; staging shows a **Staging backend** strip and uses `debate-auth-staging`.
- **Opt-in preview** (prefer `npm run dev:preview` or `verify-debatelab`):
  ```bash
  npx vercel link --yes --non-interactive --scope adam-gaborjanis-projects --project debatelab-staging
  npx vercel deploy --yes --non-interactive --scope adam-gaborjanis-projects
  ```
  Omit `--prod`; never run `vercel --yes` before linking (first deploy is prod). Use `debatelab-staging` unless prod data is needed. Never name staging `debate-navigator-*` (prod Auth allowlist `https://debate-navigator-*-adam-gaborjanis-projects.vercel.app/**` would match it). Staging allowlist needs `https://debatelab-staging-*-adam-gaborjanis-projects.vercel.app/**`. CORS accepts previews via `isAllowedOrigin()` in `_shared/cors.ts`.
- **Headers/build** (`vercel-deployment-config.test.ts`): app routes rewrite to `app-shell.html`, `trailingSlash: false`, `sw.js` `no-store`, unhashed `public/` icons cache 30d (add new icons to rule), `Permissions-Policy: microphone=(self)`, `connect-src` lists both Supabase origins, `X-Frame-Options: DENY`/`frame-ancestors 'none'` on `/((?!embed/debate-timer$).*)`, separate frameable CSP on `/embed/debate-timer`.
- **SEO/prerender:** never hand-edit `public/<slug>/index.html` — run `python3 scripts/generate_seo_content.py` (retire: delete folder, remove from `PAGES`/`CLUSTERS`/`LINK_PHRASES`, add `vercel.json` 301). `site.json` owns product/pricing/`sameAs` (list only if live page says "DebateOwl"); `localized-routes.json` owns `/hu`/`/es`; `daily-motion/schedule.ts` is append-only. `npm run seo:indexnow` needs owner approval. Published `/ai-debate` rounds (`/ai-debate/round/<slug>`) load in the browser: visitor text never enters a build or the sitemap, so removing one needs no deploy: for a reported page, paste its link into `/app/admin` -> Public rounds and press Remove.

## Supabase deploy order and drift

Prod: `uziwdtkzofptihahfooo`. Staging: `brifeyypjauyusmkptkx`.

- **Deploy order:** Vercel ships frontend only; apply new schema before merging frontend code that needs it.
- **Merge auto-deploy trap:** something outside this repo (likely Supabase's GitHub integration) deploys Edge Functions to prod after merges, but at no fixed time: it may skip the merge that changed a function and run after a later one. So before merging a `supabase/` diff, ensure prod can take it at once, add `[functions.<name>]` in `config.toml` (unlisted functions lose `verify_jwt`), and import shared code only from `_shared/`. After the merge, don't wait for it: run `npm run backend:status -- --project-ref uziwdtkzofptihahfooo` on the merged commit and deploy what it lists. Until then the old function answers, even when the merge looks live.
- **Drift check:** `npm run backend:status [-- --project-ref <ref>] [--check]` reads `HEAD` (commit/stash first; shallow clones skip function dates) for pending migrations, stale/undeclared functions, `verify_jwt` drift, missing secrets, and Auth URLs (`--check` exits 1 on pending migrations). Deploy only from up-to-date `main`.
- **Prod deploy:** (1) confirm `staging-sync` green + `Protected staging E2E` passed (`gh workflow run staging-e2e.yml --ref main`); (2) `npm run backend:status`, confirm ref + diff; (3) capture rollback baseline, run local tests, check handler auth & CORS (`http://127.0.0.1:18080` on staging for `demo-code-login`, `ai`, `ai-stream`, `admin`, `announcements`; never `*`); (4) apply one scoped op, verify live endpoint/RLS, rerun `backend:status`.
- **Voice rounds:** deploy `ai` and `voice` together (shared token code); `ELEVENLABS_API_KEY` toggles ElevenLabs vs browser voice without deploy.
- **Billing webhooks:** `stripe-webhook` claims events in `webhook_events` (needs `completed_at`), reads state from Stripe (not payload), allows 10-min retry takeover, fails at startup without `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET`.
- **Keepalive monitor:** `keepalive_events`/`keepalive_heartbeat` are service-role only (`20261024120000_keepalive_server_only.sql`); VPS timer and Pi backup must use service-role key (publishable gets 401/403).

## Email, DNS, and secrets (names only)

- **Auth email/DNS:** Auth sends from `DebateOwl <auth@debateowl.com>` via Resend SMTP (`smtp.resend.com`; password in Auth settings). Cloudflare DNS holds Resend SPF (`send.<domain>`), DKIM (`resend._domainkey.<domain>`), DMARC (`_dmarc.<domain>`, `p=quarantine`). Never add Resend SPF on a name with Cloudflare Email Routing SPF (one SPF max). Before `p=reject` or sender change, check staging `dmarc=pass` on mail-tester, then delete that user.
- **Secrets (never in `VITE_*`, source, docs, traces, logs):**
  - Supabase Edge Functions: [`supabase/README.md`](../supabase/README.md#environment-and-secrets).
  - GitHub Actions secrets: `LIVE_OPENROUTER_API_KEY`, `LIVE_EXA_API_KEY`, `PROD_CANARY_EMAIL`, `PROD_CANARY_PASSWORD`; staging env: `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`, `STAGING_DEMO_CODE`, `VERCEL_STAGING_BYPASS`. Vars: `PROD_SUPABASE_ANON_KEY`, `STAGING_E2E_ENABLED`, `LIVE_MODEL`, `E2E_AGENT_MODEL`, `E2E_JUDGE_MODEL`. Rotate canary password via Auth admin API piped into `gh secret set` on stdin.
  - Vercel vars: `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` (hidden source maps uploaded/deleted; needs `VERCEL_GIT_COMMIT_SHA`/`VERCEL_ENV`), `VITE_SUPABASE_ENV`, `VITE_SENTRY_DSN`, `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST`, `VITE_DEMO_ENABLED`, `VITE_TURNSTILE_SITE_KEY`.

## Rollback and incidents

Confirm rollback before touching prod; verify user-visible behavior after:

- **Frontend:** `vercel inspect debateowl.com`, `vercel ls debate-navigator --environment production --status READY`, `vercel rollback <url> --yes` (VPS: `~/ops/rollback/rollback vercel debate-navigator`). **Trap:** rollback pauses `main` auto-deploys until `vercel promote <deployment-url>`. Does not touch Supabase; old frontend must work with applied backend changes.
- **Edge Functions:** redeploy prior commit. **Migrations:** prefer forward fixes (copy any `supabase/rollbacks/` script into `supabase/migrations/` with a new timestamp).
- **Incidents:** all Actions fail 2-5 s no logs -> Actions/billing outage; local E2E green + staging fails -> run staging E2E locally first (stale UI spec); prod Supabase errors after merge -> `npm run backend:status`; 401/403 after deploy -> check handler auth/env before `verify_jwt`; app route 404 -> check `vercel.json` rewrites/cache.
