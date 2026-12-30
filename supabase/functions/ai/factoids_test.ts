// Factoids through the real handler: only pages that can back a card are
// offered, so the cards the student watched being written are the ones they keep.

for (const [key, value] of Object.entries({
  SUPABASE_URL: "https://supabase.test",
  SUPABASE_ANON_KEY: "test-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  SPARRING_INTEGRITY_SECRET: "test-sparring-secret",
  EXA_API_KEY: "test-exa-key",
  OPENROUTER_API_KEY: "test-openrouter-key",
})) Deno.env.set(key, value);

const { handleRequest } = await import("./index.ts");

const page = (url: string) => ({ title: `Page at ${url}`, url, text: `${url} says free lunches help. `.repeat(20), publishedDate: "2026-01-01" });
const studies = Array.from({ length: 9 }, (_, index) => `https://study${index + 1}.example.edu/paper`);
const blog = "https://www.reddit.com/r/lunches";

/** Runs Factoids for five cards over these pages, with a model that cites every page it was offered. */
async function run(urls: string[]) {
  let prompt = "";
  let offered: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === "api.exa.ai") return Response.json({ results: urls.map(page), costDollars: { total: 0 } });
    if (url.pathname === "/auth/v1/user") return Response.json({ id: "user-1", aud: "authenticated" });
    if (url.pathname.endsWith("/user_roles")) return Response.json({ role: "user" });
    if (url.pathname.endsWith("/user_settings")) return Response.json({ subscription_tier: "trial", daily_limit_override: null, trial_ends_at: "2099-01-01T00:00:00.000Z", grace_period_ends_at: null });
    if (url.pathname.endsWith("/subscriptions")) return Response.json([]);
    if (url.pathname.endsWith("/rate_limits")) return Response.json(null);
    if (url.pathname.endsWith("/rpc/consume_ai_quota")) return Response.json([{ allowed: true, current_count: 1 }]);
    if (url.origin === "https://supabase.test") return new Response(null, { status: 201 });
    const body = JSON.parse(String(init?.body));
    let content = '{"queries":[]}';
    if (!body.response_format?.json_schema) {
      prompt = String(body.messages.at(-1).content);
      offered = urls.filter((candidate) => prompt.includes(candidate));
      content = JSON.stringify({ factoids: offered.map((candidate) => ({ shortClaim: "Claim", citation: { url: candidate } })) });
    }
    return Response.json({ choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2, cost: 0 } });
  }) as typeof fetch;
  try {
    const response = await handleRequest(new Request("http://127.0.0.1/functions/v1/ai", {
      method: "POST",
      headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
      body: JSON.stringify({ feature: "factoids", model: "auto-fast", input: { claim: "Schools should offer free lunches", direction: "for", sourceCount: 5, language: "en" } }),
    }));
    const { output, discoveredSources } = await response.json() as { output: { factoids: Array<{ citation: { url: string; verified: string } }> }; discoveredSources: unknown[] };
    return { prompt, offered, cards: output.factoids, saved: discoveredSources.length };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("Factoids offers the model only pages that can back a card", async () => {
  const { offered, cards, saved } = await run([blog, ...studies]);
  assert(offered.length === 8 && !offered.includes(blog), `offered ${offered}`);
  assert(cards.length === 5 && cards.every((card) => card.citation.verified === "verified"), `kept ${cards.length} of 5 cards`);
  assert(saved === 5, `${saved} pages went to the Library`);
  // With nothing to back a card, the model still gets what the search found, and no card is made of it.
  const weak = await run([blog]);
  assert(weak.offered.length === 1 && weak.cards.length === 0, `offered ${weak.offered}, kept ${weak.cards.length}`);
});
