# Coding standards

Repo-specific rules for writing and reviewing DebateOwl changes. Skip what `lint`, `typecheck`, `npm test`, `npm run test:edge`, and `npm run docs:check` already catch.

## Review checks

- Verify PR claims, scope, and test counts against the final diff.
- Any deletion must show a search covering dynamic imports, string paths, `e2e/`, and `page.evaluate`.
- State when proof used stubs rather than real Auth, database, or live providers.
- Update the owning doc in the same PR ([docs/README.md](docs/README.md)).

## Async work and client state

- Capture target IDs (debate, user, record) when the user acts, before any `await`; never re-read a store after `await`. Respect one-off mode: use `activeDebateId()`, not `currentDebateId`.
- Guard overlapping loads/writes with a counter or request key (`debate-store.ts` pattern). Discard stale responses; supersede in-flight work on new requests or unmount; drop results if the target record changed.
- Undo only the failed optimistic write; never revert a full snapshot over newer writes.
- Key deduplication by stable identity (user ID), not a rotating access token.
- Persisted browser state must store its owner and clear mismatched or missing-owner state on sign-in (never clear the incoming user's data). Validate persisted Zustand state in `merge` (`migrate` runs only on version bumps).
- Pass one `AbortSignal` through every layer (research, Exa, model calls, body reads) and start deadlines before the first `await` (including `getSession()`). Normalize caller aborts to `AbortError`. Give secondary post-result work its own budget so it cannot lose a finished result.

## Trust boundaries, AI, and billing

- Validate full shapes at entry (model output, Edge responses, persisted state, request bodies) before rendering or saving. Map prompt-omitted optional fields to documented empty values.
- Pass every rendered URL through `validateUrl` and store its return value.
- Budget size limits in UTF-8 serialized bytes across the whole payload; values at the limit are allowed. Never silently shorten user input: reject visibly or keep the truncation marker.
- Fail closed: a failed entitlement or quota read is "unknown" (never persist a downgrade or report success on failed I/O). Use `void` on a promise only if it cannot reject or handles its own user-visible error.
- Visible controls and privacy disclosures must change the request or deterministic post-processing; tier defaults must reach every fallback path.
- Record every billable provider call (retries, repairs, research sub-calls, cache-only usage). Errored or incomplete streams record observed usage with null cost.
- Keep one copy of shared contracts; if a config must exist twice (such as CSP lists), add a guard test comparing them.

## Database and migrations

- `CHECK` passes on `NULL`: test nullable columns with `IS NOT NULL` in branches that require them.
- Grant required Data API privileges alongside RLS; narrow grants only after checking every client path.
- Check every `-- squawk-ignore` against production table size. Put `CREATE INDEX CONCURRENTLY` in its own migration file.
- Compare timestamps on Postgres's clock or counters, never Edge Function time vs Postgres time.
- Never delete user data as a migration side effect: put destructive cleanup in a function or `supabase/proposed/`, run separately with explicit authorization and a documented restore path.
- Use `createClient<Database>(...)` without `unknown` casts. Service-role queries always filter by the bearer-validated user ID, never an ID from the request body.

## CI, secrets, SSRF, and telemetry

- Justify workflow permissions beyond `contents: read`. Gate secret-bearing jobs to `github.ref == 'refs/heads/main'` (dispatch) or `workflow_run.event == 'push'` (chained), with the same build gate on manual dispatch.
- Never print tokens/codes, keep test sessions outside CI artifact dirs, restrict real-session suites to loopback, and never derive signing keys from the service-role key.
- User-supplied URL fetches must dial a checked non-private IP on every redirect hop (`supabase/functions/import-source/pinned-fetch.ts`), never re-resolve hostnames. Citation verification (`verifyUrl` in `_shared/research.ts`) must not fetch.
- Telemetry goes only through `src/lib/observability.ts` using its closed allowlists; error boundaries report fixed messages, never caught error text.
- Accepted exceptions (changing needs owner approval): branch dispatch of `live-e2e.yml` and `agentic-e2e.yml` gets dedicated low-limit live keys (no PR runs); `prod-canary.yml` gets canary secrets; opt-in production previews share a preview-origin allowlist that can receive demo-session handoffs (prefer staging previews).

## Tests

- Break the code and watch a new test fail. Exercise behavior rather than matching source text; test both sides of every limit (`N` passes, `N+1` fails).
- Wait on finished-state content, not `body` or sleeps. For streams, assert the final event, no error event, and no silent fallback. Route mocks by request content, not call order; derive fixture dates from `Date.now()`.

## UI, language, and accessibility

- Every user-facing string (errors, toasts, aria-labels) uses `t()` across `en`, `es`, `hu`. Store keys/error kinds in state, not English text; pass `count` for plurals; format dates/numbers with `src/lib/date-format.ts`.
- Icon-only controls need `aria-label` (header labels hide below `lg`); repeated row actions include row title; button groups use `role="group"` + `aria-labelledby`; model-output lists use index keys; `shouldReduceMotion` renders a static element.
- Explain rejected input; clear composers only after acceptance; keep confirmation dialogs open while pending (`preventDefault()` on Radix click); open new tabs inside the click handler or show a fallback link; never show both the phone tab bar (below `md`) and header nav (`md`+) at once.

### Glossary

| Concept | English | Spanish | Hungarian |
| --- | --- | --- | --- |
| Crossfire | Crossfire | Interrogatorio | Keresztkérdezés |
| Sparring | Sparring | Sparring | Vitapárbaj |
| Timer | Timer | Cronómetro | Időmérő |
| Case | Case | Caso | Eset (Vitaeset in titles) |
| Ruthless | Ruthless | Despiadado | Kíméletlen |
| School format | School 4-6-6-3 | Formato escolar 4-6-6-3 | Iskolai 4-6-6-3 |
| School roles (Timer spells out R1/R2) | Introductor, R1, R2, Conclusor | Introductor, R1, R2, Conclusor | Bevezető, R1, R2, Záró |
| Sparring sides | Pro, Con | a favor, en contra | Pro, Kontra |
| Competition formats | Public Forum, Lincoln-Douglas, Policy, British Parliamentary, World Schools, Asian Parliamentary | same as English | same as English |
| Load / Loading | Load / Loading | Cargar / Cargando | Megnyitás / Betöltés |
| AI | AI | IA | MI |
