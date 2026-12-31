// Factoids through the real handler and its live stream: the student gets the
// cards asked for, only from pages that were read, and paid work is counted.

for (const [key, value] of Object.entries({
  SUPABASE_URL: "https://supabase.test",
  SUPABASE_ANON_KEY: "test-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  SPARRING_INTEGRITY_SECRET: "test-sparring-secret",
  EXA_API_KEY: "test-exa-key",
  OPENROUTER_API_KEY: "test-openrouter-key",
})) Deno.env.set(key, value);

const { handleRequest } = await import("./index.ts");

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

type Card = { citation: { url: string; verified: string }; keyFigure: string };
type Body = { output: { factoids: Card[]; warnings: string[] }; charged?: boolean };
type Reply = Response | Record<string, unknown>;

const page = (index: number) => ({
  title: `University study number ${index} of school lunches`,
  url: `https://study${index}.example.edu/paper`,
  text: `Study ${index}. Pupils who ate a free lunch scored ${index}7 points higher. ${"Free school lunches and results in 2026. ".repeat(20)}`,
  publishedDate: "2026-01-01",
});
const card = (url: string, keyFigure: string) => ({
  shortClaim: `Claim from ${url}`, keyFigure, context: "Context", limitations: "Limits", howToUse: "Use",
  citation: { title: "T", publisher: "P", date: "2026", url, verified: "unverified" }, relevanceScore: 80,
});
const pagesIn = (prompt: string) => [...prompt.matchAll(/--- From: .*? \((\S+)\) ---/g)].map((match) => match[1]);
/** A writer that does as it is told: one card for each page it was given. */
const obedient = (prompt: string): Reply => ({
  factoids: pagesIn(prompt).map((url) => card(url, `${url} scored higher`)), searchSuggestions: ["next"], warnings: [], verificationStatus: "complete",
});
const busy = () => Response.json({ error: { message: "busy" } }, { status: 429 });

async function run(options: { pages: number; sourceCount: number; model?: string; effort?: string; writer?: (prompt: string, call: number) => Reply }) {
  const prompts: string[] = [];
  const efforts: string[] = [];
  const usageRows: Array<Record<string, unknown>> = [];
  const stored: Array<Record<string, unknown>> = [];
  let refunds = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const path = url.pathname;
    if (url.origin === "https://supabase.test") {
      if (path === "/auth/v1/user") return Response.json({ id: "user-1", aud: "authenticated" });
      if (path.endsWith("/user_roles")) return Response.json({ role: "user" });
      if (path.endsWith("/user_settings")) return Response.json({ subscription_tier: "pro", daily_limit_override: null, trial_ends_at: null, grace_period_ends_at: null });
      if (path.endsWith("/subscriptions")) return Response.json([{ status: "active", current_period_end: "2099-01-01T00:00:00.000Z" }]);
      if (path.endsWith("/rate_limits")) return Response.json(null);
      if (path.endsWith("/rpc/consume_ai_quota")) return Response.json([{ allowed: true, current_count: 1 }]);
      if (path.endsWith("/rpc/refund_daily_quota")) {
        refunds += 1;
        return Response.json(0);
      }
      if (path.endsWith("/ai_requests")) usageRows.push(JSON.parse(String(init?.body)));
      else if (path.endsWith("/ai_run_results")) stored.push(JSON.parse(String(init?.body)));
      else throw new Error(`Unexpected database request: ${url}`);
      return new Response(null, { status: 201 });
    }
    if (url.host === "api.exa.ai") {
      return Response.json({ results: Array.from({ length: options.pages }, (_, index) => page(index + 1)), costDollars: { total: 0 } });
    }
    const body = JSON.parse(String(init?.body));
    const usage = { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110, cost: 0.01 };
    if (body.response_format?.json_schema) return Response.json({ choices: [{ message: { content: '{"queries":[]}' }, finish_reason: "stop" }], usage: { ...usage, cost: 0 } });
    const prompt = String(body.messages.at(-1).content);
    prompts.push(prompt);
    efforts.push(body.reasoning.effort);
    const reply = (options.writer ?? obedient)(prompt, prompts.length);
    if (reply instanceof Response) return reply;
    const frames = [{ choices: [{ delta: { content: JSON.stringify(reply) } }] }, { choices: [{ delta: {}, finish_reason: "stop" }], usage }];
    return new Response(`${frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join("")}data: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
  }) as typeof fetch;
  try {
    const response = await handleRequest(new Request("http://127.0.0.1/functions/v1/ai", {
      method: "POST",
      headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
      body: JSON.stringify({
        feature: "factoids", model: options.model ?? "auto-fast", reasoningEffort: options.effort ?? "low", stream: true, resultKey: "run-1",
        input: { claim: "Schools should offer free lunches", direction: "for", sourceType: "any", sourceCount: options.sourceCount, language: "en" },
      }),
    }));
    const events = (await response.text()).split("\n\n");
    const data = (name: string) => events.filter((event) => event.startsWith(`event: ${name}\n`)).map((event) => JSON.parse(event.slice(event.indexOf("data: ") + 6)));
    const { status, body } = data("result")[0] as { status: number; body: Body };
    const streamed: Card[] = status === 200 ? JSON.parse(data("delta").map((delta) => delta.text).join("")).factoids : [];
    return { status, body, streamed, prompts, efforts, usageRows, refunds, stored };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

const urls = (cards: Card[]) => cards.map((item) => item.citation.url).join(" ");

Deno.test("Factoids returns the cards asked for, verified, in the order they were shown", async () => {
  for (const sourceCount of [3, 15]) {
    const { body, streamed, prompts, efforts, stored } = await run({ pages: 20, sourceCount });
    const cards = body.output.factoids;
    assert(cards.length === sourceCount, `asked for ${sourceCount}, got ${cards.length}`);
    assert(cards.every((item) => item.citation.verified === "verified"), "an unverified card came back");
    assert(new Set(cards.map((item) => item.citation.url)).size === sourceCount, "a page was used twice while others were left");
    assert(urls(streamed) === urls(cards), "the cards on screen changed when the answer finished");
    assert(prompts.length <= 4 && efforts.every((effort) => effort === "low"), `${prompts.length} calls at ${efforts}`);
    assert(JSON.stringify(stored.at(-1)).includes(cards.at(-1)!.citation.url), "the finished answer was not stored for a dropped connection");
  }
});

Deno.test("Factoids keeps a Pro student's model and effort", async () => {
  const { body, efforts } = await run({ pages: 10, sourceCount: 5, model: "anthropic/claude-opus-5.6", effort: "medium" });
  assert(efforts.every((effort) => effort === "medium") && body.output.factoids.length === 5, `${body.output.factoids.length} cards at ${efforts}`);
});

Deno.test("Factoids never repeats a finding, and says when good pages run out", async () => {
  // Three pages for five cards: each page may back two, but this writer gives one finding twice, in other words.
  const twice = (prompt: string) => ({
    factoids: pagesIn(prompt).flatMap((url) => {
      const share = `9${/study(\d)/.exec(url)![1]}%`;
      return [card(url, `${share} of schools kept free lunches in 2026`), card(url, `In 2026, ${share} of the schools stayed`)];
    }),
  });
  const { body } = await run({ pages: 3, sourceCount: 5, writer: twice });
  assert(body.output.factoids.length === 3, `kept ${body.output.factoids.length}`);
  assert(body.output.warnings[0]?.includes("3 of the 5 cards"), `the student was told: ${body.output.warnings[0]}`);
});

Deno.test("Factoids leaves out a card that does not support the statement or falls outside the filters", async () => {
  const rated = (prompt: string) => ({ factoids: pagesIn(prompt).map((url) => ({ ...card(url, `${url} scored`), relevanceScore: url.includes("study1.") ? 45 : 80, fits: !url.includes("study2.") })) });
  const { body } = await run({ pages: 5, sourceCount: 5, writer: rated });
  assert(body.output.factoids.length === 3 && !/study[12]\./.test(urls(body.output.factoids)), `kept ${urls(body.output.factoids)}`);
});

Deno.test("Factoids drops the warnings of a writer that found nothing, when others did", async () => {
  // The last of three writers also writes the notes; here its pages give no card.
  const last = (prompt: string) => prompt.includes("After the factoids, give") ? { factoids: [], warnings: ["No factoid was returned"] } : obedient(prompt);
  const { body } = await run({ pages: 6, sourceCount: 3, writer: last });
  assert(body.output.factoids.length === 3 && body.output.warnings.length === 0, `${body.output.factoids.length} cards, told: ${body.output.warnings}`);
});

Deno.test("Factoids refuses a card from a page it did not read", async () => {
  const { body, streamed } = await run({ pages: 8, sourceCount: 5, writer: () => ({ factoids: [card("https://made-up.example.edu/paper", "99%")] }) });
  assert(body.output.factoids.length === 0 && streamed.length === 0, "a made-up source was shown as evidence");
});

Deno.test("Factoids finishes when one writer is refused, and bills the calls that answered", async () => {
  const { status, body, prompts, usageRows, refunds } = await run({ pages: 5, sourceCount: 5, writer: (prompt, call) => call === 1 ? busy() : obedient(prompt) });
  assert(status === 200 && body.output.factoids.length === 5, `status ${status}, ${body.output?.factoids.length} cards`);
  assert(refunds === 0 && usageRows.length === 1, `${refunds} refunds, ${usageRows.length} usage rows`);
  const tokens = Number(usageRows[0].input_tokens ?? usageRows[0].prompt_tokens);
  assert(tokens >= 100 * (prompts.length - 1), `logged ${tokens} input tokens for ${prompts.length - 1} answered calls`);
});

Deno.test("Factoids gives the use back when every writer is refused", async () => {
  const { status, body, prompts, refunds } = await run({ pages: 8, sourceCount: 5, writer: busy });
  assert(status === 503 && body.charged === false && refunds === 1, `status ${status}, charged ${body.charged}, ${refunds} refunds`);
  assert(prompts.length === 5, `${prompts.length} calls while the provider was busy`);
});
