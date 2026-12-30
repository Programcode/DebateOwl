import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.19";
import { FakeTime } from "jsr:@std/testing@1.0.16/time";
import type { NormalizedUsage } from "../_shared/cost.ts";
import { CASE_PLAN_MODEL } from "../_shared/model-catalog.ts";
import { ClaudeProviderUnavailableError } from "../_shared/provider-routing.ts";
import type { AIResult, GenerationStream } from "./provider.ts";
import { PLANNER_QUIET_MS, writePlannedR2Case } from "./r2-planned-case.ts";

const HAIKU = "anthropic/claude-haiku-5.5";
const usage = (cost: number): NormalizedUsage => ({ inputTokens: 100, outputTokens: 10, reportedCostUsd: cost, capCostUsd: cost });
const cents = (usd?: number) => Math.round((usd ?? NaN) * 100);
const rows = (kind: string, count: number) => Array.from({ length: count }, (_, index) => [`${kind} ${index + 1}`, "our reply", "a fact", "KSH, 2026"]);

type Call = (prompt: string, model: string, signal: AbortSignal, stream?: GenerationStream) => Promise<AIResult>;

function request(call: Call, stream?: GenerationStream) {
  return {
    callAI: (model: string, _system: string, messages: Array<{ content: string }>, _effort: string, _cap: string, signal?: AbortSignal, partStream?: GenerationStream) =>
      call(messages.at(-1)!.content, model, signal!, partStream),
    model: HAIKU,
    planSystemPrompt: "PLAN",
    writerSystemPrompt: "WRITER",
    input: { motion: "Ban zoos", side: "con", role: "r2", length: "standard" },
    searchContext: "",
    signal: new AbortController().signal,
    stream,
  };
}

/** What a healthy provider answers: a cent for a writer, four for a plan. */
function reply(prompt: string): AIResult {
  if (prompt.includes("- points: exactly 2")) return { output: { points: rows("argument", 2) }, usage: usage(0.04) };
  if (prompt.includes("=== YOUR PLAN")) return { output: { answers: rows(prompt.includes("attacks on our arguments ===") ? "attack" : "claim", 6) }, usage: usage(0.04) };
  const sources = [{ org: "KSH", year: "2026", url: "https://ksh.hu/a" }];
  const mine = [...prompt.matchAll(/^\d+\. ((?:claim|attack) \d)$/gm)].map((match) => match[1]);
  if (mine.length) return { output: { counters: mine.map((targetArgument) => ({ targetArgument, counterpoint: "answer" })), sources }, usage: usage(0.01) };
  return { output: { opening: { hook: "hook" }, reinforce: rows("argument", 2).map(([argument]) => ({ argument, text: "text" })), closingLine: "close", sources }, usage: usage(0.01) };
}
const isPlan = (prompt: string) => prompt.includes("=== YOUR PLAN");
const inOrder = ["claim", "attack"].flatMap((kind) => rows(kind, 6).map(([heading]) => heading));
const claimsOf = (result: AIResult) => (result.output as { counters: Array<{ targetArgument: string }> }).counters.map((counter) => counter.targetArgument);

Deno.test("a planned R2 case keeps all 12 answers in order, streams only the speech and bills every call", async () => {
  const streamed: string[] = [];
  let open = 0, most = 0, finished = 0;
  const stream = { delta: (text) => streamed.push(text), reset: () => {}, phase: () => {}, finished: () => finished++ } as GenerationStream;
  const result = await writePlannedR2Case(request(async (prompt, model, _signal, partStream) => {
    assertEquals(model, isPlan(prompt) ? CASE_PLAN_MODEL : HAIKU);
    most = Math.max(most, ++open);
    partStream?.delta(isPlan(prompt) ? "plan" : "speech");
    await new Promise((resolve) => setTimeout(resolve, 1));
    open--;
    return reply(prompt);
  }, stream));

  const output = result.output as { contentions: unknown[]; reinforce: unknown[]; closingLine: string; sources: unknown[] };
  assertEquals(claimsOf(result), inOrder);
  assertEquals([output.contentions.length, output.reinforce.length, output.closingLine, output.sources.length], [0, 2, "close", 1]);
  assertEquals([streamed, finished], [["speech"], 1]);
  assertEquals(cents(result.usage?.reportedCostUsd), 17);
  // Anthropic limits how many calls the whole account may have open.
  assertEquals(most, 4);
});

Deno.test("a planner that never answers or a refused call does not fail the case", async () => {
  using time = new FakeTime();
  const planners: string[] = [];
  let refusals = 0;
  const writing = writePlannedR2Case(request(async (prompt, model, signal) => {
    if (isPlan(prompt)) planners.push(model);
    if (prompt.includes("our two arguments ===") && model === CASE_PLAN_MODEL) {
      await new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted"))));
    }
    // One plan and one writer are turned away once each.
    if (prompt.includes("own case ===") && model === CASE_PLAN_MODEL) throw new ClaudeProviderUnavailableError(429);
    if (prompt.includes("1. attack 4") && refusals++ === 0) throw new ClaudeProviderUnavailableError(429);
    return reply(prompt);
  }));
  // Past the planner's silence, then past the refused writer's pause.
  for (const ms of [PLANNER_QUIET_MS, 1_000, 1_000]) await time.tickAsync(ms);
  assertEquals(claimsOf(await writing), inOrder);
  assertEquals([planners.filter((model) => model === HAIKU).length, refusals], [2, 2]);
});

Deno.test("a writer that fails for good stops the others and bills every call", async () => {
  const error = await assertRejects(() => writePlannedR2Case(request(async (prompt, _model, signal) => {
    if (isPlan(prompt)) return reply(prompt);
    if (prompt.includes("1. attack 4")) throw Object.assign(new Error("provider down"), { usage: usage(0.02) });
    await new Promise((_, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { usage: usage(0.01) }))));
    throw new Error("unreachable");
  })), Error, "provider down") as Error & { usage?: NormalizedUsage; completedUsage?: NormalizedUsage };
  // Three plans, the failed writer and the four that were stopped.
  assertEquals([cents(error.usage?.capCostUsd), cents(error.completedUsage?.capCostUsd)], [18, 12]);
});
