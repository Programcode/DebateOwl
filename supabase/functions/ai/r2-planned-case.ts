// An R2 case written from plans, for a model that can write without hidden
// reasoning (canPlanCase), in the languages features/generate.ts names.
// CASE_PLAN_MODEL first picks our two arguments and names the other side's main
// ones. Then the speech is written while two more plans pick the claims to
// answer: the other side's own case, and their attacks on ours. Two writers
// share the answers of each. Whenever that does not work out, the answer is
// undefined and the caller writes the case with r2-case.ts, as it always did.
// scripts/case-speed/README.md has the measurements.

import type { NormalizedUsage } from "../_shared/cost.ts";
import { enforceGenerateControls } from "../_shared/control-enforcement.ts";
import { CASE_PLAN_MODEL } from "../_shared/model-catalog.ts";
import type { ChatMessage } from "../_shared/prompt-budget.ts";
import { buildCaseWriterUserPrompt, buildR2PlanContext, type PlannedClaim, r2AnswersInstruction, r2ClaimsPlan, r2CounterCount, R2_POINTS_PLAN, r2SpeechInstruction } from "../_shared/prompts/generate.ts";
import { type PlannedCaseRequest, plannedClaims } from "./planned-case.ts";
import { type AIResult, AIResponseValidationError, type GenerationStream } from "./provider.ts";
import { type CasePart, line, record, writeCaseParts } from "./r2-case.ts";

// The slowest of 28 finished runs took 9 s for the first plan and 32 s in all. Giving up
// here leaves r2-case.ts about 85 s of the request's 130 s, enough unless one of
// its parts hits its cap and is written again (3 of 18 runs, 116 s and more).
export const FIRST_PLAN_MS = 10_000;
const WHOLE_CASE_MS = 40_000;

/** The case, or undefined after `billFailure` got what the attempt cost. */
export async function writePlannedR2Case(request: PlannedCaseRequest, billFailure: (usage?: NormalizedUsage) => Promise<void>): Promise<AIResult | undefined> {
  try {
    return await writeFromPlans(request, AbortSignal.any([request.signal, AbortSignal.timeout(WHOLE_CASE_MS)]));
  } catch (error) {
    // The student left, or the whole request ran out of time.
    if (request.signal.aborted) throw error;
    console.warn("[R2] The planned case failed; writing it the older way:", error instanceof Error ? error.message.slice(0, 200) : "unknown");
    // Any speech already on screen is void: the next one argues from another plan.
    request.stream?.reset();
    await billFailure((error as { usage?: NormalizedUsage }).usage);
    return undefined;
  }
}

async function writeFromPlans(request: PlannedCaseRequest, signal: AbortSignal): Promise<AIResult> {
  const { callAI, model, input, searchContext } = request;
  const plan = (instruction: string, planSignal: AbortSignal) => {
    const messages: ChatMessage[] = [{ role: "user", content: buildR2PlanContext(input, searchContext), cache: true }, { role: "user", content: instruction }];
    return callAI(CASE_PLAN_MODEL, request.planSystemPrompt, messages, "low", "casePlan", planSignal);
  };
  const write = (part: string, partSignal: AbortSignal, stream?: GenerationStream) =>
    callAI(model, request.writerSystemPrompt, [{ role: "user", content: buildCaseWriterUserPrompt(input, searchContext, part) }], "none", "caseWriterPart", partSignal, stream);

  request.stream?.phase("writing");
  const first = await plan(R2_POINTS_PLAN, AbortSignal.any([signal, AbortSignal.timeout(FIRST_PLAN_MS)]));
  const opening = record(first.output);
  const points = plannedClaims([opening?.first, opening?.second]);
  if (points.length < 2) throw new AIResponseValidationError("plan.points", first.usage);
  const theirs = (Array.isArray(opening?.theirs) ? opening.theirs : []).map((claim) => line(claim, 400)).filter(Boolean).slice(0, 3);

  const count = r2CounterCount(String(input.length)) / 2;
  const answers = (half: "theirs" | "ours"): CasePart => async (partSignal) => {
    const { output, usage } = await plan(r2ClaimsPlan(points, theirs, half, count), partSignal);
    const claims = plannedClaims(record(output)?.answers).slice(0, count);
    if (claims.length < count - 1) throw new AIResponseValidationError("plan.answers", usage);
    const middle = Math.ceil(count / 2);
    const writer = (mine: PlannedClaim[]): CasePart => (writerSignal) => write(r2AnswersInstruction(mine, points, input), writerSignal);
    return await writeCaseParts([writer(claims.slice(0, middle)), writer(claims.slice(middle))], partSignal, undefined, usage);
  };
  const speech: CasePart = (partSignal, stream) => write(r2SpeechInstruction(points, input), partSignal, stream);
  const { output, usage } = await writeCaseParts([speech, answers("theirs"), answers("ours")], signal, request.stream, first.usage);

  // The handler fills in the model and time, and checks the case again.
  const whole = { ...record(output), contentions: [], metadata: {} };
  try {
    enforceGenerateControls(whole, String(input.side), String(input.format), String(input.length), "r2");
  } catch (error) {
    throw Object.assign(error as Error, { usage });
  }
  return { output: whole, usage };
}
