import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { readAIResponse } from "../helpers/ai-response";

// Production canary. Everything here is read-only except the last two tests,
// which make real AI requests as the dedicated canary account and run only on
// the daily and manual canary.
const supabaseUrl = process.env.PROD_SUPABASE_URL ?? "https://uziwdtkzofptihahfooo.supabase.co";
const anonKey = process.env.PROD_SUPABASE_ANON_KEY;
const email = process.env.PROD_CANARY_EMAIL;
const password = process.env.PROD_CANARY_PASSWORD;
// workspace-invites joins this list when production enables Workspaces
// (VITE_COLLABORATION_URL); until then the routes are hidden and it is not deployed.
const functions = [
  "admin", "ai", "ai-stream", "announcements", "create-checkout", "create-portal", "demo-code-login",
  "export-gdoc", "import-source", "redeem-promo", "share",
];

if (process.env.CI && !(anonKey && email && password)) throw new Error("Production canary secrets are incomplete");
// The canary account allows 10 AI requests a day and main can deploy more often
// than that, so the workflow sets this to false for deployment runs.
const aiRequests = process.env.CANARY_AI_REQUESTS !== "false";

async function signInAsCanary(page: Page, { aiRequest }: { aiRequest: boolean }) {
  test.skip(aiRequest && !aiRequests, "Real AI requests run only on the daily and manual canary");
  test.skip(!(anonKey && email && password), "Canary credentials are not configured");
  const client = createClient(supabaseUrl, anonKey!, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword({ email: email!, password: password! });
  if (error || !data.session) throw error ?? new Error("Canary sign-in failed");
  // These tests look for English labels, and the account's saved language may be another one.
  await page.route("**/rest/v1/user_settings*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    // A test can end while the app is still asking; Playwright would report that as an error of its own.
    const reply = await route.fetch().then(async (response) => ({ response, settings: await response.json() as unknown })).catch(() => undefined);
    if (!reply) return route.abort().catch(() => undefined);
    const { response, settings } = reply;
    const inEnglish = (row: unknown) => row && typeof row === "object" && "language" in row ? { ...row, language: "en" } : row;
    await route.fulfill({ response, json: Array.isArray(settings) ? settings.map(inEnglish) : inEnglish(settings) });
  });
  await page.addInitScript((session) => {
    localStorage.setItem("debate-auth-production", JSON.stringify(session));
    localStorage.setItem("debate-trainer-onboarding", JSON.stringify({ state: { hasCompletedOnboarding: true, isTourRunning: false }, version: 0 }));
  }, data.session);
}

// Claude Haiku 5.5 is the Basic default, so this is the path most users take.
async function pickBasicDefault(page: Page, feature: string) {
  await page.getByRole("combobox", { name: `Select AI model for ${feature}` }).click();
  await page.getByRole("option", { name: /^Claude Haiku 5\.5/ }).click();
}

test("the production site loads and guards the app", async ({ page, baseURL }) => {
  // The deploy hook can run while the previous HTML is still what the edge serves.
  // The title still has to become DebateOwl; this only waits that window out.
  test.setTimeout(200_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await expect(async () => {
    errors.length = 0;
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveTitle(/DebateOwl/);
  }).toPass({ timeout: 3 * 60 * 1000, intervals: [1_000, 5_000, 10_000, 15_000] });
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await page.goto("/app/generate");
  await expect(page).toHaveURL(`${baseURL}/login`);
  expect(errors).toEqual([]);
});

test("every browser-facing Edge Function is deployed and passes the browser's preflight", async ({ request, baseURL }) => {
  // The same preflight Chromium sends before supabase-js POSTs with a session.
  const requestedHeaders = ["authorization", "apikey", "content-type", "x-client-info"];
  for (const name of functions) {
    const response = await request.fetch(`${supabaseUrl}/functions/v1/${name}`, {
      method: "OPTIONS",
      headers: {
        Origin: baseURL!,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": requestedHeaders.join(", "),
      },
    });
    expect(response.status(), `${name} preflight`).toBeLessThan(300);
    const headers = response.headers();
    expect(headers["access-control-allow-origin"], `${name} allowed origin`).toBe(baseURL);
    expect(headers["access-control-allow-methods"], `${name} allowed methods`).toMatch(/\bPOST\b/);
    const allowed = (headers["access-control-allow-headers"] ?? "").toLowerCase().split(/\s*,\s*/);
    expect(allowed, `${name} allowed headers`).toEqual(expect.arrayContaining(requestedHeaders));
  }
});

test("the AI function rejects unauthenticated calls instead of crashing", async ({ request }) => {
  const response = await request.post(`${supabaseUrl}/functions/v1/ai`, { data: { feature: "ask", input: { message: "hi" } } });
  expect(response.status()).toBe(401);
});

// Runs on every deployment without spending quota. The Pro badge comes from a
// row-level-security read, so it appears only for a working session.
test("the canary account signs in and loads its account", async ({ page }) => {
  await signInAsCanary(page, { aiRequest: false });
  await page.goto("/app/generate");
  await expect(page.getByRole("button", { name: "Generate debate case" })).toBeVisible();
  await page.goto("/app/settings");
  await expect(page.getByText("Pro", { exact: true })).toBeVisible();
});

// A repeat visit downloads only what changed, going by the row numbers the
// database gives (src/lib/stores/row-versions.ts). It has to end up with the
// same saved work as a browser that never saw the account.
test("the canary account's repeat visit holds what a first visit downloads", async ({ page }) => {
  await signInAsCanary(page, { aiRequest: false });
  const refused: string[] = [];
  let asked = 0;
  page.on("response", (response) => {
    if (!response.url().includes("/rest/v1/") || !decodeURIComponent(response.url()).includes("xmin")) return;
    asked += 1;
    if (!response.ok()) refused.push(`${new URL(response.url()).pathname} ${response.status()}`);
  });
  const visit = async () => {
    await page.goto("/app/library");
    await page.waitForLoadState("networkidle");
    return await page.evaluate(() => {
      const { state } = JSON.parse(localStorage.getItem("debate-trainer-storage") ?? "{}") as { state?: Record<string, unknown> };
      return Object.fromEntries(["savedCases", "savedAttacks", "savedBrainstorms", "savedFactoids", "savedChats", "savedFlowcharts", "savedCrossfires", "sourceLibrary"].map((list) => [list, state?.[list]]));
    });
  };
  const first = await visit();
  expect(asked, "requests for row numbers").toBeGreaterThan(0);
  expect(Object.values(first).every(Array.isArray), "every list was loaded").toBe(true);
  const repeat = await visit();
  expect(refused, "refused requests for row numbers").toEqual([]);
  // Compared as true or false: a failure must not print the account's work.
  expect(JSON.stringify(repeat) === JSON.stringify(first), "the same saved work after a repeat visit").toBe(true);
});

test("the canary account gets a streamed answer from a real model", async ({ page }) => {
  test.setTimeout(120_000);
  await signInAsCanary(page, { aiRequest: true });
  await page.goto("/app/ask");
  // Ask keeps its model picker in the Options popover above the message box.
  await page.getByRole("button", { name: "Options" }).click();
  await pickBasicDefault(page, "ask");
  await page.keyboard.press("Escape");
  await page.getByPlaceholder("Ask your debate coach").fill("Reply with one short sentence: what is a rebuttal?");
  const stream = page.waitForResponse((response) => response.url().endsWith("/functions/v1/ai-stream"), { timeout: 90_000 });
  await page.getByRole("button", { name: "Send message" }).click();
  const response = await stream;
  expect(response.status()).toBe(200);
  // ai-stream emits SSE blocks of `event: delta` with `data: {"text": ...}`.
  const body = await response.text();
  expect(body).toContain("event: final");
  expect(body).not.toContain("event: error");
  const text = body.split("\n\n")
    .filter((block) => block.includes("event: delta"))
    .map((block) => JSON.parse(block.split("\n").find((line) => line.startsWith("data:"))!.slice(5)).text as string)
    .join("");
  expect(text.trim().length, "streamed answer text").toBeGreaterThan(0);
  await expect(page.getByText("Response was interrupted")).toHaveCount(0);
});

test("the canary account generates a case", async ({ page }) => {
  test.setTimeout(180_000);
  await signInAsCanary(page, { aiRequest: true });
  await page.goto("/app/generate");
  await pickBasicDefault(page, "generate");
  await page.getByRole("textbox", { name: "Motion / topic *" }).fill("This House would make public transport free");
  const generated = page.waitForResponse((response) => response.url().endsWith("/functions/v1/ai") && response.request().method() === "POST", { timeout: 150_000 });
  await page.getByRole("button", { name: "Generate debate case" }).click();
  // Use the motion once so the canary account does not collect production debates.
  await page.getByRole("dialog", { name: /^(Start a debate with this motion\?|This is a different motion)$/ })
    .getByRole("button", { name: /^(Not now, use it once|Use once without saving to a debate)$/ })
    .click();
  const { status, body } = await readAIResponse(await generated);
  expect(status, "ai generate status").toBe(200);
  expect(body.output.contentions, "generated contentions").toHaveLength(3);
});
