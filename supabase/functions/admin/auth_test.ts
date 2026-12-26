import { assertEquals } from "jsr:@std/assert@1.0.19";
import {
  rejectedBearerCases,
  runBearerCases,
  TEST_ANON_KEY,
  TEST_SUPABASE_URL,
  TEST_USER,
  VALID_TOKEN,
} from "../_shared/testing/bearer-auth.ts";

for (const [key, value] of Object.entries({
  SUPABASE_URL: TEST_SUPABASE_URL,
  SUPABASE_ANON_KEY: TEST_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
})) Deno.env.set(key, value);

const { handleRequest } = await import("./index.ts");

const send = (authorization?: string) =>
  new Request("http://127.0.0.1/functions/v1/admin?action=announcements", {
    method: "GET",
    headers: authorization === undefined ? {} : { Authorization: authorization },
  });

Deno.test("admin refuses missing, empty, non-Bearer and rejected tokens with the shared auth errors", async () => {
  await runBearerCases(handleRequest, send, rejectedBearerCases({ required: { error: "Authentication required" }, invalid: { error: "Invalid authentication token" } }));
});

Deno.test("admin checks the role of the user the token belongs to", async () => {
  const roleQueries: string[] = [];
  await runBearerCases(handleRequest, send, [{
    label: "valid token, ordinary user",
    authorization: `Bearer ${VALID_TOKEN}`,
    status: 403,
    body: { error: "Admin access required" },
    authCalls: 1,
  }], (url) => {
    if (url.pathname !== "/rest/v1/user_roles") throw new Error(`Unexpected request: ${url}`);
    roleQueries.push(url.searchParams.get("user_id") ?? "");
    return Response.json({ role: "user" });
  });
  if (roleQueries.join() !== `eq.${TEST_USER.id}`) throw new Error(`role lookups: ${roleQueries.join()}`);
});

// A gift used to overwrite the columns that hold Pro from a promo code.
Deno.test("a gift trial keeps promo Pro that still runs and starts a trial otherwise", async () => {
  const cases = [
    { settings: { subscription_tier: "pro", grace_period_ends_at: "9999-12-31T23:59:59.999Z" }, tier: "pro", saved: ["trial_ends_at", "user_id"] },
    { settings: { subscription_tier: "pro", grace_period_ends_at: "2020-01-01T00:00:00Z" }, tier: "trial", saved: ["grace_period_ends_at", "subscription_tier", "trial_ends_at", "user_id"] },
  ];
  const originalFetch = globalThis.fetch;
  try {
    for (const { settings, tier, saved } of cases) {
      let written: Record<string, unknown> = {};
      globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.pathname === "/auth/v1/user" || url.pathname.startsWith("/auth/v1/admin/users/")) return Response.json(TEST_USER);
        if (url.pathname === "/rest/v1/user_roles") return Response.json({ role: "admin" });
        if (url.pathname === "/rest/v1/admin_grants") return new Response(null, { status: 201 });
        if (url.pathname !== "/rest/v1/user_settings") throw new Error(`Unexpected request: ${url}`);
        if (init?.method === "GET") return Response.json(settings);
        written = JSON.parse(String(init?.body));
        return new Response(null, { status: 201 });
      }) as typeof fetch;
      const response = await handleRequest(new Request("http://127.0.0.1/functions/v1/admin?action=grant-trial", {
        method: "POST",
        headers: { Authorization: `Bearer ${VALID_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ userId: TEST_USER.id, days: 30 }),
      }));
      assertEquals([response.status, (await response.json()).subscription_tier], [200, tier]);
      assertEquals(Object.keys(written).sort(), saved);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
