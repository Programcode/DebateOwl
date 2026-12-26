// A case written from one plan, for a model that can write without hidden
// reasoning (canPlanCase). CASE_PLAN_MODEL picks the arguments, the other
// side's claims and the fact behind each. The writers do not wait for all of
// it: both halves of the speech start once the arguments are planned, the first
// answers once theirs are, and the last when the plan ends.
// scripts/case-speed/README.md has the measurements.

import { mergeNormalizedUsage } from "../_shared/cost.ts";
import { CASE_PLAN_MODEL } from "../_shared/model-catalog.ts";
import { buildCasePlanUserPrompt, buildCaseWriterUserPrompt, caseAnswersInstruction, caseSpeechInstruction, planCounts, type PlannedClaim } from "../_shared/prompts/generate.ts";
import type { Provider } from "../_shared/research.ts";
import { type AIResult, AIResponseValidationError, type GenerationStream } from "./provider.ts";
import { type CallAI, type CasePart, line, record, writeCaseParts } from "./r2-case.ts";

// The answers the last writer takes. It starts last, so it gets the least to write.
const LAST_ANSWERS = 2;

export interface PlannedCaseRequest {
  callAI: CallAI;
  provider: Provider;
  /** Writes the text; the plan has its own model. */
  model: string;
  /** The generate system prompt around CASE_PLAN_PROMPT. */
  planSystemPrompt: string;
  /** The same around CASE_WRITER_PROMPT, for every part. */
  writerSystemPrompt: string;
  input: Record<string, unknown>;
  searchContext: string;
  signal: AbortSignal;
  stream?: GenerationStream;
}

/** Plan rows of [heading, point, fact, source]; one without a heading or a point is left out. */
export function plannedClaims(rows: unknown): PlannedClaim[] {
  return (Array.isArray(rows) ? rows : []).flatMap((row) => {
    if (!Array.isArray(row)) return [];
    const [heading, point, fact, source] = [line(row[0], 400), line(row[1], 600), line(row[2], 600), line(row[3], 200)];
    return heading && point ? [{ heading, point, fact, source }] : [];
  });
}

/** The rows a plan still being written has finished, so a writer can start on them. */
export function finishedRows(text: string): { points: PlannedClaim[]; answers: PlannedClaim[] } {
  const split = text.search(/"answers"\s*:/);
  const read = (part: string) => plannedClaims([...part.matchAll(/\[\s*"(?:[^"\\]|\\.)*"(?:\s*,\s*"(?:[^"\\]|\\.)*")*\s*\]/g)].flatMap(([row]) => {
    try {
      return [JSON.parse(row)];
    } catch {
      return [];
    }
  }));
  return { points: read(split === -1 ? text : text.slice(0, split)), answers: split === -1 ? [] : read(text.slice(split)) };
}

/** A value one part hands to another. A part that waits stops when the case does. */
function handOver<T>() {
  let give!: (value: T) => void;
  const given = new Promise<T>((resolve) => {
    give = resolve;
  });
  const take = (signal: AbortSignal) => new Promise<T>((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    void given.then(resolve);
  });
  return { give, take };
}

export async function writePlannedCase(request: PlannedCaseRequest): Promise<AIResult> {
  const { callAI, provider, model, input, searchContext } = request;
  const counts = planCounts(input);
  request.stream?.phase("writing");
  const firstAnswers = counts.answers - LAST_ANSWERS;
  const planned = handOver<PlannedClaim[]>();
  const toAnswer = handOver<{ points: PlannedClaim[]; answers: PlannedClaim[] }>();
  const write = (part: string, signal: AbortSignal, stream?: GenerationStream) =>
    callAI(provider, model, request.writerSystemPrompt, [{ role: "user", content: buildCaseWriterUserPrompt(input, searchContext, part) }], "none", "caseWriterPart", signal, stream);

  // The first writer also has the opening and the closing line, so it takes fewer arguments.
  const half = Math.floor(counts.points / 2);
  const speech = (from: number, to: number): CasePart => async (signal, stream) => {
    const written = await write(caseSpeechInstruction(await planned.take(signal), { from, to }, input), signal, stream);
    const output = record(written.output);
    // A writer that also writes someone else's arguments keeps only its own.
    const contentions = Array.isArray(output?.contentions) ? output.contentions.slice(0, to - from) : [];
    return { ...written, output: { ...output, contentions } };
  };

  const earlyAnswers: CasePart = async (signal) => {
    const { points, answers } = await toAnswer.take(signal);
    return await write(caseAnswersInstruction(answers, points, input), signal);
  };

  const planAndLastAnswers: CasePart = async (signal) => {
    let text = "";
    const release = ({ points, answers }: ReturnType<typeof finishedRows>) => {
      if (points.length < counts.points) return;
      planned.give(points.slice(0, counts.points));
      if (answers.length >= firstAnswers) toAnswer.give({ points: points.slice(0, counts.points), answers: answers.slice(0, firstAnswers) });
    };
    const plan = await callAI(provider, CASE_PLAN_MODEL, request.planSystemPrompt, [{ role: "user", content: buildCasePlanUserPrompt(input, searchContext) }], "low", "casePlan", signal, {
      delta: (delta) => {
        text += delta;
        if (delta.includes("]")) release(finishedRows(text));
      },
      reset: () => {
        text = "";
      },
      phase: () => {},
    });
    const output = record(plan.output);
    const [points, answers] = [plannedClaims(output?.points), plannedClaims(output?.answers)];
    // The speech needs every argument; an answer or two short still makes a usable case.
    if (points.length < counts.points) throw new AIResponseValidationError("plan.points", plan.usage);
    if (answers.length < firstAnswers) throw new AIResponseValidationError("plan.answers", plan.usage);
    release({ points, answers });
    const last = answers.slice(firstAnswers, counts.answers);
    if (last.length === 0) return { output: {}, usage: plan.usage };
    try {
      const written = await write(caseAnswersInstruction(last, points.slice(0, counts.points), input), signal);
      return { output: written.output, usage: mergeNormalizedUsage([plan.usage, written.usage]) };
    } catch (error) {
      // The plan finished before the writing failed, so it is still billed.
      const failure = error as { usage?: AIResult["usage"]; completedUsage?: AIResult["usage"] };
      throw Object.assign(failure, { usage: mergeNormalizedUsage([plan.usage, failure.usage]), completedUsage: mergeNormalizedUsage([plan.usage, failure.completedUsage]) });
    }
  };

  const written = await writeCaseParts([speech(0, half), speech(half, counts.points), earlyAnswers, planAndLastAnswers], request.signal, request.stream);
  const whole = written.output as { contentions: unknown[] };
  return {
    ...written,
    output: {
      ...whole,
      contentions: whole.contentions.map((contention, index) => ({ ...record(contention), id: String(index + 1) })),
      // The handler fills in the side, format, model and time.
      metadata: {},
    },
  };
}
