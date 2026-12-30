import type { CallEffort } from "./model-catalog.ts";

/**
 * How long each AI reply may be. Change the numbers here; every provider call
 * picks its cap from this table.
 *
 * Each value is the visible reply budget in tokens. The request's max_tokens
 * adds room for hidden reasoning on top (see outputTokenLimit), because
 * OpenRouter counts reasoning and reply against the same limit.
 */
export const REPLY_TOKEN_CAPS = {
  /** Ask, both the streamed chat and the structured JSON modes. */
  ask: 1_500,
  /** One Crossfire question or answer. */
  crossfireTurn: 1_000,
  /** The turn-cited Crossfire debrief: six arrays of findings. */
  crossfireDebrief: 2_000,
  /** One Sparring opponent speech: up to 7 minutes, 6,000 characters. */
  sparringSpeech: 2_500,
  /** The Sparring scorecard: four categories, moments, areas, verdict. */
  sparringScore: 3_000,
  /**
   * A full case, any length setting. Claude Haiku can write past 6,000 on a
   * comprehensive case; a cut-off reply is then written again from the start
   * at twice the cap, which took Auto Fast cases past the function's time
   * limit. The cap only bounds the reply, so room costs nothing unless used.
   */
  generate: 12_000,
  /**
   * The plan a case is written from in parts: our arguments and the claims the
   * other side will make, one line each. Written at low effort before the
   * parts below.
   */
  casePlan: 3_000,
  /**
   * One of the parts a planned case is written in at the same time, such as
   * the speech or a few answers. A part is a fraction of the case, so
   * its smaller cap also keeps its reasoning budget (a share of max_tokens)
   * small enough that the slowest part finishes well inside the 130 s budget.
   */
  caseWriterPart: 6_000,
  attack: 4_000,
  brainstorm: 4_000,
  /** The cards one Factoids writer writes: up to five, or nine short of pages. */
  factoids: 8_000,
  /** Research sub-calls: the search decision and follow-up queries. */
  research: 400,
} as const;

export type ReplyCap = keyof typeof REPLY_TOKEN_CAPS;

/**
 * A reply cut off at its cap is retried once with this many times the budget.
 * Truncated JSON cannot be parsed, so the retry is the only way to save it.
 */
export const TRUNCATION_RETRY_FACTOR = 2;

/**
 * The percentage of max_tokens a budget-based model (Claude) may spend on
 * reasoning at each effort. OpenRouter sets its budget to
 * max(max_tokens * share, 1024).
 * https://openrouter.ai/docs/use-cases/reasoning-tokens
 */
const REASONING_SHARE_PERCENT: Record<CallEffort, number> = { none: 0, low: 20, medium: 50, high: 80 };

/**
 * Reasoning room kept on top of the reply at each effort. Effort-based models
 * (OpenAI, Gemini 3, DeepSeek) decide how long they think and take no budget,
 * so this is a floor sized for them; a reply that still runs out is retried.
 * The low floor also stays above Claude's 1024-token minimum budget.
 */
const REASONING_HEADROOM: Record<CallEffort, number> = { none: 0, low: 2_048, medium: 4_096, high: 8_192 };

/**
 * More reasoning room than the effort's floor, for a reply that measured it.
 * A case is long JSON written after a lot of planning: Claude Haiku at low
 * effort reasoned for 6,000-10,000 tokens on an R2 case, far past its share
 * of 15,000, and one reply was cut off and finished only at 128 s of the
 * 130 s budget. The room only bounds the reply, so it costs nothing unless used.
 */
export const REASONING_FLOOR_TOKENS: Partial<Record<ReplyCap, number>> = {
  generate: 10_000,
  casePlan: 10_000,
  caseWriterPart: 10_000,
  // Haiku at low effort reasoned for up to 6,000 tokens here too, against
  // 2,048 of room: some answers were cut off and written again from the start,
  // which took 62-73 s instead of about 27 s.
  attack: 10_000,
  brainstorm: 10_000,
  factoids: 10_000,
};

/**
 * The max_tokens to send so the reply keeps `replyTokens` after reasoning:
 * after Claude's full budget, and after the headroom for every other model.
 * Bounded by the model's own limit.
 */
export function outputTokenLimit(
  replyTokens: number,
  effort: CallEffort,
  modelMaxTokens: number,
  reasoningFloor = 0,
): number {
  const afterBudget = Math.ceil((replyTokens * 100) / (100 - REASONING_SHARE_PERCENT[effort]));
  const headroom = effort === "none" ? 0 : Math.max(REASONING_HEADROOM[effort], reasoningFloor);
  return Math.min(modelMaxTokens, Math.max(afterBudget, replyTokens + headroom));
}
