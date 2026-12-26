// The Sparring round plan, shared with the apps through
// packages/core/src/contract/sparring-turns.ts. The ai function refuses a round
// that does not follow it.

export type SparringTurnKind = "introductor" | "r1" | "r2" | "conclusor" | "constructive" | "rebuttal" | "summary" | "final";

export type PlannedSparringTurn = {
  label: string;
  side: "pro" | "con";
  kind: SparringTurnKind;
  timeLimitSeconds: number;
};

export const SPARRING_TURN_PLANS: Record<"standard" | "ld" | "pf", readonly PlannedSparringTurn[]> = {
  standard: [
    { label: "Pro Introductor", side: "pro", kind: "introductor", timeLimitSeconds: 240 },
    { label: "Con Introductor", side: "con", kind: "introductor", timeLimitSeconds: 240 },
    { label: "Pro R1", side: "pro", kind: "r1", timeLimitSeconds: 360 },
    { label: "Con R1", side: "con", kind: "r1", timeLimitSeconds: 360 },
    { label: "Pro R2", side: "pro", kind: "r2", timeLimitSeconds: 360 },
    { label: "Con R2", side: "con", kind: "r2", timeLimitSeconds: 360 },
    { label: "Pro Conclusor", side: "pro", kind: "conclusor", timeLimitSeconds: 180 },
    { label: "Con Conclusor", side: "con", kind: "conclusor", timeLimitSeconds: 180 },
  ],
  ld: [
    { label: "Affirmative constructive", side: "pro", kind: "constructive", timeLimitSeconds: 360 },
    { label: "Negative constructive", side: "con", kind: "constructive", timeLimitSeconds: 420 },
    { label: "First affirmative rebuttal", side: "pro", kind: "rebuttal", timeLimitSeconds: 240 },
    { label: "Negative rebuttal", side: "con", kind: "rebuttal", timeLimitSeconds: 360 },
    { label: "Second affirmative rebuttal", side: "pro", kind: "final", timeLimitSeconds: 180 },
  ],
  pf: [
    { label: "Pro constructive", side: "pro", kind: "constructive", timeLimitSeconds: 240 },
    { label: "Con constructive", side: "con", kind: "constructive", timeLimitSeconds: 240 },
    { label: "Pro rebuttal", side: "pro", kind: "rebuttal", timeLimitSeconds: 240 },
    { label: "Con rebuttal", side: "con", kind: "rebuttal", timeLimitSeconds: 240 },
    { label: "Pro summary", side: "pro", kind: "summary", timeLimitSeconds: 180 },
    { label: "Con summary", side: "con", kind: "summary", timeLimitSeconds: 180 },
    { label: "Pro final focus", side: "pro", kind: "final", timeLimitSeconds: 120 },
    { label: "Con final focus", side: "con", kind: "final", timeLimitSeconds: 120 },
  ],
};
