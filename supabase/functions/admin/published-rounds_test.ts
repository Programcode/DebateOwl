import { assertEquals } from "jsr:@std/assert@1.0.19";
import { TEST_ANON_KEY, TEST_SUPABASE_URL, TEST_USER, VALID_TOKEN } from "../_shared/testing/bearer-auth.ts";

for (const [key, value] of Object.entries({
  SUPABASE_URL: TEST_SUPABASE_URL,
  SUPABASE_ANON_KEY: TEST_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
})) Deno.env.set(key, value);

const { handleRequest } = await import("./index.ts");

const ROUND = { slug: "abcdefghij12", motion: "This House would ban homework", published_at: "2026-12-30T10:00:00Z" };

/** Sends one admin request with the given role; returns the answer and the database requests it made. */
async function callAdmin(query: string, body?: unknown, role = "admin") {
  const queries: URL[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    if (url.pathname === "/auth/v1/user") return Response.json(TEST_USER);
    if (url.pathname === "/rest/v1/user_roles") return Response.json({ role });
    queries.push(url);
    if (url.pathname === "/rest/v1/published_demo_rounds") return Response.json([ROUND]);
    if (url.pathname === "/rest/v1/rpc/remove_published_demo_round") return Response.json((await request.json()).p_slug === ROUND.slug);
    throw new Error(`Unexpected request: ${request.method} ${url}`);
  }) as typeof fetch;
  try {
    const response = await handleRequest(new Request(`http://127.0.0.1/functions/v1/admin?action=${query}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${VALID_TOKEN}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
    return { status: response.status, body: await response.json(), queries };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

Deno.test("an admin lists the newest published rounds, or one by its slug", async () => {
  const newest = await callAdmin("published-rounds");
  assertEquals([newest.status, newest.body], [200, { rounds: [ROUND] }]);
  const params = newest.queries[0].searchParams;
  // Never the delete token hash or the session.
  assertEquals([params.get("select"), params.get("order"), params.get("limit")], ["slug,motion,published_at", "published_at.desc", "100"]);

  const one = await callAdmin(`published-rounds&slug=${ROUND.slug}`);
  assertEquals(one.queries[0].searchParams.get("slug"), `eq.${ROUND.slug}`);
});

Deno.test("an admin removes a published round and learns when it was already gone", async () => {
  assertEquals((await callAdmin("remove-published-round", { slug: ROUND.slug })).body, { removed: true });
  assertEquals((await callAdmin("remove-published-round", { slug: "zzzzzzzzzzzz" })).body, { removed: false });
  const missing = await callAdmin("remove-published-round", {});
  assertEquals([missing.status, missing.queries.length], [400, 0]);
});

Deno.test("an ordinary user can neither list nor remove published rounds", async () => {
  for (const [query, body] of [["published-rounds", undefined], ["remove-published-round", { slug: ROUND.slug }]] as const) {
    const reply = await callAdmin(query, body, "user");
    assertEquals([reply.status, reply.queries.length], [403, 0]);
  }
});
