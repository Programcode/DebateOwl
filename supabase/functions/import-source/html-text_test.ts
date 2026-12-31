import { assertEquals } from "jsr:@std/assert@1.0.19";
import { stripHtml } from "./html-text.ts";

Deno.test("article text is kept and a closed nav is dropped", () => {
  const words = "Public transport is cheaper than driving for most students in cities.";
  const html = `<nav><a>Home</a><a>Sign in</a></nav><article><p>${words} ${words}</p></article>`;
  const text = stripHtml(html);
  assertEquals(text.includes("Public transport"), true);
  assertEquals(text.includes("Home"), false);
});

Deno.test("a real Wikipedia page keeps its article text and drops the chrome", async () => {
  // en.wikipedia.org/wiki/Free_public_transport as served on 2026-10-22 (CC BY-SA 4.0), gzipped.
  // Its <html> carries `vector-toc-available` and `vector-feature-toc-pinned-*`, which once
  // matched the `toc` chrome rule and stripped the whole page.
  const gz = await Deno.readFile(new URL("./testdata/wikipedia-free-public-transport.html.gz", import.meta.url));
  const html = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  const text = stripHtml(html);
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < 1_000) throw new Error(`expected the article body, got ${words} words`);
  assertEquals(/free public transport/i.test(text.slice(0, 600)), true);
  // Each of these leaked into imports before #195 (language menu, edit links).
  assertEquals(text.includes("18 languages"), false);
  assertEquals(text.includes("Čeština"), false);
  assertEquals(/\[\s*edit\s*\]/.test(text), false);
});
