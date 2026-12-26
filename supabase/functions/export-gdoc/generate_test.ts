for (const [key, value] of Object.entries({
  SUPABASE_URL: "https://supabase.test",
  SUPABASE_ANON_KEY: "test-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
})) Deno.env.set(key, value);

const { buildGenerateContent } = await import("./index.ts");

/** The document text, in the order the export inserts it. */
function documentText(data: Parameters<typeof buildGenerateContent>[0]): string {
  return buildGenerateContent(data).requests
    .flatMap((request) => "insertText" in request && request.insertText ? [request.insertText.text] : [])
    .join("");
}

function assertIncludes(text: string, expected: string) {
  if (!text.includes(expected)) throw new Error(`document is missing "${expected}"\n---\n${text}`);
}

// The labels and placeholders the restructure removed from every export.
const OLD_LABELS = /Thesis|Framework|Burden of Proof|Predicted Opponent Case|Counterpoint|No framework provided|No burden of proof provided/i;

function assertExcludes(text: string, unexpected: RegExp) {
  if (unexpected.test(text)) throw new Error(`document must not contain ${unexpected}\n---\n${text}`);
}

Deno.test("Google Docs export writes a new case's opening, arguments, answers, closing line and sources", () => {
  const text = documentText({
    opening: { hook: "Picture a pupil who hides her phone to use AI at night.", definition: "By minors we mean under-16s." },
    caseStructure: { thesis: "Today we will show 1 argument that proves a ban does more harm than good." },
    contentions: [{ title: "One size fits all", claim: "A total ban ignores that children grow up.", reasoning: "A 7-year-old is not a 17-year-old.", evidence: "UNICEF said in 2025 that age limits alone fail.", impact: "Older pupils lose a learning tool." }],
    counters: [{ targetArgument: "AI makes kids cheat.", counterpoint: "Pupils cheated before AI.", source: "OECD, 2024" }],
    closingLine: "That is why a ban is the wrong answer.",
    sources: [
      { org: "UNICEF", year: "2025", claim: "Age limits alone fail", url: "https://www.unicef.org/report" },
      { org: "Old Wiki", claim: "Never linked", url: "javascript:alert(1)" },
    ],
    metadata: { side: "con", format: "custom", generatedAt: "2026-10-27T10:00:00.000Z" },
  });
  for (const expected of [
    "Opening\n", "Picture a pupil", "What we mean: By minors we mean under-16s.",
    "Argument 1: One size fits all\n", "Point: A total ban ignores", "Explanation: A 7-year-old", "Why it matters: Older pupils",
    "If they say…\n", "They say: AI makes kids cheat.\n", "We answer: Pupils cheated before AI.", "Source: OECD, 2024",
    "Closing line\n", "That is why a ban is the wrong answer.",
    "Sources\n", "• UNICEF (2025) – Age limits alone fail – https://www.unicef.org/report\n", "• Old Wiki – Never linked\n",
  ]) assertIncludes(text, expected);
  assertExcludes(text, OLD_LABELS);
  assertExcludes(text, /javascript:/);
});
