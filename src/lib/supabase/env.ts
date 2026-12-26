/** Runtime environment resolver for Supabase. */

import { E2E_SUPABASE_ANON_KEY, E2E_SUPABASE_URL } from "./e2e-guard";
import { STAGING_PREVIEW_PROXY_PATH, SUPABASE_PROJECTS } from "./projects";

export type SupabaseEnv = "local" | "production" | "staging";

type EnvironmentInput = {
  VITE_E2E?: string;
  VITE_E2E_ALLOW_PROD?: string;
  VITE_LOCAL_PREVIEW?: string;
  VITE_LOCAL_SUPABASE_ANON_KEY?: string;
  VITE_LOCAL_SUPABASE_URL?: string;
  VITE_STAGING_PREVIEW?: string;
  VITE_SUPABASE_ENV?: string;
};

type SupabaseConfig = { anonKey: string; env: SupabaseEnv; url: string };

const ENVS = SUPABASE_PROJECTS;

export function resolveSupabaseConfig(
  environment: EnvironmentInput,
  currentOrigin?: string,
): SupabaseConfig {
  const localPreview = environment.VITE_LOCAL_PREVIEW === "true";
  const stagingPreview = environment.VITE_STAGING_PREVIEW === "true";
  const e2e = environment.VITE_E2E === "1";
  const allowProduction = environment.VITE_E2E_ALLOW_PROD === "1";
  if (localPreview && stagingPreview) {
    throw new Error("Local preview and staging preview cannot both be enabled");
  }

  if (localPreview) {
    const url = environment.VITE_LOCAL_SUPABASE_URL?.trim();
    const anonKey = environment.VITE_LOCAL_SUPABASE_ANON_KEY?.trim();
    if (!url || !anonKey) throw new Error("Local preview configuration is incomplete");

    const parsedUrl = new URL(url);
    if (Object.values(ENVS).some((remote) => remote.url === parsedUrl.origin)) {
      throw new Error("Local preview cannot use a remote Supabase project");
    }
    return { anonKey, env: "local", url: parsedUrl.href.replace(/\/$/, "") };
  }

  // Tailnet previews: always staging, reached through the dev server's proxy on
  // this origin.
  if (stagingPreview) {
    if (!currentOrigin) throw new Error("Staging preview needs the page origin");
    return {
      anonKey: ENVS.staging.anonKey,
      env: "staging",
      url: `${new URL(currentOrigin).origin}${STAGING_PREVIEW_PROXY_PATH}`,
    };
  }

  // Hosted builds can pin one project; the staging Vercel project sets
  // VITE_SUPABASE_ENV=staging so each PR gets a staging preview.
  const pinned = environment.VITE_SUPABASE_ENV?.trim();
  if (pinned) {
    if (pinned !== "production" && pinned !== "staging") {
      throw new Error(`Unknown VITE_SUPABASE_ENV: ${pinned}`);
    }
    if (e2e && pinned === "production" && !allowProduction) {
      throw new Error("E2E refuses to target the production Supabase project. Set VITE_E2E_ALLOW_PROD=1 to force it.");
    }
    return { ...ENVS[pinned], env: pinned };
  }

  // Playwright sets VITE_E2E. An unpinned build then goes to a name that does
  // not resolve, so a stub session cannot present a malformed token to the
  // production project.
  if (e2e && !allowProduction) {
    return { anonKey: E2E_SUPABASE_ANON_KEY, env: "production", url: E2E_SUPABASE_URL };
  }
  return { ...ENVS.production, env: "production" };
}

const active = resolveSupabaseConfig(
  import.meta.env,
  typeof window === "undefined" ? undefined : window.location.origin,
);

export function getActiveEnv(): SupabaseEnv {
  return active.env;
}

export const SUPABASE_URL = active.url;
export const SUPABASE_ANON_KEY = active.anonKey;
