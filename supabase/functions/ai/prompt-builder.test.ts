import { buildAskBasePrompt, buildUserPrompt } from "./prompt-builder.ts";

function assertIncludes(text: string, expected: string) {
  if (!text.includes(expected)) {
    throw new Error(`Expected prompt to include "${expected}", but it was missing.\nPrompt:\n${text}`);
  }
}

const ASK_INPUT = {
  message: "QUESTION",
  mode: "general",
  citationMode: false,
  webSearchEnabled: false,
  prosConsMode: false,
  argumentMapMode: false,
  researchAvailable: false,
};

const crossfireConfig = {
  resolution: "Cities should ban private cars downtown.",
  argument: "Private cars create congestion and unsafe streets.",
  mode: "question-ai" as const,
  style: "cooperative" as const,
  durationSeconds: 180 as const,
  useSourceLibrary: false,
  seedQuestions: ["What is the mechanism?"],
};

const crossfireTranscript = [{
  id: "T1",
  sequence: 1,
  speaker: "user" as const,
  kind: "question" as const,
  text: "What is the mechanism?",
  createdAt: 1,
}];

Deno.test("generate prompt includes language and generation controls", () => {
  const prompt = buildUserPrompt("generate", {
    motion: "This house would regulate social media algorithms",
    side: "pro",
    format: "custom",
    role: "r1",
    length: "comprehensive",
    audience: "advanced",
    tone: "aggressive",
    language: "es",
  }, "SEARCH CONTEXT");

  assertIncludes(prompt, "Motion: This house would regulate social media algorithms");
  assertIncludes(prompt, "Side: pro");
  assertIncludes(prompt, "Format: custom");
  assertIncludes(prompt, "Role: r1");
  assertIncludes(prompt, "Length: comprehensive");
  assertIncludes(prompt, "Length Instruction: Return exactly 4 contentions");
  assertIncludes(prompt, "Audience: advanced");
  assertIncludes(prompt, "Audience Instruction: Assume an advanced debater");
  assertIncludes(prompt, "Tone: aggressive");
  assertIncludes(prompt, "Tone Instruction: Use sharper strategic phrasing");
  assertIncludes(prompt, "Language: Spanish (es)");
  assertIncludes(prompt, "SEARCH CONTEXT");
});

Deno.test("every AI feature carries an explicit Hungarian output instruction", () => {
  const instruction = "Language: Hungarian (hu) - Write ALL output in this language.";
  const prompts = [
    buildUserPrompt("generate", { motion: "MOTION", language: "hu" }, ""),
    buildUserPrompt("attack", { caseText: "CASE", language: "hu" }, ""),
    buildUserPrompt("brainstorm", { motion: "MOTION", language: "hu" }, ""),
    buildUserPrompt("factoids", { claim: "CLAIM", language: "hu" }, ""),
    buildAskBasePrompt({ ...ASK_INPUT, language: "hu" }),
    buildUserPrompt("sparring", { motion: "MOTION", language: "hu" }, ""),
    buildUserPrompt("crossfire", {
      operation: "next-turn",
      config: crossfireConfig,
      transcript: crossfireTranscript,
      expectedReply: "answer",
      language: "hu",
    }, ""),
    buildUserPrompt("crossfire", {
      operation: "debrief",
      config: crossfireConfig,
      transcript: crossfireTranscript,
      language: "hu",
    }, ""),
  ];
  for (const prompt of prompts) assertIncludes(prompt, instruction);
});
