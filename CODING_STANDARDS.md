# Coding standards

Repo-specific rules for DebateOwl diffs. Skip what `lint`, `typecheck`, `npm test`, `npm run test:edge`, and `npm run docs:check` already catch.

## Review checks

- Verify PR claims, scope, and test counts against the diff; label stubbed proof; update the owning doc ([docs/README.md](docs/README.md)).
- Deletions require a search across dynamic imports, string paths, `e2e/`, and `page.evaluate`.

## Async work and client state

- Capture target IDs (debate, user, record) before any `await`; never re-read stores after `await`. Use `activeDebateId()`, not `currentDebateId` (respects one-off mode).
- Guard overlapping loads/writes with a counter or request key (`debate-store.ts`). Discard stale responses, supersede in-flight work on new requests or unmount, and drop results if the target changed.
- Undo only the failed optimistic write; never restore a snapshot over newer writes. Deduplicate by user ID, not a rotating token.
- Persisted browser state stores its owner and clears mismatched/missing-owner data on sign-in (never the incoming user's). Validate Zustand state in `merge` (`migrate` runs only on version bumps).
- Pass one `AbortSignal` through all layers (research, Exa, model calls, body reads); start deadlines before the first `await` (`getSession()` included). Normalize caller aborts to `AbortError`; give post-result work its own budget.

## Trust boundaries, AI, and billing

- Validate full shapes at entry (model output, Edge responses, persisted state, request bodies); map prompt-omitted optional fields to documented empty values.
- Pass rendered URLs through `validateUrl` and store its return value.
- Enforce size limits in UTF-8 serialized bytes across the full payload (exact limit passes). Reject oversized user input visibly or keep the truncation marker; never silently shorten it.
- Fail closed: failed entitlement/quota reads are "unknown" (never persist a downgrade or report success on failed I/O). Use `void` only if a promise cannot reject or reports its own user-visible error.
- Visible toggles and privacy disclosures must affect the request or deterministic post-processing; tier defaults must reach every fallback path.
- Record every billable provider call (retries, repairs, research sub-calls, cache-only usage); errored/incomplete streams record observed usage with null cost.
- Keep one copy of shared contracts; duplicated config (such as CSP lists) needs a guard test.

## Database and migrations

- `CHECK` passes on `NULL`: test nullable columns with `IS NOT NULL` where required.
- Grant Data API privileges alongside RLS; narrow grants only after checking every client path.
- Check `-- squawk-ignore` against production table size; put `CREATE INDEX CONCURRENTLY` in its own file.
- Compare times on Postgres's clock or counters, never Edge Function time vs Postgres time.
- Never delete user data in a migration: put cleanup in a function or `supabase/proposed/`, run separately with authorization and a restore path.
- Use `createClient<Database>(...)` without `unknown` casts. Service-role queries filter by the bearer-validated user ID, never a body ID.

## CI, secrets, SSRF, and telemetry

- Justify workflow permissions above `contents: read`. Gate secret-bearing jobs to `github.ref == 'refs/heads/main'` (dispatch) or `workflow_run.event == 'push'` (chained), with the same build gate on dispatch.
- Never print tokens/codes; keep test sessions outside CI artifacts; restrict real-session suites to loopback; never derive signing keys from the service-role key.
- User-URL fetches must dial a checked non-private IP on every redirect hop (`supabase/functions/import-source/pinned-fetch.ts`), never re-resolve hostnames. Citation checks (`verifyUrl` in `_shared/research.ts`) must not fetch.
- Telemetry uses `src/lib/observability.ts` only (closed allowlists); error boundaries report fixed messages, never caught error text.
- Accepted exceptions (owner approval to change): branch dispatch of `live-e2e.yml`/`agentic-e2e.yml` gets dedicated low-limit live keys (no PR runs); `prod-canary.yml` gets canary secrets; opt-in prod previews share a preview-origin allowlist (prefer staging previews).

## Tests

- Watch new tests fail first; exercise behavior instead of matching source text; test both sides of every limit (`N` vs `N+1`).
- Wait on finished-state content, not `body` or sleeps. For streams, assert final event, no error event, and no silent fallback. Route mocks by request content, not call order; compute dates from `Date.now()`.

## UI, language, and accessibility

- Every user-facing string (errors, toasts, aria-labels) uses `t()` across `en`, `es`, `hu`. Store keys/error kinds in state, not English text; pass `count` for plurals; format dates/numbers with `src/lib/date-format.ts`.
- Icon-only controls need `aria-label` (header labels hide below `lg`); repeated row actions include row title; button groups use `role="group"` + `aria-labelledby`; model-output lists use index keys; `shouldReduceMotion` renders a static element.
- Explain rejected input; clear composers only on acceptance; keep confirm dialogs open while pending (`preventDefault()` on Radix click); open new tabs inside click handlers or show a fallback link; never show phone tab bar (`<md`) and header nav (`md+`) together.

### Glossary

| Concept | EN | ES | HU |
| --- | --- | --- | --- |
| Crossfire | Crossfire | Interrogatorio | Keresztkérdezés |
| Sparring | Sparring | Sparring | Vitapárbaj |
| Timer | Timer | Cronómetro | Időmérő |
| Case | Case | Caso | Eset (Vitaeset in titles) |
| Ruthless | Ruthless | Despiadado | Kíméletlen |
| School format | School 4-6-6-3 | Formato escolar 4-6-6-3 | Iskolai 4-6-6-3 |
| School roles (Timer spells out R1/R2) | Introductor, R1, R2, Conclusor | Introductor, R1, R2, Conclusor | Bevezető, R1, R2, Záró |
| Sparring sides | Pro, Con | a favor, en contra | Pro, Kontra |
| Competition formats | Public Forum, Lincoln-Douglas, Policy, British Parliamentary, World Schools, Asian Parliamentary | same | same |
| Load / Loading | Load / Loading | Cargar / Cargando | Megnyitás / Betöltés |
| AI | AI | IA | MI |
