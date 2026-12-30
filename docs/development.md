# Development guide

Scripts are owned by [`package.json`](../package.json).

## Worktree and install

Always stay in the active worktree root (`git rev-parse --show-toplevel`); do not switch to `/home/codex/Projects/DebateLab`.

Prerequisites: Node 22 (`.nvmrc`), Deno 2 (`test:edge`), Docker + pinned Supabase CLI 2.121.0 (installed by `npm ci`), Playwright browsers.

```bash
nvm use && npm ci
```

This is an npm workspace (`packages/core` links as `@debatelab/core`); run all scripts from the repo root. In T3 worktrees, use `scripts/dev/install.sh` after `git worktree add` or lockfile changes: it hard-links read-only `node_modules` via `scripts/dev/share-modules.mjs` (~2 s instead of 40 s). Copy a file before editing a dependency in place (`cp f f.tmp && mv -f f.tmp f && chmod u+w f`).

## Dev servers and tailnet previews

- **Trap:** plain `npm run dev` (port `8080`) talks to the **production** Supabase project (`src/lib/supabase/env.ts`). Never sign in or test against it.
- **Tailnet staging preview** (uncommitted changes, no Vercel deploy spent):
  ```bash
  npm run dev:preview -- --port 9201 --strictPort
  ```
  Binds `127.0.0.1`, sets `VITE_STAGING_PREVIEW=true`, accepts `*.ts.net`, and proxies `/__staging-supabase` same-origin so CORS needs no preview entries.
  **Port rule:** publish on tailnet HTTPS port `9100-9199` (`tailnet-preview` uses `9100-9149`) because Staging Auth allows redirects only to `https://codex-remote.tailab0ab3.ts.net:91*/**`. Use staging accounts/codes only.
- **Client env vars:** never put server secrets in `VITE_*`. Optional public vars: `VITE_SENTRY_DSN`, `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST`, `VITE_DEMO_ENABLED`, `VITE_TURNSTILE_SITE_KEY` (the last two enable the `/ai-debate` mini round; also needs server `DEMO_ENABLED=true`). Production builds also read `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` for hidden source map upload.

## Local Supabase slots and heavy lock

`scripts/dev/db-gate.sh` and `.claude/skills/verify-debatelab/bin/verify.sh` share two local Supabase slots across worktrees ([`scripts/dev/lib/slot.sh`](../scripts/dev/lib/slot.sh)):

- **Slot 1:** API `24321`, DB `24322`, app `18081`, fake provider `18090`, collab `12345`, Docker subnet `10.254.231.0/24`.
- **Slot 2:** +100 to all ports, fake provider `debatelab-fake-openrouter-s2`, subnet `10.254.232.0/24`.
- Subnets are reserved to avoid overlapping the Pi's Tailscale route (`192.168.0.0/20`). `DEBATELAB_STACK_SLOTS=1` restricts to slot 1. Stale locks (>120 s or dead PID) reclaim automatically via Python 3 kernel locks; leave persistent `.guard` files in place. Always stop the stack you started, including after failures.
- Memory-heavy jobs (`npm run verify` build, full gate browser phase, Expo export) share one machine lock via `bash scripts/dev/heavy.sh` (skipped in CI or without `flock`).

### Private Docker-free database per agent

When multiple agents need DB/migration/pgTAP checks without waiting for a slot, use [`scripts/agent-stack.sh`](../scripts/agent-stack.sh) (experimental native stack engine, ~20 s cold start, no shared ports):

```bash
scripts/agent-stack.sh --name my-task start    # applies migrations; prints API_URL and DB_URL
scripts/agent-stack.sh --name my-task test     # pgTAP + concurrency scripts (npm run test:db)
scripts/agent-stack.sh --name my-task psql -c 'select 1'
scripts/agent-stack.sh --name my-task advisors # Supabase security advisors
scripts/agent-stack.sh --name my-task reset
scripts/agent-stack.sh --name my-task serve fn.env
scripts/agent-stack.sh --name my-task destroy  # always run when done
```

`start`, `db-gate.sh`, and `verify.sh up` refuse to run with <8 GB free disk (`DEBATELAB_MIN_FREE_GB` overrides); `destroy` keeps the shared 1.6 GB cache in `~/.supabase/cache/stack`. The script uses an overlay under `~/.cache/debatelab-stacks/` that drops the magic-link email template block. Full-stack browser journeys still need `scripts/dev/db-gate.sh`.

## Browser runs and troubleshooting

- Run Playwright on a worktree-unique port (`reuseExistingServer: false`):
  ```bash
  P=$(bash scripts/dev/e2e-port.sh) && CI=1 PORT=$P PLAYWRIGHT_BASE_URL=http://127.0.0.1:$P npm run test:e2e
  ```
- **`ERR_NETWORK_CHANGED` in Chromium:** caused by another Docker container starting/stopping mid-test. `verify.sh`, `npm run verify`, and `db-gate.sh` guard against it; for direct Playwright runs, prefix with `python3 scripts/dev/lib/steady-network.py`.
- **Collaboration service** (hidden Workspace): `npm run test:collaboration`. Never runs in production.
