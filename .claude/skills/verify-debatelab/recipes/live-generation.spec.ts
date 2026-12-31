import type { Page, Response } from "@playwright/test";
import { admin, AI_TIMEOUT, expect, expectStreamed, fake, LIVE, providerCalls, readAIResponse, startDebate, test } from "./fixtures";

// Feature map: features/README.md#ai-tools-and-live-generation.
const motion = "This House would make public transport free at the point of use";

/** The next `ai` request for a feature, with the body the page sent. */
function aiRequest(page: Page, feature: string): Promise<Response> {
  return page.waitForResponse((response) => {
    if (!response.url().endsWith("/functions/v1/ai") || response.request().method() !== "POST") return false;
    try {
      return (response.request().postDataJSON() as { feature?: string }).feature === feature;
    } catch {
      return false;
    }
  }, { timeout: AI_TIMEOUT });
}

/** The event stream's shape: token deltas in order, then exactly one result. */
async function expectLiveStream(response: Response) {
  expect((response.request().postDataJSON() as { stream?: unknown }).stream, "the page asked for live generation").toBe(true);
  expect(response.headers()["content-type"]).toContain("text/event-stream");
  const text = await response.text();
  const events = text.split("\n\n").flatMap((block) => /^event: (\w+)$/m.exec(block)?.[1] ?? []);
  const deltas = events.filter((event) => event === "delta").length;
  expect(deltas, "token deltas").toBeGreaterThan(3);
  expect(events.filter((event) => event === "result"), "one result event").toHaveLength(1);
  expect(events.at(-1)).toBe("result");
  const { status, body } = await readAIResponse(response);
  expect(status).toBe(200);
  return { deltas, body };
}

test("live-generate: a case fills in section by section while the model writes it", async ({ signedIn: page, evidence }) => {
  // Fake mode writes a case in about a second; slow it so the draft can be inspected.
  await fake.streamDelay(80);
  await startDebate(page, motion);
  await page.goto("/app/generate");
  await expect(page.getByRole("textbox", { name: "Motion / topic *" })).toHaveValue(motion);
  const request = aiRequest(page, "generate");
  await page.getByRole("button", { name: "Generate debate case" }).click();

  // Before the answer is complete, the draft shows what is written so far.
  const draft = page.getByTestId("live-draft");
  await expect(draft).toBeVisible({ timeout: AI_TIMEOUT });
  await expect(draft.getByRole("region", { name: "Opening" })).toBeVisible();
  await expect(draft.getByTestId("live-caret")).toHaveCount(1);
  await expect(draft.getByRole("button", { name: "Cancel" })).toBeVisible();
  await evidence.shot("01-writing-live");
  await evidence.aria("01-writing-live", draft);

  const { deltas, body } = await expectLiveStream(await request);
  await evidence.step(`Generate streamed ${deltas} token deltas before its result`);
  const thesis = (body.output as { caseStructure: { thesis: string } }).caseStructure.thesis;
  // The finished case replaces the draft with the full result and its toolbar.
  await expect(draft).toHaveCount(0);
  await expect(page.getByText(thesis).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "PDF", exact: true })).toBeVisible();
  await evidence.shot("02-finished-case");
  await expectStreamed(["generate"]);
});

/** Demo sign-in grants Pro, whose default model writes a case in one call; a trial account gets Haiku at low effort. */
async function withoutPro(userId: string) {
  const { error } = await admin.from("user_settings").update({
    subscription_tier: "trial",
    trial_ends_at: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    grace_period_ends_at: null,
    daily_limit_override: null,
    feature_configs: {},
  }).eq("user_id", userId);
  if (error) throw error;
}

test("live-planned: without Pro, one Sonnet call plans the case and four Haiku calls write it", async ({ signedIn: page, user, evidence }) => {
  await withoutPro(await user.userId());
  await fake.streamDelay(80);
  await startDebate(page, motion);
  await page.goto("/app/generate");
  await expect(page.getByRole("combobox", { name: "Select AI model for generate" })).toContainText("Claude Haiku 5.5");
  const request = aiRequest(page, "generate");
  await page.getByRole("button", { name: "Generate debate case" }).click();

  const draft = page.getByTestId("live-draft");
  await expect(draft.getByRole("region", { name: "Opening" })).toBeVisible({ timeout: AI_TIMEOUT });
  await evidence.shot("01-writing-live");

  const { body } = await expectLiveStream(await request);
  const output = body.output as { caseStructure: { thesis: string }; contentions: Array<{ id: string }>; counters: unknown[] };
  expect(output.contentions.map(({ id }) => id)).toEqual(["1", "2", "3"]);
  expect(output.counters.length).toBeGreaterThan(2);
  await expect(draft).toHaveCount(0);
  await expect(page.getByText(output.caseStructure.thesis).first()).toBeVisible();
  await evidence.shot("02-finished-case");
  if (!LIVE) {
    const models = (await providerCalls()).filter((call) => call.feature === "generate").map((call) => call.model).sort();
    expect(models).toEqual([...Array<string>(4).fill("anthropic/claude-haiku-5.5"), "anthropic/claude-sonnet-5.5"]);
  }
});

for (const { language, sonnet, refused } of [{ language: "Español", sonnet: 3 }, { language: "Español", sonnet: 1, refused: true }, { language: "English", sonnet: 0 }]) {
  test(`live-planned-r2: without Pro, a second speaker's case in ${language}${refused ? ", its plan refused," : ""} has all 12 answers`, async ({ signedIn: page, user, evidence }) => {
    await withoutPro(await user.userId());
    await fake.streamDelay(80);
    await page.getByRole("button", { name: "Language", exact: true }).first().click();
    await page.getByRole("radiogroup", { name: "AI output language" }).getByRole("radio", { name: language }).click();
    await page.keyboard.press("Escape");
    await startDebate(page, motion);
    await page.goto("/app/generate");
    await page.getByRole("combobox", { name: "Speaker Role" }).click();
    await page.getByRole("option", { name: "R2 - Rebuttal/Build (6 min)" }).click();
    if (refused) await fake.fail("generate", 429, 1);
    const request = aiRequest(page, "generate");
    await page.getByRole("button", { name: "Generate debate case" }).click();

    const draft = page.getByTestId("live-draft");
    await expect(draft.getByRole("region", { name: "Opening" })).toBeVisible({ timeout: AI_TIMEOUT });
    await evidence.shot("01-writing-live");

    const { body } = await expectLiveStream(await request);
    const output = body.output as { caseStructure: { thesis: string }; contentions: unknown[]; reinforce: unknown[]; counters: unknown[] };
    expect([output.contentions.length, output.reinforce.length, output.counters.length]).toEqual([0, 2, 12]);
    await expect(draft).toHaveCount(0);
    await expect(page.getByText(output.caseStructure.thesis).first()).toBeVisible();
    await evidence.shot("02-finished-case");
    if (!LIVE) {
      // Without the Sonnet plans Haiku plans too, in one call, and writes four parts.
      const models = (await providerCalls()).filter((call) => call.feature === "generate").map((call) => call.model).sort();
      expect(models).toEqual([...Array<string>(5).fill("anthropic/claude-haiku-5.5"), ...Array<string>(sonnet).fill("anthropic/claude-sonnet-5.5")]);
    }
  });
}
