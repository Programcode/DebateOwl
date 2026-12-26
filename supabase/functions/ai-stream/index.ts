// Supabase Edge Function: streaming Ask proxy for DebateLab.
// Keeps provider keys server-side and uses SSE for progressive UI rendering.

import { createClient, type User } from "https://esm.sh/@supabase/supabase-js@2.114.0";
import { getAskModeGuidance } from "../_shared/prompts/ask.ts";
import { isAskStreamingModeAllowed, validateControlInput } from "../_shared/control-enforcement.ts";
import { boundPromptSources, buildStreamingAskSystemPrompt, type StreamingAskMaterial } from "../_shared/prompts.ts";
import { parseDebateContextRequest } from "../_shared/debate-context.ts";
import {
  type DebateContextDatabase,
  debateContextMeta,
  DebateContextNotFoundError,
  debatePromptContextFor,
  loadDebateContext,
} from "../_shared/debate-context-loader.ts";
import {
  chargedAgainstCap,
  excludeFromCap,
  markIncompleteUsage,
  normalizeOpenRouterUsage,
  type NormalizedUsage,
} from "../_shared/cost.ts";
import { HttpError, jsonError, requireUser } from "../_shared/auth.ts";
import { getCorsHeaders } from "../_shared/cors.ts";
import { checkRateLimit, logUsage, refundQuotaReservation, startAccessReads } from "../_shared/entitlements.ts";
import { REFUND_MAX_DELIVERED_CHARS } from "../_shared/usage-limits.ts";
import { keepWorkerAlive, trackDrain, waitAtMost, workerTimeLeft } from "../_shared/background.ts";
import {
  CLAUDE_UNAVAILABLE_CODE,
  CLAUDE_UNAVAILABLE_MESSAGE,
  CLAUDE_UNAVAILABLE_STATUS,
  ClaudeProviderUnavailableError,
  isClaudeModel,
  openRouterProviderOptions,
  providerRequestError,
  warnIfClaudeNotByok,
} from "../_shared/provider-routing.ts";
import { OPENROUTER_API_URL } from "../_shared/research.ts";
import { MAX_ASK_HISTORY_MESSAGE_CHARS, MAX_ASK_HISTORY_MESSAGES, withPromptCaching } from "../_shared/prompt-budget.ts";
import {
  AUTO_PRO,
  DEFAULT_MODEL,
  effectiveReasoningEffort,
  getModelCatalogEntry,
  isAutoModelSelection,
  isModelSelection,
  isReasoningEffort,
  retiredModelSuccessor,
  type ModelCatalogEntry,
  type ModelSelection,
  type ReasoningEffort,
} from "../_shared/model-catalog.ts";
import { resolveModelSelection } from "../_shared/auto-model-router.ts";
import { outputTokenLimit, REPLY_TOKEN_CAPS } from "../_shared/output-caps.ts";
import { JEV_MODEL } from "../_shared/jev.ts";

// After the close, hold the worker at most this long for the browser to take
// the last bytes, and never past the wall clock. A client that stopped
// reading must not hold it to 150 s.
const DRAIN_CAP_MS = 10_000;
// Bytes the HTTP layer took on the last read still have to reach the socket.
const STREAM_SETTLE_MS = 500;

type ChatRole = "user" | "assistant";

type ChatMessage = {
  role: ChatRole;
  content: string;
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(supabaseUrl, supabaseServiceKey);

const MAX_INPUT_LENGTH = 50000;
const OPENROUTER_PROVIDER = "openrouter" as const;

function jsonResponse(body: Record<string, unknown>, status: number, corsHeaders: Record<string, string>) {
  return Response.json(body, { status, headers: corsHeaders });
}

function sse(event: string, payload: Record<string, unknown>) {
  return `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function sanitizeText(value: unknown, limit: number) {
  if (typeof value !== "string") return "";
  return value
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .slice(0, limit);
}

function normalizeHistory(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-MAX_ASK_HISTORY_MESSAGES).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const role = (item as Record<string, unknown>).role;
    const content = sanitizeText((item as Record<string, unknown>).content, MAX_ASK_HISTORY_MESSAGE_CHARS);
    if ((role === "user" || role === "assistant") && content) return [{ role, content }];
    return [];
  });
}

export function buildMessages(message: string, history: ChatMessage[], mode: string, language: unknown = "en", material: StreamingAskMaterial = {}) {
  const system = buildStreamingAskSystemPrompt(getAskModeGuidance(mode), language, material);
  return [
    { role: "system", content: system },
    ...history,
    { role: "user", content: message },
  ];
}


export async function handleRequest(req: Request): Promise<Response> {
  const receivedAt = Date.now();
  const corsHeaders = getCorsHeaders(req.headers.get("Origin"));

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);
  }

  let user: User;
  try {
    user = (await requireUser(req)).user;
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    console.warn(JSON.stringify({ function: "ai-stream", event: "auth_rejected", error: error.message }));
    return jsonError(error, corsHeaders);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400, corsHeaders);
  }

  if (body.feature !== "ask") {
    return jsonResponse({ error: "Streaming currently supports Ask only" }, 400, corsHeaders);
  }

  const sentModel = sanitizeText(body.model, 80) || DEFAULT_MODEL;
  const rawModel = retiredModelSuccessor(sentModel) ?? sentModel;
  if (!isModelSelection(rawModel)) return jsonResponse({ error: "Unsupported model or provider combination" }, 400, corsHeaders);
  const requestedModel: ModelSelection = rawModel;
  const requestedReasoningEffort = body.reasoningEffort === undefined
    ? undefined
    : isReasoningEffort(body.reasoningEffort) ? body.reasoningEffort : null;
  if (requestedReasoningEffort === null) return jsonResponse({ error: "Invalid reasoning effort" }, 400, corsHeaders);
  const rawInput = body.input && typeof body.input === "object" && !Array.isArray(body.input)
    ? body.input as Record<string, unknown>
    : {};
  const input: Record<string, unknown> = {
    ...rawInput,
    ...(typeof rawInput.mode === "string" ? { mode: sanitizeText(rawInput.mode, 40) } : {}),
  };
  const controlError = validateControlInput("ask", input);
  if (controlError) return jsonResponse({ error: controlError }, 400, corsHeaders);

  const mode = typeof input.mode === "string" ? input.mode : "general";
  if (!isAskStreamingModeAllowed(mode)) {
    return jsonResponse({ error: `Streaming is not available for ${mode} mode` }, 400, corsHeaders);
  }

  const advancedMode = Boolean(input.citationMode || input.webSearch || input.prosConsMode || input.argumentMapMode);
  if (advancedMode) {
    return jsonResponse({ error: "Streaming is not available for this model/mode combination" }, 400, corsHeaders);
  }

  const userMessage = sanitizeText(input.message, MAX_INPUT_LENGTH);
  if (!userMessage.trim()) return jsonResponse({ error: "Message is required" }, 400, corsHeaders);

  // Current Debate context arrives as IDs only and is loaded for this user
  // and this debate before any quota is reserved. The account's limits are
  // read alongside it.
  const accessReads = startAccessReads(user.id);
  let material: StreamingAskMaterial = {};
  let debateMeta: ReturnType<typeof debateContextMeta> | undefined;
  if (body.debateContext !== undefined && body.debateContext !== null) {
    const parsedDebateContext = parseDebateContextRequest(body.debateContext);
    if ("error" in parsedDebateContext) return jsonResponse({ error: parsedDebateContext.error }, 400, corsHeaders);
    try {
      const loaded = await loadDebateContext(supabase as unknown as DebateContextDatabase, user.id, parsedDebateContext.value);
      const sources = boundPromptSources(loaded.sources);
      const sourceCounts = {
        omittedForSize: loaded.sources.length - sources.length,
        shortened: sources.filter((source, index) => source.content.length < loaded.sources[index].content.length).length,
      };
      material = { sources, debateContext: debatePromptContextFor(loaded, "ask") };
      debateMeta = debateContextMeta(loaded, "ask", sources.length, sourceCounts);
    } catch (error) {
      if (error instanceof DebateContextNotFoundError) return jsonResponse({ error: "Debate not found" }, 404, corsHeaders);
      return jsonResponse({ error: "Unable to load debate context" }, 500, corsHeaders);
    }
  }

  const rateLimit = await checkRateLimit(user.id, requestedModel, undefined, accessReads);
  if (!rateLimit.allowed) {
    return jsonResponse({
      error: rateLimit.reason,
      code: rateLimit.code,
      limit: rateLimit.limit,
      current: rateLimit.current,
      units: rateLimit.units,
    }, rateLimit.statusCode || 402, corsHeaders);
  }

  const routingStartedAt = Date.now();
  let model: string;
  let modelEntry: ModelCatalogEntry;
  try {
    const resolution = await resolveModelSelection({
      requestedModel,
      feature: "ask",
      input,
      canAccessProModels: Boolean(rateLimit.canAccessProModels),
      reasoningEffort: requestedReasoningEffort,
      signal: req.signal,
    });
    model = resolution.resolvedModel;
    modelEntry = resolution.modelEntry;
    const routingUsage = resolution.jev?.usage ?? resolution.jevUsage;
    if (routingUsage) {
      await logUsage(
        user.id,
        "jev_model_router",
        OPENROUTER_PROVIDER,
        JEV_MODEL,
        routingUsage,
        Date.now() - routingStartedAt,
        resolution.jevUsage ? "error" : "success",
        resolution.jevUsage ? "jev_incomplete" : undefined,
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Model routing failed";
    // Nothing ran, so nothing is charged.
    await refundQuotaReservation(user.id, rateLimit);
    return jsonResponse({ error: message.includes("Pro") ? message : "Unable to route this request" }, message.includes("Pro") ? 403 : 500, corsHeaders);
  }

  const reasoningEffort = effectiveReasoningEffort(model, requestedReasoningEffort ?? undefined, Boolean(rateLimit.canAccessProModels));
  console.info(JSON.stringify({
    function: "ai-stream",
    event: "model_controls",
    model,
    requestedReasoningEffort: requestedReasoningEffort ?? "medium",
    effectiveReasoningEffort: reasoningEffort,
  }));
  const providerKey = Deno.env.get("OPENROUTER_API_KEY");
  if (!providerKey) {
    await refundQuotaReservation(user.id, rateLimit);
    return jsonResponse({ error: "OpenRouter is not configured" }, 500, corsHeaders);
  }

  const history = normalizeHistory(input.history);
  const startedAt = Date.now();

  let answering!: Promise<void>;
  const source = new ReadableStream<Uint8Array>({
    start: (controller) => answering = (async () => {
      const encoder = new TextEncoder();
      let accumulated = "";
      let streamUsageRaw: Record<string, unknown> | undefined;
      let streamSawDone = false;
      let streamSawFinishReason = false;
      let streamFinishReason: string | undefined;
      const collectUsage = (): NormalizedUsage => {
        return streamUsageRaw
          ? normalizeOpenRouterUsage(streamUsageRaw)
          : { raw: { stream_usage_missing: true } };
      };

      const emit = (event: string, payload: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(sse(event, payload)));
      };

      const upstreamAbort = new AbortController();
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      const cancelUpstream = () => {
        upstreamAbort.abort();
        void reader?.cancel().catch(() => undefined);
      };
      const clientAbortHandler = cancelUpstream;
      req.signal.addEventListener("abort", clientAbortHandler);

      try {
        if (req.signal.aborted) throw new DOMException("Client aborted", "AbortError");
        const messages = buildMessages(userMessage, history, mode, input.language, material);

        const payload: Record<string, unknown> = {
          model,
          messages: withPromptCaching(model, messages),
          max_tokens: outputTokenLimit(REPLY_TOKEN_CAPS.ask, reasoningEffort, modelEntry.maxTokens),
          reasoning: { effort: reasoningEffort, exclude: true },
          provider: openRouterProviderOptions(model),
          stream: true,
          stream_options: { include_usage: true },
        };

        const response = await fetch(`${OPENROUTER_API_URL}/v1/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${providerKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: upstreamAbort.signal,
        });
        if (!response.ok || !response.body) {
          console.error(`[OpenRouter] Stream request failed (${response.status}):`, (await response.text()).slice(0, 2000));
          throw providerRequestError(model, response.status);
        }

        reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        const processLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) return;
          const data = trimmed.slice("data:".length).trim();
          if (data === "[DONE]") {
            streamSawDone = true;
            return;
          }
          let parsed: Record<string, unknown>;
          try { parsed = JSON.parse(data); } catch { return; }
          // Usage can ride on the error frame itself; keep it so the charge is billed.
          if (parsed.usage && typeof parsed.usage === "object" && !Array.isArray(parsed.usage)) {
            streamUsageRaw = { ...streamUsageRaw, ...(parsed.usage as Record<string, unknown>) };
          }
          if (parsed.error) {
            const providerError = parsed.error;
            const message = providerError && typeof providerError === "object" && "message" in providerError
              ? (providerError as { message?: unknown }).message
              : providerError;
            if (isClaudeModel(model)) {
              console.error("[OpenRouter] Stream error:", typeof message === "string" ? message.slice(0, 2000) : "stream error");
              throw providerRequestError(model, null, accumulated.length > 0);
            }
            throw new Error(typeof message === "string" ? message : "OpenRouter stream error");
          }
          const delta = (Array.isArray(parsed.choices) ? parsed.choices[0] : undefined) as { delta?: { content?: string }; finish_reason?: unknown } | undefined;
          if (typeof delta?.finish_reason === "string" && delta.finish_reason) {
            streamSawFinishReason = true;
            streamFinishReason = delta.finish_reason;
          }
          if (typeof delta?.delta?.content === "string" && delta.delta.content) {
            accumulated += delta.delta.content;
            emit("delta", { text: delta.delta.content });
          }
        };
        while (true) {
          if (req.signal.aborted) throw new DOMException("Client aborted", "AbortError");
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) {
            processLine(line);
            if (streamSawDone) break;
          }
          if (streamSawDone) break;
        }
        if (!streamSawDone) {
          buffer += decoder.decode();
          for (const line of buffer.split("\n")) {
            processLine(line);
            if (streamSawDone) break;
          }
        }

        if (req.signal.aborted) throw new DOMException("Client aborted", "AbortError");
        if (!streamSawDone && !streamSawFinishReason) {
          throw new Error("OpenRouter stream ended before completion");
        }

        // A cut-off answer that already reached the reader cannot be retried;
        // the flag tells the user it stopped short. One that spent the whole
        // cap on reasoning sent nothing, so it fails and the client asks the
        // structured endpoint, which retries with a larger cap.
        const replyTruncated = streamFinishReason === "length";
        if (replyTruncated) {
          console.warn(`[AI_STREAM] Reply hit its ask cap (${REPLY_TOKEN_CAPS.ask} tokens, ${model}, effort ${reasoningEffort})`);
          if (!accumulated.trim()) throw new Error("OpenRouter reply was cut off before any text");
        }

        const output = {
          response: accumulated.trim(),
          model,
          provider: OPENROUTER_PROVIDER,
          durationMs: Date.now() - startedAt,
          generatedAt: new Date().toISOString(),
          followUpQuestions: [],
          uncertainties: accumulated.trim() ? [] : ["The model returned an empty streamed response."],
          ...(replyTruncated ? { replyTruncated: true } : {}),
        };

        if (!req.signal.aborted) {
          try { emit("final", { output, meta: { requestedModel, resolvedModel: model, ...(debateMeta ? { debateContext: debateMeta } : {}) } }); } catch { /* client disconnected after provider completion */ }
        }
        warnIfClaudeNotByok(model, streamUsageRaw, "ai-stream");
        await logUsage(user.id, "ask", OPENROUTER_PROVIDER, model, collectUsage(), Date.now() - startedAt);
      } catch (err) {
        cancelUpstream();
        console.error("[AI_STREAM] Stream failed:", (err instanceof Error ? err.message : String(err)).slice(0, 2000));
        const isAbort = req.signal.aborted || (err instanceof DOMException && err.name === "AbortError");
        // Claude runs only on the Anthropic key, with no fallback provider.
        // When it fails the student gets an outage message.
        const claudeUnavailable = !isAbort && err instanceof ClaudeProviderUnavailableError;
        const observedUsage = collectUsage();
        // A run that produced nothing costs nothing: a provider failure, an
        // empty reply, or the browser leaving (reload, closed tab, Stop)
        // before the student read a usable part of the answer. One that
        // streamed REFUND_MAX_DELIVERED_CHARS or more stays charged, and so
        // does one the model had finished, however the request ended
        // afterwards: a short answer is already on screen. A reply cut off at
        // its cap with no text is not finished; the client asks again.
        // Refund before the client hears of the failure, so a retry it sends
        // straight away sees it given back.
        const answerFinished = (streamSawDone || streamSawFinishReason) && streamFinishReason !== "length";
        const refunded = !answerFinished && accumulated.length < REFUND_MAX_DELIVERED_CHARS &&
          await refundQuotaReservation(user.id, rateLimit);
        // The weekly cap counts real spend, so a refunded run's cost (BYOK
        // provider charges included) still counts. Only a Claude refusal that cost nothing is logged at 0.
        const freeRefusal = claudeUnavailable && !err.afterOutput && !accumulated && !chargedAgainstCap(observedUsage);
        const notCharged = refunded ? { charged: false } : {};
        if (claudeUnavailable) {
          try { emit("error", { message: CLAUDE_UNAVAILABLE_MESSAGE, code: CLAUDE_UNAVAILABLE_CODE, status: CLAUDE_UNAVAILABLE_STATUS, ...notCharged }); } catch { /* client disconnected */ }
        } else if (!isAbort) {
          try { emit("error", { message: "AI streaming failed. Please try again.", code: "provider_error", ...notCharged }); } catch { /* client disconnected */ }
        }
        await logUsage(
          user.id,
          "ask",
          OPENROUTER_PROVIDER,
          model,
          freeRefusal ? excludeFromCap(markIncompleteUsage(observedUsage)) : markIncompleteUsage(observedUsage),
          Date.now() - startedAt,
          isAbort ? "cancelled" : "error",
          isAbort ? "aborted" : claudeUnavailable ? "claude_unavailable" : "provider_error",
        );
      } finally {
        req.signal.removeEventListener("abort", clientAbortHandler);
        cancelUpstream();
        try { await reader?.cancel(); } catch { /* already closed */ }
        reader?.releaseLock();
        try { controller.close(); } catch { /* already closed */ }
      }
    })(),
  });
  // Supabase counts the answer as sent once headers are out and may retire
  // the worker mid-answer (EarlyDrop) unless the work is registered. It stays
  // registered until the browser has read the final event.
  const { body: events, drained } = trackDrain(source);
  keepWorkerAlive(answering.then(() => waitAtMost(drained, Math.min(DRAIN_CAP_MS, workerTimeLeft(receivedAt)))), STREAM_SETTLE_MS);

  return new Response(events, {
    headers: {
      ...corsHeaders,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
    },
  });
}

if (import.meta.main) {
  Deno.serve(handleRequest);
}
