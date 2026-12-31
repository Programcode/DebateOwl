import { logUsage } from "../../_shared/entitlements.ts";
import { mergeNormalizedUsage } from "../../_shared/cost.ts";
import { callAI } from "../provider.ts";
import { writePlannedCase } from "../planned-case.ts";
import { writeR2Case } from "../r2-case.ts";
import { writePlannedR2Case } from "../r2-planned-case.ts";
import { readCaseSection, writeCaseSection } from "../case-section.ts";
import { isRecord } from "../request.ts";
import { cleanGeneratedText } from "../text.ts";
import { buildUserPrompt } from "../prompt-builder.ts";
import {
  buildDiscoveredSources,
  buildResearchContext,
  DEEP_RESEARCH,
  deepResearch,
  getResearchSources,
  withResearchPreferences,
} from "../../_shared/research.ts";
import { researchCountryForLanguage } from "../../_shared/source-quality.ts";
import { enforceGenerateControls, enforceGenerateSources } from "../../_shared/control-enforcement.ts";
import { canPlanCase, CASE_PLAN_MODEL } from "../../_shared/model-catalog.ts";
import { boundPromptSources } from "../../_shared/prompts.ts";
import { CASE_PLAN_PROMPT, CASE_WRITER_PROMPT } from "../../_shared/prompts/generate.ts";
import { JEV_MODEL } from "../../_shared/jev.ts";
import {
  identifyCaseSourceUsage,
  rankSourcesForRequest,
  type SourceAssessment,
  type SourceDecisionCandidate,
} from "../../_shared/source-decisions.ts";
import type { FeatureContext } from "./types.ts";

// Only where blind judges found these cases at least as good (scripts/case-speed/README.md).
const PLANNED_R2_LANGUAGES = ["es"];

// GENERATE: Use deep research for evidence-backed arguments
export async function handleGenerate(ctx: FeatureContext): Promise<Response> {
  const section = readCaseSection(ctx.input);
  const written = section && await writeCaseSection(ctx, section);
  if (written) return await ctx.respond({ output: written, discoveredSources: [], sourceAssessments: ctx.sourceAssessments });
  const feature = "generate" as const;
  const { req, userId, provider, model, reasoningEffort, workSignal, sources, sourceAssessments, sourceDecisionCandidates, researchDeps, startTime, researchUsageForLog, recordMainResult, buildSystemPromptFor } = ctx;
  // A whole case never sees the kept one.
  const { section: _section, currentCase: _currentCase, ...sanitizedInput } = ctx.input;
  const motion = String(sanitizedInput.motion || sanitizedInput.topic || "");
  const side = String(sanitizedInput.side || "pro");
  const format = String(sanitizedInput.format || "custom");
  const length = String(sanitizedInput.length || "standard");
  const role = String(sanitizedInput.role || "intro");
  const language = String(sanitizedInput.language || "en");

  // Perform deep research to find supporting evidence
  console.log(`[GENERATE] Starting deep research motionLength=${motion.length}`);
  ctx.stream?.phase("research");
  // A Hungarian or Spanish case looks for that country's sources first.
  const research = await deepResearch(motion, "", researchDeps, withResearchPreferences(DEEP_RESEARCH, {
    preferredSourceType: "any",
    language,
    country: researchCountryForLanguage(language),
  }));
  const discoveredSources = buildDiscoveredSources(research);
  const discoveredCandidates: SourceDecisionCandidate[] = discoveredSources.map((source) => ({
    key: source.url,
    title: source.title,
    content: source.content,
    origin: source.url,
    type: source.sourceType ?? "url",
    qualityScore: source.qualityScore,
    qualityLabel: source.qualityLabel,
  }));
  const discoveredRanking = await rankSourcesForRequest({
    feature,
    requestText: JSON.stringify(sanitizedInput),
    sources: discoveredCandidates,
    signal: workSignal,
  });
  const discoveredRankingUsage = discoveredRanking.jev?.usage ?? discoveredRanking.jevUsage;
  if (discoveredRankingUsage) await logUsage(userId, "jev_source_ranking", provider, JEV_MODEL, discoveredRankingUsage, undefined, discoveredRanking.jevUsage ? "error" : "success", discoveredRanking.jevUsage ? "jev_incomplete" : undefined);
  const discoveredAssessmentByKey = new Map(discoveredRanking.assessments.map((assessment) => [assessment.key, assessment]));
  const rankedDiscoveredSources = discoveredRanking.sources.map((candidate) => {
    const source = discoveredSources.find((item) => item.url === candidate.key)!;
    const assessment = discoveredAssessmentByKey.get(candidate.key);
    if (!assessment) return source;
    const semantic: {
      relevance: number;
      importance: 0 | 1 | 2 | 3;
      strength: 0 | 1 | 2 | 3;
      evaluatedAt: string;
      useCount: number;
      caseUseCount: number;
      lastUsedInCase?: boolean;
      lastUsedAt?: string;
    } = { relevance: assessment.relevance, importance: assessment.importance, strength: assessment.strength, evaluatedAt: assessment.evaluatedAt, useCount: 1, caseUseCount: 0 };
    return { ...source, semantic };
  });
  const discoveredOrder = new Map(discoveredRanking.sources.map((source, index) => [source.key, index]));
  research.readContent.sort((a, b) => (discoveredOrder.get(a.url) ?? Number.MAX_SAFE_INTEGER) - (discoveredOrder.get(b.url) ?? Number.MAX_SAFE_INTEGER));
  const searchContext = buildResearchContext(research);

  const writeCase = async () => {
    // The Conclusor's speech is short enough for one call.
    const planned = role === "r2" ? PLANNED_R2_LANGUAGES.includes(language) : role !== "conc";
    if (planned && canPlanCase(model, reasoningEffort)) {
      const [planSystemPrompt, writerSystemPrompt] = await Promise.all([CASE_PLAN_PROMPT, CASE_WRITER_PROMPT]
        .map((task) => buildSystemPromptFor(feature, research, sources, task)));
      const request = {
        callAI, model, searchContext,
        planSystemPrompt,
        writerSystemPrompt,
        input: { ...sanitizedInput, motion, side, role, length },
        signal: workSignal,
        stream: ctx.stream,
      };
      if (role !== "r2") return await writePlannedCase(request);
      // When that does not work out, the R2 case is written as below.
      const written = await writePlannedR2Case(request, (usage) =>
        logUsage(userId, feature, provider, CASE_PLAN_MODEL, usage, Date.now() - startTime, "error", "planned_r2_fallback"));
      if (written) return written;
    }
    const systemPrompt = await buildSystemPromptFor(feature, research);
    const userPrompt = buildUserPrompt(feature, sanitizedInput, searchContext);
    // R2 is the longest reply by far, so it is planned and written in parts at
    // the same time to finish well inside the request budget (see r2-case.ts).
    if (role === "r2") return await writeR2Case({ callAI, model, reasoningEffort, systemPrompt, userPrompt, length, signal: workSignal, stream: ctx.stream });
    return await callAI(model, systemPrompt, [{ role: "user", content: userPrompt }], reasoningEffort, "generate", workSignal, ctx.stream);
  };
  const aiResult = recordMainResult(await writeCase());
  const output = cleanGeneratedText(aiResult.output);

  // Preserve model evidence warnings when research exists. If research
  // returned no usable material, every contention still needs a source.
  if (output && typeof output === "object" && "contentions" in output) {
    const contentions = (output as { contentions?: unknown }).contentions;
    const hasUsableSources = getResearchSources(research).length > 0 || boundPromptSources(sources).length > 0;
    if (Array.isArray(contentions) && !hasUsableSources) {
      for (const contention of contentions) {
        if (contention && typeof contention === "object") {
          Object.assign(contention, { needsSource: true });
        }
      }
    }
  }

  if (output && typeof output === "object" && "metadata" in output) {
    const metadata = (output as { metadata: { generatedAt?: string; model?: string; provider?: string; durationMs?: number } }).metadata;
    metadata.generatedAt = new Date().toISOString();
    metadata.model = model;
    metadata.provider = provider;
  }
  enforceGenerateControls(output, side, format, length, role);
  // Links the model saw in this request: research pages, search results, Library origins.
  enforceGenerateSources(output, [
    ...research.readContent.map((page) => page.url),
    ...research.searches.flatMap((search) => search.results.map((result) => result.url)),
    ...research.rankedResults.map((result) => result.url),
    ...boundPromptSources(sources).flatMap((source) => source.origin ? [source.origin] : []),
  ].filter((url): url is string => typeof url === "string" && url.length > 0));

  // Build discovered sources from research
  const activeAssessmentByKey = new Map(sourceAssessments.map((assessment) => [assessment.key, assessment]));
  const usageCandidates = [
    ...sourceDecisionCandidates.filter((source) => activeAssessmentByKey.get(source.key)?.retained).map((source) => ({
      ...source,
      importance: activeAssessmentByKey.get(source.key)?.importance ?? 0,
      strength: activeAssessmentByKey.get(source.key)?.strength ?? 0,
    })),
    ...discoveredRanking.sources.filter((source) => discoveredAssessmentByKey.get(source.key)?.retained).map((source) => ({
      ...source,
      importance: discoveredAssessmentByKey.get(source.key)?.importance ?? 0,
      strength: discoveredAssessmentByKey.get(source.key)?.strength ?? 0,
    })),
  ].slice(0, 10);
  // The case is already complete, so this optional check must not inherit
  // an almost spent request budget and turn a finished case into a 500.
  ctx.stream?.phase("checking");
  const caseUsage = await identifyCaseSourceUsage({
    caseText: JSON.stringify(output),
    sources: usageCandidates,
    signal: req.signal,
  });
  const caseUsageCost = caseUsage.jev?.usage ?? caseUsage.jevUsage;
  if (caseUsageCost) await logUsage(userId, "jev_source_usage", provider, JEV_MODEL, caseUsageCost, undefined, caseUsage.jevUsage ? "error" : "success", caseUsage.jevUsage ? "jev_incomplete" : undefined);
  const usedByKey = new Map(caseUsage.sourceUsage.map((usage) => [usage.key, usage]));
  for (const assessment of sourceAssessments) {
    (assessment as SourceAssessment & { usedInCase?: boolean }).usedInCase = usedByKey.get(assessment.key)?.judgment === "used";
  }
  for (const source of rankedDiscoveredSources) {
    const semantic = "semantic" in source ? source.semantic : undefined;
    if (semantic) {
      const used = usedByKey.get(source.url)?.judgment === "used";
      semantic.lastUsedInCase = used;
      semantic.caseUseCount = used ? 1 : 0;
      if (used) semantic.lastUsedAt = new Date().toISOString();
    }
  }
  if (output && typeof output === "object" && "metadata" in output && isRecord((output as { metadata?: unknown }).metadata)) {
    (output as { metadata: Record<string, unknown> }).metadata.sourceUsage = caseUsage.sourceUsage;
  }
  console.log(`[GENERATE] Found ${discoveredSources.length} sources`);

  // Log usage and return with sources
  const latencyMs = Date.now() - startTime;
  if (output && typeof output === "object" && "metadata" in output) {
    const metadata = (output as { metadata: { durationMs?: number } }).metadata;
    metadata.durationMs = latencyMs;
  }
  await logUsage(userId, feature, provider, model, mergeNormalizedUsage([aiResult.usage, ...researchUsageForLog()]), latencyMs);
  return await ctx.respond({ output, discoveredSources: rankedDiscoveredSources, sourceAssessments });
}
