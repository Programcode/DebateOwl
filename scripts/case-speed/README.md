# Case speed benchmark

Measures case-generation latency and quality by sending [`motions.json`](motions.json) (12 synthetic motions: 8 EN, 3 HU, 1 ES) through the real `ai` handler and live stream with real model calls and a faked DB.

```bash
bench() { .claude/skills/verify-debatelab/bin/verify.sh live-run -- deno run -A --no-lock --config supabase/functions/deno.json scripts/case-speed/bench.ts --out /tmp/case-speed "$@"; }

mkdir -p /tmp/before && git archive origin/main supabase/functions | tar -x -C /tmp/before
bench --label before --functions /tmp/before/supabase/functions
bench --label after
deno run --allow-read scripts/case-speed/check.ts /tmp/case-speed/before /tmp/case-speed/after
deno run --allow-read --allow-write scripts/case-speed/pairs.ts /tmp/case-speed/before /tmp/case-speed/after /tmp/case-speed/blind
```

## Traps and findings

- **Costs real money:** ~$0.10-$0.55 per run plus ~$0.40 Exa searches on the first run (research is recorded and replayed across runs). `--budget` (default $1) caps spend via `spend.jsonl`.
- **Concurrency:** `verify.sh live-run` limits concurrent calls to 4 because production shares the Anthropic account. One planned case already opens 4 writers, so keep `--concurrency 1` or timings include queue wait.
- **Automated checks are insufficient:** `check.ts` catches missing parts, short speeches, leaked drafting, wrong language, and invented figures, not argument quality — use blind pairs from `pairs.ts` to judge quality.
- **Why the planner is Claude Sonnet 5.5:** Sonnet 5.6 reasoned for ~1,200 tokens at low effort (adding ~5-8 s); Haiku plans lost on argument/source quality.
- **Why writers use plain JSON, not strict JSON schema:** strict JSON schema with reasoning off caused stray markup/duplicate sentences in opening hooks.
- **No word limits in planning prompts:** word limits caused Haiku to burn up to 5,000 reasoning tokens counting words.
- R2 (`supabase/functions/ai/r2-case.ts`) and Conclusor use separate flows from `planned-case.ts`.
- **R2 plans are Spanish only:** in blind votes `r2-planned-case.ts` won 8 of 12 in Spanish but lost English 4 of 12 (repeated points, fewer of the other side's arguments covered); Hungarian is not proven. It costs about 3.4x as much per case.
- **Why three small R2 plans, not one:** asked for all 12 answers at once, Sonnet 5.5 reasoned for 12-23 s first; asked for two arguments or six answers, under 1 s.
- **Test a reply shape with streaming on:** streamed Haiku without reasoning broke its JSON in 6 of 32 speeches when some paragraphs lacked a `source` field, and never without streaming.
