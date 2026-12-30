<p align="center">
  <img src="public/icon-192.png" alt="DebateOwl logo" width="96" height="96">
</p>

<h1 align="center">DebateOwl</h1>

<p align="center">
  AI debate prep and practice for competitive debaters.<br>
  <a href="https://debateowl.com"><strong>debateowl.com</strong></a>
</p>

<p align="center">
  <img src="docs/images/home-desktop.jpg" alt="The DebateOwl home page with a generated case for the motion 'Should schools ban phones?'" width="860">
</p>

DebateOwl helps students prepare and practise motions. Everything attaches to a Current Debate (cases, brainstorms, factoids, flowcharts, attacks, streaming Ask coach, Crossfire, and timed Sparring rounds with optional voice), plus a free [debate timer](https://debateowl.com/tools/debate-timer). Interface and AI output run in English, Spanish, and Hungarian.

This repository is the source code of [debateowl.com](https://debateowl.com). It is source-available, not open source: see [License](#license).

<p align="center">
  <img src="docs/images/timer-desktop.jpg" alt="The free DebateOwl debate timer set to Public Forum" width="560">
  &nbsp;
  <img src="docs/images/home-mobile.jpg" alt="DebateOwl on a phone" width="200">
</p>

## Tech stack

- **Client:** React 18, TypeScript, Vite, Tailwind CSS 4, Zustand, TanStack Query, PWA.
- **Backend:** Supabase (Postgres with RLS, Auth, Deno Edge Functions).
- **Providers & hosting:** OpenRouter (models), Exa (web research), ElevenLabs (voice), Stripe (billing), Vercel (web app). All provider calls run in Edge Functions, never in the browser.

## Run it yourself

Personal, non-commercial local use requires Node.js 22, npm, Docker, and your own AI provider keys.

```bash
git clone https://github.com/Programcode/DebateOwl.git
cd DebateOwl
npm ci

# 1. Start local Supabase (applies supabase/migrations/) and note API URL + anon key
npx supabase start
npx supabase status

# 2. Configure Edge Function keys and serve them
cat > supabase/functions/.env <<'EOF'
OPENROUTER_API_KEY=your-openrouter-key
EXA_API_KEY=your-exa-key
EOF
npx supabase functions serve --env-file supabase/functions/.env

# 3. Start the client against the local stack (in another terminal)
VITE_LOCAL_PREVIEW=true \
VITE_LOCAL_SUPABASE_URL=http://127.0.0.1:54321 \
VITE_LOCAL_SUPABASE_ANON_KEY=<anon key from step 1> \
npm run dev
```

Open <http://localhost:8080> and sign in with an email code from Mailpit (URL printed by `npx supabase status`, usually <http://127.0.0.1:54324>). Always set `VITE_LOCAL_PREVIEW=true`: without it, `npm run dev` connects to the hosted production Supabase project. Stop the stack with `npx supabase stop`.

## Development

```bash
npm run lint
npm run typecheck
npm test               # Vitest policy guards (~2 s)
npm run test:edge      # Deno Edge Function tests (Deno 2)
npm run build
```

See [`docs/README.md`](docs/README.md) for [architecture](docs/architecture.md), [development](docs/development.md), [testing](docs/testing.md), [operations](docs/operations.md), [coding standards](CODING_STANDARDS.md), and [`supabase/README.md`](supabase/README.md).

## License

DebateOwl is licensed under the [PolyForm Strict License 1.0.0](https://polyformproject.org/licenses/strict/1.0.0) with additional limitations. The [LICENSE](LICENSE) file is binding. In short:

- **You may** read the code and run it on your own computer for personal, non-commercial use.
- **You may not** host it for others, sell it, redistribute copies, modify it, or publish your own version.
- **You may not** use the DebateOwl name, logo, or owl mascot for anything else.

For school or organisational use, contact [hello@debateowl.com](mailto:hello@debateowl.com). Third-party packages, fonts, and fixtures keep their own licenses.

## Security and contributing

Report vulnerabilities privately via [SECURITY.md](SECURITY.md). Bug reports and ideas are welcome as [issues](https://github.com/Programcode/DebateOwl/issues); the project does not accept outside pull requests at the moment.

Copyright © 2026 Ádám Gáborjáni.
