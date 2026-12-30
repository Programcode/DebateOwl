// An R2 case written from plans, for a model that can write without hidden
// reasoning (canPlanCase), in the languages features/generate.ts names; every
// other R2 case keeps r2-case.ts. CASE_PLAN_MODEL first picks our two arguments
// and names the other side's main ones. Then the speech is written while two
// more plans pick the claims to answer: the other side's own case, and their
// attacks on ours. Two writers share the answers of each. Usually four calls at
// most run at the same time, five while a slow speech is still being written.
// scripts/case-speed/README.md has the measurements.

import { mergeNormalizedUsage, type NormalizedUsage } from "../_shared/cost.ts";
import { CASE_PLAN_MODEL } from "../_shared/model-catalog.ts";
import type { ChatMessage } from "../_shared/prompt-budget.ts";
import { buildCaseWriterUserPrompt, buildR2PlanContext, type PlannedClaim, r2AnswersInstruction, r2ClaimsPlan, r2CounterCount, R2_POINTS_PLAN, r2SpeechInstruction } from "../_shared/prompts/generate.ts";
import { ClaudeProviderUnavailableError } from "../_shared/provider-routing.ts";
import { type PlannedCaseRequest, plannedClaims } from "./planned-case.ts";
import { type AIResult, AIResponseValidationError, type GenerationStream } from "./provider.ts";
import { type CasePart, line, record, writeCaseParts } from "./r2-case.ts";

/**
 * The planner's first text comes within about 2 s, unless it reasons first,
 * which can take over 20 s. Past this, the writers' model plans instead.
 */
export const PLANNER_QUIET_MS = 5_000;
const RETRY_DELAY_MS = 1_000;

export async function writePlannedR2Case(request: PlannedCaseRequest): Promise<AIResult> {
  const { model, input, searchContext, signal } = request;
  request.stream?.phase("writing");

  const points = await plan(request, CASE_PLAN_MODEL, R2_POINTS_PLAN, "points", 2, signal);
  const write = (part: string, partSignal: AbortSignal, stream?: GenerationStream) => retryRefusal(partSignal, () =>
    request.callAI(model, request.writerSystemPrompt, [{ role: "user", content: buildCaseWriterUserPrompt(input, searchContext, part) }], "none", "caseWriterPart", partSignal, stream));

  const speech: CasePart = (partSignal, stream) => write(r2SpeechInstruction(points.claims, input), partSignal, stream);
  const theirs = (Array.isArray(points.output.theirs) ? points.output.theirs : []).map((claim) => line(claim, 400)).filter(Boolean).slice(0, 3);
  const count = r2CounterCount(String(input.length)) / 2;
  const answers = (half: "theirs" | "ours"): CasePart => async (partSignal) => {
    const { claims, usage } = await plan(request, points.planner, r2ClaimsPlan(points.claims, theirs, half, count), "answers", count, partSignal);
    const middle = Math.ceil(claims.length / 2);
    const writers = [claims.slice(0, middle), claims.slice(middle)].map((mine): CasePart => (writerSignal) => write(r2AnswersInstruction(mine, points.claims, input), writerSignal));
    return await writeCaseParts(writers, partSignal, undefined, usage);
  };

  const written = await writeCaseParts([speech, answers("theirs"), answers("ours")], signal, request.stream, points.usage);
  // The handler fills in the side, format, model and time.
  return { ...written, output: { ...record(written.output), contentions: [], metadata: {} } };
}

interface Plan {
  output: Record<string, unknown>;
  claims: PlannedClaim[];
  /** The model that wrote it, so the next plans do not wait for a planner that is down. */
  planner: string;
  usage?: NormalizedUsage;
}

/** One short plan. The planner gets PLANNER_QUIET_MS to start; when it stays silent or is refused, the writers' model plans. */
async function plan(request: PlannedCaseRequest, planner: string, instruction: string, key: "points" | "answers", count: number, signal: AbortSignal): Promise<Plan> {
  const messages: ChatMessage[] = [
    { role: "user", content: buildR2PlanContext(request.input, request.searchContext), cache: true },
    { role: "user", content: instruction },
  ];
  const ask = (model: string, askSignal: AbortSignal, stream?: GenerationStream) => request.callAI(model, request.planSystemPrompt, messages, "low", "casePlan", askSignal, stream);

  const quiet = new AbortController();
  const timer = planner === request.model ? undefined : setTimeout(() => quiet.abort(), PLANNER_QUIET_MS);
  let result: AIResult;
  try {
    result = await ask(planner, AbortSignal.any([signal, quiet.signal]), { delta: () => clearTimeout(timer), reset: () => {}, phase: () => {} });
  } catch (error) {
    if (signal.aborted || !(quiet.signal.aborted || refused(error))) throw error;
    console.warn(`[R2] The planner ${quiet.signal.aborted ? "stayed silent" : "was refused"}; ${request.model} plans instead`);
    // A silent planner was still paid for its reading; a refused one was not.
    const silentUsage = quiet.signal.aborted ? (error as { usage?: NormalizedUsage }).usage : undefined;
    planner = request.model;
    const second = await retryRefusal(signal, () => ask(planner, signal));
    result = { ...second, usage: mergeNormalizedUsage([silentUsage, second.usage]) };
  } finally {
    clearTimeout(timer);
  }
  const output = record(result.output) ?? {};
  const claims = plannedClaims(key === "points" ? [output.first, output.second] : output.answers).slice(0, count);
  // The speech needs both arguments; one answer short still makes a usable half.
  if (claims.length < (key === "points" ? count : count - 1)) throw new AIResponseValidationError(`plan.${key}`, result.usage);
  return { output, claims, planner, usage: result.usage };
}

/** Claude turned the call away before writing anything (too many calls, or briefly down), which costs nothing. */
const refused = (error: unknown) => error instanceof ClaudeProviderUnavailableError && !error.afterOutput &&
  (error.status === 429 || (error.status ?? 0) >= 500);

/** A case takes eight calls, so one refused call gets a second try before it fails them all. */
async function retryRefusal(signal: AbortSignal, call: () => Promise<AIResult>): Promise<AIResult> {
  try {
    return await call();
  } catch (error) {
    if (!refused(error) || signal.aborted) throw error;
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return await call();
  }
}
