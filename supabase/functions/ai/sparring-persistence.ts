import type { JsonOutputSchema } from "../_shared/research.ts";
import { SPARRING_TURN_PLANS, type SparringTurnKind } from "../_shared/sparring-turns.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_MOTION_LENGTH = 1_200;
const MAX_LANGUAGE_LENGTH = 32;
const MAX_SPEECHES = 12;
const MAX_SPEECH_CONTENT_LENGTH = 6_000;
const MAX_ROLE_LENGTH = 120;

/** Facts the browser measured while the user spoke a speech aloud. */
export type SparringSpeechDelivery = {
  speakingSeconds: number;
  wordCount: number;
  wordsPerMinute: number;
  fillerCount: number;
  fillers: Array<{ word: string; count: number }>;
  longPauses: number;
  longestPauseSeconds: number;
};

export type SparringPersistenceSpeech = {
  id: string;
  turnId: string;
  speaker: "user" | "ai";
  side: "pro" | "con";
  role: string;
  content: string;
  createdAt: number;
  timeLimitSeconds: number;
  timeUsedSeconds: number;
  integrityToken?: string;
  delivery?: SparringSpeechDelivery;
};

export type SparringRequest = {
  action: "respond" | "score";
  sessionId: string;
  motion: string;
  userSide: "pro" | "con";
  format: "standard" | "ld" | "pf";
  difficulty: "easy" | "medium" | "hard";
  speeches: SparringPersistenceSpeech[];
  language: string;
  currentTurn?: {
    id: string;
    label: string;
    side: "pro" | "con";
    kind: SparringTurnKind;
    timeLimitSeconds: number;
  };
};

export type SparringScorecardRecord = {
  userScore: number;
  aiScore: number;
  categories: Array<{
    name: "Logic" | "Evidence" | "Delivery" | "Strategy";
    userScore: number;
    aiScore: number;
    feedback: string;
  }>;
  overallFeedback: string;
  keyMoments: string[];
  improvementAreas: string[];
  winner: "user" | "ai" | "tie";
  verdict: string;
};

type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type SparringProviderOutput =
  | { action: "respond"; speech: { content: string; strategy: string; targetedPoints: string[] } }
  | { action: "score"; scorecard: SparringScorecardRecord };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function cleanString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  // Line breaks and tabs separate words, so they become a space instead of vanishing.
  const clean = [...value.replace(/[\t\n\v\f\r]+/g, " ")]
    .filter((character) => {
      const code = character.charCodeAt(0);
      return !(code <= 0x1f || code === 0x7f || (code >= 0x200b && code <= 0x200d) || code === 0xfeff);
    })
    .join("")
    .trim();
  return clean ? clean.slice(0, maxLength) : null;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function integerInRange(value: unknown, min: number, max: number): value is number {
  return finiteNumber(value) && Number.isInteger(value) && value >= min && value <= max;
}

const MAX_DELIVERY_FILLERS = 12;

// Measurements are optional client annotations. A malformed set is dropped,
// which leaves the speech judged as typed, rather than failing the round.
function parseDelivery(value: unknown): SparringSpeechDelivery | undefined {
  if (!isRecord(value)) return undefined;
  const { speakingSeconds, wordCount, wordsPerMinute, fillerCount, longPauses, longestPauseSeconds } = value;
  if (
    !integerInRange(speakingSeconds, 0, 86_400) || !integerInRange(wordCount, 0, 6_000) ||
    !integerInRange(wordsPerMinute, 0, 600) || !integerInRange(fillerCount, 0, 6_000) ||
    !integerInRange(longPauses, 0, 1_000) || !integerInRange(longestPauseSeconds, 0, 86_400)
  ) return undefined;
  if (!Array.isArray(value.fillers) || value.fillers.length > MAX_DELIVERY_FILLERS) return undefined;
  const fillers: SparringSpeechDelivery["fillers"] = [];
  for (const item of value.fillers) {
    if (!isRecord(item)) return undefined;
    const word = cleanString(item.word, 40);
    if (!word || !integerInRange(item.count, 1, 6_000)) return undefined;
    fillers.push({ word, count: item.count });
  }
  return { speakingSeconds, wordCount, wordsPerMinute, fillerCount, fillers, longPauses, longestPauseSeconds };
}

function parseSpeech(value: unknown): SparringPersistenceSpeech | null {
  if (!isRecord(value)) return null;
  const id = cleanString(value.id, 120);
  const turnId = cleanString(value.turnId, 120);
  const role = cleanString(value.role, MAX_ROLE_LENGTH);
  const content = cleanString(value.content, MAX_SPEECH_CONTENT_LENGTH);
  const speaker = value.speaker === "user" || value.speaker === "ai" ? value.speaker : null;
  const side = value.side === "pro" || value.side === "con" ? value.side : null;
  const integrityToken = value.integrityToken === undefined ? undefined : cleanString(value.integrityToken, 128);
  if (!id || !turnId || !role || !content || !speaker || !side) return null;
  if (speaker === "ai" && !integrityToken) return null;
  if (!finiteNumber(value.createdAt) || !integerInRange(value.timeLimitSeconds, 1, 86_400) || !integerInRange(value.timeUsedSeconds, 0, 86_400)) {
    return null;
  }
  // Only the user speaks into a microphone; the opponent's turns are text.
  const delivery = speaker === "user" ? parseDelivery(value.delivery) : undefined;
  return {
    id,
    turnId,
    speaker,
    side,
    role,
    content,
    createdAt: value.createdAt,
    timeLimitSeconds: value.timeLimitSeconds,
    timeUsedSeconds: value.timeUsedSeconds,
    ...(integrityToken ? { integrityToken } : {}),
    ...(delivery ? { delivery } : {}),
  };
}

function integrityPayload(
  request: Pick<SparringRequest, "sessionId" | "motion" | "userSide" | "format" | "difficulty">,
  userId: string,
  speech: Pick<SparringPersistenceSpeech, "turnId" | "side" | "content">,
): string {
  return JSON.stringify([
    1,
    userId,
    request.sessionId,
    request.motion,
    request.userSide,
    request.format,
    request.difficulty,
    speech.turnId,
    speech.side,
    speech.content,
  ]);
}

async function importIntegrityKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function encodeBase64Url(value: ArrayBuffer): string {
  const bytes = new Uint8Array(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

/** Derive a domain-separated signing key when no dedicated deployment secret exists. */
export async function deriveSparringIntegritySecret(rootSecret: string): Promise<string> {
  const key = await importIntegrityKey(rootSecret);
  const derived = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode("DebateLab sparring integrity key v1"),
  );
  return encodeBase64Url(derived);
}

function decodeBase64Url(value: string): ArrayBuffer | null {
  try {
    const base64 = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
    const binary = atob(base64);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0)).buffer as ArrayBuffer;
  } catch {
    return null;
  }
}

/** Sign provider-authored turns so a caller cannot manufacture AI speeches. */
export async function createSparringSpeechIntegrityToken(
  request: Pick<SparringRequest, "sessionId" | "motion" | "userSide" | "format" | "difficulty">,
  userId: string,
  speech: Pick<SparringPersistenceSpeech, "turnId" | "side" | "content">,
  secret: string,
): Promise<string> {
  const key = await importIntegrityKey(secret);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(integrityPayload(request, userId, speech)));
  return encodeBase64Url(signature);
}

/** Verify every AI turn before it becomes context or a persisted score. */
export async function verifySparringTranscriptIntegrity(
  request: SparringRequest,
  userId: string,
  secret: string,
): Promise<boolean> {
  const key = await importIntegrityKey(secret);
  for (const speech of request.speeches) {
    if (speech.speaker !== "ai") continue;
    const signature = speech.integrityToken ? decodeBase64Url(speech.integrityToken) : null;
    if (!signature) return false;
    const payload = new TextEncoder().encode(integrityPayload(request, userId, speech));
    if (!(await crypto.subtle.verify("HMAC", key, signature, payload))) return false;
  }
  return true;
}

/** Validate and normalize the untrusted request before it reaches a provider. */
export function parseSparringRequest(value: unknown): { request: SparringRequest } | { error: string } {
  if (!isRecord(value)) return { error: "Invalid sparring input" };
  const action = value.action === "respond" || value.action === "score" ? value.action : null;
  const sessionId = typeof value.sessionId === "string" && UUID_PATTERN.test(value.sessionId) ? value.sessionId : null;
  const motion = cleanString(value.motion, MAX_MOTION_LENGTH);
  const userSide = value.userSide === "pro" || value.userSide === "con" ? value.userSide : null;
  const formats: SparringRequest["format"][] = ["standard", "ld", "pf"];
  const difficulties: SparringRequest["difficulty"][] = ["easy", "medium", "hard"];
  const format = typeof value.format === "string" ? formats.find((candidate) => candidate === value.format) : undefined;
  const difficulty = typeof value.difficulty === "string" ? difficulties.find((candidate) => candidate === value.difficulty) : undefined;
  const language = cleanString(value.language, MAX_LANGUAGE_LENGTH);
  const rawSpeeches = Array.isArray(value.speeches) ? value.speeches : null;
  const speeches = rawSpeeches?.length !== undefined && rawSpeeches.length <= MAX_SPEECHES
    ? rawSpeeches.map(parseSpeech)
    : null;
  if (!action || !sessionId || !motion || !userSide || !format || !difficulty || !language || !speeches || speeches.some((speech) => speech === null)) {
    return { error: "Invalid sparring session context" };
  }
  const parsedSpeeches = speeches.filter((speech): speech is SparringPersistenceSpeech => speech !== null);
  const turnPlan = SPARRING_TURN_PLANS[format];
  const normalizedSpeeches: SparringPersistenceSpeech[] = [];
  const speechIds = new Set<string>();
  for (let index = 0; index < parsedSpeeches.length; index += 1) {
    const speech = parsedSpeeches[index];
    const expected = turnPlan[index];
    if (!expected) return { error: "Sparring transcript contains too many turns" };
    const expectedTurnId = `${format}-${index + 1}`;
    const expectedSpeaker = expected.side === userSide ? "user" : "ai";
    if (speech.turnId !== expectedTurnId || speech.side !== expected.side || speech.speaker !== expectedSpeaker) {
      return { error: "Sparring transcript does not match the round plan" };
    }
    if (speech.timeUsedSeconds > expected.timeLimitSeconds || speechIds.has(speech.id)) {
      return { error: "Sparring transcript timing or identity is invalid" };
    }
    speechIds.add(speech.id);
    normalizedSpeeches.push({
      ...speech,
      role: expected.label,
      timeLimitSeconds: expected.timeLimitSeconds,
    });
  }

  if (action === "score" && normalizedSpeeches.length !== turnPlan.length) {
    return { error: "A sparring score requires the completed round transcript" };
  }

  let currentTurn: SparringRequest["currentTurn"] | undefined;
  if (action === "respond") {
    // Only the turn's id is read; the rest comes from the round plan.
    const suppliedId = isRecord(value.currentTurn) ? value.currentTurn.id : undefined;
    const expected = turnPlan[normalizedSpeeches.length];
    if (!suppliedId || !expected) return { error: "Invalid sparring current turn" };
    const expectedTurnId = `${format}-${normalizedSpeeches.length + 1}`;
    const expectedSpeaker = expected.side === userSide ? "user" : "ai";
    if (suppliedId !== expectedTurnId || expectedSpeaker !== "ai") {
      return { error: "Current turn must be the next AI turn in the round plan" };
    }
    currentTurn = { id: expectedTurnId, ...expected };
  }
  return {
    request: {
      action,
      sessionId,
      motion,
      userSide,
      format,
      difficulty,
      speeches: normalizedSpeeches,
      language,
      ...(currentTurn ? { currentTurn } : {}),
    },
  };
}

const SCORE_CATEGORY_NAMES = ["Logic", "Evidence", "Delivery", "Strategy"] as const;
const MAX_SCORE_LIST_ITEMS = 12;
const MAX_TARGETED_POINTS = 8;

/** A provider answer that fails the shape: `path` names the first failing field, never its content. */
type Checked<T> = { ok: true; value: T } | { ok: false; path: string };

const fail = (path: string): { ok: false; path: string } => ({ ok: false, path });

function checkScoreCategory(value: unknown, path: string): Checked<SparringScorecardRecord["categories"][number]> {
  if (!isRecord(value)) return fail(path);
  const name = typeof value.name === "string" ? SCORE_CATEGORY_NAMES.find((candidate) => candidate === value.name) : undefined;
  if (!name) return fail(`${path}.name`);
  if (!integerInRange(value.userScore, 0, 25)) return fail(`${path}.userScore`);
  if (!integerInRange(value.aiScore, 0, 25)) return fail(`${path}.aiScore`);
  const feedback = cleanString(value.feedback, 2_000);
  if (!feedback) return fail(`${path}.feedback`);
  return { ok: true, value: { name, userScore: value.userScore, aiScore: value.aiScore, feedback } };
}

function checkStringList(value: unknown, path: string, maxItems: number, maxLength: number): Checked<string[]> {
  if (!Array.isArray(value)) return fail(path);
  if (value.length > maxItems) return fail(`${path}.length`);
  const items: string[] = [];
  for (const [index, item] of value.entries()) {
    const clean = cleanString(item, maxLength);
    if (!clean) return fail(`${path}[${index}]`);
    items.push(clean);
  }
  return { ok: true, value: items };
}

/** Validates a scorecard, or names the first field (as `scorecard.<path>`) that is wrong. */
export function checkSparringScorecard(value: unknown): Checked<SparringScorecardRecord> {
  if (!isRecord(value)) return fail("scorecard");
  if (!Array.isArray(value.categories)) return fail("scorecard.categories");
  if (value.categories.length !== 4) return fail("scorecard.categories.length");
  const categories: SparringScorecardRecord["categories"] = [];
  for (const [index, item] of value.categories.entries()) {
    const category = checkScoreCategory(item, `scorecard.categories[${index}]`);
    if (!category.ok) return category;
    categories.push(category.value);
  }
  if (new Set(categories.map((category) => category.name)).size !== 4) return fail("scorecard.categories.name");
  const overallFeedback = cleanString(value.overallFeedback, 4_000);
  if (!overallFeedback) return fail("scorecard.overallFeedback");
  const keyMoments = checkStringList(value.keyMoments, "scorecard.keyMoments", MAX_SCORE_LIST_ITEMS, 1_000);
  if (!keyMoments.ok) return keyMoments;
  const improvementAreas = checkStringList(value.improvementAreas, "scorecard.improvementAreas", MAX_SCORE_LIST_ITEMS, 1_000);
  if (!improvementAreas.ok) return improvementAreas;
  if (!integerInRange(value.userScore, 0, 100)) return fail("scorecard.userScore");
  if (!integerInRange(value.aiScore, 0, 100)) return fail("scorecard.aiScore");
  if (value.winner !== "user" && value.winner !== "ai" && value.winner !== "tie") return fail("scorecard.winner");
  const verdict = cleanString(value.verdict, 2_000);
  if (!verdict) return fail("scorecard.verdict");
  return {
    ok: true,
    value: {
      userScore: value.userScore,
      aiScore: value.aiScore,
      categories,
      overallFeedback,
      keyMoments: keyMoments.value,
      improvementAreas: improvementAreas.value,
      winner: value.winner,
      verdict,
    },
  };
}

/** Totals and winner always follow from the four category scores, not from the model's own sums. */
function deriveSparringScore(scorecard: SparringScorecardRecord): SparringScorecardRecord {
  const userScore = scorecard.categories.reduce((total, category) => total + category.userScore, 0);
  const aiScore = scorecard.categories.reduce((total, category) => total + category.aiScore, 0);
  const winner = userScore === aiScore ? "tie" : userScore > aiScore ? "user" : "ai";
  return { ...scorecard, userScore, aiScore, winner };
}

function scorecardMatchesDerivedValues(scorecard: SparringScorecardRecord): boolean {
  const derived = deriveSparringScore(scorecard);
  return scorecard.userScore === derived.userScore && scorecard.aiScore === derived.aiScore && scorecard.winner === derived.winner;
}

/** Validates a provider answer for the action, or names the first field that is wrong. */
export function checkSparringProviderOutput(value: unknown, expectedAction: SparringRequest["action"]): Checked<SparringProviderOutput> {
  if (!isRecord(value)) return fail("$");
  if (value.action !== expectedAction) return fail("action");
  if (expectedAction === "respond") {
    if (!isRecord(value.speech)) return fail("speech");
    const content = cleanString(value.speech.content, MAX_SPEECH_CONTENT_LENGTH);
    if (!content) return fail("speech.content");
    const strategy = cleanString(value.speech.strategy, 2_000);
    if (!strategy) return fail("speech.strategy");
    const targetedPoints = checkStringList(value.speech.targetedPoints, "speech.targetedPoints", MAX_TARGETED_POINTS, 500);
    if (!targetedPoints.ok) return targetedPoints;
    return { ok: true, value: { action: "respond", speech: { content, strategy, targetedPoints: targetedPoints.value } } };
  }
  const scorecard = checkSparringScorecard(value.scorecard);
  return scorecard.ok ? { ok: true, value: { action: "score", scorecard: deriveSparringScore(scorecard.value) } } : scorecard;
}

const PROSE = { type: "string" };
const STRING_LIST = (description: string) => ({ type: "array", items: PROSE, description });

/**
 * The strict json_schema each sparring call is constrained to. Anthropic's
 * structured outputs take no numeric or array-size constraints, so the 0-25
 * category range, the four categories, and the list limits are stated in
 * descriptions and enforced by checkSparringProviderOutput.
 */
export function sparringOutputSchema(action: SparringRequest["action"]): JsonOutputSchema {
  if (action === "respond") {
    return {
      name: "sparring_speech",
      schema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["respond"] },
          speech: {
            type: "object",
            properties: {
              content: PROSE,
              strategy: PROSE,
              targetedPoints: STRING_LIST(`At most ${MAX_TARGETED_POINTS} transcript points`),
            },
            required: ["content", "strategy", "targetedPoints"],
            additionalProperties: false,
          },
        },
        required: ["action", "speech"],
        additionalProperties: false,
      },
    };
  }
  const score = (description: string) => ({ type: "integer", description });
  return {
    name: "sparring_scorecard",
    schema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["score"] },
        scorecard: {
          type: "object",
          properties: {
            userScore: score("Sum of the user's four category scores, 0-100"),
            aiScore: score("Sum of the AI's four category scores, 0-100"),
            categories: {
              type: "array",
              description: "Exactly four categories, one each of Logic, Evidence, Delivery, Strategy",
              items: {
                type: "object",
                properties: {
                  name: { type: "string", enum: [...SCORE_CATEGORY_NAMES] },
                  userScore: score("Integer 0-25"),
                  aiScore: score("Integer 0-25"),
                  feedback: PROSE,
                },
                required: ["name", "userScore", "aiScore", "feedback"],
                additionalProperties: false,
              },
            },
            overallFeedback: PROSE,
            keyMoments: STRING_LIST(`At most ${MAX_SCORE_LIST_ITEMS} key moments, each a plain string`),
            improvementAreas: STRING_LIST(`At most ${MAX_SCORE_LIST_ITEMS} improvement areas, each a plain string`),
            winner: { type: "string", enum: ["user", "ai", "tie"] },
            verdict: PROSE,
          },
          required: ["userScore", "aiScore", "categories", "overallFeedback", "keyMoments", "improvementAreas", "winner", "verdict"],
          additionalProperties: false,
        },
      },
      required: ["action", "scorecard"],
      additionalProperties: false,
    },
  };
}

export function sparringPersona(difficulty: SparringRequest["difficulty"]): "coach" | "analytical" | "aggressive" {
  return difficulty === "easy" ? "coach" : difficulty === "medium" ? "analytical" : "aggressive";
}

type SparringQuery = {
  select: (columns: string) => SparringQuery;
  eq: (column: string, value: string) => SparringQuery;
  maybeSingle: () => PromiseLike<{ data?: unknown; error?: { code?: string; message?: string } | null }>;
};

export type SparringDatabase = {
  rpc: {
    (functionName: "sparring_request_started_at", args: Record<PropertyKey, never>): PromiseLike<{ data?: unknown; error?: { code?: string; message?: string } | null }>;
    (functionName: "claim_sparring_score_session", args: { p_payload: Json; p_request_started_at: string }): PromiseLike<{ data?: unknown; error?: { code?: string; message?: string } | null }>;
  };
  from: (table: "sparring_sessions") => {
    select: (columns: string) => SparringQuery;
    insert: (row: Record<string, unknown>) => PromiseLike<{ error?: { code?: string; message?: string } | null }>;
    update: (row: Record<string, unknown>) => SparringQuery;
    delete: () => SparringQuery;
  };
};

export type SparringScoreClaim =
  | { status: "claimed"; token: string }
  | { status: "in_progress" }
  | { status: "conflict" }
  | { status: "cleared" }
  | { status: "complete"; scorecard: SparringScorecardRecord };

function buildStartedSparringSessionRow(
  request: SparringRequest,
  userId: string,
  claimToken: string,
  now = new Date().toISOString(),
): { [key: string]: Json | undefined } {
  return {
    id: request.sessionId,
    user_id: userId,
    motion: request.motion,
    user_side: request.userSide,
    format: request.format,
    difficulty: request.difficulty,
    persona: sparringPersona(request.difficulty),
    turns: request.speeches.slice(0, MAX_SPEECHES),
    judge_comments: [],
    final_evaluation: null,
    claim_token: claimToken,
    status: "in_progress",
    created_at: now,
    updated_at: now,
  };
}

/** Atomically reserve the client UUID before quota or provider work begins. */
export async function claimSparringScoreSession(
  database: SparringDatabase,
  request: SparringRequest,
  userId: string,
): Promise<SparringScoreClaim> {
  const requestStart = await database.rpc("sparring_request_started_at", {});
  if (requestStart.error || typeof requestStart.data !== "string") {
    throw new Error(requestStart.error?.message || "Failed to establish the sparring erase fence");
  }
  const claimToken = crypto.randomUUID();
  const result = await database.rpc("claim_sparring_score_session", {
    p_payload: buildStartedSparringSessionRow(request, userId, claimToken),
    p_request_started_at: requestStart.data,
  });
  if (result.error) throw new Error(result.error.message || "Failed to reserve sparring session");
  if (!isRecord(result.data) || typeof result.data.status !== "string") {
    throw new Error("Invalid sparring score claim response");
  }
  if (result.data.status === "claimed" && typeof result.data.token === "string") {
    return { status: "claimed", token: result.data.token };
  }
  if (result.data.status === "complete") {
    const stored = checkSparringScorecard(result.data.scorecard);
    if (stored.ok && scorecardMatchesDerivedValues(stored.value)) return { status: "complete", scorecard: stored.value };
    throw new Error("Stored sparring score was invalid");
  }
  if (result.data.status === "conflict" || result.data.status === "in_progress" || result.data.status === "cleared") {
    return { status: result.data.status };
  }
  throw new Error("Unknown sparring score claim response");
}

export async function completeClaimedSparringScoreSession(
  database: SparringDatabase,
  request: SparringRequest,
  userId: string,
  claimToken: string,
  scorecard: SparringScorecardRecord,
): Promise<void> {
  const result = await database.from("sparring_sessions")
    .update({
      turns: request.speeches.slice(0, MAX_SPEECHES),
      final_evaluation: scorecard,
      status: "complete",
      updated_at: new Date().toISOString(),
    })
    .eq("id", request.sessionId)
    .eq("user_id", userId)
    .eq("status", "in_progress")
    .eq("claim_token", claimToken)
    .select("id")
    .maybeSingle();
  if (!isRecord(result.data)) {
    throw new Error(result.error?.message || "Sparring session was cleared or could not be completed");
  }
}

export async function releaseSparringScoreClaim(
  database: SparringDatabase,
  sessionId: string,
  userId: string,
  claimToken: string,
): Promise<void> {
  try {
    await database.from("sparring_sessions")
      .delete()
      .eq("id", sessionId)
      .eq("user_id", userId)
      .eq("status", "in_progress")
      .eq("claim_token", claimToken)
      .select("id")
      .maybeSingle();
  } catch {
    // Best-effort cleanup. A stale in-progress claim remains private and can
    // be diagnosed without risking a cross-user delete.
  }
}
