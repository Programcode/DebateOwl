/**
 * The server and client share this catalog. Keep provider routing out of
 * feature handlers so an accepted model can only use the OpenRouter route.
 */

export type ReasoningEffort = "low" | "medium" | "high";
/** What a provider call asks for: a student's effort, or no hidden reasoning at all. */
export type CallEffort = ReasoningEffort | "none";

export interface ModelCatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly maxTokens: number;
  readonly isProOnly: boolean;
  readonly supportedEfforts: readonly ReasoningEffort[];
  /** The provider accepts a request with reasoning turned off. */
  readonly canSkipReasoning?: boolean;
}

export const MODEL_CATALOG = [
  { id: "anthropic/claude-haiku-5.5", name: "Claude Haiku 5.5", maxTokens: 128_000, isProOnly: false, supportedEfforts: ["low", "medium", "high"], canSkipReasoning: true },
  { id: "openai/gpt-6-luna", name: "GPT-6 Luna", maxTokens: 128_000, isProOnly: false, supportedEfforts: ["low", "medium", "high"] },
  { id: "anthropic/claude-opus-5.6", name: "Claude Opus 5.6", maxTokens: 128_000, isProOnly: true, supportedEfforts: ["low", "medium", "high"] },
  { id: "anthropic/claude-sonnet-5.6", name: "Claude Sonnet 5.6", maxTokens: 128_000, isProOnly: true, supportedEfforts: ["low", "medium", "high"] },
  { id: "openai/gpt-6.1-sol", name: "GPT-6.1 Sol", maxTokens: 128_000, isProOnly: true, supportedEfforts: ["low", "medium", "high"] },
  { id: "google/gemini-3.8-flash", name: "Gemini 3.8 Flash", maxTokens: 65_536, isProOnly: true, supportedEfforts: ["low", "medium", "high"] },
  { id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", maxTokens: 943_718, isProOnly: true, supportedEfforts: ["low", "high"] },
  { id: "deepseek/deepseek-v4-pro-0813", name: "DeepSeek V4 Pro", maxTokens: 384_000, isProOnly: true, supportedEfforts: ["low", "high"] },
  { id: "z-ai/glm-5.3-flash", name: "GLM-5.3 Flash", maxTokens: 131_072, isProOnly: true, supportedEfforts: ["low", "high"] },
] as const satisfies readonly ModelCatalogEntry[];

export type ModelId = (typeof MODEL_CATALOG)[number]["id"];
export const AUTO_FAST = "auto-fast" as const;
export const AUTO_PRO = "auto-pro" as const;
export const AUTO_MODEL_SELECTIONS = [
  { id: AUTO_FAST, name: "Auto Fast", isProOnly: false },
  { id: AUTO_PRO, name: "Auto Pro", isProOnly: true },
] as const;
export type AutoModelSelection = (typeof AUTO_MODEL_SELECTIONS)[number]["id"];
export type ModelSelection = ModelId | AutoModelSelection;

// The model each Auto choice runs on. Only Claude, which bills DebateOwl's own
// Anthropic key; every other family bills OpenRouter credits
// (src/test/ai/anthropic-only-guard.test.ts). Auto Pro is the cheaper Pro
// choice, so it is not Opus.
export const AUTO_MODELS: Readonly<Record<AutoModelSelection, ModelId>> = {
  [AUTO_FAST]: "anthropic/claude-haiku-5.5",
  [AUTO_PRO]: "anthropic/claude-sonnet-5.6",
};

export const DEFAULT_MODEL = "anthropic/claude-haiku-5.5" as const;
export const DEFAULT_PRO_MODEL = "anthropic/claude-opus-5.6" as const;

// Small background steps inside research (the Ask search query and the
// follow-up search queries) run on this fixed cheap model at low effort,
// whatever model the user picked. Only the answer itself uses their model.
export const BACKGROUND_MODEL: ModelId = "anthropic/claude-haiku-5.5";
export const BACKGROUND_REASONING_EFFORT: ReasoningEffort = "low";

// The short plan a case is written from (ai/planned-case.ts). Not a model
// anyone can pick, so it is not in the catalog: Sonnet 5.5 at low effort
// plans in about 8 s without hidden reasoning. Sonnet 5.6 reasoned for more than
// half of its plan and kept the first words back another 7 s; Haiku's plans
// lost to today's cases (scripts/case-speed/README.md). It adds about $0.04 to
// a case.
export const CASE_PLANNER = {
  id: "anthropic/claude-sonnet-5.5", name: "Claude Sonnet 5.5", maxTokens: 128_000, isProOnly: true, supportedEfforts: ["low", "medium", "high"],
} as const satisfies ModelCatalogEntry;
export const CASE_PLAN_MODEL = CASE_PLANNER.id;

// Retired catalog IDs that older clients (an installed PWA, a saved setting)
// may still send. Both the server and the settings store resolve them here.
// The old defaults (GPT-5.6 Luna, Claude Sonnet 5 and 5.5) move to the new
// defaults, because a saved setting cannot tell a default from a pick;
// the rest move to their family's successor, so a saved Opus pick stays Opus. A Basic ID never maps to Pro,
// so DeepSeek V4 Flash and Muse Spark 1.3 Contributor, which were Basic, move
// to the Basic default.
const RETIRED_MODEL_SUCCESSORS = new Map<string, ModelId>([
  ["openai/gpt-5.6-luna", DEFAULT_MODEL],
  ["deepseek/deepseek-v4-flash-0731", DEFAULT_MODEL],
  ["anthropic/claude-sonnet-5", DEFAULT_PRO_MODEL],
  ["anthropic/claude-sonnet-5.5", DEFAULT_PRO_MODEL],
  ["anthropic/claude-opus-5", "anthropic/claude-opus-5.6"],
  ["anthropic/claude-opus-5.5", "anthropic/claude-opus-5.6"],
  ["openai/gpt-5.6-sol", "openai/gpt-6.1-sol"],
  ["openai/gpt-5.6-terra", "openai/gpt-6.1-sol"],
  // OpenRouter dropped Muse Spark 1.3 Contributor in December 2026.
  ["meta/muse-spark-1.3", DEFAULT_MODEL],
  ["meta/muse-spark-1.3-contributor", DEFAULT_MODEL],
]);

const MODEL_BY_ID = new Map<string, ModelCatalogEntry>(MODEL_CATALOG.map((entry) => [entry.id, entry]));

export function getModelCatalogEntry(model: string): ModelCatalogEntry | undefined {
  return MODEL_BY_ID.get(model);
}

export function isAutoModelSelection(value: unknown): value is AutoModelSelection {
  return value === AUTO_FAST || value === AUTO_PRO;
}

/** The model a selection runs on. Throws when it needs Pro and the caller has none. */
export function resolveModel(selection: ModelSelection, canAccessProModels: boolean): ModelCatalogEntry {
  const entry = getModelCatalogEntry(isAutoModelSelection(selection) ? AUTO_MODELS[selection] : selection);
  if (!entry) throw new Error("Unsupported model selection");
  if (entry.isProOnly && !canAccessProModels) throw new Error("This model requires Pro access");
  return entry;
}

export function retiredModelSuccessor(model: string): ModelId | undefined {
  return RETIRED_MODEL_SUCCESSORS.get(model);
}

export function isModelSelection(value: unknown): value is ModelSelection {
  return typeof value === "string" && (isAutoModelSelection(value) || MODEL_BY_ID.has(value));
}

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return value === "low" || value === "medium" || value === "high";
}

/**
 * Whether a case is written from short plans instead of in one reasoning call
 * (ai/planned-case.ts). Only at low effort, which every student without Pro
 * gets, and only for a model that can write with reasoning turned off. A Pro
 * student who picks medium or high still gets one call that reasons throughout.
 */
export function canPlanCase(model: string, effort: ReasoningEffort): boolean {
  return effort === "low" && getModelCatalogEntry(model)?.canSkipReasoning === true;
}

export function effectiveReasoningEffort(
  model: string,
  requested: ReasoningEffort | undefined,
  canAccessProModels: boolean,
): ReasoningEffort {
  if (!canAccessProModels) return "low";
  const effort = requested ?? "medium";
  const entry = getModelCatalogEntry(model);
  return effort === "medium" && entry && !entry.supportedEfforts.includes("medium") ? "low" : effort;
}
