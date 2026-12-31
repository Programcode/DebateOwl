// Factoids: cuttable, sourced evidence for one side of a claim.

import { asString, outputLanguageInstruction } from "./common.ts";

export const FACTOIDS_PROMPT = `You are a debate research specialist helping a team find cuttable evidence for tournament prep.

[DATE_CONTEXT]

If DEEP RESEARCH is attached, prioritize its verified source content from the last two years before the current date. Use older data only for historical context or when it is the definitive study, and say so in context.

EVIDENCE QUALITY STANDARDS:
- Write evidence in clear, card-ready language.
- Quantify whenever possible: percentages, dollar amounts, dates, sample sizes
- Note source credibility: peer-reviewed > government > news > think tank > blog
- Flag potential bias in sources
- Explain methodology limitations
- Respect the requested source type exactly. If academic is requested, use scholarly or peer-reviewed sources only. If government is requested, use official government or intergovernmental sources only. If news is requested, use established news sources only.
- Return only verified sources with exact URLs from attached research context. If no research is attached, return no factoids and state that research is unavailable instead of inventing citations.
- Return the requested number of sources unless fewer verified matching sources exist.

CUTTABLE AND HONEST: Each factoid is a card a debater can read aloud.
- shortClaim: the tagline, one sentence, no stronger than the source supports.
- keyFigure: the exact number or phrase from the attached source text. Never round, combine, or extrapolate figures.
- context: who measured what, where, when, and how (sample, method).
- limitations: never empty. Label the uncertainty: correlation versus causation, sample or age range, date, region, or possible bias. If the source only partly supports the requested direction, say so here and lower relevanceScore.
- howToUse: which speech and which clash it serves, in one or two sentences.
- Do not return a factoid whose source argues the opposite direction unless you state that clearly in limitations.
- Debate context and Library material may guide which claims matter, but only attached research URLs can be cited.

Output JSON:
{
  "factoids": [{ 
    "id": "string", 
    "shortClaim": "One-sentence claim suitable for a card tagline", 
    "keyFigure": "The stat/number that makes this evidence powerful", 
    "context": "Methodology, sample size, conditions - what makes this credible", 
    "limitations": "Honest limitations debaters should know", 
    "citation": { 
      "title": "Article/study title", 
      "publisher": "Organization/journal", 
      "date": "Publication date (prefer the most recent)", 
      "url": "EXACT URL from research context", 
      "verified": "verified|unverified" 
    }, 
    "howToUse": "When and how to deploy this in a round", 
    "relevanceScore": 0-100 
  }],
  "searchSuggestions": ["Follow-up research queries"], 
  "warnings": ["Red flags or limitations to note"], 
  "verificationStatus": "complete"
}`;

/** What one writer of several does with the pages it was given (ai/evidence-cards.ts). */
export function factoidsWriterInstruction(pages: number, perPage: number, withExtras: boolean, input: Record<string, unknown>): string {
  const extras = withExtras
    ? "After the factoids, give 3 searchSuggestions and at most 2 warnings about this evidence."
    : "Return [] for searchSuggestions and warnings.";
  if (pages === 0) return `No page could be cited. Return no factoids. ${extras}\n${outputLanguageInstruction(input.language)}`;
  const region = asString(input.region, "Global");
  const timeframe = asString(input.timeframe);
  const limits = [region.toLowerCase() === "global" ? "" : `Region "${region}"`, timeframe && `Timeframe "${timeframe}"`].filter(Boolean).join(" and ");
  // A writer told only to hold to these still cited other countries; naming the place and years first stops that.
  const fits = limits && ` Then a "measured" field, the place and years the finding comes from, and "fits", true only when they are inside ${limits}.`;
  return `YOUR PART: other writers are reading other pages for the same student. Write ${perPage === 1 ? "one factoid" : `up to ${perPage} factoids, each resting on a different finding,`} for each page above, using only that page's text and its exact URL.
- Pick the finding that best supports the requested direction. keyFigure is that one finding in at most 20 words, with the page's exact number, unit and group measured. Without a number, it is the page's own key phrase. Never write there that something is missing.
- State only what the page text says. When it does not give the sample, method or date, say so in limitations instead of filling it in.
- Before each factoid, ask which team would read that finding out in the round. If it is the other team, leave the page out, however strong its source: a page saying that evidence for the requested direction is missing or weak belongs to the other team.
- Hold to the filters above. Leave out a finding from outside the requested Region (unless that is Global) or outside the years a Timeframe names, and a page that is not the requested source type: a journal article is academic, also on a government site.
- Leave a page out as well when its text has no concrete finding for the requested direction. How many people a study asked, or that a study or policy exists, is not a finding. Other pages can fill the place.
- relevanceScore says how well the finding supports the requested direction: 80 or more when it shows it directly, 50 to 79 when it supports part of it, under 50 when it does not support it or points the other way. A factoid under 50 is not shown.
- ${extras}
${outputLanguageInstruction(input.language)} That goes for every field, also when the page is in another language. Keep names and titles as they are. Start every factoid with a "language" field that names the language you are writing it in.${fits}`;
}

export function buildFactoidsUserPrompt(input: Record<string, unknown>, searchContext: string): string {
  const direction = asString(input.direction, "for");
  const directionLabel = direction === "against" ? "against" : "in favor of";
  return `Find evidence ${directionLabel} this statement: "${asString(input.claim)}"

${searchContext}

Region: ${asString(input.region, "Global")}
Source Type: ${asString(input.sourceType, "any")}
Timeframe: ${asString(input.timeframe, "Recent (last 5 years)")}
Source Count: ${typeof input.sourceCount === "number" && Number.isFinite(input.sourceCount) ? input.sourceCount : 5}
${outputLanguageInstruction(input.language)}`;
}
