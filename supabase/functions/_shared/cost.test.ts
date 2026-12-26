import {
  calculateRequestCost,
  markIncompleteUsage,
  mergeNormalizedUsage,
  normalizeElevenLabsUsage,
  normalizeExaUsage,
  normalizeOpenRouterUsage,
} from "./cost.ts";

// Shape copied from a staging Claude Haiku 5.5 row that v1 logged as $0.
const BYOK_USAGE = {
  prompt_tokens: 1527,
  completion_tokens: 671,
  cost: 0,
  is_byok: true,
  cost_details: {
    upstream_inference_cost: 0.0004882,
    upstream_inference_prompt_cost: 0.0001527,
    upstream_inference_completions_cost: 0.0003355,
  },
};

Deno.test("BYOK OpenRouter usage without an upstream charge fails closed instead of logging $0", () => {
  const { cost_details: _details, ...withoutUpstream } = BYOK_USAGE;
  const result = calculateRequestCost({
    provider: "openrouter",
    model: "anthropic/claude-haiku-5.5",
    usage: normalizeOpenRouterUsage(withoutUpstream),
  });
  if (result.costUsd !== null) throw new Error(`missing BYOK upstream cost was logged as ${result.costUsd}`);
});

Deno.test("Exa charges merge into the request row next to model usage", () => {
  const search = normalizeExaUsage("search", { requestId: "s1", costDollars: { total: 0.007, search: { neural: 0.007 } } });
  const read = normalizeExaUsage("contents", { requestId: "c1", costDollars: { total: 0.001 } });
  const merged = mergeNormalizedUsage([normalizeOpenRouterUsage(BYOK_USAGE), search, read]);
  const result = calculateRequestCost({ provider: "openrouter", model: "anthropic/claude-haiku-5.5", usage: merged });
  if (Math.abs((result.costUsd ?? -1) - 0.0084882) > 1e-12) throw new Error(`Exa cost missing from total: ${result.costUsd}`);
  if (result.inputTokens !== 1527) throw new Error("Exa usage changed token totals");
  const calls = (result.rawUsage as { calls: Array<Record<string, unknown>> }).calls;
  if (calls[1]?.provider !== "exa" || calls[1]?.endpoint !== "search" || calls[2]?.request_id !== "c1") {
    throw new Error("per-call Exa audit entries were lost");
  }
});

Deno.test("negative provider token counts are dropped, not billed", () => {
  const result = calculateRequestCost({
    provider: "openrouter",
    model: "z-ai/glm-5.3-flash",
    usage: normalizeOpenRouterUsage({ prompt_tokens: -5, completion_tokens: 500, cost: 0.1 }),
  });
  if (result.inputTokens !== null) throw new Error(`negative token count survived: ${result.inputTokens}`);
});

Deno.test("incomplete merged usage keeps observed tokens but fails closed on cost", () => {
  const merged = mergeNormalizedUsage([
    normalizeOpenRouterUsage({ prompt_tokens: 1000, completion_tokens: 500, cost: 0.3 }),
    { incomplete: true },
  ]);
  if (!merged?.incomplete) throw new Error("incomplete marker was dropped");
  if (merged.inputTokens !== 1000 || merged.outputTokens !== 500) {
    throw new Error("observed token counts were dropped");
  }

  const result = calculateRequestCost({ provider: "openrouter", model: "z-ai/glm-5.3-flash", usage: merged });
  if (result.costUsd !== null) throw new Error("incomplete usage must not produce a known cost");
  if (result.inputTokens !== 1000 || result.outputTokens !== 500) {
    throw new Error("cost audit lost observed token counts");
  }
});

Deno.test("ElevenLabs cost fails closed for an unlisted model, missing usage, or incomplete work", () => {
  const usage = normalizeElevenLabsUsage({ characters: 100, characterCostHeader: "100", requestId: null });
  const unlisted = calculateRequestCost({ provider: "elevenlabs", model: "eleven_v9", usage });
  if (unlisted.costUsd !== null || unlisted.pricingSourceUrl !== null) throw new Error("an unlisted model was priced");
  if (calculateRequestCost({ provider: "elevenlabs", model: "eleven_v4" }).costUsd !== null) throw new Error("missing usage was priced");
  if (calculateRequestCost({ provider: "elevenlabs", model: "eleven_v4", usage: { incomplete: true } }).costUsd !== null) throw new Error("incomplete work was priced");
});

Deno.test("the weekly cap counts the full charge, BYOK provider charges included", () => {
  // QB-17: a BYOK Claude call costs us the provider's charge even when OpenRouter's fee is 0.
  const byok = normalizeOpenRouterUsage({ ...BYOK_USAGE, cost: 0 });
  const credits = normalizeOpenRouterUsage({ prompt_tokens: 1500, completion_tokens: 600, cost: 0.012, is_byok: false });
  const gpt = normalizeOpenRouterUsage({ prompt_tokens: 1000, completion_tokens: 500, cost: 0.004 });
  const byokCost = calculateRequestCost({ provider: "openrouter", model: "anthropic/claude-opus-5.6", usage: byok });
  if (byokCost.capCostUsd !== byokCost.costUsd || byokCost.costUsd !== 0.0004882) {
    throw new Error(`a BYOK call counted ${byokCost.capCostUsd} toward the cap but cost ${byokCost.costUsd}`);
  }
  if (calculateRequestCost({ provider: "openrouter", model: "anthropic/claude-opus-5.6", usage: credits }).capCostUsd !== 0.012) {
    throw new Error("a credit-billed Claude call did not count");
  }
  const merged = calculateRequestCost({ provider: "openrouter", model: "openai/gpt-6-luna", usage: mergeNormalizedUsage([gpt, byok]) });
  if (Math.abs((merged.capCostUsd ?? -1) - 0.0044882) > 1e-12) throw new Error(`merged cap spend wrong: ${merged.capCostUsd}`);
});

Deno.test("the cap counts the known part of a partly unknown request", () => {
  const known = normalizeOpenRouterUsage({ prompt_tokens: 10, completion_tokens: 10, cost: 0.5 });
  const unknown = normalizeOpenRouterUsage({ prompt_tokens: 10, completion_tokens: 10 });
  const partial = calculateRequestCost({ provider: "openrouter", model: "x", usage: mergeNormalizedUsage([known, unknown]) });
  if (partial.costUsd !== null) throw new Error("a partly unknown request got a full cost");
  if (partial.capCostUsd !== 0.5) throw new Error(`known part missing from the cap: ${partial.capCostUsd}`);
  if (calculateRequestCost({ provider: "openrouter", model: "x", usage: markIncompleteUsage(known) }).capCostUsd !== 0.5) {
    throw new Error("cancelled work dropped its known charge from the cap");
  }
  if (calculateRequestCost({ provider: "openrouter", model: "x", usage: unknown }).capCostUsd !== null) {
    throw new Error("a wholly unknown request got a cap figure");
  }
});
