// The pages an answer is written from reach the browser before its first
// word, through the real handler. A page shown early must not be one the
// finished result does not know, and a plain request gets the same body.

for (const [key, value] of Object.entries({
  SUPABASE_URL: "https://supabase.test",
  SUPABASE_ANON_KEY: "test-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  SPARRING_INTEGRITY_SECRET: "test-sparring-secret",
  EXA_API_KEY: "test-exa-key",
  OPENROUTER_API_KEY: "test-openrouter-key",
})) Deno.env.set(key, value);

const { handleRequest } = await import("./index.ts");

const studies = Array.from({ length: 9 }, (_, index) => `https://study${index + 1}.example.edu/paper`);
const page = (url: string) => ({ title: `Page at ${url}`, url, text: `${url} says free lunches help. `.repeat(20), publishedDate: "2026-01-01" });

const TOOLS = {
  attack: { input: { caseText: "Schools should offer free lunches because hungry students cannot learn.", language: "en" }, answer: { weaknesses: [] } },
  brainstorm: { input: { motion: "Schools should offer free lunches", side: "both", language: "en" }, answer: { arguments: [] } },
  factoids: { input: { claim: "Schools should offer free lunches", direction: "for", sourceCount: 5, language: "en" }, answer: { factoids: studies.slice(0, 5).map((url) => ({ shortClaim: "Claim", citation: { url } })) } },
};

type StreamEvent = { event: string; data: Record<string, unknown> };

async function run(feature: keyof typeof TOOLS, urls: string[]): Promise<StreamEvent[]> {
  const { input, answer } = TOOLS[feature];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (request: Request | URL | string, init?: RequestInit) => {
    const url = new URL(request instanceof Request ? request.url : String(request));
    if (url.host === "api.exa.ai") return Response.json({ results: urls.map(page), costDollars: { total: 0 } });
    if (url.pathname === "/auth/v1/user") return Response.json({ id: "user-1", aud: "authenticated" });
    if (url.pathname.endsWith("/user_roles")) return Response.json({ role: "user" });
    if (url.pathname.endsWith("/user_settings")) return Response.json({ subscription_tier: "trial", daily_limit_override: null, trial_ends_at: "2099-01-01T00:00:00.000Z", grace_period_ends_at: null });
    if (url.pathname.endsWith("/subscriptions")) return Response.json([]);
    if (url.pathname.endsWith("/rate_limits")) return Response.json(null);
    if (url.pathname.endsWith("/rpc/consume_ai_quota")) return Response.json([{ allowed: true, current_count: 1 }]);
    if (url.origin === "https://supabase.test") return new Response(null, { status: 201 });
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2, cost: 0 };
    if (JSON.parse(String(init?.body)).stream !== true) {
      return Response.json({ choices: [{ message: { content: '{"queries":[]}' }, finish_reason: "stop" }], usage });
    }
    const chunk = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
    return new Response(
      `${chunk({ choices: [{ delta: { content: JSON.stringify(answer) } }] })}${chunk({ choices: [{ delta: {}, finish_reason: "stop" }] })}${chunk({ choices: [], usage })}data: [DONE]\n\n`,
      { headers: { "Content-Type": "text/event-stream" } },
    );
  }) as typeof fetch;
  try {
    const response = await handleRequest(new Request("http://127.0.0.1/functions/v1/ai", {
      method: "POST",
      headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
      body: JSON.stringify({ feature, model: "auto-fast", input, stream: true }),
    }));
    return (await response.text()).split("\n\n").flatMap((block) => {
      const event = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      return event && data ? [{ event, data: JSON.parse(data) }] : [];
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

for (const feature of ["attack", "brainstorm", "factoids"] as const) {
  Deno.test(`${feature} sends its chosen pages before the first word`, async () => {
    const events = await run(feature, studies);
    const names = events.map((event) => event.event);
    assert(names.filter((name) => name === "sources").length === 1, `events: ${names}`);
    assert(names.indexOf("sources") < names.indexOf("delta"), `the pages came after the text: ${names}`);
    const sent = events.find((event) => event.event === "sources")!.data.sources as Array<Record<string, unknown>>;
    assert(sent.every((source) => Object.keys(source).join() === "title,url"), `more than title and link was sent: ${JSON.stringify(sent[0])}`);
    const result = events.at(-1)!.data as { status: number; body: { discoveredSources: Array<{ url: string }> } };
    assert(result.status === 200 && result.body.discoveredSources.length === 5, `result ${JSON.stringify(result).slice(0, 300)}`);
    const shown = new Set(sent.map((source) => source.url));
    assert(result.body.discoveredSources.every((source) => shown.has(source.url)), "the result has a page the student was not shown");
  });
}
