import { assertEquals } from "jsr:@std/assert@1.0.19";
import { boundCrossfireSources } from "./features/crossfire-input.ts";

Deno.test("a Library source with a very long title or link is shortened, not refused", () => {
  const origin = `https://example.org/article?${"utm=x&".repeat(60)}`;
  const result = boundCrossfireSources([{ title: "T".repeat(290), content: "Evidence", type: "url", origin }], true);
  if ("error" in result) throw new Error(result.error);
  assertEquals(result.value.length, 1);
  assertEquals(result.value[0].title.length, 240);
  assertEquals(result.value[0].origin, origin.slice(0, 240));
});
