// Publishing a finished mini round as a public page, and taking it down.
//
// Opt-in only: the visitor ticks a box and presses Publish. The request sends
// back the session token and every turn with the signature this function gave
// it, so nobody can publish text the model did not answer or moderation did
// not pass. Claude finds private people in it and their details are removed, or
// the round is refused (privacy-check.ts); then each field is redacted
// (redact.ts). The round is indexable only when it is substantial and nothing
// was removed. The visitor receives a delete token, of which only the SHA-256
// is stored. The slug and token are derived from the session, so publishing
// again returns the same ones.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.114.0";
import { checkPrivacy, mapRound } from "./privacy-check.ts";
import { isSubstantial, redactPersonalData } from "./redact.ts";
import { publishKeys, toHex, verifySessionToken, verifyTurn } from "./signing.ts";

const MOTION_MAX = 200;
// What the table accepts once redaction has run: a 200-character motion grows
// at most 3.5 times ("a.bc" becomes "[link removed]"). A redacted round is
// never indexed, so the longer motion never reaches a title.
const STORED_MOTION_MAX = 1_000;
const ARGUMENT_MAX = 600;
const REBUTTAL_MAX = 2_000;
const JUDGE_NOTE_MAX = 1_000; // index.ts reads the first turn's note back with the same cap
/** Paid readings per session: an ordinary round takes one, a round with a name in it two. */
const READINGS_PER_SESSION = 6;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]{12}$/;
const DELETE_TOKEN = /^[0-9a-f]{64}$/;

type Json = (status: number, body: Record<string, unknown>) => Response;
type Turn = { argument: string; rebuttal: string; judgeNote: string; signature: string };

interface PublishRequest {
  sessionId: string;
  sessionToken: string;
  motion: string;
  side: "for" | "against";
  turns: Turn[];
}

// Text the client received from this function, compared byte for byte with what was signed.
const exact = (value: unknown, max: number) => (typeof value === "string" && value.length <= max ? value : null);

function parsePublishRequest(raw: Record<string, unknown>): PublishRequest | null {
  const { sessionId, sessionToken, side } = raw;
  const motion = exact(raw.motion, MOTION_MAX);
  if (typeof sessionId !== "string" || !UUID.test(sessionId) || typeof sessionToken !== "string" || sessionToken.length > 256) return null;
  if ((side !== "for" && side !== "against") || !motion || !Array.isArray(raw.turns) || raw.turns.length < 1 || raw.turns.length > 2) return null;
  const turns: Turn[] = [];
  for (const item of raw.turns) {
    if (!item || typeof item !== "object") return null;
    const turn = item as Record<string, unknown>;
    const argument = exact(turn.argument, ARGUMENT_MAX);
    const rebuttal = exact(turn.rebuttal, REBUTTAL_MAX);
    const judgeNote = exact(turn.judgeNote, JUDGE_NOTE_MAX);
    const signature = exact(turn.signature, 64);
    if (!argument || !rebuttal || judgeNote === null || !signature) return null;
    turns.push({ argument, rebuttal, judgeNote, signature });
  }
  return { sessionId, sessionToken, motion, side, turns };
}

const sha256 = async (value: string) => toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));

/** Reserves one paid reading in Postgres. No answer from it means no reading. */
async function claimReading(sessionId: string, dailyCalls: number, supabase: SupabaseClient) {
  const { data, error } = await supabase.rpc("claim_demo_publish_reading", {
    p_session_id: sessionId,
    p_readings_per_session: READINGS_PER_SESSION,
    p_daily_calls: dailyCalls,
  });
  if (error) console.error("[DEMO] publish claim failed:", error.code);
  return data === "ok" || data === "publish_limit" || data === "daily_limit" ? data : "unavailable";
}

const REFUSED_STATUS = { private_person: 422, private_details: 422, publish_limit: 429, daily_limit: 429, unavailable: 502 } as const;

export async function handlePublish(raw: Record<string, unknown>, secret: string, dailyCalls: number, supabase: SupabaseClient, json: Json): Promise<Response> {
  const request = parsePublishRequest(raw);
  if (!request) return json(400, { error: "invalid_request" });
  // The session token expires two hours after the first turn: a round is published soon after it ends, or not at all.
  if (!(await verifySessionToken(request.sessionToken, request.sessionId, secret))) {
    console.log("[DEMO] publish status=bad_session_token");
    return json(400, { error: "unknown_session" });
  }
  for (const [index, turn] of request.turns.entries()) {
    const signed = { sessionId: request.sessionId, turn: index + 1, motion: request.motion, side: request.side, ...turn };
    if (!(await verifyTurn(signed, turn.signature, secret))) {
      console.log(`[DEMO] publish status=bad_turn_signature turn=${index + 1}`);
      return json(400, { error: "invalid_round" });
    }
  }

  const { slug, deleteToken } = await publishKeys(request.sessionId, secret);
  // A retry of a publish whose answer was lost gets its page and token back, without another paid reading.
  const { data: existing, error: lookupError } = await supabase
    .from("published_demo_rounds")
    .select("indexable, motion, turns")
    .eq("slug", slug)
    .maybeSingle();
  if (lookupError) {
    console.error("[DEMO] publish lookup failed:", lookupError.code);
    return json(500, { error: "unavailable" });
  }
  if (existing) {
    const redactions = JSON.stringify(existing).match(/\bremoved\]/g)?.length ?? 0;
    console.log("[DEMO] publish status=already_published");
    return json(200, { slug, deleteToken, indexable: existing.indexable, redactions });
  }

  const checked = await checkPrivacy(
    mapRound(request, (text) => text.trim()),
    () => claimReading(request.sessionId, dailyCalls, supabase),
  );
  if (checked.status !== "ok") {
    console.log(`[DEMO] publish status=${checked.status}`);
    return json(REFUSED_STATUS[checked.status], { error: checked.status });
  }

  let redactions = checked.removed;
  const { motion, turns } = mapRound(checked.round, (text) => {
    const result = redactPersonalData(text);
    redactions += result.redactions;
    return result.text;
  });
  if (motion.length > STORED_MOTION_MAX) return json(400, { error: "invalid_request" });

  const { data, error } = await supabase.rpc("publish_demo_round", {
    p_slug: slug,
    p_session_id: request.sessionId,
    p_motion: motion,
    p_side: request.side,
    p_turns: turns,
    p_indexable: isSubstantial(turns, redactions),
    p_delete_token_hash: await sha256(deleteToken),
  });
  if (error) {
    console.error("[DEMO] publish failed:", error.code);
    return json(500, { error: "unavailable" });
  }
  const row = (Array.isArray(data) ? data[0] : data) as { status: string; indexable: boolean | null; slug: string | null } | undefined;
  console.log(`[DEMO] publish status=${row?.status ?? "unavailable"} indexable=${row?.indexable === true} redactions=${redactions}`);
  // Two publishes of one round at once: the second gets the first one's page.
  if ((row?.status !== "ok" && row?.status !== "already_published") || row.slug !== slug) return json(500, { error: "unavailable" });
  return json(200, { slug, deleteToken, indexable: row.indexable === true, redactions });
}

export async function handleUnpublish(raw: Record<string, unknown>, supabase: SupabaseClient, json: Json): Promise<Response> {
  const { slug, deleteToken } = raw;
  if (typeof slug !== "string" || !SLUG.test(slug) || typeof deleteToken !== "string" || !DELETE_TOKEN.test(deleteToken)) {
    return json(400, { error: "invalid_request" });
  }
  const { data, error } = await supabase.rpc("unpublish_demo_round", { p_slug: slug, p_delete_token_hash: await sha256(deleteToken) });
  if (error) {
    console.error("[DEMO] unpublish failed:", error.code);
    return json(500, { error: "unavailable" });
  }
  console.log(`[DEMO] unpublish removed=${data === true}`);
  return data === true ? json(200, { removed: true }) : json(404, { error: "not_found" });
}
