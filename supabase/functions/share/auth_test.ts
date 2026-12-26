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
  new Request("http://127.0.0.1/functions/v1/share", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authorization === undefined ? {} : { Authorization: authorization }),
    },
    body: JSON.stringify({ itemType: "case", itemData: { motion: "This house would test" } }),
  });

Deno.test("share refuses missing, empty, non-Bearer and rejected tokens with the shared auth errors", async () => {
  await runBearerCases(handleRequest, send, rejectedBearerCases({ required: { error: "Authentication required" }, invalid: { error: "Invalid authentication token" } }));
});

Deno.test("share records the token's user as the creator, under a new unguessable code each time", async () => {
  const creators: unknown[] = [];
  const codes: string[] = [];
  for (let share = 0; share < 2; share++) {
    await runBearerCases(handleRequest, send, [{
      label: "valid token",
      authorization: `Bearer ${VALID_TOKEN}`,
      status: 200,
      body: { shareCode: "abc123", shareUrl: "https://debateowl.com/share/abc123", expiresAt: "2026-01-01T00:00:00.000Z" },
      authCalls: 1,
    }], (url, _headers, init) => {
      if (url.pathname === "/rest/v1/rpc/consume_daily_quota") return Response.json([{ allowed: true, current_count: 1 }]);
      if (url.pathname !== "/rest/v1/shared_items") throw new Error(`Unexpected request: ${url}`);
      const row = JSON.parse(String(init?.body)) as { created_by?: unknown; share_code: string };
      creators.push(row.created_by);
      codes.push(row.share_code);
      return Response.json({ share_code: "abc123", expires_at: "2026-01-01T00:00:00.000Z" }, { status: 201 });
    });
  }
  if (JSON.stringify(creators) !== JSON.stringify([TEST_USER.id, TEST_USER.id])) throw new Error(`creators: ${JSON.stringify(creators)}`);
  if (codes[0] === codes[1] || codes.some((code) => !/^[A-Za-z0-9]{16,}$/.test(code) || new Set(code).size < 5)) throw new Error(`share codes: ${codes.join()}`);
});

Deno.test("share builds the link from an allowed request origin", async () => {
  const sendFromStaging = (authorization?: string) =>
    new Request("http://127.0.0.1/functions/v1/share", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://debatelab-staging.vercel.app",
        ...(authorization === undefined ? {} : { Authorization: authorization }),
      },
      body: JSON.stringify({ itemType: "case", itemData: { motion: "This house would test" } }),
    });
  await runBearerCases(handleRequest, sendFromStaging, [{
    label: "staging origin",
    authorization: `Bearer ${VALID_TOKEN}`,
    status: 200,
    body: {
      shareCode: "abc123",
      shareUrl: "https://debatelab-staging.vercel.app/share/abc123",
      expiresAt: "2026-01-01T00:00:00.000Z",
    },
    authCalls: 1,
  }], (url) => {
    if (url.pathname === "/rest/v1/rpc/consume_daily_quota") return Response.json([{ allowed: true, current_count: 1 }]);
    if (url.pathname !== "/rest/v1/shared_items") throw new Error(`Unexpected request: ${url}`);
    return Response.json({ share_code: "abc123", expires_at: "2026-01-01T00:00:00.000Z" }, { status: 201 });
  });
});
