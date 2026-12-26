function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const environment = {
  SUPABASE_URL: "https://supabase.test",
  SUPABASE_ANON_KEY: "test-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  SPARRING_INTEGRITY_SECRET: "test-sparring-secret",
  EXA_API_KEY: "test-exa-key",
  OPENROUTER_API_KEY: "test-openrouter-key",
};

for (const [key, value] of Object.entries(environment)) Deno.env.set(key, value);

const { handleRequest } = await import("./index.ts");
const { createRequestBudgetSignal } = await import("./provider.ts");
const { handleRequest: handleStreamRequest } = await import("../ai-stream/index.ts");
const { BACKGROUND_MODEL, MODEL_CATALOG } = await import("../_shared/model-catalog.ts");
const { MAX_ASK_HISTORY_MESSAGES } = await import("../_shared/prompt-budget.ts");
const { outputTokenLimit, REPLY_TOKEN_CAPS } = await import("../_shared/output-caps.ts");

function supabaseTestResponse(url: URL): Response | undefined {
  if (url.origin !== "https://supabase.test") return undefined;
  if (url.pathname === "/auth/v1/user") return jsonResponse({ id: "user-1", aud: "authenticated" });
  if (url.pathname.includes("/rest/v1/user_roles")) return jsonResponse({ role: "user" });
  const tier = (globalThis as typeof globalThis & { __testTier?: string }).__testTier || "trial";
  if (url.pathname.includes("/rest/v1/user_settings")) return jsonResponse({
    subscription_tier: tier,
    daily_limit_override: 50,
    trial_ends_at: "2099-01-01T00:00:00.000Z",
    grace_period_ends_at: null,
  });
  // A paid Stripe period means Pro whatever the tier, so only the Pro account has one.
  if (url.pathname.includes("/rest/v1/subscriptions")) {
    return jsonResponse(tier === "pro" ? [{ status: "active", current_period_end: "2099-01-01T00:00:00.000Z" }] : []);
  }
  if (url.pathname.includes("/rest/v1/rate_limits")) {
    if ((url.searchParams.get("order") ?? "").includes("updated_at")) throw new Error(`rate_limits must not order by updated_at: ${url.search}`);
    return jsonResponse({ limit_value: 50 });
  }
  if (/\/rest\/v1\/rpc\/consume_(daily|ai)_quota$/.test(url.pathname)) return jsonResponse([{ allowed: true, current_count: 1 }]);
  if (url.pathname.includes("/rest/v1/global_prompts")) return jsonResponse({ prompt_text: null });
  if (url.pathname.includes("/rest/v1/ai_requests")) return new Response(null, { status: 201 });
  throw new Error(`Unhandled Supabase request: ${url}`);
}

function askRequest(model: string, reasoningEffort?: string): Request {
  return new Request("http://127.0.0.1/functions/v1/ai", {
    method: "POST",
    headers: { Authorization: "Bearer test-user-token", "Content-Type": "application/json" },
    body: JSON.stringify({
      feature: "ask",
      model,
      ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
      input: { message: "How can I compare two policies?", mode: "general" },
    }),
  });
}

Deno.test("AI handlers use strict OpenRouter routing and server-side reasoning tiers", async () => {
  const originalFetch = globalThis.fetch;
  const originalTier = (globalThis as typeof globalThis & { __testTier?: string }).__testTier;
  const openRouterBodies: Array<Record<string, unknown>> = [];
  const decisionBodies: Array<Record<string, unknown>> = [];
  const testState = globalThis as typeof globalThis & { __testTier?: string };
  const requestForModel = (model: string, tier: "trial" | "pro", effort = "high") => {
    testState.__testTier = tier;
    return handleRequest(askRequest(model, effort));
  };

  globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const supabaseResponse = supabaseTestResponse(url);
    if (supabaseResponse) return supabaseResponse;
    if (url.href === "https://openrouter.ai/api/alpha/decisions") {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      decisionBodies.push(body);
      const questions = body.questions as Record<string, { criteria: Record<string, string> }>;
      const labels = Object.keys(questions.model.criteria);
      const choice = labels.includes("anthropic/claude-haiku-5.5") ? "anthropic/claude-haiku-5.5" : "anthropic/claude-sonnet-5.6";
      return jsonResponse({
        model: "typesafe/jev-1.13",
        answers: {
          model: {
            type: "choice",
            choice,
            confidence: 0.97,
            probabilities: Object.fromEntries(labels.map((label) => [label, label === choice ? 0.97 : 0.01])),
          },
        },
        usage: { input_tokens: 20, output_tokens: 0, cost: 0.00000084 },
      });
    }
    if (url.href === "https://openrouter.ai/api/v1/chat/completions") {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      openRouterBodies.push(body);
      return jsonResponse({
        choices: [{ message: { content: "{}" } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0.001 },
      });
    }
    throw new Error(`Unexpected request: ${url}`);
  }) as typeof fetch;

  try {
    const unknown = await handleRequest(askRequest("provider/unknown-model", "low"));
    if (unknown.status !== 400 || openRouterBodies.length !== 0) throw new Error("unknown model reached routing");

    for (const entry of MODEL_CATALOG) {
      const response = await requestForModel(entry.id, entry.isProOnly ? "pro" : "trial");
      if (response.status !== 200) throw new Error(`${entry.id} returned ${response.status}: ${await response.text()}`);
    }
    for (const effort of ["low", "medium", "high"]) {
      const response = await requestForModel("anthropic/claude-sonnet-5.6", "pro", effort);
      if (response.status !== 200) throw new Error(`Pro ${effort} returned ${response.status}: ${await response.text()}`);
    }
    for (const model of ["deepseek/deepseek-v4.1-flash", "deepseek/deepseek-v4-pro-0813", "z-ai/glm-5.3-flash"]) {
      const response = await requestForModel(model, "pro", "medium");
      if (response.status !== 200) throw new Error(`Pro medium ${model} returned ${response.status}: ${await response.text()}`);
    }

    const manualGlmBasic = await requestForModel("z-ai/glm-5.3-flash", "trial");
    if (manualGlmBasic.status !== 403) throw new Error("manual GLM unexpectedly bypassed the Basic gate");
    const autoFastBasic = await requestForModel("auto-fast", "trial");
    if (autoFastBasic.status !== 200) throw new Error(`Basic Auto Fast returned ${autoFastBasic.status}: ${await autoFastBasic.text()}`);
    const autoFastPayload = await autoFastBasic.json();
    if (autoFastPayload.meta?.requestedModel !== "auto-fast" || autoFastPayload.meta?.resolvedModel !== "anthropic/claude-haiku-5.5") {
      throw new Error(`Auto Fast metadata was wrong: ${JSON.stringify(autoFastPayload.meta)}`);
    }
    const autoProBasic = await requestForModel("auto-pro", "trial");
    if (autoProBasic.status !== 403) throw new Error("Basic Auto Pro was accepted");
    const autoPro = await requestForModel("auto-pro", "pro");
    if (autoPro.status !== 200) throw new Error(`Pro Auto Pro returned ${autoPro.status}: ${await autoPro.text()}`);
    const autoProPayload = await autoPro.json();
    if (autoProPayload.meta?.resolvedModel !== "anthropic/claude-sonnet-5.6") {
      throw new Error(`Auto Pro metadata was wrong: ${JSON.stringify(autoProPayload.meta)}`);
    }

    if (openRouterBodies.length !== MODEL_CATALOG.length + 8) throw new Error(`unexpected OpenRouter call count: ${openRouterBodies.length}`);
    // Auto Fast and Auto Pro each have one Claude candidate, so neither calls Jev.
    if (decisionBodies.length !== 0) throw new Error(`unexpected Decisions call count: ${decisionBodies.length}`);
    for (let index = 0; index < MODEL_CATALOG.length; index += 1) {
      const entry = MODEL_CATALOG[index];
      const body = openRouterBodies[index];
      if (body.model !== entry.id) throw new Error(`wrong routed model: ${String(body.model)}`);
      const effort = entry.isProOnly ? "high" : "low";
      if (body.max_tokens !== outputTokenLimit(REPLY_TOKEN_CAPS.ask, effort, entry.maxTokens)) throw new Error(`Ask output cap was not enforced for ${entry.id}`);
      const reasoning = body.reasoning as Record<string, unknown>;
      const provider = body.provider as Record<string, unknown>;
      if (reasoning.effort !== (entry.isProOnly ? "high" : "low")) throw new Error(`tier effort was not enforced for ${entry.id}`);
      if (reasoning.exclude !== true || provider.require_parameters !== true) throw new Error(`strict reasoning route missing for ${entry.id}`);
      if ("sort" in provider || "order" in provider) throw new Error(`sort/order disabled balanced routing for ${entry.id}`);
      // Claude runs only on the Anthropic key (BYOK); every other family keeps
      // OpenRouter's balanced routing across providers.
      if (entry.id.startsWith("anthropic/")) {
        if (JSON.stringify(provider.only) !== '["anthropic"]' || provider.allow_fallbacks !== false) {
          throw new Error(`Claude was not pinned to Anthropic without fallbacks: ${JSON.stringify(provider)}`);
        }
      } else if ("only" in provider || "allow_fallbacks" in provider) {
        throw new Error(`non-Claude route was restricted for ${entry.id}: ${JSON.stringify(provider)}`);
      }
      if ((body.response_format as Record<string, unknown>)?.type !== "json_object") throw new Error(`JSON response format missing for ${entry.id}`);
      // With require_parameters, one endpoint without temperature support
      // turns the whole request into a routing 404 (Claude Opus 5 did).
      if ("temperature" in body) throw new Error(`temperature was sent for ${entry.id}`);
    }
    for (const [offset, effort] of ["low", "medium", "high"].entries()) {
      const body = openRouterBodies[MODEL_CATALOG.length + offset];
      if ((body.reasoning as Record<string, unknown>).effort !== effort) throw new Error(`Pro effort ${effort} was not forwarded`);
    }
    for (const offset of [3, 4, 5]) {
      const body = openRouterBodies[MODEL_CATALOG.length + offset];
      if ((body.reasoning as Record<string, unknown>).effort !== "low") throw new Error("unsupported Pro medium was not lowered");
    }
    if (openRouterBodies.at(-2)?.model !== "anthropic/claude-haiku-5.5") throw new Error("Auto Fast did not call Haiku");
    if (openRouterBodies.at(-1)?.model !== "anthropic/claude-sonnet-5.6") throw new Error("Auto Pro did not call Sonnet");

    // A stale client still sending a retired ID reaches its successor, not a 400.
    const retired = await requestForModel("anthropic/claude-sonnet-5", "pro");
    if (retired.status !== 200) throw new Error(`retired Sonnet 5 returned ${retired.status}: ${await retired.text()}`);
    if (openRouterBodies.at(-1)?.model !== "anthropic/claude-opus-5.6") throw new Error("retired Sonnet 5 did not reach the Pro default, Opus 5.6");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalTier === undefined) delete testState.__testTier;
    else testState.__testTier = originalTier;
  }
});
