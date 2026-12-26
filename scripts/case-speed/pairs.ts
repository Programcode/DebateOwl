// Builds blind pairs from two bench.ts runs: for each motion, the research and
// both cases as A and B in random order, plus a key kept apart from them. The
// judge gets a pair file and nothing else. See README.md.
//
//   deno run --allow-read --allow-write scripts/case-speed/pairs.ts <run dir> <run dir> <out dir>

const [left, right, out] = Deno.args;
if (!out) {
  console.error("usage: pairs.ts <run dir> <run dir> <out dir>");
  Deno.exit(2);
}
await Deno.mkdir(out, { recursive: true });
const key: Record<string, { A: string; B: string }> = {};

interface Run {
  case: {
    opening?: { hook?: string; definition?: string };
    caseStructure?: { thesis?: string };
    contentions?: Array<{ title: string; claim: string; reasoning: string; evidence: string; impact: string; needsSource?: boolean }>;
    counters?: Array<{ targetArgument: string; counterpoint: string; source?: string }>;
    closingLine?: string;
    sources?: Array<{ org: string; year: string; claim: string; url?: string }>;
  };
}

function speech(run: Run): string {
  const output = run.case;
  return [
    `OPENING: ${output.opening?.hook ?? ""}`,
    ...(output.opening?.definition ? [`WHAT WE MEAN: ${output.opening.definition}`] : []),
    `ROADMAP: ${output.caseStructure?.thesis ?? ""}`,
    ...(output.contentions ?? []).map((item, index) => `ARGUMENT ${index + 1}: ${item.title}\nPoint: ${item.claim}\nExplanation: ${item.reasoning}\nEvidence: ${item.evidence}${item.needsSource ? " [the page marks this: needs a source]" : ""}\nWhy it matters: ${item.impact}`),
    ...(output.counters ?? []).map((item, index) => `IF THEY SAY ${index + 1}: ${item.targetArgument}\nWe say: ${item.counterpoint}${item.source ? `\nSource: ${item.source}` : ""}`),
    `CLOSING LINE: ${output.closingLine ?? ""}`,
    `SOURCES:\n${(output.sources ?? []).map((item) => `- ${item.org} (${item.year}): ${item.claim} ${item.url ?? "[no link]"}`).join("\n")}`,
  ].join("\n\n");
}

for (const entry of [...Deno.readDirSync(left)].map((item) => item.name).sort()) {
  let runs;
  try {
    runs = [left, right].map((dir) => JSON.parse(Deno.readTextFileSync(`${dir}/${entry}`)));
  } catch {
    continue; // the motion is in one run only
  }
  const swap = crypto.getRandomValues(new Uint8Array(1))[0] % 2 === 1;
  const [a, b] = swap ? [1, 0] : [0, 1];
  const id = entry.replace(/\.json$/, "");
  key[id] = { A: [left, right][a], B: [left, right][b] };
  const prompt: string = runs[0].prompts[0].at(-1).content;
  const research = prompt.slice(prompt.indexOf("=== WEB RESEARCH RESULTS"));
  await Deno.writeTextFile(`${out}/${id}.txt`, `MOTION: ${runs[0].motion}\nOUR SIDE: ${runs[0].side}\nSPEAKER: ${runs[0].role}, length ${runs[0].length ?? "standard"}, language ${runs[0].language ?? "en"}\n\n######## RESEARCH BOTH WRITERS WERE GIVEN\n\n${research}\n\n######## CASE A\n\n${speech(runs[a])}\n\n######## CASE B\n\n${speech(runs[b])}\n`);
}
await Deno.writeTextFile(`${out}.key.json`, JSON.stringify(key, null, 2));
console.log(`${Object.keys(key).length} pairs in ${out}, key in ${out}.key.json`);
