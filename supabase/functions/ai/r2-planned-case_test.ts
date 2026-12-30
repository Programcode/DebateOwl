import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.19";
import type { NormalizedUsage } from "../_shared/cost.ts";
import { CASE_PLAN_MODEL } from "../_shared/model-catalog.ts";
import type { AIResult, GenerationStream } from "./provider.ts";
import { writePlannedR2Case } from "./r2-planned-case.ts";

const HAIKU = "anthropic/claude-haiku-5.5";
const usage = (cost: number): NormalizedUsage => ({ inputTokens: 100, outputTokens: 10, reportedCostUsd: cost, capCostUsd: cost });
const cents = (usd?: number) => Math.round((usd ?? NaN) * 100);
const rows = (kind: string, count: number) => Array.from({ length: count }, (_, index) => [`${kind} ${index + 1}`, "our reply", "a fact", "KSH, 2026"]);

type Call = (prompt: string, model: string, signal: AbortSignal, stream?: GenerationStream) => Promise<AIResult>;

function request(call: Call, stream?: GenerationStream, signal = new AbortController().signal) {
  return {
    callAI: (model: string, _system: string, messages: Array<{ content: string }>, _effort: string, _cap: string, signal?: AbortSignal, partStream?: GenerationStream) =>
      call(messages.at(-1)!.content, model, signal!, partStream),
    model: HAIKU,
    planSystemPrompt: "PLAN",
    writerSystemPrompt: "WRITER",
    input: { motion: "Ban zoos", side: "con", role: "r2", length: "standard" },
    searchContext: "",
    signal,
    stream,
  };
}

/** What a healthy provider answers: a cent for a writer, four for a plan. */
function reply(prompt: string): AIResult {
  if (prompt.includes("our two arguments ===")) {
    const [first, second] = rows("argument", 2);
    return { output: { first, second, theirs: ["cost"] }, usage: usage(0.04) };
  }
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
  }, stream), async () => assertEquals("billed as a failure", "never")) as AIResult;

  const output = result.output as { contentions: unknown[]; reinforce: unknown[]; closingLine: string; sources: unknown[] };
  assertEquals(claimsOf(result), inOrder);
  assertEquals([output.contentions.length, output.reinforce.length, output.closingLine, output.sources.length], [0, 2, "close", 1]);
  assertEquals([streamed, finished], [["speech"], 1]);
  assertEquals(cents(result.usage?.reportedCostUsd), 17);
  // Anthropic limits how many calls the whole account may have open.
  assertEquals(most, 4);
});

Deno.test("a planned R2 case that fails anywhere is billed once and left to the older way", async () => {
  const failures: Record<string, (prompt: string) => AIResult | undefined> = {
    "a refused plan": (prompt) => { if (prompt.includes("our two arguments ===")) throw new Error("429"); return undefined; },
    "a plan without our arguments": (prompt) => prompt.includes("our two arguments ===") ? { output: { theirs: [] }, usage: usage(0.04) } : undefined,
    "a writer that fails": (prompt) => { if (prompt.includes("1. attack 4")) throw Object.assign(new Error("down"), { usage: usage(0.02) }); return undefined; },
    "a speech without its paragraphs": (prompt) => prompt.includes("(R2) opening") ? { output: { opening: { hook: "hook" } }, usage: usage(0.01) } : undefined,
  };
  const billed: Record<string, number> = {};
  for (const [name, fail] of Object.entries(failures)) {
    let resets = 0;
    const stream = { delta: () => {}, reset: () => resets++, phase: () => {} } as unknown as GenerationStream;
    const result = await writePlannedR2Case(request(async (prompt) => fail(prompt) ?? reply(prompt), stream), async (spent) => {
      billed[name] = cents(spent?.capCostUsd ?? 0);
    });
    // The words on screen belong to a case that will not be finished.
    assertEquals([result, resets], [undefined, 1], name);
  }
  assertEquals(billed, { "a refused plan": 0, "a plan without our arguments": 4, "a writer that fails": 18, "a speech without its paragraphs": 17 });
});

Deno.test("a student who leaves stops a planned R2 case instead of starting another", async () => {
  const student = new AbortController();
  await assertRejects(() => writePlannedR2Case(request(async (prompt, _model, signal) => {
    if (isPlan(prompt)) return reply(prompt);
    student.abort(new Error("left"));
    signal.throwIfAborted();
    return reply(prompt);
  }, undefined, student.signal), async () => assertEquals("billed here", "never")), Error, "left");
});
