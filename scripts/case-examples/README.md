# Debate case examples: raw output

Unedited case outputs rendered to `public/debate-case-example/index.html` by [`scripts/seo_case_example.py`](../seo_case_example.py) via [`scripts/generate_seo_content.py`](../generate_seo_content.py):

- `bp-en.json` (British Parliamentary, pro, EN)
- `policy-en.json` (Policy, con, EN)
- `classroom-hu.json` (Classroom, pro, HU)

Never hand-edit the raw case JSONs. Page copy belongs in `seo_case_example.py`; post-generation source-link replacements and inline `[correction: ...]` markers belong in [`corrections.json`](corrections.json). `seo_case_example.py` fails the build if a `corrections.json` target no longer appears exactly once in the raw file, preventing stale corrections after regeneration.

## Regenerating

Uses [`recipes/case-examples.spec.ts`](../../.claude/skills/verify-debatelab/recipes/case-examples.spec.ts) on the live [`verify-debatelab`](../../.claude/skills/verify-debatelab/SKILL.md) stack (costs real money; needs owner approval):

```bash
H=.claude/skills/verify-debatelab/bin/verify.sh
VERIFY_LIVE_MODEL=anthropic/claude-sonnet-5.5 $H up --live --max-calls 120
CASE_EXAMPLES=all $H drive recipes/case-examples --project desktop-chromium
python3 scripts/case-examples/export.py .verify/artifacts/<run>/desktop-chromium/case-example-<id> <id> "<format>" scripts/case-examples
$H down
```

Note that `VERIFY_LIVE_MODEL` also pins the research-query step (Haiku 5.5 in production) to the chosen model, while Jev source-ranking still calls Jev's own model.
