import { assertEquals } from "jsr:@std/assert@1.0.19";
import { sanitizeInput } from "./request.ts";

// The model has no tools and sees only the student's own material, so a phrase
// filter protected nothing and refused real cases.
Deno.test("sentences that look like prompt tricks reach the model unchanged", () => {
  for (const caseText of [
    "Courts would have to disregard prior rulings.",
    "Voters forget previous scandals.",
    "The school sent a new instruction: phones stay in lockers.",
  ]) {
    assertEquals(sanitizeInput({ caseText }), { sanitized: { caseText }, truncated: false });
  }
});

Deno.test("control characters go and long input is cut", () => {
  const result = sanitizeInput({ caseText: `a\u0000b\n${"x".repeat(60_000)}`, history: [{ role: "user", content: "c\u200Bd" }] });
  assertEquals(String(result.sanitized.caseText).startsWith("ab\nx"), true);
  assertEquals(String(result.sanitized.caseText).length, 50_000);
  assertEquals(result.sanitized.history, [{ role: "user", content: "cd" }]);
  assertEquals(result.truncated, true);
});
