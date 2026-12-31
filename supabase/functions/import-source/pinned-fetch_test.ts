import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.19";
import { pinnedGet } from "./pinned-fetch.ts";

const encoder = new TextEncoder();
const HEADERS = { "User-Agent": "DebateLabSourceImporter/1.0" };

// A one-connection HTTP server on 127.0.0.1 that answers with raw bytes, and
// records the request head it received.
async function rawServer(answer: (Uint8Array | string)[] | "never") {
  const listener = Deno.listen({ hostname: "127.0.0.1", port: 0 });
  const port = (listener.addr as Deno.NetAddr).port;
  let requestHead = "";
  const served = (async () => {
    const conn = await listener.accept();
    try {
      const buf = new Uint8Array(8192);
      while (!requestHead.includes("\r\n\r\n")) {
        const n = await conn.read(buf);
        if (n === null) break;
        requestHead += new TextDecoder().decode(buf.subarray(0, n));
      }
      if (answer === "never") {
        await conn.read(buf).catch(() => null);
        return;
      }
      for (const part of answer) await conn.write(typeof part === "string" ? encoder.encode(part) : part);
    } finally {
      try {
        conn.close();
      } catch {
        // The client closed it first.
      }
      listener.close();
    }
  })();
  return { port, served, requestHead: () => requestHead };
}

Deno.test("pinnedGet connects to the given address and never resolves the hostname", async () => {
  const originalResolveDns = Deno.resolveDns;
  (Deno as unknown as { resolveDns: unknown }).resolveDns = () => {
    throw new Error("pinnedGet resolved the hostname");
  };
  const server = await rawServer(["HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 11\r\n\r\nhello world"]);
  try {
    // rebind.invalid cannot resolve, so the connection can only have used the address.
    const url = new URL(`http://rebind.invalid:${server.port}/article?id=1`);
    const response = await pinnedGet(url, ["127.0.0.1"], HEADERS, new AbortController().signal);
    assertEquals([response.status, await response.text()], [200, "hello world"]);
    await server.served;
    const [requestLine, ...headerLines] = server.requestHead().split("\r\n");
    assertEquals(requestLine, "GET /article?id=1 HTTP/1.1");
    assertEquals(headerLines.includes(`Host: rebind.invalid:${server.port}`), true);
  } finally {
    (Deno as unknown as { resolveDns: unknown }).resolveDns = originalResolveDns;
  }
});

Deno.test("pinnedGet refuses responses it cannot read safely", async () => {
  for (const answer of [
    ["HTTP/1.1 200 OK\r\nX-Big: " + "a".repeat(40_000) + "\r\n\r\n"],
    ["HTTP/1.1 200 OK\r\nTransfer-Encoding: gzip, chunked\r\n\r\n"],
    ["HTTP/1.1 200 OK\r\nContent-Length: 5, 6\r\n\r\nhello"],
    ["HTTP/1.1 200 OK\r\nX-Folded: one\r\n two\r\n\r\n"],
    ["SSH-2.0-OpenSSH_9.6\r\n\r\n"],
  ]) {
    const server = await rawServer(answer);
    await assertRejects(async () => {
      const response = await pinnedGet(new URL(`http://source.invalid:${server.port}/`), ["127.0.0.1"], HEADERS, new AbortController().signal);
      await response.text();
    }, Error, "could not be read");
    await server.served;
  }
});
