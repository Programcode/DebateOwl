import { assertEquals } from "jsr:@std/assert@1.0.19";
import { cleanGeneratedText } from "./text.ts";

Deno.test("cleaning an answer keeps number ranges, links and paragraphs", () => {
  for (const [text, expected] of [
    ["Turnout rose 10–20% in 2014–2019.", "Turnout rose 10–20% in 2014–2019."],
    ["It costs $10 – $20.", "It costs $10–$20."],
    ["The plan fails — nobody pays for it.", "The plan fails, nobody pays for it."],
    ["The plan fails—nobody pays – ever.", "The plan fails, nobody pays, ever."],
    ["See https://example.org/a—b for more.", "See https://example.org/a—b for more."],
    ["First point.\n\n\nSecond  point.\n- item", "First point.\n\nSecond point.\n- item"],
    ["Magnitude: high", "high"],
  ]) {
    assertEquals(cleanGeneratedText(text), expected);
    assertEquals(cleanGeneratedText(expected), expected);
  }
});
