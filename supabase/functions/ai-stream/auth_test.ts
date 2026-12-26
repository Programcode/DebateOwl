import {
  rejectedBearerCases,
  runBearerCases,
  TEST_ANON_KEY,
  TEST_SUPABASE_URL,
  VALID_TOKEN,
} from "../_shared/testing/bearer-auth.ts";

for (const [key, value] of Object.entries({
  SUPABASE_URL: TEST_SUPABASE_URL,
  SUPABASE_ANON_KEY: TEST_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  OPENROUTER_API_KEY: "test-openrouter-key",
})) Deno.env.set(key, value);

const { handleRequest } = await import("./index.ts");

const send = (authorization?: string, model = "openai/gpt-6-luna") =>
  new Request("http://127.0.0.1/functions/v1/ai-stream", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authorization === undefined ? {} : { Authorization: authorization }),
    },
    body: JSON.stringify({ feature: "ask", model, input: { message: "Question", mode: "general" } }),
  });

Deno.test("ai-stream refuses missing, empty, non-Bearer and rejected tokens with the shared auth errors", async () => {
  await runBearerCases(handleRequest, send, rejectedBearerCases({ required: { error: "Authentication required" }, invalid: { error: "Invalid authentication token" } }));
});

Deno.test("ai-stream rejects a model outside the catalog before quota or a provider call", async () => {
  await runBearerCases(handleRequest, (authorization) => send(authorization, "someone/unlisted-model"), [
    { label: "unlisted model", authorization: `Bearer ${VALID_TOKEN}`, status: 400, body: { error: "Unsupported model or provider combination" }, authCalls: 1 },
  ]);
});
