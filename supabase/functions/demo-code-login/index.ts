import { createClient } from "https://esm.sh/@supabase/supabase-js@2.114.0";
import { getCorsHeaders } from "../_shared/cors.ts";
import {
  getDemoCodeDenialReason,
  getDemoLoginRole,
  hashDemoCode,
  isDemoCodeRateLimited,
  isDemoUserForCode,
  isValidDemoCode,
  normalizeDemoCode,
} from "../_shared/demo-code.ts";
import { jsonResponse } from "../_shared/json-response.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(supabaseUrl, supabaseServiceKey);

type DemoAccessCode = {
  id: string;
  code_hash: string;
  label: string;
  email: string;
  role: "user" | "admin" | "banned";
  expires_at: string | null;
  max_uses: number | null;
  use_count: number;
  disabled_at: string | null;
};

// Cloudflare sets CF-Connecting-IP in front of hosted Supabase and overwrites
// any value a client sends. The last X-Forwarded-For entry is an internal hop
// that changes between requests, so counting by it never reached the limit.
function getIpAddress(req: Request) {
  return req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || null;
}

async function recordAttempt(input: {
  codeHash?: string;
  ipAddress: string | null;
  browserFingerprint: string | null;
  success: boolean;
  failureReason?: string;
}) {
  const { error } = await supabase.from("demo_access_attempts").insert({
    code_hash: input.codeHash || null,
    ip_address: input.ipAddress,
    browser_fingerprint: input.browserFingerprint,
    success: input.success,
    failure_reason: input.failureReason || null,
  });
  if (error) console.warn("[DEMO_CODE] attempt insert failed", error.message);
}

async function isRateLimited(ipAddress: string | null, browserFingerprint: string | null) {
  const failures = () => supabase
    .from("demo_access_attempts")
    .select("id", { count: "exact", head: true })
    .eq("success", false)
    .or("failure_reason.is.null,failure_reason.not.in.(rate_limited,invalid_format)")
    .gte("created_at", new Date(Date.now() - 15 * 60 * 1000).toISOString());
  const queries = [
    ...(ipAddress ? [failures().eq("ip_address", ipAddress)] : []),
    ...(browserFingerprint ? [failures().eq("browser_fingerprint", browserFingerprint)] : []),
  ];
  if (queries.length === 0) queries.push(failures().is("ip_address", null).is("browser_fingerprint", null));
  const counts = await Promise.all(queries.map(async (query) => {
    const { count, error } = await query;
    if (error) throw error;
    return count || 0;
  }));
  return isDemoCodeRateLimited(counts);
}

async function findUserByEmail(email: string) {
  const { data, error } = await supabase.rpc("lookup_auth_user_by_email", { p_email: email });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.id) return null;
  return {
    id: row.id as string,
    email: (row.email as string | null) ?? email,
    app_metadata: (row.app_metadata ?? {}) as Record<string, unknown>,
  };
}

async function refundDemoCodeUse(codeId: string) {
  const { error } = await supabase.rpc("refund_demo_access_code", { p_code_id: codeId });
  if (error) console.warn("[DEMO_CODE] use refund failed", error.message);
}

const DENIAL_MESSAGES = {
  disabled: "This demo code has been disabled.",
  expired: "This demo code has expired.",
  max_uses: "This demo code has no uses left.",
} as const;

export async function handleRequest(req: Request) {
  const origin = req.headers.get("origin");
  const corsHeaders = getCorsHeaders(origin);

  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);
  }

  const ipAddress = getIpAddress(req);

  try {
    const body = await req.json().catch(() => ({}));
    const code = normalizeDemoCode(body.code);
    const browserFingerprint = String(body.browserFingerprint || "").slice(0, 256) || null;

    if (await isRateLimited(ipAddress, browserFingerprint)) {
      await recordAttempt({ ipAddress, browserFingerprint, success: false, failureReason: "rate_limited" });
      return jsonResponse({ error: "Too many attempts. Try again later." }, 429, corsHeaders);
    }

    if (!isValidDemoCode(code)) {
      await recordAttempt({ ipAddress, browserFingerprint, success: false, failureReason: "invalid_format" });
      return jsonResponse({ error: "Enter a valid demo code." }, 400, corsHeaders);
    }

    const codeHash = await hashDemoCode(code);
    const { data: demoCode, error: lookupError } = await supabase
      .from("demo_access_codes")
      .select("*")
      .eq("code_hash", codeHash)
      .maybeSingle<DemoAccessCode>();

    if (lookupError) throw lookupError;

    if (!demoCode) {
      await recordAttempt({ codeHash, ipAddress, browserFingerprint, success: false, failureReason: "not_found" });
      return jsonResponse({ error: "Demo code not found." }, 404, corsHeaders);
    }

    const denialReason = getDemoCodeDenialReason(demoCode);
    if (denialReason) {
      await recordAttempt({ codeHash, ipAddress, browserFingerprint, success: false, failureReason: denialReason });
      return jsonResponse({ error: DENIAL_MESSAGES[denialReason] }, 403, corsHeaders);
    }

    // One code shares one Auth user (the email stored on the code). A room signs
    // in together; this flow does not mint a separate user per browser.
    const existingUser = await findUserByEmail(demoCode.email);
    if (existingUser && !isDemoUserForCode(existingUser.app_metadata, demoCode.id)) {
      await recordAttempt({ codeHash, ipAddress, browserFingerprint, success: false, failureReason: "email_conflict" });
      return jsonResponse({ error: "This demo code cannot be used." }, 409, corsHeaders);
    }

    if (existingUser) {
      const { data: existingRole, error: existingRoleError } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", existingUser.id)
        .maybeSingle<{ role: string }>();
      if (existingRoleError) throw existingRoleError;
      if (existingRole?.role === "admin" || existingRole?.role === "banned") {
        await recordAttempt({ codeHash, ipAddress, browserFingerprint, success: false, failureReason: "account_role_conflict" });
        return jsonResponse({ error: "This demo code cannot be used." }, 403, corsHeaders);
      }
    }

    // Reserve the use atomically before creating or changing the demo account.
    // If that work fails, the reservation is refunded below.
    const { data: reservation, error: reservationError } = await supabase.rpc("consume_demo_access_code", {
      p_code_id: demoCode.id,
    });
    if (reservationError) throw reservationError;
    const reservationRow = Array.isArray(reservation) ? reservation[0] : reservation;
    if (!reservationRow?.reserved) {
      await recordAttempt({ codeHash, ipAddress, browserFingerprint, success: false, failureReason: "max_uses" });
      return jsonResponse({ error: DENIAL_MESSAGES.max_uses }, 403, corsHeaders);
    }

    let reservedCodeId: string | null = demoCode.id;
    try {
      const userResult = existingUser
        ? { user: existingUser }
        : (await supabase.auth.admin.createUser({
          email: demoCode.email,
          email_confirm: true,
          app_metadata: {
            demo_access_code_id: demoCode.id,
          },
          user_metadata: {
            demo_label: demoCode.label,
          },
        })).data;

      if (!userResult.user) throw new Error("Could not prepare demo user");

      // Never let a demo code grant admin: the schema allows demo_access_codes.role
      // to be "admin", but self-service demo sign-in must not be a privilege
      // escalation path. Admin status is granted separately, not through this flow.
      const grantedRole = getDemoLoginRole(demoCode.role);
      const { error: roleError } = await supabase
        .from("user_roles")
        .upsert({
          user_id: userResult.user.id,
          role: grantedRole,
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id" });

      if (roleError) throw roleError;

      // Demo accounts get lifetime Pro access with a high daily cap so the
      // experience matches what a paying user would see during a demo.
      const { error: settingsError } = await supabase
        .from("user_settings")
        .upsert({
          user_id: userResult.user.id,
          subscription_tier: "pro",
          grace_period_ends_at: "9999-12-31T23:59:59.999Z",
          daily_limit_override: 999,
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id" });

      if (settingsError) throw settingsError;

      const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({
        type: "magiclink",
        email: demoCode.email,
      });

      if (linkError) throw linkError;
      const tokenHash = linkData.properties?.hashed_token;
      if (!tokenHash) throw new Error("Could not create demo session handoff");
      reservedCodeId = null;

      await recordAttempt({ codeHash, ipAddress, browserFingerprint, success: true });

      return jsonResponse({
        email: demoCode.email,
        tokenHash,
        type: linkData.properties?.verification_type || "magiclink",
      }, 200, corsHeaders);
    } catch (error) {
      if (reservedCodeId) await refundDemoCodeUse(reservedCodeId);
      throw error;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[DEMO_CODE] Error:", message);
    return jsonResponse({ error: "Something went wrong. Please try again." }, 500, corsHeaders);
  }
}

if (import.meta.main) {
  Deno.serve(handleRequest);
}
