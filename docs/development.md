# Development guide

**Status:** Current. Commands are owned by [`package.json`](../package.json).

## Work in the assigned checkout

Run:

```bash
git rev-parse --show-toplevel
git branch --show-current
git status --short --branch
```

The first command is the active repository root. Stay there. T3 Code works in linked worktrees, not in `/home/codex/Projects/DebateLab`.

Never overwrite unrelated changes. Do not switch to the primary checkout because an old note names it.

## Prerequisites

- Node.js 22.x
- npm and `package-lock.json`
- Deno 2.x for Edge Function tests
- Docker and Supabase CLI 2.121.0, pinned in `package.json` (`npm ci` installs it) for database work
- Playwright browser binaries for browser gates

Install the locked JavaScript tree with the Node version from `.nvmrc`:

```bash
nvm use
npm ci
```

The repository is an npm workspace: `npm ci` at the root installs the web app and every package under `packages/`, and links `@debatelab/core` into `node_modules`. Run every script from the root.

New T3 Code worktrees run [`scripts/dev/install.sh`](../scripts/dev/install.sh) instead; run it yourself after `git worktree add` or a lockfile change. On Linux it hard-links `node_modules` from a snapshot of an earlier `npm ci` for the same lockfile, which takes about 2 seconds instead of 40 and 20 MB instead of 835. In a worktree, `npm ci` and `npm install` also end by linking what they can ([`share-modules.mjs`](../scripts/dev/share-modules.mjs)). The linked files are read-only because every worktree shares them; to edit a dependency in place while debugging, replace the file with a copy first (`cp f f.tmp && mv -f f.tmp f && chmod u+w f`).

## Start the client

```bash
npm run dev
```

[`vite.config.ts`](../vite.config.ts) defaults to port `8080` and maps `@` to `src/`.

For another explicit local port:

```bash
npm run dev -- --host 127.0.0.1 --port 8081
```

Automated browser tests always start a fresh server. `npm run verify` puts it on this worktree's port from `18100-18179` (`bash scripts/dev/e2e-port.sh`); a bare Playwright run falls back to `127.0.0.1:18080`.

## Preview on the tailnet

A plain `npm run dev` talks to the production Supabase project. For anything Adam opens from another device, run the staging preview instead. This local server is not a Vercel deployment. Hosted Vercel previews are opt-in; [operations.md](operations.md#opt-in-previews) has the command.

```bash
npm run dev:preview -- --port 9201 --strictPort
```

`dev:preview` binds to `127.0.0.1` and sets `VITE_STAGING_PREVIEW=true`. In that mode Vite also accepts `*.ts.net` hostnames, so `tailscale serve` can forward to it however it was started. The app is then pinned to staging and calls Supabase at `/__staging-supabase` on its own origin, which Vite proxies to the staging project (see `stagingPreviewProxy` in [`vite.config.ts`](../vite.config.ts)). Requests stay same-origin, so Edge Function CORS lists need no preview entries. The staging strip shows on every page.

Two ports are involved. The dev server listens locally on a port in `9200-9299`. The `tailnet-preview` skill publishes it on a tailnet HTTPS port in `9100-9149`, and that HTTPS origin is what the browser sees. Staging Auth allows redirects to `https://codex-remote.tailab0ab3.ts.net:91*/**`, so Google sign-in returns to the preview only when the published port starts with `91`. If you run `tailscale serve` by hand, publish on `9100-9199`. Demo codes and email codes must be staging ones: staging has its own users.

## Environment behavior

The checked-in [`.env.example`](../.env.example) contains optional client observability variables:

- `VITE_SENTRY_DSN`
- `VITE_POSTHOG_KEY`
- `VITE_POSTHOG_HOST`

Two more build variables turn on the no-login mini round on `/ai-debate`: `VITE_DEMO_ENABLED=true` and `VITE_TURNSTILE_SITE_KEY` (Cloudflare Turnstile's public site key). Without both, the page shows its static sample round. The `demo-rebuttal` Edge Function has its own `DEMO_ENABLED` switch; see [supabase/README.md](../supabase/README.md#function-groups).

Production builds also read the Sentry build variables `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT`. Local builds leave them unset and skip source map upload. See [operations.md](operations.md#secrets).

The frontend Supabase environment is resolved by [`src/lib/supabase/env.ts`](../src/lib/supabase/env.ts), not by those variables. Public browser configuration is distinct from server secrets.

Never put service-role keys, AI provider keys, Stripe secrets, webhook secrets, demo-code peppers, or integrity secrets in Vite variables. Any `VITE_*` value can reach the browser bundle.

## Client workflow

The main entry points are:

- [`src/main.tsx`](../src/main.tsx) for startup and platform integration.
- [`src/App.tsx`](../src/App.tsx) for routes and top-level providers.
- `src/pages/` for route-level composition.
- `src/components/features/` for feature UI.
- `src/lib/stores/` for state and Supabase hydration.
- [`src/lib/ai/client.ts`](../src/lib/ai/client.ts) for AI requests.
- `packages/core/src/ai/schemas/` for response validation.

Platform-neutral code shared with the iOS app lives in [`packages/core/`](../packages/core/README.md). It mirrors `src/lib/` paths, and each old path re-exports it, so web code keeps importing `@/lib/...`. To add a module, put it under `packages/core/src/`, import siblings by relative path, leave a re-export at the old `src/lib/` path if web code used it, and follow the package's no-DOM rule. The stores, the AI client, and the i18n catalogs stay in `src/` for now.

Follow existing functional React, Zustand, Zod, and shadcn/Radix patterns. Reuse current helpers before adding another abstraction.

Prove a change by using it: run the closest Playwright spec or drive it with the `verify-debatelab` skill. There are no unit tests to update ([testing.md](testing.md#guards)). Run lint, type checking, and build before handing work off.

## Collaboration service

The local PostgreSQL-backed Hocuspocus service lives under `services/collaboration/`. It backs the collaborative Workspace, which is hidden and on hold; its routes register only when `VITE_COLLABORATION_URL` is set. Run its focused tests with:

```bash
npm run test:collaboration
```

Start it only with explicit local Supabase values for `COLLABORATION_DATABASE_URL`, `COLLABORATION_PORT`, `COLLABORATION_ALLOWED_ORIGINS`, `SUPABASE_URL`, and `SUPABASE_ANON_KEY`. The service binds loopback, takes one PostgreSQL session advisory lock per loaded document epoch, and closes sessions on access or restore notifications. It is not a production deployment.

## Edge Function workflow

Edge Functions live under [`supabase/functions/`](../supabase/functions/). Shared server code belongs in `_shared` only when at least two functions use the same boundary or policy.

Run native Deno tests with:

```bash
npm run test:edge
```

These tests intentionally use Deno permissions declared in the npm script. Do not broaden permissions just to make a test pass.

Handler authentication remains necessary where [`supabase/config.toml`](../supabase/config.toml) disables gateway JWT verification. See [`../supabase/README.md`](../supabase/README.md) for function groups and auth boundaries.

## Database workflow

Migrations live in [`supabase/migrations/`](../supabase/migrations/) and run in filename order. Database and policy tests live under [`supabase/tests/`](../supabase/tests/).

Use the locking wrapper:

```bash
scripts/dev/db-gate.sh
```

The wrapper and `verify.sh` share two local Supabase slots across worktrees. Slot 1 uses fixed ports (API `24321`, database `24322`, app `18081`, provider `18090`, collaboration `12345`). Slot 2 adds 100 to ports and uses the provider container `debatelab-fake-openrouter-s2`. The authoritative port table is [`scripts/dev/lib/slot.sh`](../scripts/dev/lib/slot.sh). Allocation takes the first free slot or waits up to 600 seconds for either; `DEBATELAB_STACK_SLOTS=1` restricts it to slot 1. Supabase containers and networks are named per worktree. The helper reserves subnets `10.254.231.0/24` and `10.254.232.0/24` for slots 1 and 2, avoiding the Pi's Tailscale route that overlaps Docker's next default `192.168.0.0/20` network. It labels each project network so Supabase cleanup removes it. An existing network on a different subnet is refused; stop its owning stack before retrying. An empty network another worktree left on the slot's subnet is removed automatically; one that still has containers is refused. A plain lock file, a dead owner, or a directory without a PID older than 120 seconds is reclaimed automatically. Lock operations require Python 3 and use only its standard library. A persistent `.guard` file serializes recovery and PID publication with a kernel file lock; the file itself never holds a slot, and process death releases the kernel lock. Leave guard files in place so every caller locks the same inode. Use separate worktrees, and use the wrapper rather than starting Supabase directly when another task may be active. The task that starts a stack stops it before finishing, including after failures.

Memory-heavy jobs share one machine-wide lock. `npm run verify` wraps its build in [`scripts/dev/heavy.sh`](../scripts/dev/heavy.sh), and the full database gate wraps its browser phase. Use `bash scripts/dev/heavy.sh npx expo export` for a local Expo export too. The helper skips locking when `CI` is set or `flock` is unavailable. It serializes these jobs without preventing two database stacks from running.

### A private database per agent

When several agents need a database at once, each can run its own Docker-free project with [`scripts/agent-stack.sh`](../scripts/agent-stack.sh). It uses the Supabase CLI's experimental stack engine (CLI 2.121 or newer) on the native runtime: no lock, no shared ports, and a cold start of about 20 seconds.

```bash
scripts/agent-stack.sh --name my-task start    # applies every migration; prints API_URL and DB_URL
scripts/agent-stack.sh --name my-task test     # what npm run test:db runs: pgTAP and the concurrency scripts
scripts/agent-stack.sh --name my-task psql -c 'select 1'
scripts/agent-stack.sh --name my-task advisors # Supabase security advisors
scripts/agent-stack.sh --name my-task reset    # re-apply migrations after editing them
scripts/agent-stack.sh --name my-task serve fn.env  # Edge Functions with fn.env's variables (foreground)
scripts/agent-stack.sh --name my-task destroy  # always, including after failures
```

`start`, `db-gate.sh` and `verify.sh up` refuse to run with under 8 GB of free disk, because a cold start downloads gigabytes. The message says what to clear; `DEBATELAB_MIN_FREE_GB` changes the limit. `destroy` keeps the 1.6 GB of downloaded services in `~/.supabase/cache/stack`, which every agent stack shares.

Ports are assigned by the CLI; read them from the env file `start` prints. The stack cannot serve the magic-link email template, so the script runs the project from an overlay directory under `~/.cache/debatelab-stacks/` that drops that block and symlinks everything else. Use it for migrations, pgTAP, the concurrency scripts and RLS queries. The full-stack browser journeys still need `scripts/dev/db-gate.sh`, which is also what CI runs.

Never point local tests at staging or production. Never apply a migration to an unverified project.

## Browser workflow

[`playwright.config.ts`](../playwright.config.ts) starts Vite on an isolated port and refuses to reuse an existing server.

```bash
P=$(bash scripts/dev/e2e-port.sh) && CI=1 PORT=$P PLAYWRIGHT_BASE_URL=http://127.0.0.1:$P npm run test:e2e
```

Failure artifacts go to ignored `test-results/` and `playwright-report/`. Protected staging disables traces, screenshots, and video.

Read [testing.md](testing.md) before running WebKit or staging.

Agentic tests (`agentic/*.e2e.ts`, the e2e runner) drive the verification stack, never a dev server you started. Run them with `.claude/skills/verify-debatelab/bin/verify.sh e2e run` after `verify.sh up`. See [testing.md](testing.md#agentic-browser-tests).

## Documentation workflow

Run:

```bash
npm run docs:check
```

The checker includes new Markdown by default. It validates supported local link forms and rejects actionable retired checkout paths. It does not validate remote URLs, Markdown syntax, or heading fragments.

When a command or boundary changes, update the focused document that owns it. Avoid duplicating source trees, schema listings, dependency catalogs, or model lists.

## Troubleshooting

### The wrong repository path appears

Run `git rev-parse --show-toplevel`. Use that result. Do not trust a copied `cd` command over the current worktree.

### Port 8080 is busy

Choose a free explicit development port. Do not point browser automation at an unrelated server.

### Browser tests attach to old state

Use the required `CI=1`, `PORT`, and `PLAYWRIGHT_BASE_URL` values. Playwright sets `reuseExistingServer: false`.

### Browser tests fail with `ERR_NETWORK_CHANGED`

Another Docker container started or stopped while Chrome was loading the page. `verify.sh drive`, `npm run verify` and the full database gate already guard against it. When you run Playwright directly, put `python3 scripts/dev/lib/steady-network.py` in front of the command.

### Local Supabase will not start

Check whether another worktree owns the default containers or ports. Coordinate and stop the existing local stack rather than deleting containers blindly.

### Authentication works in one environment only

Check the active client environment and environment-specific browser storage. Do not copy production sessions into staging or alter server authorization to hide a client configuration error.

### A staging test is missing

All three staging values must be present together. Partial configuration is rejected. A disabled or skipped staging workflow is not a pass.
