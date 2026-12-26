// Checks the cases bench.ts wrote, without a model: is every part there and as
// long as the speech needs, and does every figure appear in the research the
// writer was given? See README.md.
//
//   deno run --allow-read scripts/case-speed/check.ts <run dir> [<run dir> ...] [--list]

import { SPEECH_MINUTES, SPOKEN_WORDS_PER_MINUTE } from "../../supabase/functions/_shared/prompts/generate.ts";

interface Case {
  opening?: { hook?: string };
  caseStructure?: { thesis?: string };
  contentions?: Array<Record<"claim" | "reasoning" | "evidence" | "impact", string>>;
  counters?: Array<{ counterpoint: string }>;
  reinforce?: Array<{ text: string }>;
  whyWeWin?: string[];
  closingLine?: string;
  sources?: unknown[];
}

const list = Deno.args.includes("--list");
const CONTENTIONS: Record<string, number> = { brief: 2, standard: 3, comprehensive: 4 };
// What the prompt asks for: 3-5 answers for the Introductor, 10-12 for R2, none for the Conclusor, 5-8 otherwise.
const COUNTERS: Record<string, [number, number]> = { intro: [3, 5], r2: [10, 12], conc: [0, 0] };
// The prompt's spoken-text rules: no conceding, no study-design words, no jargon, no talk about the research.
const BANNED = /\b(we accept|we agree|we do not deny|it is true that|that is a fair|cross-sectional|meta-analysis|longitudinal|systematic review|observational|randomi[sz]ed|correlational|sample size|peer-reviewed|contentions?|warrant|impact calculus|burden of proof|clash|our research|the research (?:does|did|provided)|the sources)\b/gi;
// Drafting that leaked into a finished field: a note to self, or markup.
const LEAKED = /\]\(|\brewrit|\bfirst sentence\b|\bversion below\b|[a-z]\.[a-zA-Z]{3,}\s/;
// English words side by side: a field that slipped out of a Hungarian or Spanish case's language.
const ENGLISH = /\b(?:the|with|who|that|and|of|to) (?:the|a|an|is|his|her|their|and|for)\b|\bmotion\b/i;
const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const figures = (text: string) => [...text.matchAll(/\d[\d.,]*/g)].map((match) => match[0].replace(/[.,]+$/, "")).filter((figure) => figure.length > 1);
const bare = (text: string) => text.replace(/(?<=\d)[.,\s\u00a0](?=\d{3})/g, "").replace(/(?<=\d),(?=\d)/g, ".");

for (const dir of Deno.args.filter((arg) => !arg.startsWith("--"))) {
  const totals = { cases: 0, missing: 0, figures: 0, unsupported: 0, banned: 0, answers: 0, answerWords: 0, budgetShare: 0, budgeted: 0, sources: 0 };
  const notes: string[] = [];
  for (const entry of [...Deno.readDirSync(dir)].sort((a, b) => a.name.localeCompare(b.name))) {
    const run = JSON.parse(Deno.readTextFileSync(`${dir}/${entry.name}`));
    const output: Case = run.case;
    const role: string = run.role;
    totals.cases++;
    const missing: string[] = [];
    const expected = role === "r2" || role === "conc" ? 0 : CONTENTIONS[run.length ?? "standard"];
    if ((output.contentions?.length ?? 0) !== expected) missing.push(`${output.contentions?.length ?? 0} arguments, not ${expected}`);
    const [low, high] = COUNTERS[role] ?? [5, 8];
    const counters = output.counters ?? [];
    if (counters.length < low || counters.length > high) missing.push(`${counters.length} answers, not ${low}-${high}`);
    for (const [name, value] of Object.entries({ hook: output.opening?.hook, thesis: output.caseStructure?.thesis, closing: output.closingLine })) if (!value) missing.push(`no ${name}`);
    if (role === "conc" && !((output.whyWeWin?.length ?? 0) >= 2)) missing.push("no reasons why we win");
    if (role === "r2" && output.reinforce?.length !== 2) missing.push("no backing up");

    const args = (output.contentions ?? []).map((item) => [item.claim, item.reasoning, item.evidence, item.impact].join(" "));
    const speech = [output.opening?.hook, output.caseStructure?.thesis, ...args, ...(output.reinforce ?? []).map((item) => item.text), ...(output.whyWeWin ?? []), output.closingLine].filter(Boolean).join(" ");
    const answers = counters.map((counter) => counter.counterpoint).join(" ");
    if (LEAKED.test(`${speech} ${answers}`)) missing.push(`leaked drafting: ${LEAKED.exec(`${speech} ${answers}`)![0]}`);
    if (run.language && run.language !== "en" && ENGLISH.test(`${speech} ${answers}`)) missing.push(`English in a ${run.language} case: "${ENGLISH.exec(`${speech} ${answers}`)![0]}"`);
    if (missing.length) totals.missing++;
    const minutes = SPEECH_MINUTES[role];
    const budget = role === "r2" ? 300 : minutes ? minutes * SPOKEN_WORDS_PER_MINUTE - (role === "r1" ? 180 : 0) : undefined;
    if (budget) {
      totals.budgeted++;
      totals.budgetShare += words(speech) / budget;
    }
    totals.answers += counters.length;
    totals.answerWords += words(answers);
    totals.sources += output.sources?.length ?? 0;

    const given = bare(JSON.stringify(run.prompts));
    const said = figures(bare(`${speech} ${answers}`));
    const unsupported = said.filter((figure) => !given.includes(figure));
    const banned = [...`${speech} ${answers}`.matchAll(BANNED)].map((match) => match[0]);
    totals.figures += said.length;
    totals.unsupported += unsupported.length;
    totals.banned += banned.length;
    if (missing.length || unsupported.length || (list && banned.length)) {
      notes.push(`  ${entry.name}: ${[...missing, ...(unsupported.length ? [`figures not in the research: ${unsupported.join(", ")}`] : []), ...(list && banned.length ? [`phrases: ${banned.join(", ")}`] : [])].join("; ")}`);
    }
  }
  console.log(`${dir.split("/").at(-1)}: ${totals.cases} cases, ${totals.missing} incomplete, speech at ${Math.round(100 * totals.budgetShare / totals.budgeted)}% of its word budget, ${(totals.answers / totals.cases).toFixed(1)} answers of ${Math.round(totals.answerWords / Math.max(1, totals.answers))} words, ${(totals.sources / totals.cases).toFixed(1)} sources, ${(totals.figures / totals.cases).toFixed(1)} figures per case, ${totals.unsupported} not in the research, ${totals.banned} banned phrases`);
  if (notes.length) console.log(notes.join("\n"));
}
