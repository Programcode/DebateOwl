# Case speed benchmark

How long a student waits for a generated case, and whether a faster one is still as good. [`bench.ts`](bench.ts) sends [`motions.json`](motions.json) (12 made-up requests: 8 English, 3 Hungarian, 1 Spanish; no user data) through the real `ai` request handler and its live stream, with real model calls. Only the database is faked.

```bash
bench() { .claude/skills/verify-debatelab/bin/verify.sh live-run -- deno run -A --no-lock --config supabase/functions/deno.json scripts/case-speed/bench.ts --out /tmp/case-speed "$@"; }

mkdir -p /tmp/before && git archive origin/main supabase/functions | tar -x -C /tmp/before
bench --label before --functions /tmp/before/supabase/functions
bench --label after
deno run --allow-read scripts/case-speed/check.ts /tmp/case-speed/before /tmp/case-speed/after
deno run --allow-read --allow-write scripts/case-speed/pairs.ts /tmp/case-speed/before /tmp/case-speed/after /tmp/case-speed/blind
```

- **It costs money.** A full run is about $0.10 before and $0.55 after, plus about $0.40 of web searches the first time. `--budget` (default $1) stops it; the folder's `spend.jsonl` adds up every run.
- Web research is recorded once per motion and replayed with its recorded delays, so two versions write from the same sources.
- `verify.sh live-run` holds the keys and lets four model calls run at once, because production shares the Anthropic account's limit. One case already opens four, so the benchmark runs one case at a time; with `--concurrency` above 1 the times include waiting.
- `check.ts` finds missing parts, short speeches, leaked drafting, the wrong language and figures that are not in the research. It cannot judge an argument: it passed a version that blind judges rejected 20 to 0. Read the cases, or give the files `pairs.ts` writes to judges who have not seen the key.

## What was tried, December 2026

Mean seconds for the ten opening, first-speaker and general cases. "Judges" is blind pairs won against the version in production, one or two Claude Opus judges a pair, checking every claim against the research.

| Version | First text | Finished | Judges | Why it went |
| --- | --- | --- | --- | --- |
| In production: Haiku, low effort, one call | 34.2 | 46.1 | | Two thirds of the reply is hidden reasoning |
| Told to think briefly | 25.8 | 39.4 | | Too slow |
| Prompt without the other speakers' rules | 30.0 | 41.8 | | Too slow |
| 3 pages and 5 snippets instead of 5 and 12 | 30.1 | 41.9 | | Too slow |
| Speech and answers side by side | 22.6 | 43.4 | | Each call reasons about the whole case again |
| Reasoning off | 5.7 | 14.6 | | Left out the "If they say..." answers |
| Three Haiku plans, then writing without reasoning | 14.3 | 22.6 | 0 of 20 | Argued for the other side in con cases, leaked drafting |
| The same with the sides spelled out | 14.8 | 22.2 | 1 of 10 | Weak and repeated arguments |
| One Haiku plan | 19.8 | 28.0 | 5 of 10 | Too slow |
| One shorter Haiku plan, the parts started early | 20.0 | 26.5 | 3 of 10 | Too slow, facts lost their scope |
| One Haiku plan that copies the source's sentence | 23.1 | 28.9 | | Slower, and many answers without a source |
| One Sonnet plan, the parts started early | 10.3 | 19.1 | 7 of 10 | Arguments without a source, notes in the text |
| **The same with fuller facts** | **10.9** | **20.9** | **13 of 20** | Shipped |

In the last round the judges counted 17 serious source errors in the shipped version and 19 in production's. Its later changes, naming the output language in each part and asking for figures as people say them, came after a judge found a Spanish case with an English opening. They were checked on repeat runs, not judged again.

Learned on the way:

- Sonnet 5.6 as the planner reasoned for about 1,200 tokens at low effort. On the same four motions the first text took 17.7 s instead of 9.8 and the case 23.5 s instead of 18.1, so the plan stays on Sonnet 5.5. Its cases were not judged.
- Holding a writer to a strict JSON schema while its reasoning is off put stray markup or a second version of the sentence at the end of 5 of 20 opening hooks. As plain JSON it was 0 of 24.
- Word limits in a planning prompt make Haiku count words in its reasoning: up to 5,000 tokens for a plan of 1,200.
- The Conclusor's one call takes about 17 s and did not change.

## R2, December 2026

The same benchmark on 12 made-up R2 requests (6 English, 3 Hungarian, 3 Spanish; "Zoos should be closed" for and against), one run each. Medians, with the range in brackets. "Judges" is blind votes won, two Claude Sonnet 5.6 judges a pair.

| Version | First text | Finished | Cost | Judges | |
| --- | --- | --- | --- | --- | --- |
| Haiku plan, four parts that each reason (`r2-case.ts`) | 41.4 (32.4-78.6) | 53.5 (39.1-119.7) | $0.023 | 10 of 24 | Before |
| One Sonnet plan with all 12 answers, Haiku writers | 8-9 on 3 motions, 23-26 on the 4th | 24-33 and 37-38 | $0.05-0.07 | | The planner reasoned for 16-23 s first on one motion, in 3 of 3 runs |
| **Three short Sonnet plans, Haiku writers (`r2-planned-case.ts`)** | **9.6 (7.8-13.1)** | **25.5 (21.4-35.9)** | **$0.076** | **14 of 24** | Shipped |

The judges counted 59 serious errors in the shipped version and 83 in the one before. It won 6 of 6 votes in Hungarian and 4 of 6 in Spanish, but only 4 of 12 in English, where they missed the wider range of claims.

- Whether Sonnet 5.5 reasons before it plans depends on how much one call asks for. On the same motion and research, a plan with 12 answers took 12-23 s to its first character, whatever the wording. Two arguments, or six answers, took under 1 s.
- A streamed Haiku reply without reasoning broke its JSON in 6 of 32 speeches, always where a paragraph's object ended without the `source` its neighbours have. With that field it was 0 of 32. The same prompts sent without streaming never broke, so test a shape the way production sends it.
