import {
  applyFactoidsVerification,
  buildResearchContext,
  type RankedSearchResult,
  deepResearch,
  emptyResearchContext,
  type ResearchContext,
} from "./research.ts";
import type { NormalizedUsage } from "./cost.ts";

function ctxWith(overrides: Partial<ResearchContext>): ResearchContext {
  return { ...emptyResearchContext(), ...overrides };
}

Deno.test("research keeps every unique snippet in quality order after the full pages", () => {
  const results = Array.from({ length: 14 }, (_, i): RankedSearchResult => ({
    url: `https://example.org/source-${i}`, query: "first", qualityScore: 60 + i,
    sourceType: "news", qualityLabel: "moderate", qualityReasons: [],
  }));
  const rendered = buildResearchContext(ctxWith({
    rankedResults: results,
    searches: [
      { query: "first", results: results.slice(0, 8) },
      { query: "second", results: results.slice(6) },
    ],
    readContent: [{ url: results[13].url!, title: "Full page", content: "Verified evidence" }],
  }));
  const urls = rendered.match(/https:\/\/example\.org\/source-\d+/g) ?? [];
  const expected = results.map((r) => r.url).reverse();
  if (urls.join() !== expected.join()) throw new Error(`Unexpected research sources: ${urls}`);
});

Deno.test("factoid citations pointing at weak fetched sources are downgraded to unverified", () => {
  const research = ctxWith({
    readContent: [
      { url: "https://reddit.com/r/thread", title: "Thread", content: "x", result: { query: "q", sourceType: "social", qualityScore: 10, qualityLabel: "weak", qualityReasons: [] } },
    ],
    verifiedUrls: new Set(["https://reddit.com/r/thread"]),
  });
  const output = {
    factoids: [{ citation: { url: "https://reddit.com/r/thread", verified: "pending" } }],
  };
  applyFactoidsVerification(output, research);
  if (output.factoids[0].citation.verified !== "unverified") throw new Error("quality floor violated: weak source kept verified");
});

Deno.test("factoid citations to unknown urls become unverified", () => {
  const output = { factoids: [{ citation: { url: "https://example.com/made-up", verified: "pending" } }] };
  applyFactoidsVerification(output, emptyResearchContext());
  if (output.factoids[0].citation.verified !== "unverified") throw new Error("unknown url must not be verified");
});

Deno.test("research reports every billed Exa call, none for error statuses, and unknown for unsettled ones", async () => {
  const originalFetch = globalThis.fetch;
  const previousApiKey = Deno.env.get("EXA_API_KEY");
  Deno.env.set("EXA_API_KEY", "test-key");
  const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  }));
  globalThis.fetch = ((input: Request | URL | string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    if (String(input).endsWith("/contents")) {
      const [url] = body.urls as string[];
      if (url.includes("energy.gov")) return Promise.reject(new TypeError("connection reset"));
      return url.includes("gsa.gov")
        ? json({ requestId: "read-ok", results: [{ text: "page" }], costDollars: { total: 0.001 } })
        : json({ error: "upstream" }, 500);
    }
    // The domain-filtered search finds nothing, so research pays for a fallback.
    return Array.isArray(body.includeDomains)
      ? json({ requestId: "filtered", results: [], costDollars: { total: 0.005 } })
      : json({
        requestId: "fallback",
        // Without text, so each page is read in a call of its own.
        results: [
          { title: "Official guidance", url: "https://gsa.gov/policy" },
          { title: "Agency data", url: "https://data.gov/procurement" },
          { title: "Energy procurement", url: "https://energy.gov/procurement" },
        ],
        costDollars: { total: 0.007 },
      });
  }) as typeof fetch;

  const usages: NormalizedUsage[] = [];
  try {
    await deepResearch("federal procurement reform", "United States", {
      model: "test-model",
      reasoningEffort: "low",
      callModel: async () => ({ output: { queries: [] } }),
      onExaUsage: (usage) => usages.push(usage),
    }, {
      maxFollowUpQueries: 0,
      maxUrlsToRead: 3,
      maxSeedQueries: 1,
      overallTimeoutMs: 10_000,
      preferredSourceType: "government",
    });
    const billed = usages.filter((usage) => !usage.incomplete);
    const ids = billed.map((usage) => usage.raw?.request_id).sort();
    if (ids.join(",") !== "fallback,filtered,read-ok") throw new Error(`unexpected billed Exa calls: ${ids.join(",")}`);
    const total = billed.reduce((sum, usage) => sum + (usage.reportedCostUsd ?? 0), 0);
    if (Math.abs(total - 0.013) > 1e-12) throw new Error(`Exa charges did not add up: ${total}`);
    const unsettled = usages.filter((usage) => usage.incomplete);
    if (unsettled.length !== 1 || unsettled[0].raw?.endpoint !== "contents") {
      throw new Error(`the reset page read was not reported as unknown: ${JSON.stringify(unsettled)}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (previousApiKey === undefined) Deno.env.delete("EXA_API_KEY");
    else Deno.env.set("EXA_API_KEY", previousApiKey);
  }
});

Deno.test("research timeout stays bounded and marks accounting incomplete", async () => {
  let finishProvider!: () => void;
  let timeoutMarked = false;
  // A dependency that ignores AbortSignal and answers only after research has
  // returned. Waiting for it would hang this test.
  const provider = new Promise<{ output: unknown }>((resolve) => {
    finishProvider = () => resolve({ output: { queries: [] } });
  });
  await deepResearch("test claim", "", {
    model: "test-model",
    reasoningEffort: "low",
    onTimeout: () => {
      timeoutMarked = true;
    },
    callModel: () => provider,
  }, {
    maxFollowUpQueries: 1,
    maxUrlsToRead: 0,
    maxSeedQueries: 0,
    overallTimeoutMs: 5,
  });
  if (!timeoutMarked) throw new Error("timeout accounting was not marked incomplete");
  // The late answer must stay detached.
  finishProvider();
  await provider;
});

Deno.test("research preserves queries for search while keeping them out of logs", async () => {
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const originalWarn = console.warn;
  const originalKey = Deno.env.get("EXA_API_KEY");
  Deno.env.set("EXA_API_KEY", "test-key");
  const logs: string[] = [];
  const queries: string[] = [];
  console.log = console.warn = (...args: unknown[]) => logs.push(args.join(" "));
  globalThis.fetch = (async (_input: Request | URL | string, init?: RequestInit) => {
    queries.push(JSON.parse(String(init?.body)).query);
    return Response.json({ error: "search unavailable" }, { status: 400 });
  }) as typeof fetch;
  try {
    await deepResearch("PRIVATE_CLAIM", "Global", {
      model: "openai/gpt-6-luna", reasoningEffort: "low",
      callModel: () => Promise.resolve({ output: { queries: ["PRIVATE_FOLLOWUP"] } }),
    }, { maxSeedQueries: 1, maxFollowUpQueries: 1, maxUrlsToRead: 0, overallTimeoutMs: 10_000 });
    if (!queries.some((query) => query.includes("PRIVATE_CLAIM")) || !queries.includes("PRIVATE_FOLLOWUP")) throw new Error("search queries changed");
    if (logs.join(" ").includes("PRIVATE")) throw new Error("research text leaked to logs");
    if (!logs.join(" ").includes("queryLength=")) throw new Error("search diagnostics missing");
  } finally {
    globalThis.fetch = originalFetch; console.log = originalLog; console.warn = originalWarn;
    if (originalKey === undefined) Deno.env.delete("EXA_API_KEY"); else Deno.env.set("EXA_API_KEY", originalKey);
  }
});
