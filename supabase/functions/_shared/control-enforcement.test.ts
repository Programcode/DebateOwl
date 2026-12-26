import { enforceGenerateControls, enforceGenerateSources } from "./control-enforcement.ts";

Deno.test("generate controls pin metadata and trim contentions to the length target", () => {
  const output: Record<string, unknown> = {
    exordio: { hook: "h", transition: "t" },
    contentions: [{}, {}, {}, {}, {}],
    metadata: {},
  };
  enforceGenerateControls(output, "con", "custom", "brief", "r1");
  const meta = output.metadata as { side: string; format: string };
  if (meta.side !== "con") throw new Error("side not enforced");
  if ((output.contentions as unknown[]).length !== 2) throw new Error("brief must cap at 2 contentions");
  if ("exordio" in output) throw new Error("exordio must be removed for non-intro roles");

  const intro: Record<string, unknown> = {
    exordio: { hook: "h", transition: "t" },
    contentions: [{}, {}, {}],
    metadata: {},
  };
  enforceGenerateControls(intro, "pro", "custom", "standard", "intro");
  if (!("exordio" in intro)) throw new Error("intro role keeps a model-provided exordio");
});

Deno.test("case sources keep only links the research or Library supplied", () => {
  const output: Record<string, unknown> = {
    sources: [
      { org: "UNICEF", year: 2025, claim: "Age limits alone do not keep children safe", url: "https://www.unicef.org/report#section" },
      { org: "Made Up Institute", year: "2024", claim: "Invented figure", url: "https://made-up.example/study" },
      { org: "Library page", claim: "From the student's sources", url: "https://library.example/page/" },
      { org: "Script", claim: "Not a web link", url: "javascript:alert(1)" },
      { org: "", claim: "" },
      "not a source",
      { org: "Educo", claim: "1 in 5 pupils are bullied" },
    ],
  };
  enforceGenerateSources(output, ["https://www.unicef.org/report", "https://library.example/page"]);
  const sources = output.sources as Array<Record<string, unknown>>;
  const expected = [
    { org: "UNICEF", claim: "Age limits alone do not keep children safe", year: "2025", url: "https://www.unicef.org/report#section" },
    { org: "Made Up Institute", claim: "Invented figure", year: "2024" },
    { org: "Library page", claim: "From the student's sources", url: "https://library.example/page/" },
    { org: "Script", claim: "Not a web link" },
    { org: "Educo", claim: "1 in 5 pupils are bullied" },
  ];
  if (JSON.stringify(sources) !== JSON.stringify(expected)) {
    throw new Error(`unexpected sources: ${JSON.stringify(sources)}`);
  }

  const malformed: Record<string, unknown> = { sources: "UNICEF 2025" };
  enforceGenerateSources(malformed, []);
  if ("sources" in malformed) throw new Error("a non-list sources field must be removed");
});
