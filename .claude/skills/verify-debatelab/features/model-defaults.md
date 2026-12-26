# Model defaults and the model selector

Every AI tool has a model selector. Basic accounts can pick Claude Haiku 5.5 or GPT-6 Luna; everything else is Pro. A new Pro account starts every tool on Claude Opus 5.6, and a Basic (trial) account on Claude Haiku 5.5. Auto Pro runs Claude Sonnet 5.6 and never routes or falls back to Opus. Pro-only models show a `Pro` badge and are disabled for Basic accounts. A setting saved with a retired catalog ID is rewritten on the next load: GPT-5.6 Luna moves to Claude Haiku 5.5, Claude Sonnet 5 and 5.5 and Claude Opus 5 and 5.5 to Claude Opus 5.6, GPT-5.6 Sol and Terra to GPT-6.1 Sol, and DeepSeek V4 Flash and Muse Spark 1.3 to Claude Haiku 5.5. The Edge Functions resolve a retired ID from an older client the same way. A retired Basic ID never resolves to a Pro model. The catalog and defaults live in `supabase/functions/_shared/model-catalog.ts`.

## Sub-features

- `model-pro-default`: a new Pro account's `user_settings.feature_configs` hold `anthropic/claude-opus-5.6` for every tool, the selector shows `Claude Opus 5.6` with `Claude Sonnet 5.6` still enabled, and a Generate run records `model: anthropic/claude-opus-5.6` in `ai_requests`.
- `model-basic-default`: a trial account with no saved settings gets `anthropic/claude-haiku-5.5` everywhere. `Claude Opus 5.6` and `Claude Sonnet 5.6` are disabled options, and a Generate run records Haiku 5.5.
- `model-picker-narrow`: with `Auto Fast` picked, the field shows only the name and test id `model-auto-description` shows its description below, in English and Hungarian at 375 px, with neither cut off.
- `model-retired`: saved `anthropic/claude-sonnet-5.5` configs become `anthropic/claude-opus-5.6` on screen and in `user_settings`.
- `model-retired-basic`: a trial account's saved `meta/muse-spark-1.3-contributor` becomes `anthropic/claude-haiku-5.5`, and the list no longer offers Muse Spark.

## How to get to it (user POV)

- Any tool page, for example `/app/generate`: the combobox named `Select AI model for generate` sits beside the tool's inputs.

## Driving it with verify.sh + Playwright

- No recipe covers these. Which models an account may use is checked on the server in `_shared/model-catalog.test.ts` and `_shared/entitlements.test.ts`.
- Demo sign-in grants Pro. For the Basic path the recipe sets `subscription_tier: "trial"`, a future `trial_ends_at`, clears `grace_period_ends_at` and `daily_limit_override`, and empties `feature_configs`, then reloads so the client re-hydrates as a new trial account.
- End states are read from `user_settings.feature_configs` and `ai_requests.model` through `admin`, and from the fake provider's recorded `model`.

## Gotchas

- Fake mode records the requested model but answers with fake text, and live mode rewrites every chat call to the Claude Haiku 5.5 pin. Neither proves that OpenRouter accepts the Sonnet and Opus 5.6 IDs; that needs a direct OpenRouter call.
- Existing saved choices of a model still in the catalog are kept. Only retired IDs and unsaved settings move to the new defaults. Sonnet 5.5 was the Pro default, so a saved Sonnet 5.5 setting moves to Opus 5.6 even if someone picked it.
