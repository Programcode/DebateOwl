// Factoids' evidence cards, written from the pages that can back them.
//
// One call used to get five full pages and twelve search snippets, and was told
// it could cite any of them. Only the full pages count as verified, so most of
// its cards were dropped after the student had watched them being written. Now
// only full pages reach a writer, a few writers read them at the same time, and
// a card is checked before it is shown: what is on screen stays.

import { mergeNormalizedUsage, type NormalizedUsage } from "../_shared/cost.ts";
import type { CallEffort } from "../_shared/model-catalog.ts";
import { buildFactoidsUserPrompt, factoidsWriterInstruction } from "../_shared/prompts/factoids.ts";
import { MAX_EVIDENCE_PAGE_CHARS } from "../_shared/prompt-budget.ts";
import { applyFactoidsVerification, type ResearchContext } from "../_shared/research.ts";
import { ClaudeProviderUnavailableError } from "../_shared/provider-routing.ts";
import { type AIResult, type GenerationStream, InvalidJsonResponseError, OutputTruncatedError } from "./provider.ts";
import { type CallAI, line, record, withUsage } from "./r2-case.ts";
import { cleanGeneratedText } from "./text.ts";

/** Pages read past the number of cards asked for: some support nothing in the direction asked. */
export const SPARE_PAGES = 5;
const MAX_WRITERS = 4;
const PAGES_PER_WRITER = 2;
// When a filter leaves fewer pages than cards, one page may back this many, each with its own finding.
const MAX_CARDS_PER_PAGE = 3;
// A card its writer rates lower does not support the statement, so it is not shown.
const MIN_RELEVANCE = 50;
// A page with less text than this has no figure a card can quote.
const MIN_PAGE_CHARS = 200;
// Writers stop here, inside the 130 s request budget, so finished cards are still delivered.
const WRITING_ENDS_MS = 110_000;
// At low effort a writer finishes in 10 to 30 seconds; a slower one is taken for hung.
const LOW_EFFORT_WRITER_MS = 60_000;
// Once every card is in, the writers still running get this long to end by themselves.
const LOW_EFFORT_LAST_WORDS_MS = 10_000;
const LAST_WORDS_MS = 30_000;
const RETRY_DELAY_MS = 2_000;

export interface EvidencePage {
  url: string;
  title: string;
  published?: string;
  quality: string;
  text: string;
}

export interface EvidenceCard {
  id: string;
  shortClaim: string;
  keyFigure: string;
  context: string;
  limitations: string;
  citation: { title: string; publisher: string; date?: string; url: string; verified: string };
  howToUse: string;
  relevanceScore: number;
}

export interface EvidenceRequest {
  callAI: CallAI;
  model: string;
  effort: CallEffort;
  systemPrompt: string;
  input: Record<string, unknown>;
  research: ResearchContext;
  /** Cards the student asked for. */
  wanted: number;
  startTime: number;
  signal: AbortSignal;
  stream?: GenerationStream;
}

const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, " ").trim();

/** The pages a card may cite, best first, each document once. */
export function citablePages(research: ResearchContext): EvidencePage[] {
  const seen = new Set<string>();
  return research.readContent
    .filter((page) => page.result && page.result.qualityLabel !== "weak")
    .sort((a, b) => b.result!.qualityScore - a.result!.qualityScore)
    .flatMap((page) => {
      const text = (page.result!.content?.trim() || page.content).slice(0, MAX_EVIDENCE_PAGE_CHARS);
      // The same paper often turns up on its journal's site and in a repository.
      const title = words(page.title);
      if (text.trim().length < MIN_PAGE_CHARS || seen.has(title)) return [];
      if (title.length >= 20) seen.add(title);
      return [{ url: page.url, title: page.title, published: page.result!.publishedDate, quality: `${page.result!.sourceType}, ${page.result!.qualityLabel}`, text }];
    });
}

/** Numbers precise enough to recognize a finding by: a percentage, a decimal or a large count, not a year or an age. */
const figures = (text: string) =>
  [...text.matchAll(/(?<![\p{L}\d.,])\d+(?:[.,]\d+)*%?/gu)].map(([number]) => number)
    .filter((number) => /[.,%]/.test(number) || (number.length >= 3 && !/^(19|20)\d\d$/.test(number)));

/** Two cards that rest on the same finding, even when two pages report it in other words. */
export function sameFinding(a: EvidenceCard, b: EvidenceCard): boolean {
  const [first, second] = [words(a.keyFigure), words(b.keyFigure)];
  if (first === second) return true;
  const [short, long] = first.length < second.length ? [first, second] : [second, first];
  if (short.length >= 20 && long.includes(short)) return true;
  // The same number about the same thing.
  const others = new Set(figures(b.keyFigure));
  const terms = new Set(second.split(" ").filter((word) => /^\p{L}{5,}$/u.test(word)));
  return figures(a.keyFigure).some((number) => others.has(number)) && first.split(" ").some((word) => terms.has(word));
}

/** The finished cards in a reply that is still being written. */
export function finishedCards(text: string): unknown[] {
  const list = /"factoids"\s*:\s*\[/.exec(text);
  if (!list) return [];
  const cards: unknown[] = [];
  let depth = 0;
  let start = 0;
  let inString = false;
  for (let index = list.index + list[0].length; index < text.length; index++) {
    const char = text[index];
    if (inString) {
      if (char === "\\") index++;
      else if (char === "\"") inString = false;
    } else if (char === "\"") inString = true;
    else if (char === "{" && depth++ === 0) start = index;
    else if (char === "}" && --depth === 0) {
      try {
        cards.push(JSON.parse(text.slice(start, index + 1)));
      } catch { /* the whole reply is read again, with repair, when it ends */ }
    } else if (char === "]" && depth === 0) break;
  }
  return cards;
}

/** A model's card in the shape the browser accepts, or null when a part is missing. */
function readCard(value: unknown, pages: EvidencePage[]): EvidenceCard | null {
  const card = record(cleanGeneratedText(value));
  const citation = record(card?.citation);
  const page = pages.find((candidate) => candidate.url === citation?.url);
  // "fits" is asked for when the student set a region or timeframe.
  if (!card || !citation || !page || card.fits === false) return null;
  const field = (part: unknown) => line(typeof part === "number" ? String(part) : part, 2_000);
  const [shortClaim, keyFigure, context, limitations, howToUse] = [card.shortClaim, card.keyFigure, card.context, card.limitations, card.howToUse].map(field);
  if (!shortClaim || !keyFigure || !context || !limitations || !howToUse) return null;
  const relevance = Number(card.relevanceScore);
  return {
    id: "",
    shortClaim,
    keyFigure,
    context,
    limitations,
    citation: { title: field(citation.title) || page.title, publisher: field(citation.publisher), date: field(citation.date), url: page.url, verified: "pending" },
    howToUse,
    relevanceScore: Number.isFinite(relevance) ? Math.min(100, Math.max(0, relevance)) : 50,
  };
}

const lines = (value: unknown): string[] => (Array.isArray(value) ? value : []).map((item) => line(item, 500)).filter(Boolean);

export async function writeEvidenceCards(request: EvidenceRequest): Promise<AIResult> {
  const { callAI, model, effort, systemPrompt, input, research, wanted, signal, stream } = request;
  const pages = citablePages(research).slice(0, wanted + SPARE_PAGES);
  const perPage = Math.min(MAX_CARDS_PER_PAGE, Math.max(1, Math.ceil(wanted / Math.max(1, pages.length))));
  const writers = Math.min(MAX_WRITERS, Math.max(1, Math.ceil(pages.length / PAGES_PER_WRITER)));
  const shares = Array.from({ length: writers }, (_, writer) => pages.filter((_page, index) => index % writers === writer));

  const cards: EvidenceCard[] = [];
  const usage: Array<NormalizedUsage | undefined> = [];
  const failures: unknown[] = [];
  let extras: Record<string, unknown> = {};
  const complete = new AbortController();
  let lastWords: ReturnType<typeof setTimeout> | undefined;
  stream?.phase("writing");
  stream?.delta("{\"factoids\":[");

  const add = (card: EvidenceCard) => {
    if (cards.length >= wanted) return;
    if (cards.filter((other) => other.citation.url === card.citation.url).length >= perPage) return;
    if (cards.some((other) => sameFinding(other, card))) return;
    cards.push(card);
    card.id = String(cards.length);
    stream?.delta(`${cards.length > 1 ? "," : ""}${JSON.stringify(card)}`);
    if (cards.length === wanted) lastWords = setTimeout(() => complete.abort(), effort === "low" ? LOW_EFFORT_LAST_WORDS_MS : LAST_WORDS_MS);
  };
  const accept = (value: unknown, share: EvidencePage[]) => {
    const card = readCard(value, share);
    if (!card || card.relevanceScore < MIN_RELEVANCE) return;
    applyFactoidsVerification({ factoids: [card] }, research);
    if (card.citation.verified === "verified") add(card);
  };

  /** Runs one writer; its cards count as they are finished. False when it failed. */
  const write = async (share: EvidencePage[], withExtras: boolean): Promise<boolean> => {
    const left = WRITING_ENDS_MS - (Date.now() - request.startTime);
    const limit = AbortSignal.timeout(Math.max(0, effort === "low" ? Math.min(LOW_EFFORT_WRITER_MS, left) : left));
    let text = "";
    let read = 0;
    try {
      const result = await callAI(
        model,
        systemPrompt,
        [{ role: "user", content: `${buildFactoidsUserPrompt({ ...input, sourceCount: share.length * perPage }, renderPages(share))}\n\n${factoidsWriterInstruction(share.length, perPage, withExtras, input)}` }],
        effort,
        "factoids",
        AbortSignal.any([signal, limit, complete.signal]),
        {
          delta: (delta) => {
            text += delta;
            if (!delta.includes("}")) return;
            const finished = finishedCards(text);
            finished.slice(read).forEach((card) => accept(card, share));
            read = finished.length;
          },
          reset: () => {
            text = "";
            read = 0;
          },
          phase: () => {},
        },
      );
      usage.push(result.usage);
      const output = record(result.output) ?? {};
      // Whatever the running text missed; a card already taken is a repeat and is skipped.
      if (Array.isArray(output.factoids)) output.factoids.forEach((card) => accept(card, share));
      if (withExtras) extras = output;
      return true;
    } catch (error) {
      usage.push((error as { usage?: NormalizedUsage } | null)?.usage);
      failures.push(error);
      return false;
    }
  };

  const written = await Promise.all(shares.map((share, index) => write(share, index === shares.length - 1)));
  const unread = shares.filter((_, index) => !written[index]);
  if (unread.length > 0 && cards.length < wanted && !signal.aborted && failures.every(worthRetrying)) {
    // One call for what the failed writers left, once the others have freed their places.
    if (unread.length === shares.length) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    await write(unread.flat(), !written.at(-1));
  }
  clearTimeout(lastWords);

  const billed = mergeNormalizedUsage(usage);
  // The browser left, or the whole request ran out of time.
  if (signal.aborted) throw withUsage(signal.reason, billed, undefined);
  if (cards.length === 0 && failures.length > 0) throw withUsage(failures.at(-1), billed, undefined);
  // A writer whose own pages gave no card says so in its warnings, which is wrong beside the others' cards.
  const ownCards = Array.isArray(extras.factoids) && extras.factoids.length > 0;
  const rest = { searchSuggestions: lines(cleanGeneratedText(extras.searchSuggestions)), warnings: ownCards || cards.length === 0 ? lines(cleanGeneratedText(extras.warnings)) : [] };
  stream?.delta(`],${JSON.stringify(rest).slice(1)}`);
  stream?.finished?.();
  return { output: { factoids: cards, ...rest, verificationStatus: "complete" }, usage: billed };
}

/**
 * A busy provider, a dropped stream or a writer that hung may work the second
 * time. A refused key or credit will not, and a malformed or cut-off reply has
 * already had its second try in callAI.
 */
function worthRetrying(error: unknown): boolean {
  if (error instanceof InvalidJsonResponseError || error instanceof OutputTruncatedError) return false;
  return !(error instanceof ClaudeProviderUnavailableError) || error.status === null || error.status === 429 || error.status >= 500;
}

function renderPages(pages: EvidencePage[]): string {
  if (pages.length === 0) return "";
  return `=== WEB RESEARCH RESULTS ===\n\n${pages.map((page) =>
    `--- From: ${page.title} (${page.url}) ---\nPublished: ${page.published ?? "unknown"}\nSource quality: ${page.quality}\n${page.text}`).join("\n\n")}`;
}
