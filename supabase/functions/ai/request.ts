// Request-body parsing and input hygiene shared by every ai feature handler.

export const MAX_INPUT_LENGTH = 50000;
export const MAX_REQUEST_BODY_BYTES = 200_000;
export const MAX_PERSONAL_SOURCE_IDS = 10;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Remove control and zero-width characters and cap the length. */
export function sanitizePromptInput(input: string): { sanitized: string; truncated: boolean } {
  const sanitized = input
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "");
  if (sanitized.length > MAX_INPUT_LENGTH) {
    console.warn(`[SECURITY] Input truncated: ${sanitized.length} chars -> ${MAX_INPUT_LENGTH}`);
    return { sanitized: sanitized.slice(0, MAX_INPUT_LENGTH), truncated: true };
  }
  return { sanitized, truncated: false };
}

export function sanitizeInput(input: Record<string, unknown>): { sanitized: Record<string, unknown>; truncated: boolean } {
  let truncated = false;
  const clean = (text: string) => {
    const result = sanitizePromptInput(text);
    truncated = truncated || result.truncated;
    return result.sanitized;
  };
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === "string") {
      sanitized[key] = clean(value);
    } else if (Array.isArray(value)) {
      sanitized[key] = value.map((item) =>
        typeof item === "object" && item !== null && "content" in item
          ? { ...item, content: clean(String((item as Record<string, unknown>).content || "")) }
          : item
      );
    } else {
      sanitized[key] = value;
    }
  }
  return { sanitized, truncated };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
}

export function parsePersonalSourceIds(value: unknown): { value?: string[] } | { error: string } {
  if (value === undefined) return { value: undefined };
  if (!Array.isArray(value) || value.length > MAX_PERSONAL_SOURCE_IDS) {
    return { error: `sourceIds must contain at most ${MAX_PERSONAL_SOURCE_IDS} items` };
  }
  if (!value.every((id): id is string => typeof id === "string" && UUID_PATTERN.test(id))) {
    return { error: "sourceIds must contain valid UUIDs" };
  }
  if (new Set(value).size !== value.length) return { error: "sourceIds must not contain duplicates" };
  return { value };
}

export class RequestBodyTooLargeError extends Error {
  constructor() {
    super(`Request body exceeds ${MAX_REQUEST_BODY_BYTES} bytes`);
    this.name = "RequestBodyTooLargeError";
  }
}

export async function readBoundedJsonBody(request: Request): Promise<unknown> {
  if (!request.body) return request.json();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  const onAbort = () => {
    void reader.cancel(request.signal.reason);
  };
  if (request.signal.aborted) onAbort();
  else request.signal.addEventListener("abort", onAbort, { once: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_REQUEST_BODY_BYTES) {
        await reader.cancel();
        throw new RequestBodyTooLargeError();
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  } finally {
    request.signal.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}
