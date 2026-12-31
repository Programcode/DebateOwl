// The one way this function calls Claude: through OpenRouter, on DebateOwl's
// own Anthropic key only, with a JSON answer in a fixed schema.
import type { ModelId } from "../_shared/model-catalog.ts";
import { outputTokenLimit } from "../_shared/output-caps.ts";
import { openRouterProviderOptions, warnIfClaudeNotByok } from "../_shared/provider-routing.ts";
import { fetchJsonWithTimeout, OPENROUTER_API_URL } from "../_shared/research.ts";

// OpenRouter counts Claude's reasoning against max_tokens. With a bare 450
// the hidden reasoning used most of it and the JSON reply was cut off
// mid-string ("Unterminated string in JSON"), so reasoning is pinned to low
// and max_tokens leaves room for it on top of the reply, as the app's own
// Claude calls do. Unused room costs nothing.
const REASONING_EFFORT = "low" as const;
const MODEL_TIMEOUT_MS = 30_000;

interface ModelCall {
  model: ModelId;
  system: string;
  user: string;
  /** Room for the visible reply. */
  replyTokens: number;
  schema: Record<string, unknown>;
}

export interface ModelAnswer {
  content: unknown;
  /** "stop" for a whole answer, "length" for one cut off at max_tokens. */
  finishReason: unknown;
  completionTokens: unknown;
}

export async function askModel({ model, system, user, replyTokens, schema }: ModelCall): Promise<ModelAnswer> {
  const apiKey = Deno.env.get("OPENROUTER_API_KEY");
  if (!apiKey) throw new Error("OPENROUTER_API_KEY missing");
  const { response, data } = await fetchJsonWithTimeout<{
    choices?: Array<{ message?: { content?: unknown }; finish_reason?: unknown }>;
    usage?: Record<string, unknown>;
  }>(`${OPENROUTER_API_URL}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      max_tokens: outputTokenLimit(replyTokens, REASONING_EFFORT, 128_000),
      reasoning: { effort: REASONING_EFFORT, exclude: true },
      response_format: { type: "json_schema", json_schema: schema },
      provider: openRouterProviderOptions(model),
    }),
  }, MODEL_TIMEOUT_MS);
  if (!response.ok) throw new Error(`OpenRouter ${response.status}`);
  warnIfClaudeNotByok(model, data?.usage, "demo-rebuttal");
  const choice = data?.choices?.[0];
  return { content: choice?.message?.content, finishReason: choice?.finish_reason, completionTokens: data?.usage?.completion_tokens };
}

/** What a failed call may log. A JSON SyntaxError quotes the text it failed on, which can be a visitor's. */
export function failureReason(error: unknown): string {
  if (error instanceof SyntaxError) return "the answer was not valid JSON";
  return error instanceof Error ? error.message.slice(0, 120) : "unknown";
}
