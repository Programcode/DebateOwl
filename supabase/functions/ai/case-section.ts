// "Regenerate" on a short section of a finished case. The browser sends the
// case on screen (`input.currentCase`), and one short call writes only that
// section to fit it. The opening and the closing line come from the case alone;
// why we win and R2's backing up also get pages to cite. Whenever that does not work out, the
// answer is undefined and the caller writes a whole case, as it always did.

import { canPlanCase, CASE_PLAN_MODEL } from "../_shared/model-catalog.ts";
import { CASE_SECTION_PROMPT, CASE_SECTIONS, type CaseSection, caseSectionInstruction, type KeptCase } from "../_shared/prompts/case-section.ts";
import { buildCaseWriterUserPrompt } from "../_shared/prompts/generate.ts";
import { logUsage } from "../_shared/entitlements.ts";
import { enforceGenerateSources } from "../_shared/control-enforcement.ts";
import { mergeNormalizedUsage } from "../_shared/cost.ts";
import { boundPromptSources } from "../_shared/prompts.ts";
import { buildDiscoveredSources, buildResearchContext, deepResearch, DEEP_RESEARCH, rereadPages, type ResearchContext, type ResearchDeps, withResearchPreferences } from "../_shared/research.ts";
import { researchCountryForLanguage } from "../_shared/source-quality.ts";
import type { FeatureContext } from "./features/types.ts";
import { type AIResult, callAI } from "./provider.ts";
import { record } from "./r2-case.ts";
import { sanitizePromptInput } from "./request.ts";
import { cleanGeneratedText } from "./text.ts";

/** Twice the longest case measured (a comprehensive R2 case is about 20,000 characters). */
const MAX_KEPT_CASE_CHARS = 40_000;
const MAX_ITEMS = 20;
const MAX_PAGES = 8;
/** Five times the slowest run measured, and it leaves the slowest whole case enough of the 130 s. */
const SECTION_TIMEOUT_MS = 15_000;
/** A section with research took 7 to 12 s, and up to 23 s when it was written twice. */
const SOURCED_TIMEOUT_MS = 35_000;

export interface CaseSectionRequest {
  section: CaseSection;
  kept: KeptCase;
  /** The speaker the case was written for, read off its parts. */
  role: string;
  /** How many items the new section has: as many as the current one. */
  count: number;
  /** Pages the case cites, as the browser sent them: not verified until read. */
  pages: string[];
}

const filled = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined;

function pageUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2_000) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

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
  const count = section === "reinforce" ? kept.reinforce.length : section === "whyWeWin" ? kept.whyWeWin.length : 1;
  if (count === 0) return undefined;
  const pages = [...new Set(list(sent.pages).map(pageUrl).filter((url): url is string => Boolean(url)))].slice(0, MAX_PAGES);
  return { section, kept, role, count, pages };
}

/** The section in a whole case's shape with the other parts empty, or undefined when it is missing. */
export function shapeSection(output: unknown, { section, kept, role, count }: CaseSectionRequest): Record<string, unknown> | undefined {
  const written = record(output);
  const opening = record(written?.opening);
  const thesis = filled(record(written?.caseStructure)?.thesis) ?? filled(written?.thesis) ?? filled(opening?.thesis);
  const rest = { contentions: [], counters: [], sources: [] };
  if (section === "closing") {
    const closingLine = filled(written?.closingLine);
    return closingLine ? { ...rest, caseStructure: { thesis: kept.opening.roadmap }, closingLine } : undefined;
  }
  const items = (value: unknown) => Array.isArray(value) ? value.slice(0, count) : [];
  const sourced = { ...rest, caseStructure: { thesis: kept.opening.roadmap }, sources: Array.isArray(written?.sources) ? written.sources : [] };
  if (section === "whyWeWin") {
    const whyWeWin = items(written?.whyWeWin).map((item) => filled(item) ?? filled(record(item)?.text)).filter(Boolean);
    return whyWeWin.length === count ? { ...sourced, whyWeWin } : undefined;
  }
  if (section === "reinforce") {
    // The answers point at these arguments by number and name, so both stay.
    const reinforce = items(written?.reinforce).map((item, index) => ({ argument: kept.reinforce[index].argument, text: filled(record(item)?.text) })).filter((item) => item.text);
    return reinforce.length === count ? { ...sourced, reinforce } : undefined;
  }
  const hook = filled(opening?.hook);
  if (!hook || !thesis) return undefined;
  const definition = role === "intro" ? filled(opening?.definition) ?? kept.opening.definition : "";
  return { ...rest, caseStructure: { thesis }, opening: { hook, ...(definition ? { definition } : {}) } };
}

/** Letters and digits alone: a page read from a PDF has spaces and hyphens inside words. */
const letters = (text: string) => text.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, "");

/** Every number in the text, read the English and the continental way: "1.200" is 1200 or 1.2, and "2022-23" also names 2023. */
function numbersIn(text: string): number[][] {
  const years = text.replace(/\b((?:19|20)\d\d)([-–/])(\d\d)\b/g, (_, from, dash, to) => `${from}${dash}${from.slice(0, 2)}${to}`);
  return [...years.matchAll(/\d+(?:[.,\u00a0\u202f ]\d{3})*(?:[.,]\d+)?/g)].map(([found]) => {
    const compact = found.replace(/[\u00a0\u202f ]/g, "");
    return [Number(compact.replace(/,/g, "")), Number(compact.replace(/\./g, "").replace(",", ".")), Number(compact.replace(/[.,]/g, ""))].filter(Number.isFinite);
  });
}

/** Whether a speaker may say `said` for `found`: rounded, or in thousands or millions. A year is never rounded. */
function sameNumber(said: number, found: number): boolean {
  if (said >= 1900 && said < 2100 && Number.isInteger(said)) return said === found;
  return Math.round(found) === said || [1, 1e3, 1e6, 1e9].some((scale) => Math.abs(said * scale - found) <= found * 0.03 || Math.abs(found * scale - said) <= said * 0.03);
}

/**
 * What is wrong with the facts a section rests on, or undefined. Its proof has to
 * be on the pages it was given or in the case, and each figure in its text on the
 * pages that proof came from or in the case.
 */
export function unprovenFact(output: unknown, section: CaseSection, pages: string[], kept: KeptCase): string | undefined {
  const written = record(output)?.[section];
  const inCase = JSON.stringify(kept);
  const known = [...pages, inCase].map((page) => ({ page, letters: letters(page) }));
  for (const value of Array.isArray(written) ? written : []) {
    const item = record(value);
    const fact = filled(item?.fact);
    const text = filled(item?.text) ?? filled(value) ?? "";
    if (!fact && section === "reinforce") return "A paragraph has no fact.";
    const quoted = letters(fact ?? "");
    const pieces = quoted ? Array.from({ length: Math.max(1, Math.floor(quoted.length / 20)) }, (_, index) => quoted.slice(index * 20, index * 20 + 20)) : [];
    const from = known.map((source) => ({ ...source, found: pieces.filter((piece) => source.letters.includes(piece)).length }));
    if (pieces.filter((piece) => known.some((source) => source.letters.includes(piece))).length < pieces.length * 0.8) {
      return `This fact is not in the research word for word: "${fact!.slice(0, 300)}"`;
    }
    const proven = [inCase, ...from.filter((source) => source.found > 0).map((source) => source.page)].flatMap((source) => numbersIn(source).flat());
    const missing = numbersIn(text).find((readings) => !readings.some((reading) => reading <= 10 || proven.some((number) => sameNumber(reading, number))));
    if (missing) return `The figure ${missing[0]} is not in the source its text rests on.`;
  }
  return undefined;
}

/**
 * The text the section may cite: the case's own pages read again, and a plain
 * search next to it, so a new section can rest on facts the case does not have.
 */
async function researchSection(request: CaseSectionRequest, motion: string, language: string, deps: ResearchDeps): Promise<{ research: ResearchContext; found: ResearchContext }> {
  const locale = { language, country: researchCountryForLanguage(language) };
  const [own, found] = await Promise.all([
    rereadPages(motion, request.pages, deps, locale),
    deepResearch(motion, "", deps, withResearchPreferences(DEEP_RESEARCH, { ...locale, preferredSourceType: "any", maxFollowUpQueries: 0, overallTimeoutMs: 8_000 })),
  ]);
  // A search snippet or a weak page is no proof, so the writer does not see one.
  const strong = (page: ResearchContext["readContent"][number]) => page.result?.qualityLabel !== "weak";
  const added = { ...found, readContent: found.readContent.filter((page) => strong(page) && !own.verifiedUrls.has(page.url)) };
  const readContent = [...own.readContent.filter(strong), ...added.readContent];
  return {
    research: { searches: [], rankedResults: readContent.flatMap((page) => page.result ?? []), readContent, verifiedUrls: new Set(readContent.map((page) => page.url)) },
    found: added,
  };
}

/**
 * The browser keeps the case's own list. A new entry needs a page this run
 * read, or a saved source that has no link of its own.
 */
function citeOnlyReadPages(output: { sources: Array<{ url?: string }> }, research: ResearchContext, library: Array<{ origin?: string }>) {
  enforceGenerateSources(output, [...research.verifiedUrls, ...research.rankedResults.map((item) => item.url ?? ""), ...library.map((source) => source.origin ?? "")].filter(Boolean));
  if (library.every((source) => source.origin)) output.sources = output.sources.filter((source) => source.url);
}

/** Writes the section, or returns undefined after billing what the attempt cost. */
export async function writeCaseSection(ctx: FeatureContext, request: CaseSectionRequest): Promise<{ output: Record<string, unknown>; discoveredSources: ReturnType<typeof buildDiscoveredSources> } | undefined> {
  const input: Record<string, unknown> = { ...ctx.input, role: request.role };
  // Haiku without its hidden reasoning garbled hooks and closing lines, and with
  // it takes many times longer, so the model that plans whole cases writes these.
  const model = canPlanCase(ctx.model, ctx.reasoningEffort) ? CASE_PLAN_MODEL : ctx.model;
  // An opening or a closing line is written from the case alone: no research, and none of the Library's pages.
  const sourced = request.section === "reinforce" || request.section === "whyWeWin";
  const library = sourced ? boundPromptSources(ctx.sources) : [];
  const signal = AbortSignal.any([ctx.workSignal, AbortSignal.timeout(sourced ? SOURCED_TIMEOUT_MS : SECTION_TIMEOUT_MS)]);
  const started = Date.now();
  let usage: AIResult["usage"];
  try {
    const pages = sourced ? await researchSection(request, String(input.motion || ""), String(input.language || "en"), { ...ctx.researchDeps, signal }) : undefined;
    const system = await ctx.buildSystemPromptFor("generate", pages?.research, library, CASE_SECTION_PROMPT);
    const user = buildCaseWriterUserPrompt(input, pages ? buildResearchContext(pages.research) : "", caseSectionInstruction(request.section, request.kept, input, request.role, request.count));
    const write = async (messages: Array<{ role: string; content: string }>) => {
      const reply = await callAI(model, system, messages, ctx.reasoningEffort, "generate", signal);
      usage = mergeNormalizedUsage([usage, reply.usage]);
      return reply.output;
    };
    const proof = pages ? [...pages.research.readContent.map((page) => page.content), ...library.map((source) => source.content)] : [];
    const problem = (output: unknown) => {
      const unproven = unprovenFact(output, request.section, proof, request.kept);
      return unproven ?? (shapeSection(output, request) ? undefined : `${request.section} needs exactly ${request.count} ${request.count === 1 ? "entry" : "entries"}, each with its text.`);
    };
    let written = await write([{ role: "user", content: user }]);
    let wrong = pages && problem(written);
    if (wrong) {
      written = await write([{ role: "user", content: user }, { role: "assistant", content: JSON.stringify(written) }, { role: "user", content: `${wrong} Write the whole JSON again and correct that. Copy fact from the attached research exactly.` }]);
      wrong = problem(written);
    }
    const shaped = wrong ? undefined : shapeSection(written, request);
    if (shaped) {
      ctx.recordMainResult({ output: written, usage });
      const output = cleanGeneratedText(shaped) as Record<string, unknown> & { sources: Array<{ url?: string }> };
      if (pages) citeOnlyReadPages(output, pages.research, library);
      await logUsage(ctx.userId, "generate", ctx.provider, model, mergeNormalizedUsage([usage, ...ctx.researchUsageForLog()]), Date.now() - ctx.startTime);
      return {
        output: {
          ...output,
          metadata: {
            side: input.side === "con" ? "con" : "pro",
            format: String(input.format || "custom"),
            generatedAt: new Date().toISOString(),
            model: ctx.model,
            provider: ctx.provider,
            durationMs: Date.now() - ctx.startTime,
          },
        },
        // Pages read again are the case's own, which the browser has already.
        discoveredSources: pages ? buildDiscoveredSources(pages.found).filter((source) => source.qualityLabel !== "weak") : [],
      };
    }
  } catch (error) {
    // The student left, or the whole request ran out of time.
    if (ctx.workSignal.aborted) throw error;
    usage = mergeNormalizedUsage([usage, (error as { usage?: AIResult["usage"] }).usage]);
  }
  await logUsage(ctx.userId, "generate", ctx.provider, model, mergeNormalizedUsage([usage, ...ctx.researchUsageForLog()]), Date.now() - started, "error", "section_fallback");
  return undefined;
}
