import { admin, AI_TIMEOUT, expect, fake, LIVE, providerCalls, readAIResponse, startDebate, test } from "./fixtures";

// Feature map: features/README.md#case-generation.
const MARK = "FAKE-PROVIDER";
const PARTS = ["opening", "caseStructure", "contentions", "counters", "closingLine", "sources"];

test("section-short: an opening or a closing line is written alone, and a failed call gives a whole case's", async ({ signedIn: page, user, evidence }) => {
  test.skip(LIVE, "Asserts on the fake provider's text");
  await startDebate(page, "This House would make public transport free at the point of use");
  await page.goto("/app/generate");
  await page.getByRole("button", { name: "Generate debate case" }).click();
  const regenerate = (section: string) => page.getByRole("button", { name: `Regenerate ${section}`, exact: true });
  await expect(regenerate("Closing line")).toBeEnabled({ timeout: AI_TIMEOUT });

  const caseRow = async () => {
    const { data } = await admin.from("cases").select("output").eq("user_id", await user.userId()).order("created_at", { ascending: false }).limit(1).single();
    return data!.output as Record<string, unknown>;
  };
  const generateCalls = async () => (await providerCalls()).filter((call) => call.feature === "generate").length;
  /** Presses Regenerate, waits for the saved case, and checks that only `changed` differs. */
  const press = async (section: string, changed: string[]) => {
    const [before, calls] = [await caseRow(), await generateCalls()];
    const answered = page.waitForResponse((response) => response.url().endsWith("/functions/v1/ai") && response.request().method() === "POST", { timeout: AI_TIMEOUT });
    await regenerate(section).click();
    expect((await readAIResponse(await answered)).status).toBe(200);
    await expect(regenerate(section)).toBeEnabled({ timeout: AI_TIMEOUT });
    await expect.poll(async () => JSON.stringify(await caseRow())).not.toBe(JSON.stringify(before));
    const after = await caseRow();
    for (const part of PARTS) {
      if (changed.includes(part)) expect(after[part], `${part} is new`).not.toEqual(before[part]);
      else expect(after[part] ?? null, `${part} after regenerating ${section}`).toEqual(before[part] ?? null);
    }
    return await generateCalls() - calls;
  };

  expect(await press("Closing line", ["closingLine"]), "calls for a closing line").toBe(1);
  await expect(page.getByText(`${MARK} new closing line`)).toBeVisible();
  expect(await press("Opening", ["opening", "caseStructure"]), "calls for an opening").toBe(1);
  await expect(page.getByText(`${MARK} new hook`)).toBeVisible();
  await evidence.shot("new-opening-and-closing");

  // The short call fails: the same press writes a whole case and keeps its closing line.
  await fake.fail("generate", 500);
  expect(await press("Closing line", ["closingLine"]), "calls after a failed section").toBeGreaterThan(1);
  await expect(page.getByText(`${MARK} new closing line`)).toHaveCount(0);
  await evidence.shot("closing-line-after-a-failed-call");

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByText(`${MARK} new closing line`)).toBeVisible();
});

test("section-sourced: why we win and backing up are written alone, in as many parts as before", async ({ signedIn: page, evidence }) => {
  test.skip(LIVE, "Asserts on the fake provider's text");
  await startDebate(page, "This House would make public transport free at the point of use");
  await page.goto("/app/generate");
  const generateCalls = async () => (await providerCalls()).filter((call) => call.feature === "generate").length;
  for (const [role, section, text] of [[/R2/, "Backing up our case", "new backing up"], [/Conclusor/, "Why we win", "new reason"]] as const) {
    await page.getByRole("combobox", { name: "Speaker role" }).click();
    await page.getByRole("option", { name: role }).click();
    await page.getByRole("button", { name: "Generate debate case" }).click();
    const regenerate = page.getByRole("button", { name: `Regenerate ${section}`, exact: true });
    await expect(regenerate).toBeEnabled({ timeout: AI_TIMEOUT });
    const before = await generateCalls();
    await regenerate.click();
    await expect(page.getByText(`${MARK} ${text} 1`)).toBeVisible({ timeout: AI_TIMEOUT });
    await expect(page.getByText(`${MARK} ${text} 2`)).toBeVisible();
    expect(await generateCalls() - before, `calls for ${section}`).toBe(1);
    await evidence.shot(`new-${section.toLowerCase().replaceAll(" ", "-")}`);
  }
});
