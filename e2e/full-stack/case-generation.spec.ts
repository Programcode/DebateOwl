import { readFile } from "node:fs/promises";
import { admin, chooseForMotion, expect, expectResult, fake, MARK, providerCall, signIn, stackReady, startDebate, test } from "./stack";

test.skip(!stackReady, "Local full stack is required (run scripts/dev/db-gate.sh)");

const motion = "This House would make public transport free";

test("a signed-in user generates a case grounded in a saved Library source", async ({ signedIn: page, user }) => {
  const marker = `SOURCE-${Date.now()}`;
  await startDebate(page, motion);
  await page.goto("/app/library");
  await page.getByRole("button", { name: "Add source" }).click();
  await page.getByRole("textbox", { name: "Title", exact: true }).fill("Tallinn fare study");
  // Imported articles are often this long. Inlining that text in the request
  // exceeded the Edge Function's 200 KB body limit before sources loaded server-side.
  await page.getByRole("textbox", { name: "Content", exact: true })
    .fill(`${marker} Tallinn ridership rose 14 percent after fares were removed. ${"Detailed ridership evidence. ".repeat(9_000)}`);
  await page.getByRole("button", { name: "Save to Library" }).click();
  await expect(page.getByText("Grounding active")).toBeVisible();

  const userId = await user.userId();
  const { data: sources } = await admin.from("sources").select("id,is_active").eq("user_id", userId);
  expect(sources).toEqual([expect.objectContaining({ is_active: true })]);

  await page.goto("/app/generate");
  await page.getByRole("textbox", { name: "Motion / topic *" }).fill(motion);
  await page.getByRole("button", { name: "Generate debate case" }).click();

  // A hang (as in the auth relock regression) fails here instead of spinning forever.
  await expectResult(page, `${MARK} case thesis`);
  await expect(page.getByText(`${MARK} contention 3`)).toBeVisible();

  const call = await providerCall("generate");
  expect(call.user).toContain(`Motion: ${motion}`);
  // The Edge Function loaded the persisted source itself and grounded the prompt in it.
  expect(call.system).toContain(marker);

  const { data: usage } = await admin.from("ai_requests").select("feature,status").eq("user_id", userId);
  expect(usage).toContainEqual(expect.objectContaining({ feature: "generate", status: "success" }));
});

test("a provider failure shows an error and lets the user retry", async ({ signedIn: page }) => {
  await fake.fail("generate", 500);
  await startDebate(page, motion);
  await page.goto("/app/generate");
  await page.getByRole("textbox", { name: "Motion / topic *" }).fill(motion);
  await page.getByRole("button", { name: "Generate debate case" }).click();

  await expect(page.getByText("Generation failed", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Generate debate case" })).toBeEnabled();

  await page.getByRole("button", { name: "Generate debate case" }).click();
  await expectResult(page, `${MARK} case thesis`);
});

test("an account without quota is told why generation is blocked", async ({ signedIn: page, user }) => {
  await admin.from("user_settings").update({ daily_limit_override: 0 }).eq("user_id", await user.userId());
  await startDebate(page, motion);
  await page.goto("/app/generate");
  await page.getByRole("textbox", { name: "Motion / topic *" }).fill(motion);
  await page.getByRole("button", { name: "Generate debate case" }).click();

  await expect(page.getByRole("dialog").getByText("Daily AI uses used up")).toBeVisible({ timeout: 30_000 });
  expect((await fake.requests()).filter((request) => request.feature === "generate")).toEqual([]);
});

test("a saved one-off case persists to the account and reloads from History", async ({ signedIn: page, user }) => {
  await page.goto("/app/generate");
  await page.getByRole("textbox", { name: "Motion / topic *" }).fill(motion);
  await page.getByRole("button", { name: "Generate debate case" }).click();
  await chooseForMotion(page, "once");
  await expectResult(page, `${MARK} case thesis`);

  const title = `Saved case ${Date.now()}`;
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Case title").fill(title);
  await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => {
    const { data } = await admin.from("cases").select("title").eq("user_id", await user.userId());
    return data?.map((row) => row.title);
  }).toEqual([title]);

  // A fresh browser context has no local copy, so History must hydrate from the database.
  const fresh = await page.context().browser()!.newContext();
  const other = await fresh.newPage();
  await other.addInitScript(() => localStorage.setItem("debate-trainer-onboarding", JSON.stringify({ state: { hasCompletedOnboarding: true, isTourRunning: false }, version: 0 })));
  await signIn(other, user);
  await other.goto("/app/history");
  await expect(other.getByText(title)).toBeVisible();
  await fresh.close();
});

test("regenerating a section of a reopened case keeps its speaker and updates the saved case", async ({ signedIn: page, user }) => {
  const userId = await user.userId();
  await startDebate(page, motion);
  await page.goto("/app/generate");
  await page.getByLabel("Speaker role").click();
  await page.getByRole("option", { name: /Conclusor/ }).click();
  await page.getByRole("button", { name: "Generate debate case" }).click();
  await expectResult(page, `${MARK} case thesis`);
  const saved = async () => (await admin.from("cases").select("id,output").eq("user_id", userId)).data!;
  await expect.poll(async () => (await saved()).length).toBe(1);
  // Cases saved before the role was kept do not name it.
  const [{ id, output }] = await saved();
  await admin.from("cases").update({ output: { ...output, whyWeWin: ["OLD reason one", "OLD reason two"], metadata: { ...output.metadata, role: undefined } } }).eq("id", id);

  // The form now asks for another speaker, as it does after preparing a teammate's speech.
  await page.getByLabel("Speaker role").click();
  await page.getByRole("option", { name: /First speaker|R1/ }).click();
  await page.goto("/app/history");
  await page.getByRole("button", { name: "Load", exact: true }).first().click();
  await expect(page.getByText("OLD reason one")).toBeVisible();
  await page.getByRole("button", { name: "Regenerate Why we win" }).click();

  await expect(page.getByText("Only our side showed who actually gets to work")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("OLD reason one")).toHaveCount(0);
  await expect.poll(async () => (await saved()).map((row) => ({ id: row.id, reasons: row.output.whyWeWin.length, role: row.output.metadata.role })))
    .toEqual([{ id, reasons: 3, role: "conc" }]);

  // Undo brings the replaced section back, on screen and in the saved case.
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByText("OLD reason one")).toBeVisible();
  await expect.poll(async () => (await saved())[0].output.whyWeWin[0]).toBe("OLD reason one");
});

test("a generated case exports to PDF and DOCX files", async ({ signedIn: page }) => {
  await startDebate(page, motion);
  await page.goto("/app/generate");
  await page.getByRole("textbox", { name: "Motion / topic *" }).fill(motion);
  await page.getByRole("button", { name: "Generate debate case" }).click();
  await expectResult(page, `${MARK} case thesis`);

  // PDF files start with "%PDF"; DOCX files are ZIP archives starting with "PK".
  for (const [button, extension, magic] of [["PDF", ".pdf", "%PDF"], ["DOCX", ".docx", "PK"]] as const) {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: button, exact: true }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(new RegExp(`\\${extension}$`));
    const bytes = await readFile((await file.path())!);
    expect(bytes.subarray(0, magic.length).toString("latin1"), `${button} file signature`).toBe(magic);
  }
});
