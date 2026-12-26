// Process-wide runtime for the ai Edge Function: environment, service-role
// clients, the sparring integrity secret, logging, and admin prompt lookup.
// Every module-load environment read lives here so tests can set the
// environment before importing index.ts.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.114.0";
import {
  deriveSparringIntegritySecret,
  type SparringDatabase,
  type SparringDatabaseSchema,
} from "./sparring-persistence.ts";
import { loadAuthorizedWorkspaceContext } from "../_shared/workspace-context.ts";

// Generate unique request ID for tracing
export function generateRequestId(): string {
  return `edge_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// Structured logger for consistent log format
export function log(requestId: string, level: "INFO" | "WARN" | "ERROR", message: string, data?: Record<string, unknown>) {
  const logObj = { requestId, level, message, ...data, timestamp: new Date().toISOString() };
  if (level === "ERROR") {
    console.error(JSON.stringify(logObj));
  } else if (level === "WARN") {
    console.warn(JSON.stringify(logObj));
  } else {
    console.log(JSON.stringify(logObj));
  }
}

export const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
export const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
export const supabase = createClient(supabaseUrl, supabaseServiceKey);
export const workspaceDatabase = supabase as unknown as Parameters<typeof loadAuthorizedWorkspaceContext>[0];
export const sparringSupabase = createClient<SparringDatabaseSchema>(supabaseUrl, supabaseServiceKey);
export const sparringIntegritySecret = Deno.env.get("SPARRING_INTEGRITY_SECRET")?.trim()
  || await deriveSparringIntegritySecret(supabaseServiceKey);

export function narrowSparringDatabase(database: object): SparringDatabase {
  return database as SparringDatabase;
}

async function activePrompt(feature: string): Promise<string | null> {
  const { data } = await supabase
    .from("global_prompts")
    .select("prompt_text")
    .eq("feature", feature)
    .eq("is_active", true)
    .maybeSingle();
  return data?.prompt_text || null;
}

/** The admin's prompt for this feature, else the one for all features. */
export async function getGlobalPrompt(feature: string): Promise<string | null> {
  const [featurePrompt, allPrompt] = await Promise.all([activePrompt(feature), activePrompt("all")]);
  return featurePrompt ?? allPrompt;
}

export function badRequest(message: string, corsHeaders: Record<string, string>, status = 400) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
