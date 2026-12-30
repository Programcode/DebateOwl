// packages/core/src/ai/schemas/generate.ts
import { z } from 'zod';

export const GenerateInputSchema = z.object({
  // A catalog key, not text: the form shows it in the interface language.
  motion: z.string().trim().min(1, 'validation.motionRequired'),
  side: z.enum(['pro', 'con']),
  format: z.enum(['custom', 'bp', 'policy', 'classroom']), // Kept others for backward compatibility but UI will restrict
  role: z.enum(['intro', 'r1', 'r2', 'conc', 'general']),
  length: z.enum(['brief', 'standard', 'comprehensive']),
  audience: z.enum(['beginner', 'intermediate', 'advanced']),
  tone: z.enum(['formal', 'conversational', 'aggressive']),
});

export type GenerateInput = z.infer<typeof GenerateInputSchema>;

// New fields accept null as well as absence: models often send null for a
// field the prompt says to omit.
// Each argument reads Title, Point (claim), Explanation (reasoning), Evidence and
// Why it matters (impact). The keys stay as they were so saved cases keep loading.
export const ContentionSchema = z.object({
  id: z.string(),
  title: z.string().nullish(),
  claim: z.string(),
  reasoning: z.string(),
  evidence: z.string(),
  needsSource: z.boolean(),
  sourceQuery: z.string().optional(),
  impact: z.string(),
});

/** Older cases only: the Introductor's hook and bridge, now part of the opening. */
export const ExordioSchema = z.object({
  hook: z.string(),
  transition: z.string(),
});

export const OpeningSchema = z.object({
  hook: z.string(),
  /** One line defining a motion term, only when the term is genuinely unclear. */
  definition: z.string().nullish(),
});

/** One "If they say…" item: their claim, our answer, and an optional source. */
export const CounterSchema = z.object({
  targetArgument: z.string(),
  counterpoint: z.string(),
  /** Older cases only: a second, in-round phrasing of the answer. */
  rebuttal: z.string().optional(),
  source: z.string().nullish(),
});

/**
 * R2 only: one block backing up an argument the team already made, in the
 * style "Our second argument was about bullying…", instead of new arguments.
 */
export const ReinforceSchema = z.object({
  /** Which earlier argument this backs up, e.g. "Our second argument: bullying". */
  argument: z.string(),
  text: z.string(),
});

export const CaseSourceSchema = z.object({
  org: z.string(),
  year: z.string().nullish(),
  claim: z.string(),
  url: z.string().nullish(),
});

export const GenerateOutputSchema = z.object({
  opening: OpeningSchema.nullish(),
  exordio: ExordioSchema.optional(),
  // thesis is the opening's "we will show N arguments that prove…" line. The
  // other three are older cases' sections, shown only when they have content.
  caseStructure: z.object({
    thesis: z.string(),
    framework: z.string().optional(),
    keyDefinitions: z.array(z.string()).optional(),
    burdenOfProof: z.string().optional(),
  }),
  contentions: z.array(ContentionSchema),
  /** Older cases only; new cases fold the opponent's arguments into counters. */
  predictedOpponentCase: z.object({
    likelyArguments: z.array(z.string()).optional(),
    strategicWeaknesses: z.array(z.string()).optional(),
    keyClashes: z.array(z.string()).optional(),
  }).optional(),
  counters: z.array(CounterSchema),
  /** R2 only: about two minutes backing up the team's arguments. */
  reinforce: z.array(ReinforceSchema).nullish(),
  /** Conclusor only: two or three summaries of why our side wins. */
  whyWeWin: z.array(z.string()).nullish(),
  closingLine: z.string().nullish(),
  sources: z.array(CaseSourceSchema).nullish(),
  metadata: z.object({
    side: z.enum(['pro', 'con']),
    format: z.string(),
    motion: z.string().optional(),
    /** What the case was asked for, so one of its sections can be written again. */
    role: GenerateInputSchema.shape.role.optional(),
    length: GenerateInputSchema.shape.length.optional(),
    generatedAt: z.string(),
    model: z.string().optional(),
    provider: z.string().optional(),
    durationMs: z.number().optional(),
    sourceUsage: z.array(z.object({
      key: z.string(),
      id: z.string().optional(),
      title: z.string(),
      origin: z.string().optional(),
      importance: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
      strength: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
      probability: z.number().min(0).max(1),
      judgment: z.enum(['used', 'uncertain', 'not_used']),
    })).max(10).optional(),
  }),
});

export type GenerateOutput = z.infer<typeof GenerateOutputSchema>;
export type Contention = z.infer<typeof ContentionSchema>;
export type Counter = z.infer<typeof CounterSchema>;
export type CaseSource = z.infer<typeof CaseSourceSchema>;
export type Reinforcement = z.infer<typeof ReinforceSchema>;
