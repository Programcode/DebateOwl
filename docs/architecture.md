# Architecture

Non-obvious boundaries, invariants, and design choices. Linked files are authoritative.

## Client shell and workspace

- [`src/bootstrap.ts`](../src/bootstrap.ts) mounts [`src/main.tsx`](../src/main.tsx), then schedules Jam lazily. `src/App.tsx` owns lazy routes (`/app/*` behind `RequireAuth`).
- Desktop header has only Home, Current Debate, Library, History, language, theme, Settings; tools launch from Home and `/app/debate`. Below `md`, `PhoneTabBar` replaces header nav.
- **Tailwind CSS 4** is configured in [`src/index.css`](../src/index.css) with tokens in [`src/styles/tokens.css`](../src/styles/tokens.css) (no `tailwind.config`; needs Safari 16.4+, Chrome 111+, Firefox 128+).
- **Collaborative Workspace** (`/app/workspaces/*`, `workspace-invites`, `services/collaboration/`) is hidden; routes register only when `VITE_COLLABORATION_URL` is set (unset in prod).
- **`@debatelab/core`** ([`packages/core/README.md`](../packages/core/README.md)) holds platform-neutral TS shared with iOS (no DOM, React, `import.meta`, or Deno); old `src/lib/` paths re-export it.

## State, Current Debate, and Auth

- Sources and auto-saved results carry `debateId` (`debates`, `current_debates`); one-off and unsorted legacy rows use `null`. Library, History, AI context, and autosave scope to one debate. After 5 idle days, the app prompts Continue, Start new, or Switch.
- **Library deduplication:** [`src/lib/source-url.ts`](../src/lib/source-url.ts) normalizes URLs; `addSource` checks local + server rows before insert (legacy prod duplicates block a unique DB index). Active-state toggles serialize per source so reloads do not clobber clicks.
- **Languages:** UI and AI-output languages are independent (`en`, `es`, `hu` in [`packages/core/src/languages.ts`](../packages/core/src/languages.ts)). Only English ships in the entry bundle (`es`/`hu` lazy-load). Dictation uses UI language; voice rounds recognize AI-output language.
- **Sessions:** [`session-expiry.ts`](../src/lib/supabase/session-expiry.ts) intercepts 401/403 and forces one token refresh before local sign-out (network/5xx/429 keeps session). PKCE sets `experimental.appendPkceFlowIdToRedirects` so parallel tabs keep separate verifiers; Auth allowlists need `<origin>/auth/callback**`. Sign-out uses `scope: 'local'`.

## AI pipeline, streaming, and 150 s limit

[`src/lib/ai/client.ts`](../src/lib/ai/client.ts) is the browser AI boundary (`ai` for structured tools/practice, `ai-stream` for plain Ask).

- **Debate context:** clients send IDs only (`debateContext`); [`_shared/debate-context-loader.ts`](../supabase/functions/_shared/debate-context-loader.ts) loads via service role filtered by caller + debate before quota reservation (404 if missing/unowned). Crossfire omits free-form instructions and drops saved results past 100k chars; Sparring scorecards see motion/settings + transcript only. Per-user custom prompts are retired (`global_prompts` stays).
- **Live streaming & recovery:** structured tools send `stream: true`. Pre-checks return plain JSON; streaming sends SSE (`phase`, `sources` once research has chosen its pages, `delta`, optional `reset`, final `result`). Both `ai` and `ai-stream` hold workers via `EdgeRuntime.waitUntil` ([`_shared/background.ts`](../supabase/functions/_shared/background.ts)) against Supabase `EarlyDrop`. Because Supabase Free kills workers at 150 s, `ai` aborts at ~142 s with a retryable timeout. With `resultKey`, `ai` writes `result` to `ai_run_results` before sending so [`run-recovery.ts`](../src/lib/ai/run-recovery.ts) can poll after a dropped/45 s-stalled stream.
- **Caps & planned cases:** JSON replies hitting their token cap retry once at 2x budget (Claude rejects assistant prefill). R2 cases ([`ai/r2-case.ts`](../supabase/functions/ai/r2-case.ts)) and low-effort Haiku cases ([`ai/planned-case.ts`](../supabase/functions/ai/planned-case.ts)) run a Sonnet 5.5 plan (`CASE_PLAN_MODEL`) + up to 4 parallel writers to fit inside 130 s / 150 s (peaks at 4 concurrent Anthropic calls). `Regenerate` on opening, closing, why we win and backing up tries a single-section call (`ai/case-section.ts`; 15 s, or 35 s for the last two, which also search) before full-case fallback. Those two copy the source sentence each text rests on first, and the server checks it and every figure against the pages. Spanish R2 cases use [`ai/r2-planned-case.ts`](../supabase/functions/ai/r2-planned-case.ts) (three Sonnet plans + five Haiku writers), with `r2-case.ts` as the fallback; other languages stay on `r2-case.ts` until they win a blind round. Factoids shares its pages between up to four writers ([`ai/evidence-cards.ts`](../supabase/functions/ai/evidence-cards.ts)) and checks each card before streaming it. Keep their reasoning on: without it blind judges found three times as many serious errors.
- **BYOK routing:** all inference uses OpenRouter (`OPENROUTER_API_KEY`). Claude runs ONLY on DebateOwl's Anthropic BYOK key (`provider: { only: ["anthropic"], allow_fallbacks: false }`) with OpenRouter **Shared capacity fallback** set to "Never". `Auto Fast` (`claude-haiku-5.5`), `Auto Pro` (`claude-sonnet-5.6`, never Opus), and `BACKGROUND_MODEL` (`claude-haiku-5.5` low for research queries) are Claude-only. Anthropic system prompts set `cache_control`. Crossfire Jev sidecar claims a separate one-use token and never blocks the reply.
- **Voice rounds:** Web Speech API transcribes locally (student audio never reaches DebateOwl). [`_shared/voice-tags.ts`](../supabase/functions/_shared/voice-tags.ts) strips audio tags from displayed/saved text and splits spoken text into <=12 segments (<=1,000 chars) with 30-min HMAC tokens (`voice.overflow` unsigned for browser TTS). `voice` consumes `daily_voice_clips` (60 paid / 12 trial, kept even on error) via ElevenLabs (`eleven_v4`/`eleven_v4_turbo`), falling back to browser `speechSynthesis`.

## Billing, quotas, and refunds

- [`_shared/billing-state.ts`](../supabase/functions/_shared/billing-state.ts) (`resolveBillingState`) is shared by server and client. Failed renewals keep Pro for 14 days (`PAYMENT_GRACE_DAYS` from `subscriptions.payment_failed_at`); `stripe-webhook` does not downgrade immediately on `invoice.payment_failed`.
- **Weighted quota + weekly budget:** `consume_ai_quota` charges model weights ([`_shared/usage-limits.ts`](../supabase/functions/_shared/usage-limits.ts): Opus 5, Sol 3, Sonnet / DeepSeek Pro 2, others 1; defaults: 5 trial / 50 Pro) and enforces the $2/week cap (Mon 00:00 UTC) on `ai_requests.cap_cost_usd` (full logged cost incl. BYOK upstream + Exa + ElevenLabs; admin overrides `weekly_budget_override_usd`, `weekly_budget_unlimited`). UI counters read `ai_usage_today()` RPC + per-account `rate_limits` override (informational only; server 402 decides).
- **Per-round & refunds:** Crossfire and Sparring pay once per round via `claim_ai_session_quota` (`SESSION_QUOTA` maxCalls/TTL; `quotaCheck` peeks first). Server failures refund units (`charged: false`); disconnects/cancels refund only before `REFUND_MAX_DELIVERED_CHARS` (200) streamed (and before completion on `ai`). Weekly spend keeps costs already incurred.

## Account deletion order

`account` runs 4 steps and stops on any failure:

1. Expire open Stripe Checkout sessions and cancel live subscriptions across `subscriptions`, `stripe_customers`, and Stripe `metadata.user_id` search (`create-checkout` writes `stripe_customers` first because Stripe search lags <=1 min).
2. Delete user-owned Storage objects via the Storage API (never user-writable `source_files.storage_key`).
3. Run `prepare_account_deletion` RPC for owned workspaces and shared-workspace artifacts (FKs stay `RESTRICT`).
4. Delete auth user via Auth admin API (`on_auth_user_deleted` clears announcements).

New FKs to `auth.users` must cascade, set null, or be cleared by `prepare_account_deletion` (`supabase/tests/account_deletion_test.sql` enforces this).

## Observability and PWA

- [`src/lib/observability.ts`](../src/lib/observability.ts) is the sole Sentry/PostHog facade (closed allowlists; anonymous in-memory PostHog; fixed error-boundary messages).
- [`src/lib/lazy-chunk.ts`](../src/lib/lazy-chunk.ts) (`loadChunk`) reloads once per path per 10 min on missing post-deploy chunks.
- [`public/sw.js`](../public/sw.js) precaches core offline pages/fonts/locales, self-unregisters on retired host `debate.pi-stack.org`, and never caches `/auth/callback`, `/__staging-supabase/`, or `/_vercel/`.
