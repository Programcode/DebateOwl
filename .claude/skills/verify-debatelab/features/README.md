# DebateLab verification feature map

Routes, selectors, `data-testid`s, and traps for `bin/verify.sh` + Playwright ([`SKILL.md`](../SKILL.md)). Never assert `FAKE-PROVIDER` in dual-mode recipes — parse `aiResponse()` and check rendered fields.

## Auth and sign-in

Specs: `e2e/full-stack/auth.spec.ts`, `recipes/auth.spec.ts`.

- `/login`: tab `Demo code` -> textbox `Demo code` -> `Sign in with demo code` -> `/app` (`signIn()`). Unknown `DEMO-ZZZZ-ZZZZ` -> alert `Demo code not found.`. Sign out: `/app/settings` (`Settings` gear) -> `Sign out` (`scope=local`).
- Email link: local templates are code-only; build `${LOCAL_SUPABASE_URL}/auth/v1/verify?token=pkce_<sha224(email+code)>&type=magiclink&redirect_to=<origin>/auth/callback?sb_flow_id=<32 hex>`. Route `**/auth/v1/otp**` to 429 before `Resend code`; reset cooldown via sessionStorage `debatelab:otp-resend-until:<email> = "0"`.
- Revoked session: edit `debate-auth-local` (`access_token` bad JWT, `refresh_token: "x"`, `expires_at: now+3000`), reload -> `/login`, status `Your session expired. Sign in again.`. Switch account on the same `/login` page (no `page.goto`).
- Traps: never use `e2e/helpers/auth.ts` stubs; tour is per-user (`debate-trainer-onboarding` v1 `completedUserIds`, skip `[data-test-id="button-skip"]`); no Google sign-in locally.

## Current Debate

Specs: `e2e/full-stack/current-debate.spec.ts`, `first-run.spec.ts`, `debate-context.spec.ts`.

- Testids: header `current-debate-desktop` / `current-debate-mobile` (`debateControl(page)`, `aria-label` `Current debate: <motion>`); Home `home-current-debate`; tool strip `current-debate-strip` (`Working in: <motion>`, `Use once`); context `debate-context-control` (`Review`); `/app/debate`: `current-debate-motion`, `debate-side-pro` (`In favor`), `debate-side-con` (`Against`), `debate-sources`, `debate-recent`.
- Flows: `startDebate(page, motion)`; switch (`debateControl` -> `Switch debate` -> `Switch to <motion>`). Motion dialogs: `Start a debate with this motion?` (`Start debate` / `Not now, use it once`) and `This is a different motion` (`Create a new debate for this motion` / `Use once without saving to a debate`) -> `chooseForMotion(page, "create" | "once")`.
- Tour: seed `hasCompletedOnboarding: false`, sign in -> `Start debate` -> `Motion` -> `Start debate` -> `[data-test-id="button-primary"]` x2 -> `Get started`.
- Traps: create `aiResponse()` before submit; Library `Add source` is disabled without a debate; use `exact: true` on `Start`; in live mode match Library rows by title.

## Case generation

Specs: `e2e/full-stack/case-generation.spec.ts`, `recipes/section-regeneration.spec.ts`.

- `/app/generate` (Home `[data-tour="mode-generate"]`; wait for `Your case will appear here`). Inputs: `Motion / topic *`, `Speaker Role` (`Introductor (4 min)`, `R2 - Rebuttal/Build (6 min)`, `Conclusor (3 min)`), submit `Generate debate case` (in-flight: `Generating case…`, `[data-tour="generate-button"]`).
- One-off save: `chooseForMotion(page, "once")` -> toolbar `Save` (`exact: true`) -> dialog `Case title` -> dialog `Save` (scope to `getByRole("dialog")`). Check `/app/history` inside History panel (`Cases` or `One-off and unsorted work`).
- Regenerate: `Regenerate Opening`, `Regenerate Arguments` (R2: `Backing up our case`; Conclusor: `Why we win`), `Regenerate If they say…`, `Regenerate Closing line` (opening/closing = 1 short call; others/fallback = full case).
- Faults/exports: `fake.fail("generate", 500)` -> `Generation failed` + `Retry`; `fake.truncate("generate")` -> larger-`maxTokens` retry; `Cancel` under `Writing your case…`. Exports: `PDF` / `DOCX` (`exact: true`, `%PDF` / `PK`). Flowchart: `/app/flowchart` -> `Build from current case` (HU: `Létrehozás a jelenlegi esetből`), edge `From Thesis to Argument 1`.
- R2 and Basic low-effort Haiku (Introductor/R1/general) make 5 `generate` calls (plan + 4 writers). `recipes/case-examples.spec.ts` is a live generator (`CASE_EXAMPLES=all`), not a test.

## Library sources

Spec: `recipes/library.spec.ts`.

- `/app/library` (testid `library-debate`; needs Current Debate first). `Add source` -> `Title` (`exact`), `Content` (`exact`) -> `Save to Library` (toast `Saved <title> to the Library`, banner `Used by the AI`). Toggle: `Toggle <title>`. Delete: `Delete <title>` (`exact`, immediate + `Undo`). Import: `Import from URL` -> `Import URL` -> `Import preview` -> `Save imported source` (duplicate warns `This page is already in this debate's Library.` before fetch).
- Offline (`setOffline(true)`): toggle unchanged + `You are offline. Reconnect and try again.`; edit `Save` shows `Could not save this source.` keeping edits. 250 KB pastes must pass (413 = regression). Test erase with a bystander user.

## AI tools and live generation

Specs: `e2e/full-stack/ai-tools.spec.ts`, `recipes/live-generation.spec.ts`.

- Routes: `/app/attack` (`Your argument *` -> `Find weaknesses`), `/app/brainstorm` (`Motion / topic *` -> `Start brainstorming`; motion dialog), `/app/factoids` (`Statement *` -> `Find factoids`), `/app/ask` (`Ask your debate coach…` -> `Send message` / `Stop answering`; `Options` -> `#citation-mode`, `#web-search-mode`, Escape).
- Plain Ask calls `ai-stream` (assert `ask-stream` in `providerCalls`; Ask falls back silently to `ask`). `fake.truncate("ask-stream")` shows `This answer hit its length limit and stops early...` under `Uncertainties:`. Structured tools + cited/web Ask stream SSE into `live-draft` (`Opening`, `live-caret`, `Cancel`); use `fake.streamDelay(ms)` or `expectStreamed([...])`. Research sub-calls never stream.

## Practice and voice rounds

Specs: `e2e/full-stack/practice.spec.ts`, `e2e/full-stack/voice.spec.ts`.

- **Sparring (`/app/sparring`, `/motion/<n>`):** `Motion`, `Round format` (`Lincoln-Douglas · 5 speeches`), `Start round` -> `chooseForMotion`. Testids: `sparring-round-cost`, `sparring-starting`, `session-cost`, `sparring-request-shortfall`, `sparring-ready`. Turns: `Draft for <turn>`, `Submit speech` (clock paused; `Start speaking`). Verdict: `Round review`. HU radar axes (`.recharts-polar-angle-axis-tick text`): `Logika`, `Bizonyíték`, `Előadás`, `Stratégia`.
- **Crossfire (`/app/crossfire`):** `crossfire-resolution`, `crossfire-argument`, `mode-question-ai`, `mode-ai-questions-user`, `start-crossfire`, `crossfire-input`, `submit-turn`, `end-crossfire`, `crossfire-debrief`. History `/app/history?tab=crossfire`: `history-crossfire-row`, `Open Crossfire round: <res>`, `saved-crossfire`, `saved-crossfire-debrief`, `saved-crossfire-transcript`, `Delete Crossfire round: <res>`. In `mode-ai-questions-user`, create `aiResponse(page, "crossfire", "next-turn")` before `start-crossfire`.
- **Voice:** call `stubSpeech(page)` before navigating. `voice-mode` -> `Turn on voice` -> `voice-mic` -> wait for `Listening` -> `say(page, words)` -> submit. Wait for `voice` (`503 voice_unavailable`) and `spokenByBrowser(page)` before clicking `voice-mic` again. Check `spoken-delivery` (`Nobody listened for tone, confidence or volume`), no `[sighs]`/`[scoffs]`/`[dramatic gasp]` in DOM/DB, no `voice_%` rows. Blocked mic: `voice-unavailable`.

## Published mini rounds

Specs: `recipes/published-rounds.spec.ts`, `e2e/ai-debate.spec.ts` (mocked).

- `/ai-debate` (no sign-in): `Motion` -> `Write my own motion` -> `Your motion`, `Your argument` -> `Get the AI’s rebuttal` (enabled once Turnstile passes; needs `challenges.cloudflare.com`) -> `Your reply (one more turn)` -> `Send reply`. Then checkbox `Publish this round as a public page…` -> `Publish round`. Testids: `demo-rebuttal`, `demo-publish`, `demo-published`, `demo-published-indexing`; page `published-motion`, `published-missing`, `published-owner` (publishing browser only, `Unpublish this round`).
- Private people: the fake provider's `demo-publish-check` removes `Anna Kovács` and `10B`, and refuses a round with `cheated`. Admin: `/app/admin` -> tab `Public rounds` -> `Link or page code` + `Find` -> `Remove round: <motion>` -> `Remove page`.
- Traps: 3 sessions per IP per UTC day (delete `demo_round_sessions` before each test); a publish works for two hours after the first turn; only the first indexable round on a motion and side stays indexable, so use a motion unique to the project and delete its rows.

## Models, usage limits, and AI failures

Specs: `recipes/usage-limits.spec.ts`, `recipes/billing.spec.ts`, `e2e/full-stack/billing.spec.ts`.

- **Models:** combobox `Select AI model for <tool>`, Auto text `model-auto-description`. Basic tier on demo user: set `subscription_tier: "trial"`, future `trial_ends_at`, clear `grace_period_ends_at`/`daily_limit_override`/`feature_configs`, reload.
- **Limits:** `daily_limit_override` + today's UTC `daily_usage_counters` (`quota_key: "ai"`, `request_count: N`). Weekly (`Weekly AI allowance used`, OK): insert `ai_requests` with `cap_cost_usd: 2` (full logged cost incl. BYOK + Exa + ElevenLabs; no weekly override). Daily dialog: `Daily AI uses used up`. Per-round: `ai_quota_sessions`.
- **Failures (`failure-reason.ts`):** route `ai` (allowing `quotaCheck: true`) or `ai-stream` to 401 -> `Sign in again` -> `/login` (`Your session expired. Sign in again.`; real 401 refreshes locally until clicked). Abort Ask (`internetdisconnected`) -> `Check your connection and try again.` + Retry.

## Account, localization, workspace, and other

- **Account (`account-deletion.spec.ts`, `account-data.spec.ts`):** `/app/settings` -> `Download my data` (`debatelab-data-YYYY-MM-DD.json`), `Delete all my data` (`Data deleted`), `Delete account` (`Delete your account?`, `Type your email to confirm`, `Account deleted` -> `/`). Include bystander; delete only `@fullstack.test`; keep token out of evidence.
- **Localization (`e2e/localization.spec.ts`):** `CI=1 PORT=18080 npx playwright test e2e/localization.spec.ts --project=desktop-chromium --project=mobile-chromium`. Match switcher via `langSwitcher.label`; read strings from `src/locales/`. Expire Pro user first for promo input.
- **Workspace (`recipes/workspace-autosave.spec.ts`):** needs `up --collab` (never alongside `e2e/workspace-collaboration.spec.ts`). Hold `**/rest/v1/rpc/save_workspace_artifact` mid-typing; in Sparring click `Start speaking` then `Pause clock` first.
- **Other:** `recipes/saved-work.spec.ts`, `e2e/full-stack/admin.spec.ts`, `e2e/full-stack/public.spec.ts`, `e2e/free-tools.spec.ts`.
