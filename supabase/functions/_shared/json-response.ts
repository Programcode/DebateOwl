/** A JSON answer with the caller's CORS headers. */
export function jsonResponse(body: unknown, status: number, headers: Record<string, string>): Response {
  return Response.json(body, { status, headers });
}
