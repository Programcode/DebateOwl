# Testing and verification

Test selection lives in [`vitest.config.ts`](../vitest.config.ts), [`playwright.config.ts`](../playwright.config.ts), and [`package.json`](../package.json). Run the smallest repro first; never report stubbed runs or skipped staging jobs as backend/staging proof.

## Fast local checks

```bash
npm run docs:check   # broken local links, retired checkout paths, plan status lines
npm run lint         # type-aware ESLint + knip + scripts/check-repo-rules.mjs
npm run typecheck    # tsconfig.app.json + tsconfig.agentic.json + packages/core
npm test             # Vitest policy guards (~2 s)
npm run test:edge    # Deno Edge Function tests (--no-lock so Edge Runtime ignores host deno.lock)
npm run build        # Vite + prerender + sitemap + llms-full + check-site + check-links + boundaries
npm run test:sw      # service-worker upgrade & offline smoke against dist/
npm run verify       # PR check in 2 lanes (~100 s, 3 GB heap default, logs in .verify/npm-verify/)
```

- **Guards, not unit tests (`npm test`):** DebateOwl tests only high-impact flows (private data, auth, billing, AI limits/cost, share links, losing work, main tool paths) end to end. Vitest runs only repo-policy guards in `vitest.config.ts` (Anthropic-only routing, `vercel.json` headers/deploy rules, Stripe ownership, prod-target refusals, i18n parity, comparison-page templating). Add regressions as Playwright specs, recipes, or agentic tests — not unit tests.
- **Lint traps:** ESLint blocks unhandled promises and `waitForTimeout` in browser tests (observation windows need a disable comment + reason). `check-repo-rules.mjs` enforces workflow `permissions:`, SHA-pinned actions, `persist-credentials: false`, single-privilege positive `has_*_privilege` calls in pgTAP, and `squawk` on new migrations (`-- squawk-ignore <rule>` + reason). Never broaden `test:edge` Deno permissions just to pass.
- **Collaboration service** (hidden Workspace, not in CI/verify): `npm run test:collaboration`.
- **SEO jargon:** `npm run seo:jargon` (in `verify`) rejects debate jargon (>1 hit) outside `/lincoln-douglas-debate` and `/policy-debate`.

## Credential-free browser suites

```bash
P=$(bash scripts/dev/e2e-port.sh) && CI=1 PORT=$P PLAYWRIGHT_BASE_URL=http://127.0.0.1:$P npm run test:e2e
```

- PRs run only `@smoke` on desktop Chromium (`npm run test:e2e:smoke`); full desktop + mobile (`Pixel 5`) runs weekly (`browser-weekly.yml`) or via `npm run verify:full`. Tag `@smoke` only for regressions breaking most users that nothing else on PRs catches.
- Playwright sets `VITE_E2E=1`: production fallback becomes `http://e2e.invalid` and prod Supabase URLs are refused (`E2E_ALLOW_PROD=1` overrides).
- Non-obvious specs: `e2e/translated-page.spec.ts` simulates Chrome's translator to catch React `NotFoundError: removeChild` (dynamic text nodes belong inside elements via `src/lib/wrap-text-nodes.tsx`); `e2e/hungarian-parity.spec.ts` checks Hungarian chrome; `e2e/free-tools.spec.ts` checks `/tools` signed out.
- **WebKit smoke:** `P=$(bash scripts/dev/e2e-port.sh) && CI=1 PORT=$P PLAYWRIGHT_BASE_URL=http://127.0.0.1:$P npm run test:e2e:webkit` (`npx playwright install --with-deps webkit`). State explicitly when not run.

## Database, full-stack, and live gates

```bash
scripts/dev/db-gate.sh --db-only   # Postgres + pgTAP + concurrency (~35 s; runs on schema PRs)
scripts/dev/db-gate.sh             # Supabase + Edge Functions + fake-openrouter + e2e/full-stack + workspace-collaboration
```

- Uses one of two shared slots ([development.md](development.md#local-supabase-slots-and-heavy-lock)) and stops everything on exit.
- `e2e/full-stack/fake-openrouter.mjs` stubs only OpenRouter and Stripe customer search; everything else is real. It rejects unrecognized prompts — update it when prompts change.
- For interactive/targeted proof with screenshots and DB rows, use [`.claude/skills/verify-debatelab/SKILL.md`](../.claude/skills/verify-debatelab/SKILL.md).
- **Live provider journeys** (costs money; `live-e2e.yml` weekly/dispatch):
  ```bash
  LIVE_PROVIDERS=1 LIVE_OPENROUTER_API_KEY=... LIVE_EXA_API_KEY=... scripts/dev/db-gate.sh
  ```
  Pins chat calls to `LIVE_MODEL` (default `anthropic/claude-haiku-5.5`, Anthropic BYOK only, max 4 concurrent / 200 calls) with real Exa/Jev. Set `LIVE_MODEL=as-requested` to run `e2e/model-matrix/` across all catalog models (~$1). Ad-hoc: `OPENROUTER_API_KEY=... npm run smoke:jev` and `scripts/prompt-examples.ts`.

## Agentic browser tests

```bash
H=.claude/skills/verify-debatelab/bin/verify.sh
$H up
$H e2e run                                         # desktop + mobile
$H e2e run --target desktop --tag journey          # tool journeys, one viewport
$H e2e run agentic/pages.e2e.ts --grep '\[hu\]'    # page sweep, one language
$H e2e explore "<goal>" --session student --agent first-timer
$H down
```

- Uses TesterArmy `e2e` (pinned exact pre-1.0 in `package.json`; check changelog before upgrading; minor bumps re-record replay). Upstream API docs: `node_modules/e2e/skills/e2e/SKILL.md`, `npx e2e guide <topic>`, `node_modules/e2e/docs`.
- **DebateLab rules:** always run via `verify.sh e2e <run|explore|list|cache>`, never bare `npx e2e` (skips without stack env/key). Never add `app.command` or point `e2e.config.ts` at plain `npm run dev` (talks to production).
- Tests live in `agentic/*.e2e.ts`, importing `test`, `expect`, and `student` from [`agentic/support/fixtures.ts`](../agentic/support/fixtures.ts). Tag tool journeys `journey`; add new routes to `APP_PAGES`/`PUBLIC_PAGES` in `agentic/pages.e2e.ts` (skips `/app/admin`, `/share/:code`).
- `agentic/support/capture-errors.js` fails every test on uncaught errors, `console.error`, Supabase 5xx, remote Supabase calls, and horizontal/edge overflow — fix the app, never the check.
- Personas in `e2e.config.ts`: `first-timer`, `coach`, `edge-input`, `hungarian`. Session: `student` (`agentic/sessions.e2e.ts`).
- Models: `anthropic/claude-haiku-5.5` acts (cache misses + explorations), `anthropic/claude-sonnet-5.5` judges (Haiku misjudged below-the-fold text as clipped). Both stay Anthropic BYOK only (`E2E_AGENT_MODEL` / `E2E_JUDGE_MODEL` must be `anthropic/`). Key is required in fake mode too.
- Replay cache (`agentic/replay/`): follow `agent.act` with a locator assertion so it records; commit updated replays (CI reads only).
- Bug bashes: run parallel `e2e explore` charters, then prove findings with a `repro`-tagged test (Vite dev compilation can look like a dead link). `agentic-e2e.yml` logs exploration findings as warnings.

## Canary, protected staging, and triage

- **Production canary:** `PROD_SUPABASE_ANON_KEY=... PROD_CANARY_EMAIL=... PROD_CANARY_PASSWORD=... npx playwright test --config=playwright.production.config.ts` (checks live site, CORS, `ai` 401, Settings Pro check, plus 2 Haiku calls unless `CANARY_AI_REQUESTS=false`; captures off).
- **Protected staging:** `CI=1 PORT=18080 PLAYWRIGHT_BASE_URL=http://127.0.0.1:18080 STAGING_SUPABASE_URL=... STAGING_SUPABASE_ANON_KEY=... STAGING_DEMO_CODE=... npm run test:e2e:staging`. Must use port `18080` (staging CORS), requires all 3 vars, refuses prod, cleans up `E2E staging debate ` debates, disables captures (never upload local `error-context.md`).
- **Manual checks without Supabase:** build to `/tmp/<name>` (`VITE_SUPABASE_ENV=staging npx vite build --outDir /tmp/<name>`) + `vite preview` (abort `supabase.co` in Playwright; `/_vercel/*` `Unexpected token '<'` is expected locally). Run one Edge Function via `DENO_SERVE_ADDRESS=tcp:127.0.0.1:<port> SUPABASE_URL=<fake> SUPABASE_SERVICE_ROLE_KEY=test deno run --allow-net --allow-env --allow-read supabase/functions/<name>/index.ts`.
- **CI failures:** `npm run ci:failures [-- <pr|run-id>]` prints failed steps and Playwright `error-context.md` dialogs into `.ci-failures/`. `main` has no branch protection rulesets — inspect PR checks before merging.
