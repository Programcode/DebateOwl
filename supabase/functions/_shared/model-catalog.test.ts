import {
  AUTO_FAST,
  AUTO_PRO,
  effectiveReasoningEffort,
  MODEL_CATALOG,
  resolveModel,
} from "./model-catalog.ts";

Deno.test("model catalog marks only the approved Pro entries as Pro-only", () => {
  const basic = new Set([
    "anthropic/claude-haiku-5.5",
    "openai/gpt-6-luna",
  ]);
  for (const entry of MODEL_CATALOG) {
    if (entry.isProOnly === basic.has(entry.id)) throw new Error(`incorrect tier for ${entry.id}`);
  }
});

Deno.test("trial and unsupported Pro reasoning resolve server-side", () => {
  if (effectiveReasoningEffort("openai/gpt-6-luna", "high", false) !== "low") {
    throw new Error("trial request did not force low");
  }
  if (effectiveReasoningEffort("anthropic/claude-opus-5.6", "medium", true) !== "medium") {
    throw new Error("native Pro medium was changed");
  }
  for (const model of ["deepseek/deepseek-v4.1-flash", "deepseek/deepseek-v4-pro-0813", "z-ai/glm-5.3-flash"]) {
    if (effectiveReasoningEffort(model, "medium", true) !== "low") {
      throw new Error(`unsupported Pro medium was not lowered for ${model}`);
    }
  }
});

Deno.test("Auto Fast runs on Haiku for everyone, Auto Pro on Sonnet with Pro only", async () => {
  const { quotaUnitsFor } = await import("./usage-limits.ts");
  if (resolveModel(AUTO_FAST, false).id !== "anthropic/claude-haiku-5.5") throw new Error("Auto Fast is not Haiku");
  if (resolveModel(AUTO_PRO, true).id !== "anthropic/claude-sonnet-5.6") throw new Error("Auto Pro is not Sonnet");
  if (quotaUnitsFor(AUTO_FAST) !== 1 || quotaUnitsFor(AUTO_PRO) !== 2) throw new Error("an Auto choice does not cost what its model costs");
  for (const selection of [AUTO_PRO, "anthropic/claude-opus-5.6"] as const) {
    let refused = false;
    try {
      resolveModel(selection, false);
    } catch (error) {
      refused = error instanceof Error && error.message.includes("Pro");
    }
    if (!refused) throw new Error(`${selection} was accepted without Pro`);
  }
});
