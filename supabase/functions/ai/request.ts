// Request-body parsing and input hygiene shared by every ai feature handler.

export const MAX_INPUT_LENGTH = 50000;
export const MAX_REQUEST_BODY_BYTES = 200_000;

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

