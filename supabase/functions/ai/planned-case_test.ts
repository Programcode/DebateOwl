import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.19";
import type { NormalizedUsage } from "../_shared/cost.ts";
import { CASE_PLAN_MODEL } from "../_shared/model-catalog.ts";
import { writePlannedCase } from "./planned-case.ts";
import type { AIResult, GenerationStream } from "./provider.ts";

const usage = (cost: number): NormalizedUsage => ({ inputTokens: 100, outputTokens: 10, reportedCostUsd: cost, capCostUsd: cost });
const cents = (usd?: number) => Math.round((usd ?? NaN) * 100);
const row = (kind: string, number: number) => [`${kind} ${number}`, "one [bracketed] sentence", "a \"quoted\" fact", "KSH, 2026"];
const plan = { points: [1, 2, 3].map((number) => row("point", number)), answers: [1, 2, 3, 4, 5].map((number) => row("claim", number)) };

type Call = (part: string, model: string, signal: AbortSignal, stream?: GenerationStream) => Promise<AIResult>;

function request(call: Call, stream?: GenerationStream) {
  return {
    callAI: (_provider: string, model: string, _system: string, messages: Array<{ content: string }>, _effort: string, _cap: string, signal?: AbortSignal, partStream?: GenerationStream) =>
      call(messages[0].content, model, signal!, partStream),
    provider: "openrouter" as const,
    model: "anthropic/claude-haiku-5.5",
    planSystemPrompt: "PLAN",
    writerSystemPrompt: "WRITER",
    input: { motion: "Ban zoos", side: "con", role: "r1", length: "standard" },
    searchContext: "",
    signal: new AbortController().signal,
    stream,
  };
}

/** The planned headings a writer was asked for. */
const given = (prompt: string, kind: string) => [...prompt.matchAll(new RegExp(`^\\d+\\. (${kind} \\d)$`, "gm"))].map((match) => match[1]);

Deno.test("a planned case starts writing before the plan ends and keeps each writer to its own part", async () => {
  const events: string[] = [];
  const streamed: string[] = [];
  const stream = { delta: (text) => streamed.push(text), reset: () => {}, phase: () => {}, finished: () => events.push("finished") } as GenerationStream;
  const result = await writePlannedCase(request(async (prompt, model, _signal, partStream) => {
    if (prompt.includes("=== YOUR PLAN ===")) {
      assertEquals(model, CASE_PLAN_MODEL);
      const text = JSON.stringify(plan);
      for (let index = 0; index < text.length; index += 7) {
        partStream!.delta(text.slice(index, index + 7));
        await Promise.resolve();
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
      events.push("plan ended");
      return { output: plan, usage: usage(0.04) };
    }
    const points = given(prompt, "point");
    const claims = given(prompt, "claim");
    events.push([...points, ...claims].join(","));
    if (claims.length) return { output: { counters: claims.map((targetArgument) => ({ targetArgument })), sources: [] }, usage: usage(0.01) };
    partStream?.delta("speech text");
    const opens = prompt.includes("the opening, the closing line");
    return {
      output: {
        ...(opens ? { opening: { hook: "hook" }, closingLine: "close" } : {}),
        // Writes an argument that belongs to the other writer as well.
        contentions: [...points, "someone else's"].map((title) => ({ title })),
        sources: [{ org: "KSH", year: "2026", url: "https://ksh.hu/a" }],
      },
      usage: usage(0.01),
    };
  }, stream));

  const output = result.output as { opening: unknown; closingLine: string; contentions: unknown[]; counters: Array<{ targetArgument: string }>; sources: unknown[] };
  assertEquals(events, ["point 1", "point 2,point 3", "claim 1,claim 2,claim 3", "plan ended", "claim 4,claim 5", "finished"]);
  assertEquals(output.contentions, [{ title: "point 1", id: "1" }, { title: "point 2", id: "2" }, { title: "point 3", id: "3" }]);
  assertEquals(output.counters.map((counter) => counter.targetArgument), ["claim 1", "claim 2", "claim 3", "claim 4", "claim 5"]);
  assertEquals([output.opening, output.closingLine, output.sources.length], [{ hook: "hook" }, "close", 1]);
  // The browser sees the speech, never the plan.
  assertEquals(streamed, ["speech text"]);
  assertEquals(cents(result.usage?.reportedCostUsd), 8);
});

Deno.test("a plan that is too thin or a writer that fails ends the case at once and bills every call", async () => {
  const thin = await assertRejects(() => writePlannedCase(request(async () => ({ output: { ...plan, points: plan.points.slice(1) }, usage: usage(0.04) })))) as { path?: string; usage?: NormalizedUsage };
  assertEquals([thin.path, cents(thin.usage?.capCostUsd)], ["plan.points", 4]);

  const failed = await assertRejects(() => writePlannedCase(request(async (prompt, _model, signal) => {
    if (prompt.includes("=== YOUR PLAN ===")) return { output: plan, usage: usage(0.04) };
    if (given(prompt, "claim").includes("claim 5")) throw Object.assign(new Error("provider down"), { usage: usage(0.02) });
    await new Promise((_, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { usage: usage(0.01) }))));
    throw new Error("unreachable");
  })), Error, "provider down") as Error & { usage?: NormalizedUsage; completedUsage?: NormalizedUsage };
  assertEquals([cents(failed.usage?.capCostUsd), cents(failed.completedUsage?.capCostUsd)], [9, 4]);
});
