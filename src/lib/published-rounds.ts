import site from "@/config/site.json";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/env";

/**
 * /ai-debate mini rounds that visitors chose to publish. The demo-rebuttal
 * Edge Function writes them, already redacted; anyone reads them through two
 * public RPCs. Read on demand so unpublishing needs no rebuild.
 */

export interface PublishedTurn {
  argument: string;
  rebuttal: string;
  judgeNote: string;
}

export interface PublishedRound {
  slug: string;
  motion: string;
  side: "for" | "against";
  turns: PublishedTurn[];
  /** Substantial, nothing redacted, and the first published on its motion and side. */
  indexable: boolean;
  /** ISO timestamp. */
  publishedAt: string;
}

type Row = Omit<PublishedRound, "publishedAt"> & { published_at: string };

/** The list endpoint returns only the fields needed for a link. */
export type RoundLink = Pick<PublishedRound, "slug" | "motion" | "side">;
export const publishedRoundPath = (slug: string) => `/ai-debate/round/${slug}`;
export const sideLabel = (side: PublishedRound["side"]) => (side === "for" ? "For" : "Against");

const toRound = ({ published_at: publishedAt, ...row }: Row): PublishedRound => ({ ...row, publishedAt });

async function rpc<T>(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T[]> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    body: JSON.stringify(args),
    signal,
  });
  if (!response.ok) throw new Error(`${name} answered ${response.status}`);
  return await response.json() as T[];
}

/** The round, or null when no round has that slug (never published, or taken down). */
export async function fetchPublishedRound(slug: string, signal?: AbortSignal): Promise<PublishedRound | null> {
  const [row] = await rpc<Row>("get_published_demo_round", { p_slug: slug }, signal);
  return row ? toRound(row) : null;
}

export function listPublishedRounds(signal: AbortSignal): Promise<RoundLink[]> {
  return rpc<RoundLink>("list_published_demo_rounds", { p_limit: 12 }, signal);
}

/** The motion and side: unique among indexable rounds, which allow one per motion and side. */
export const roundTitle = (round: PublishedRound) => `${round.motion} (${sideLabel(round.side)}): AI debate round | ${site.brand}`;

export const roundDescription = (round: PublishedRound) =>
  `Read a visitor’s case ${round.side} the motion and the AI’s responses in this ${site.product} practice round.`;
