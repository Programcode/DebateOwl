import { logUsage } from "../../_shared/entitlements.ts";
import { mergeNormalizedUsage } from "../../_shared/cost.ts";
import { callAI } from "../provider.ts";
import { citablePages, type EvidenceCard, SPARE_PAGES, writeEvidenceCards } from "../evidence-cards.ts";
import { serverNote } from "../../_shared/server-notes.ts";
import {
  buildDiscoveredSources,
  DEEP_RESEARCH,
  deepResearch,
  withResearchPreferences,
} from "../../_shared/research.ts";
import type { FeatureContext } from "./types.ts";

// FACTOIDS: Use deep research with multiple searches
export async function handleFactoids(ctx: FeatureContext): Promise<Response> {
  const feature = "factoids" as const;
  const { userId, provider, model, reasoningEffort, workSignal, researchDeps, startTime, researchUsageForLog, recordMainResult, buildSystemPromptFor, input: sanitizedInput } = ctx;
  const claim = String(sanitizedInput.claim || "");
  const region = String(sanitizedInput.region || "Global");
  const preferredSourceType = String(sanitizedInput.sourceType || "any");
  const timeframe = String(sanitizedInput.timeframe || "");
  const sourceCount = Math.min(15, Math.max(3, Number(sanitizedInput.sourceCount || 5)));

  // Perform deep research with multiple search rounds
  ctx.stream?.phase("research");
  const research = await deepResearch(claim, region, researchDeps, withResearchPreferences(DEEP_RESEARCH, {
    preferredSourceType,
    timeframe,
    maxUrlsToRead: sourceCount + SPARE_PAGES,
  }));
  // Only these can back a card, so the student sees no page here that no card may cite.
  const citable = citablePages(research).slice(0, sourceCount + SPARE_PAGES);
  ctx.stream?.sources?.(citable.length > 0 ? citable : research.readContent);

  const aiResult = recordMainResult(await writeEvidenceCards({
    callAI,
    model,
    effort: reasoningEffort,
    systemPrompt: await buildSystemPromptFor(feature, research),
    input: sanitizedInput,
    research,
    wanted: sourceCount,
    startTime,
    signal: workSignal,
    stream: ctx.stream,
  }));
  const output = aiResult.output as { factoids: EvidenceCard[]; warnings: string[] };
  if (output.factoids.length < sourceCount) {
    output.warnings.unshift(serverNote("fewerCards", sanitizedInput.language)
      .replace("{found}", String(output.factoids.length)).replace("{wanted}", String(sourceCount)));
  }

  // The pages behind the cards, then the best others: these are saved to the Library.
  const cited = new Set(output.factoids.map((card) => card.citation.url));
  const readContent = [
    ...research.readContent.filter((page) => cited.has(page.url)),
    ...research.readContent.filter((page) => !cited.has(page.url)),
  ].slice(0, Math.max(DEEP_RESEARCH.maxUrlsToRead, cited.size));
  const discoveredSources = buildDiscoveredSources({ ...research, readContent });

  const latencyMs = Date.now() - startTime;
  // Log usage and return
  await logUsage(userId, feature, provider, model, mergeNormalizedUsage([aiResult.usage, ...researchUsageForLog()]), latencyMs);
  return await ctx.respond({ output, discoveredSources });
}
