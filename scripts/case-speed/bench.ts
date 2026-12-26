// Times case generation the way a student waits for it: each motion goes
// through the real `ai` request handler and its live stream, with real model
// calls. Only the database is faked. See README.md.
//
//   .claude/skills/verify-debatelab/bin/verify.sh live-run -- \
//     deno run -A --no-lock --config supabase/functions/deno.json scripts/case-speed/bench.ts \
//     --functions <dir> --out <dir> [--label name] [--ids a,b] [--repeat 1] [--budget 1]
//
// Web research is recorded per motion in <out>/research and replayed with its
// recorded delays, so two versions write from the same sources and only the
// first run pays for the searches.

import { AsyncLocalStorage } from "node:async_hooks";
import { parseArgs } from "jsr:@std/cli@1.0.23/parse-args";

const args = parseArgs(Deno.args, {
  string: ["functions", "out", "label", "ids", "model"],
  default: { functions: "supabase/functions", label: "run", repeat: 1, budget: 1, concurrency: 1, model: "auto-fast" },
});
if (!args.out) {
  console.error("usage: bench.ts --functions <dir> --out <dir> [--label name] [--ids a,b] [--repeat 1] [--budget 1] [--concurrency 1]");
  Deno.exit(2);
}
for (const name of ["OPENROUTER_API_KEY", "EXA_API_KEY"]) {
  if (!Deno.env.get(name)) {
    console.error(`${name} is required; run this through verify.sh live-run`);
    Deno.exit(2);
  }
}
Deno.env.set("SUPABASE_URL", "https://supabase.test");
Deno.env.set("SUPABASE_ANON_KEY", "bench");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "bench");
Deno.env.set("SPARRING_INTEGRITY_SECRET", "bench");

interface ModelCall { startMs: number; endMs: number; input: number; output: number; reasoning: number; finish?: string; reply: string }
interface Run { started: number; calls: ModelCall[]; prompts: unknown[] }

const researchDir = `${args.out}/research`;
const runsDir = `${args.out}/${args.label}`;
await Deno.mkdir(researchDir, { recursive: true });
await Deno.mkdir(runsDir, { recursive: true });

// Every dollar this output folder has spent, across runs.
const ledgerPath = `${args.out}/spend.jsonl`;
let spent = 0;
try {
  for (const line of (await Deno.readTextFile(ledgerPath)).split("\n")) if (line) spent += JSON.parse(line).usd;
} catch { /* first run */ }
function charge(what: string, usd: number) {
  spent += usd;
  Deno.writeTextFileSync(ledgerPath, `${JSON.stringify({ at: new Date().toISOString(), label: args.label, what, usd })}\n`, { append: true });
}

const current = new AsyncLocalStorage<Run>();
const realFetch = globalThis.fetch;
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
const number = (value: unknown) => typeof value === "number" ? value : 0;
// OpenRouter reports a call on DebateOwl's own Anthropic key as cost 0 plus the upstream charge.
interface Usage { cost?: number; is_byok?: boolean; cost_details?: { upstream_inference_cost?: number }; prompt_tokens?: number; completion_tokens?: number; completion_tokens_details?: { reasoning_tokens?: number } }
const usageCost = (usage?: Usage) => number(usage?.cost) + (usage?.is_byok ? number(usage?.cost_details?.upstream_inference_cost) : 0);

function fakeDatabase(url: URL): Response {
  const path = url.pathname;
  if (path === "/auth/v1/user") return json({ id: "bench", aud: "authenticated" });
  if (path.endsWith("/user_roles")) return json({ role: "user" });
  if (path.endsWith("/user_settings")) return json({ subscription_tier: "trial", daily_limit_override: null, trial_ends_at: "2099-01-01T00:00:00.000Z", grace_period_ends_at: null });
  if (path.endsWith("/subscriptions")) return json([]);
  if (path.endsWith("/rate_limits")) return json(null);
  if (path.endsWith("/global_prompts")) return json({ prompt_text: null });
  if (path.endsWith("/rpc/consume_ai_quota")) return json([{ allowed: true, current_count: 1, denied_by: null }]);
  if (path.endsWith("/rpc/refund_daily_quota")) return json(0);
  if (path.endsWith("/ai_requests")) return new Response(null, { status: 201 });
  throw new Error(`Unexpected database request: ${url}`);
}

async function replayed(url: string, init: RequestInit): Promise<Response> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${new URL(url).pathname}\n${init.body}`));
  const path = `${researchDir}/${[...new Uint8Array(digest)].slice(0, 12).map((byte) => byte.toString(16).padStart(2, "0")).join("")}.json`;
  try {
    const saved = JSON.parse(await Deno.readTextFile(path));
    await new Promise((resolve) => setTimeout(resolve, saved.ms));
    return json(saved.body);
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  const started = Date.now();
  const response = await realFetch(url, init);
  if (!response.ok) return response;
  const body = await response.json();
  charge(url.includes("exa.ai") ? "exa" : "research model", url.includes("exa.ai") ? number(body.costDollars?.total) : usageCost(body.usage));
  await Deno.writeTextFile(path, JSON.stringify({ ms: Date.now() - started, body }));
  return json(body);
}

globalThis.fetch = (async (input: Request | URL | string, init: RequestInit = {}) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin === "https://supabase.test") return fakeDatabase(url);
  if (spent >= Number(args.budget)) throw new Error(`Spend limit reached: $${spent.toFixed(3)} of $${args.budget}`);
  const payload = JSON.parse(String(init.body));
  const isResearch = url.hostname === "api.exa.ai" ||
    payload.response_format?.json_schema?.name === "follow_up_queries" ||
    Boolean(payload.questions?.source_0_relevance);
  if (isResearch) return await replayed(url.href, init);

  const run = current.getStore();
  const startMs = Date.now() - (run?.started ?? Date.now());
  const response = await realFetch(url, init);
  if (!response.ok || !response.body) return response;
  // Reads the usage off the reply as it passes. Not `body.tee()`: Deno holds a
  // teed network body back until it ends, which hides the live stream.
  const decoder = new TextDecoder();
  let text = "";
  const record = () => {
    const frames = payload.stream
      ? text.split("\n").filter((line) => line.startsWith("data: {")).map((line) => JSON.parse(line.slice(6)))
      : [JSON.parse(text)];
    const usage = frames.findLast((frame) => frame.usage)?.usage;
    charge(payload.questions ? "source check" : "case", usageCost(usage));
    if (payload.questions) return;
    run?.calls.push({
      startMs,
      endMs: Date.now() - run.started,
      input: number(usage?.prompt_tokens),
      output: number(usage?.completion_tokens),
      reasoning: number(usage?.completion_tokens_details?.reasoning_tokens),
      reply: frames.map((frame) => frame.choices?.[0]?.delta?.content ?? frame.choices?.[0]?.message?.content ?? "").join(""),
      finish: frames.findLast((frame) => frame.choices?.[0]?.finish_reason)?.choices[0].finish_reason,
    });
    run?.prompts.push(payload.messages);
  };
  let recorded = false;
  const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      text += decoder.decode(chunk, { stream: true });
      controller.enqueue(chunk);
      // The handler stops reading at [DONE], so the stream may never flush.
      if (payload.stream && !recorded && text.trimEnd().endsWith("data: [DONE]")) {
        recorded = true;
        record();
      }
    },
    flush() {
      if (!recorded) record();
    },
  }));
  return new Response(body, { status: response.status, headers: response.headers });
}) as typeof fetch;

const quiet = console.log;
console.log = () => {};
const { handleRequest } = await import(new URL("ai/index.ts", `file://${Deno.realPathSync(args.functions)}/`).href);

type Motion = { id: string; motion: string; side: string; role: string; format?: string; length?: string; language?: string };

async function generate(item: Motion) {
  const run: Run = { started: Date.now(), calls: [], prompts: [] };
  return await current.run(run, async () => {
    const response: Response = await handleRequest(new Request("http://127.0.0.1/functions/v1/ai", {
      method: "POST",
      headers: { Authorization: "Bearer bench", "Content-Type": "application/json" },
      body: JSON.stringify({
        feature: "generate",
        model: args.model,
        reasoningEffort: "low",
        stream: true,
        input: { format: "custom", length: "standard", audience: "intermediate", tone: "formal", language: "en", ...item, id: undefined },
      }),
    }));
    if (!response.ok || !response.body) throw new Error(`Request failed (${response.status}): ${await response.text()}`);
    const seconds = () => (Date.now() - run.started) / 1000;
    let buffer = "";
    let draft = "";
    let writing: number | undefined;
    let firstText: number | undefined;
    let result: { status: number; body: { output: unknown } } | undefined;
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk;
      const events = buffer.split("\n\n");
      buffer = events.pop()!;
      for (const event of events) {
        const data = event.split("\n").find((line) => line.startsWith("data: "))?.slice(6);
        if (!data) continue;
        const parsed = JSON.parse(data);
        if (event.startsWith("event: phase") && parsed.phase === "writing") writing ??= seconds();
        if (event.startsWith("event: delta")) {
          draft += parsed.text;
          // The first words the page can show: the opening hook has started.
          if (firstText === undefined && /"hook"\s*:\s*"[^"]/.test(draft)) firstText = seconds();
        }
        if (event.startsWith("event: result")) result = parsed;
      }
    }
    const total = seconds();
    if (result?.status !== 200) throw new Error(`Run failed: ${JSON.stringify(result?.body).slice(0, 300)}`);
    return { ...item, total, firstText, writing, calls: run.calls, case: result.body.output, prompts: run.prompts };
  });
}

const all: Motion[] = JSON.parse(await Deno.readTextFile(new URL("motions.json", import.meta.url)));
const wanted = args.ids?.split(",");
const queue = Array.from({ length: Number(args.repeat) }, (_, index) => index + 1)
  .flatMap((repeat) => all.filter((item) => !wanted || wanted.includes(item.id)).map((item) => ({ item, repeat })));
const results: Array<Awaited<ReturnType<typeof generate>>> = [];
let failed = 0;
const spentBefore = spent;
await Promise.all(Array.from({ length: Number(args.concurrency) }, async () => {
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { item, repeat } = next;
    try {
      const result = await generate(item);
      results.push(result);
      await Deno.writeTextFile(`${runsDir}/${item.id}.${repeat}.json`, JSON.stringify(result, null, 2));
      const sum = (key: "output" | "reasoning") => result.calls.reduce((total, call) => total + call[key], 0);
      quiet(`${item.id.padEnd(24)} text ${result.firstText?.toFixed(1) ?? "-"}s  done ${result.total.toFixed(1)}s  calls ${result.calls.length}  output ${sum("output")} (${sum("reasoning")} reasoning)`);
    } catch (error) {
      failed++;
      quiet(`${item.id.padEnd(24)} FAILED ${error instanceof Error ? error.message : error}`);
    }
  }
}));

const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;
const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
if (results.length) {
  const totals = results.map((result) => result.total);
  const texts = results.flatMap((result) => result.firstText ?? []);
  const output = results.flatMap((result) => result.calls.map((call) => call.output));
  const reasoning = results.flatMap((result) => result.calls.map((call) => call.reasoning));
  quiet(`\n${args.label}: ${results.length} cases, ${failed} failed
first visible text  mean ${mean(texts).toFixed(1)}s  median ${median(texts).toFixed(1)}s
finished            mean ${mean(totals).toFixed(1)}s  median ${median(totals).toFixed(1)}s  slowest ${Math.max(...totals).toFixed(1)}s
reasoning share     ${Math.round(100 * mean(reasoning) / mean(output))}%
spent               $${(spent - spentBefore).toFixed(3)} this run, $${spent.toFixed(3)} in total`);
}
Deno.exit(failed ? 1 : 0);
