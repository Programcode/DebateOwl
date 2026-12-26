// A case written from one plan, for a model that can write without hidden
// reasoning (canPlanCase). The plan reasons at low effort about the arguments,
// the other side's claims and what the sources really found. The speech starts
// as soon as the plan has listed the arguments, and the answers, in two halves,
// once it is complete. scripts/case-speed/README.md has the measurements.

import { mergeNormalizedUsage, type NormalizedUsage } from "../_shared/cost.ts";
import { buildCasePlanUserPrompt, caseAnswersInstruction, caseSpeechInstruction, planCounts, type PlannedClaim } from "../_shared/prompts/generate.ts";
import type { JsonOutputSchema, Provider } from "../_shared/research.ts";
import { type AIResult, AIResponseValidationError, type GenerationStream } from "./provider.ts";
import { type CallAI, line, mergeCaseParts, record, writeCaseParts } from "./r2-case.ts";

// Only the plan is held to a schema. Writing without reasoning under one, Claude
// Haiku ended a quarter of the opening hooks with stray markup or a second
// version of the sentence; as plain JSON, none.
const CLAIM_FIELDS = ["heading", "point", "fact", "source"];
const CLAIMS = {
  type: "array",
  items: { type: "object", properties: Object.fromEntries(CLAIM_FIELDS.map((name) => [name, { type: "string" }])), required: CLAIM_FIELDS, additionalProperties: false },
};
const PLAN_SCHEMA: JsonOutputSchema = {
  name: "case_plan",
  schema: { type: "object", properties: { points: CLAIMS, answers: CLAIMS }, required: ["points", "answers"], additionalProperties: false },
};

export interface PlannedCaseRequest {
  callAI: CallAI;
  provider: Provider;
  model: string;
  /** The ordinary generate system prompt, which writes the speech. */
  systemPrompt: string;
  /** The same context around CASE_PLAN_PROMPT and CASE_ANSWERS_PROMPT. */
  planSystemPrompt: string;
  answersSystemPrompt: string;
  userPrompt: string;
  input: Record<string, unknown>;
  searchContext: string;
  signal: AbortSignal;
  stream?: GenerationStream;
}

export function parsePlannedClaims(value: unknown, count: number): PlannedClaim[] {
  return (Array.isArray(value) ? value : []).flatMap((item) => {
    const claim = record(item);
    const planned = { heading: line(claim?.heading, 400), point: line(claim?.point, 600), fact: line(claim?.fact, 600), source: line(claim?.source, 200) };
    return planned.heading && planned.point ? [planned] : [];
  }).slice(0, count);
}

/** The finished points of a plan still being written, once it has moved on to the answers. */
export function pointsSoFar(text: string): unknown {
  const end = text.search(/,\s*"answers"\s*:/);
  if (end === -1) return undefined;
  try {
    return record(JSON.parse(`${text.slice(0, end)}}`))?.points;
  } catch {
    return undefined;
  }
}

export async function writePlannedCase(request: PlannedCaseRequest): Promise<AIResult> {
  const { callAI, provider, model, input, userPrompt } = request;
  const counts = planCounts(input);
  const ask = (instruction: string) => [{ role: "user", content: `${userPrompt}\n\n${instruction}` }];
  let releasePoints!: (points: PlannedClaim[]) => void;
  const plannedPoints = new Promise<PlannedClaim[]>((resolve) => {
    releasePoints = resolve;
  });

  const speech = async (signal: AbortSignal, stream?: GenerationStream): Promise<AIResult> => {
    // A failed plan stops this part through its signal.
    const points = await new Promise<PlannedClaim[]>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      void plannedPoints.then(resolve);
    });
    return await callAI(provider, model, request.systemPrompt, ask(caseSpeechInstruction(points, input)), "none", "caseWriterPart", signal, stream);
  };

  const planAndAnswers = async (signal: AbortSignal): Promise<AIResult> => {
    let text = "";
    const watch: GenerationStream = {
      delta: (delta) => {
        text += delta;
        if (!delta.includes(":")) return;
        const points = parsePlannedClaims(pointsSoFar(text), counts.points);
        if (points.length === counts.points) releasePoints(points);
      },
      reset: () => {
        text = "";
      },
      phase: () => {},
    };
    const plan = await callAI(provider, model, request.planSystemPrompt, [{ role: "user", content: buildCasePlanUserPrompt(input, request.searchContext) }], "low", "casePlan", signal, watch, PLAN_SCHEMA);
    const points = parsePlannedClaims(record(plan.output)?.points, counts.points);
    const answers = parsePlannedClaims(record(plan.output)?.answers, counts.answers);
    // The speech needs every argument; an answer or two short still makes a usable case.
    if (points.length < counts.points) throw new AIResponseValidationError("plan.points", plan.usage);
    if (answers.length < counts.answers - 2) throw new AIResponseValidationError("plan.answers", plan.usage);
    releasePoints(points);
    const half = Math.ceil(answers.length / 2);
    const write = (claims: PlannedClaim[]) => callAI(provider, model, request.answersSystemPrompt, ask(caseAnswersInstruction(claims, points, input)), "none", "caseWriterPart", signal);
    const settled = await Promise.allSettled([write(answers.slice(0, half)), write(answers.slice(half))]);
    const usage = mergeNormalizedUsage([plan.usage, ...settled.map((result) => (result.status === "fulfilled" ? result.value : result.reason as { usage?: NormalizedUsage })?.usage)]);
    const failed = settled.find((result) => result.status === "rejected");
    if (failed) throw Object.assign(failed.reason as Error, { usage, completedUsage: plan.usage });
    return { output: mergeCaseParts(settled.map((result) => (result as PromiseFulfilledResult<AIResult>).value.output)), usage };
  };

  const written = await writeCaseParts([speech, planAndAnswers], request.signal, request.stream);
  // The handler fills in the side, format, model and time.
  return { ...written, output: { ...written.output as Record<string, unknown>, metadata: {} } };
}
