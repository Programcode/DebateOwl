import { logUsage } from "../../_shared/entitlements.ts";
import { mergeNormalizedUsage } from "../../_shared/cost.ts";
import { callAI } from "../provider.ts";
import { cleanGeneratedText } from "../text.ts";
import { buildUserPrompt } from "../prompt-builder.ts";
import {
  applyFactoidsVerification,
  buildDiscoveredSources,
  buildResearchContext,
  DEEP_RESEARCH,
  deepResearch,
  withResearchPreferences,
} from "../../_shared/research.ts";
import type { FeatureContext } from "./types.ts";

// Pages read past the number of cards asked for: some support nothing in the direction asked.
const SPARE_PAGES = 3;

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
  // Only a card from a page read in full, and not a weak one, is kept below.
  // Offering the model anything else to cite costs the student a card.
  const citable = research.readContent.filter((page) => page.result && page.result.qualityLabel !== "weak");
  ctx.stream?.sources?.(citable.length > 0 ? citable : research.readContent);
  const searchContext = buildResearchContext(citable.length > 0 ? { ...research, searches: [], readContent: citable } : research);

  const systemPrompt = await buildSystemPromptFor(feature, research);
  const userPrompt = buildUserPrompt(feature, sanitizedInput, searchContext);
  const messages = [{ role: "user", content: userPrompt }];

  const aiResult = recordMainResult(await callAI(model, systemPrompt, messages, reasoningEffort, "factoids", workSignal, ctx.stream));
  const output = cleanGeneratedText(aiResult.output);

  // Post-process: quality floor. Only citations whose URL matches fetched,
  // non-weak research content may stay "verified"; everything else is
  // downgraded and filtered out below. Weak sources can appear only as
  // fallback context via discoveredSources, never as verified evidence.
  const cited = new Set<string>();
  const factoidsOutput = output as { factoids?: unknown; verificationStatus?: string } | null;
  if (factoidsOutput && typeof factoidsOutput === "object" && Array.isArray(factoidsOutput.factoids)) {
    applyFactoidsVerification(output, research);
    const cards = (factoidsOutput.factoids as Array<{ citation?: { url: string; verified?: string } }>)
      .filter((f) => f && typeof f === "object" && !Array.isArray(f) && f.citation?.verified === "verified")
      .slice(0, sourceCount);
    cards.forEach((card) => cited.add(card.citation!.url));
    factoidsOutput.factoids = cards;
    factoidsOutput.verificationStatus = "complete";
  }

  // These go to the student's Library: the cited pages first, and no more than before.
  const pages = [...research.readContent].sort((a, b) => Number(cited.has(b.url)) - Number(cited.has(a.url)));
  const discoveredSources = buildDiscoveredSources({ ...research, readContent: pages.slice(0, Math.max(DEEP_RESEARCH.maxUrlsToRead, cited.size)) });

  const latencyMs = Date.now() - startTime;
  // Log usage and return
  await logUsage(userId, feature, provider, model, mergeNormalizedUsage([aiResult.usage, ...researchUsageForLog()]), latencyMs);
  return await ctx.respond({ output, discoveredSources });
}
