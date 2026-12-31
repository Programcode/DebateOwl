// "Regenerate" on the opening or the closing line of a finished case. The
// browser sends the case on screen (`input.currentCase`), and one short call
// writes only that section to fit it. Whenever that does not work out, the
// answer is undefined and the caller writes a whole case, as it always did.

import { canPlanCase, CASE_PLAN_MODEL } from "../_shared/model-catalog.ts";
import { CASE_SECTION_PROMPT, CASE_SECTIONS, type CaseSection, caseSectionInstruction, type KeptCase } from "../_shared/prompts/case-section.ts";
import { buildCaseWriterUserPrompt } from "../_shared/prompts/generate.ts";
import { logUsage } from "../_shared/entitlements.ts";
import type { FeatureContext } from "./features/types.ts";
import { type AIResult, callAI } from "./provider.ts";
import { record } from "./r2-case.ts";
import { sanitizePromptInput } from "./request.ts";
import { cleanGeneratedText } from "./text.ts";

/** Twice the longest case measured (a comprehensive R2 case is about 20,000 characters). */
const MAX_KEPT_CASE_CHARS = 40_000;
const MAX_ITEMS = 20;
/** Five times the slowest run measured, and it leaves the slowest whole case enough of the 130 s. */
const SECTION_TIMEOUT_MS = 15_000;

export interface CaseSectionRequest {
  section: CaseSection;
  kept: KeptCase;
  /** The speaker the case was written for, read off its parts. */
  role: string;
}

const filled = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined;

/** The section request, or undefined when there is none or it cannot be used. */
export function readCaseSection(input: Record<string, unknown>): CaseSectionRequest | undefined {
  const section = CASE_SECTIONS.find((name) => name === input.section);
  const sent = record(input.currentCase);
  if (!section || !sent) return undefined;

  let size = 0;
  let tooMany = false;
  const text = (value: unknown) => {
    const clean = typeof value === "string" ? sanitizePromptInput(value).sanitized.trim() : "";
    size += clean.length;
    return clean;
  };
  const list = (value: unknown): unknown[] => {
    const items = Array.isArray(value) ? value : [];
    tooMany ||= items.length > MAX_ITEMS;
    return items.slice(0, MAX_ITEMS);
  };
  const opening = record(sent.opening);
  const kept: KeptCase = {
    opening: { hook: text(opening?.hook), definition: text(opening?.definition), roadmap: text(opening?.roadmap) },
    arguments: list(sent.arguments).map((value) => {
      const item = record(value);
      return { title: text(item?.title), point: text(item?.point), explanation: text(item?.explanation), evidence: text(item?.evidence), whyItMatters: text(item?.whyItMatters) };
    }).filter((item) => item.title || item.point),
    reinforce: list(sent.reinforce).map((value) => ({ argument: text(record(value)?.argument), text: text(record(value)?.text) })).filter((item) => item.text),
    ifTheySay: list(sent.ifTheySay).map((value) => {
      const item = record(value);
      return { theySay: text(item?.theySay), weAnswer: text(item?.weAnswer), source: text(item?.source) };
    }).filter((item) => item.theySay || item.weAnswer),
    whyWeWin: list(sent.whyWeWin).map(text).filter(Boolean),
    closingLine: text(sent.closingLine),
  };
  if (tooMany || size > MAX_KEPT_CASE_CHARS) return undefined;
  if (!kept.arguments.length && !kept.reinforce.length && !kept.whyWeWin.length) return undefined;

  // The form may have moved on to another speaker since this case was written.
  const role = kept.reinforce.length ? "r2" : kept.whyWeWin.length ? "conc" : input.role === "intro" || input.role === "general" ? input.role : "r1";
  return { section, kept, role };
}

/** The section in a whole case's shape with the other parts empty, or undefined when it is missing. */
function shapeSection(output: unknown, { section, kept, role }: CaseSectionRequest): Record<string, unknown> | undefined {
  const written = record(output);
  const opening = record(written?.opening);
  const thesis = filled(record(written?.caseStructure)?.thesis) ?? filled(written?.thesis) ?? filled(opening?.thesis);
  const rest = { contentions: [], counters: [], sources: [] };
  if (section === "closing") {
    const closingLine = filled(written?.closingLine);
    return closingLine ? { ...rest, caseStructure: { thesis: kept.opening.roadmap }, closingLine } : undefined;
  }
  const hook = filled(opening?.hook);
  if (!hook || !thesis) return undefined;
  const definition = role === "intro" ? filled(opening?.definition) ?? kept.opening.definition : "";
  return { ...rest, caseStructure: { thesis }, opening: { hook, ...(definition ? { definition } : {}) } };
}

/** Writes the section, or returns undefined after billing what the attempt cost. */
export async function writeCaseSection(ctx: FeatureContext, request: CaseSectionRequest): Promise<Record<string, unknown> | undefined> {
  const input: Record<string, unknown> = { ...ctx.input, role: request.role };
  // Haiku without its hidden reasoning garbled hooks and closing lines, and with
  // it takes many times longer, so the model that plans whole cases writes these.
  const model = canPlanCase(ctx.model, ctx.reasoningEffort) ? CASE_PLAN_MODEL : ctx.model;
  // Written from the case alone: no research, and none of the Library's pages.
  const system = await ctx.buildSystemPromptFor("generate", null, [], CASE_SECTION_PROMPT);
  const user = buildCaseWriterUserPrompt(input, "", caseSectionInstruction(request.section, request.kept, input, request.role));
  const started = Date.now();
  let usage: AIResult["usage"];
  try {
    const result = await callAI(model, system, [{ role: "user", content: user }], ctx.reasoningEffort, "generate", AbortSignal.any([ctx.workSignal, AbortSignal.timeout(SECTION_TIMEOUT_MS)]));
    const output = shapeSection(result.output, request);
    if (output) {
      ctx.recordMainResult(result);
      await logUsage(ctx.userId, "generate", ctx.provider, model, result.usage, Date.now() - ctx.startTime);
      return {
        ...cleanGeneratedText(output) as Record<string, unknown>,
        metadata: {
          side: input.side === "con" ? "con" : "pro",
          format: String(input.format || "custom"),
          generatedAt: new Date().toISOString(),
          model: ctx.model,
          provider: ctx.provider,
          durationMs: Date.now() - ctx.startTime,
        },
      };
    }
    usage = result.usage;
  } catch (error) {
    // The student left, or the whole request ran out of time.
    if (ctx.workSignal.aborted) throw error;
    usage = (error as { usage?: AIResult["usage"] }).usage;
  }
  await logUsage(ctx.userId, "generate", ctx.provider, model, usage, Date.now() - started, "error", "section_fallback");
  return undefined;
}
