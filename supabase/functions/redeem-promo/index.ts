// Supabase Edge Function: Redeem Promo Code
// Validates and applies promo codes for users.

import { type AuthContext, HttpError, requireUser } from "../_shared/auth.ts";
import { getCorsHeaders } from "../_shared/cors.ts";
import { jsonResponse } from "../_shared/json-response.ts";
import { PROMO_RESULT_MESSAGES, promoResultCode } from "../_shared/promo-result.ts";

export async function handleRequest(req: Request): Promise<Response> {
  const origin = req.headers.get("origin");
  const corsHeaders = getCorsHeaders(origin);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405, headers: corsHeaders });
  }

  // Authenticate. The browser expects { success, message } from this function.
  let auth: AuthContext;
  try {
    auth = await requireUser(req);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    console.warn("[PROMO] Authentication rejected:", error.message);
    return jsonResponse({ success: false, message: error.message }, error.status, corsHeaders);
  }
  const { userClient } = auth;

  try {
    const body = await req.json().catch(() => null);
    const code = typeof body?.code === "string" && body.code.length <= 64
      ? body.code.trim().toUpperCase()
      : "";

    if (!code) {
      return jsonResponse({ success: false, code: "promo_missing", message: PROMO_RESULT_MESSAGES.promo_missing }, 400, corsHeaders);
    }

    const { data: result, error: redeemError } = await userClient.rpc("redeem_promo_code_atomic", { p_code: code });

    if (redeemError) {
      throw redeemError;
    }

    console.log(`[PROMO] Redemption ${result?.success ? "succeeded" : "failed"}`);

    const message = result?.message || PROMO_RESULT_MESSAGES.promo_applied;
    return jsonResponse({
      success: Boolean(result?.success),
      // The browser translates the code; the English message stays for older browsers.
      code: promoResultCode({ code: result?.code, message }),
      message,
    }, 200, corsHeaders);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[PROMO] Error:", message.slice(0, 2000));
    return jsonResponse({ success: false, code: "promo_failed", message: PROMO_RESULT_MESSAGES.promo_failed }, 500, corsHeaders);
  }
}

if (import.meta.main) {
  Deno.serve(handleRequest);
}
