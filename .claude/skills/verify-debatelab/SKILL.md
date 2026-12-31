---
name: verify-debatelab
description: Launch and drive the real DebateOwl web app (React client + local Supabase Auth/Postgres/Edge Functions, with either a fake model provider or real OpenRouter pinned to Claude Haiku 5.5 on the Anthropic BYOK key plus real Exa research) to prove a user-facing feature works, with screenshots, ARIA snapshots, provider calls, and database rows as evidence. Use when asked to verify, demo, reproduce, or screenshot DebateOwl behavior in a browser, or before calling a DebateOwl UI/Edge Function change done.
---

# Verify DebateOwl

Runs DebateOwl locally (React client + local Supabase Auth/Postgres/RLS/Edge Functions) and drives it with Playwright or TesterArmy `e2e`.

- **Fake mode (default, free):** `e2e/full-stack/fake-openrouter.mjs` returns `FAKE-PROVIDER` text. Proves wiring, DB rows, and UI, not model quality.
- **Live mode (`up --live`, costs money):** proxies to OpenRouter pinned to `anthropic/claude-haiku-5.5` (BYOK Anthropic only, fallbacks off; override with `VERIFY_LIVE_MODEL=anthropic/...`), capped at `--max-calls` (default 400), plus real Exa and Jev.

Run from repo root (`git rev-parse --show-toplevel`):

```bash
H=.claude/skills/verify-debatelab/bin/verify.sh
$H up                                # fake mode; add --collab for Workspaces collab
$H up --live [--max-calls N]         # real OpenRouter (pinned) + real Exa
$H live-run [--max-calls N] -- <cmd> # run custom script/benchmark via live proxy (no stack)
$H doctor                            # read-only health + local-origin check
$H drive <all|recipes/<name>|e2e/<path>> [--project desktop-chromium|mobile-chromium] [-g <regex>]
$H user [label]                      # mint demo-code login for interactive driving
$H e2e <run|explore|list|cache> [args]
$H down                              # stop stack; keeps .verify/artifacts/ and logs
```

## Safety rules

- **Plain `npm run dev` connects to PRODUCTION Supabase.** Drive only the `up` instance (`VITE_LOCAL_PREVIEW=true`, local API `:24321` or `:24421`).
- Never drive or restart the `debatelab` Docker container on `127.0.0.1:8080`.
- Shares two local Supabase slots with `scripts/dev/db-gate.sh` (`scripts/dev/lib/slot.sh`; see `docs/development.md`). Never bypass ownership checks or remove `.guard` files; always run `$H down` when finished (even after `heavy $H up`).
- Recipes abort and fail on any `*.supabase.co` request. Never print values from `.verify/state/`.

## Live mode keys and concurrency

Reads env or `~/.config/debatelab/live-verify.env` (`VERIFY_LIVE_KEYS_FILE`, mode 600): `LIVE_OPENROUTER_API_KEY`, `LIVE_EXA_API_KEY`, optional `STRIPE_TEST_SECRET_KEY=sk_test_...` + `STRIPE_TEST_PRICE_ID=price_...` (live Stripe keys refused). Ask the owner before the first live run; never send real user data.

Production shares the Anthropic account, so the proxy limits concurrent chat calls to 4. Always run custom live scripts via `$H live-run -- <cmd>` (injects `OPENROUTER_API_URL`, placeholder `OPENROUTER_API_KEY`, real `EXA_API_KEY`; send to `${OPENROUTER_API_URL}/v1/chat/completions`, request `anthropic/` models only, read true latency from `ms` at `${OPENROUTER_API_URL%/api}/__requests`).

## Lifecycle

- `$H up` (1-3 min warm) starts Supabase, fake provider (`debatelab-fake-openrouter` / `-s2`), `supabase functions serve --no-verify-jwt`, and Vite (`READY <app-origin>`), with the `/ai-debate` mini round on (Cloudflare's always-pass Turnstile test keys). `src/` and `supabase/functions/` edits apply live; new migrations need `$H down && $H up`. Failure logs: `.verify/logs/<run-id>/`.
- `$H doctor` checks lock, Vite PID, `VITE_LOCAL_PREVIEW: "true"`, functions + CORS, provider, and containers. `drive` and `e2e` refuse a failing stack (`$H down && $H up` recovers).
- `$H down` deletes minted users, kills recorded process groups, removes the slot's provider container, runs `supabase stop --no-backup`, releases the lock, and removes `.verify/state/`. Safe to run twice; never kill by process name.

## Driving recipes (`drive`)

Recipes in `recipes/*.spec.ts` import from `./fixtures` (re-exporting `e2e/full-stack/stack.ts` and `e2e/helpers/voice.ts`):

- `signedIn` / `user`: fresh Pro demo user (limit 999, tour seen, no Current Debate), deleted after test.
- Debate & voice helpers: `startDebate(page, motion)`, `chooseForMotion(page, "create" | "once")`, `debateControl(page)`, `stubSpeech(page)` (call before navigating), `say(page, words)`, `spokenByBrowser(page)`.
- Inspection & faults: `admin`, `fake.fail(feature, status)`, `fake.truncate(feature)`, `fake.streamDelay(ms)`, `providerCall(feature)`, `expectProviderCalls([...])`, `expectStreamed([...])`.
- Responses: `aiResponse(page, feature, operation?)` / `readAIResponse(response)` parse SSE `result` events or JSON — **never call `response.json()` on `ai`**. Assert fields render (never model wording); use `LIVE` and `AI_TIMEOUT` (30 s fake, 240 s live).
- `followSystemTheme(page)` picks System theme so `emulateMedia({ colorScheme })` works.
- `evidence`: `step(line)`, `aria(name, locator?)`, `shot(name)` (soft-fails on overflow/broken images; still inspect PNGs), `json(name, value)`.

```bash
$H drive all
$H drive recipes/library --project desktop-chromium
$H drive e2e/full-stack/billing
$H drive recipes/workspace-autosave    # needs up --collab (skips otherwise)
$H drive e2e/workspace-collaboration   # starts its own collab process (NO --collab)
$H drive e2e/live/ --project desktop-chromium
```

Interactive: `$H user` -> open `<app-origin>/login` -> `Demo code` tab -> fill `Demo code` -> `Sign in with demo code`. Skip tour: `[data-test-id="button-skip"]`. Use accessible roles/names (`exact: true` for `Start` / `Save`); exceptions use `data-testid` (Crossfire, Current Debate, voice).

## Agentic tests (`e2e`)

Wraps TesterArmy `e2e` (`agentic/*.e2e.ts`, `e2e.config.ts`; upstream API in `node_modules/e2e/skills/e2e/SKILL.md` or `npx e2e guide <topic>`):

```bash
$H e2e run
$H e2e run --target desktop --tag journey
$H e2e run agentic/pages.e2e.ts --target mobile
$H e2e explore "<goal>" --session student --agent coach
$H e2e cache ls
```

- Never run bare `npx e2e`; never add `app.command` to `e2e.config.ts`.
- Fixtures (`agentic/support/fixtures.ts`, `capture-errors.js`) fail on page errors, `console.error`, Supabase 5xx, remote Supabase requests, and overflow — fix the app, never the check.
- Models: `anthropic/claude-haiku-5.5` acts, `anthropic/claude-sonnet-5.5` judges (Anthropic BYOK only; key needed in fake mode too). Personas: `first-timer`, `coach`, `edge-input`, `hungarian`; session: `student`.
- Exploration findings (exit 1) are leads — prove with a `repro`-tagged test before reporting.

## Evidence, scope, and gotchas

Artifacts write to `.verify/artifacts/<timestamp>-<recipe>/` (`run.json`, `steps.log`, `*.aria.yml`, `*.png`, `*.json`, `playwright/trace.zip`, `report.json`). Never provable locally: Stripe Checkout/portal/real cancellation, ElevenLabs audio/quota, Google OAuth/Docs export, staging, or prod.

- **Motion dialog trap:** motion tools open `Start a debate with this motion?` or `This is a different motion` *before* the `ai` request. Create `aiResponse()` before clicking submit, call `chooseForMotion`, then await — or call `startDebate` first.
- **Unrecognized prompts:** `fake-openrouter.mjs` rejects prompts it doesn't recognize; update it when prompts change.
- **Post-render filing:** wait for the rendered result (and its DB row before reloading) before `page.goto`.
- **Voice wait:** wait for `spokenByBrowser` before clicking `voice-mic` again, or speaking cancels the `voice` call.
- **Quota/tier testing:** demo users are Pro (limit 999); edit `user_settings` via `admin` to test limits or Basic tier.
- Feature selectors and traps: [`features/README.md`](features/README.md).
