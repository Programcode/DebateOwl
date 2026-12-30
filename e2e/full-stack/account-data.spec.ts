import { admin, createDemoUser, deleteDemoUser, expect, expectResult, MARK, providerCall, signIn, stackReady, startDebate, test } from "./stack";
import type { Page } from "@playwright/test";

test.skip(!stackReady, "Local full stack is required (run scripts/dev/db-gate.sh)");

async function addSource(page: Page, title: string, content: string) {
  await page.getByRole("button", { name: "Add source" }).click();
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await page.getByRole("textbox", { name: "Content", exact: true }).fill(content);
  await page.getByRole("button", { name: "Save to Library" }).click();
  await expect(page.getByRole("switch", { name: `Toggle ${title}` })).toBeChecked();
}

test("only active Library sources ground AI requests, and deletions persist", async ({ signedIn: page, user }) => {
  await startDebate(page, "Public transport should be free");
  await page.goto("/app/library");
  await addSource(page, "Active study", "ACTIVE-SOURCE-MARKER ridership rose after fares were removed.");
  await addSource(page, "Paused study", "PAUSED-SOURCE-MARKER congestion did not change.");
  await page.getByRole("switch", { name: "Toggle Paused study" }).click();
  await expect(page.getByRole("switch", { name: "Toggle Paused study" })).not.toBeChecked();

  await page.goto("/app/brainstorm");
  await page.getByLabel("Motion / topic *").fill("Public transport should be free");
  await page.getByRole("button", { name: "Start brainstorming" }).click();
  await expectResult(page, `${MARK} idea 1`);
  const call = await providerCall("brainstorm");
  expect(call.system).toContain("ACTIVE-SOURCE-MARKER");
  expect(call.system).not.toContain("PAUSED-SOURCE-MARKER");

  await page.goto("/app/library");
  await page.getByRole("button", { name: "Delete Paused study", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Toggle Paused study" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("switch", { name: "Toggle Active study" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Toggle Paused study" })).toHaveCount(0);

  const { data } = await admin.from("sources").select("title").eq("user_id", await user.userId());
  expect(data?.map((row) => row.title)).toEqual(["Active study"]);
});

test("a repeat visit downloads only the sources and results that changed elsewhere", async ({ signedIn: page, user }) => {
  await startDebate(page, "Homework should be banned");
  const userId = await user.userId();
  const { data: debate } = await admin.from("debates").select("id").eq("user_id", userId).single();
  const source = (title: string) => ({ user_id: userId, debate_id: debate!.id, title, content: `${title} text`, type: "text", folder: "General" });
  const saved = await admin.from("sources").insert(["Edited", "Deleted", "Untouched"].map(source)).select("id,title");
  expect(saved.error).toBeNull();
  const id = (title: string) => saved.data!.find((row) => row.title === title)!.id as string;

  const cases = await admin.from("cases").insert(["Case A", "Case B"].map((title) => ({ user_id: userId, debate_id: debate!.id, side: "pro", title, input: {}, output: { summary: `${title} text` } }))).select("id,title");
  expect(cases.error).toBeNull();

  const texts: string[] = [];
  page.on("response", async (response) => {
    if (response.request().method() === "GET" && /\/rest\/v1\/(sources|cases)\?/.test(response.url())) texts.push(await response.text().catch(() => ""));
  });
  const library = async () => {
    texts.length = 0;
    await page.goto("/app/library");
    await page.waitForLoadState("networkidle");
  };
  await library();
  await expect(page.getByText("Untouched text")).toBeVisible();

  await library();
  await expect(page.getByText("Untouched text")).toBeVisible();
  expect(texts.join()).not.toContain("text");

  // Another device: nothing in these rows but the text says that they changed.
  await admin.from("sources").update({ content: "Rewritten elsewhere" }).eq("id", id("Edited"));
  await admin.from("sources").delete().eq("id", id("Deleted"));
  await admin.from("sources").insert(source("Added"));
  await admin.from("cases").update({ output: { summary: "Regenerated elsewhere" } }).eq("id", cases.data!.find((row) => row.title === "Case A")!.id);
  await library();
  await expect(page.getByText("Rewritten elsewhere")).toBeVisible();
  await expect(page.getByText("Added text")).toBeVisible();
  await expect(page.getByText("Deleted text")).toHaveCount(0);
  await expect(page.getByText("Untouched text")).toBeVisible();
  expect(texts.join()).not.toContain("Untouched text");
  expect(texts.join()).toContain("Regenerated elsewhere");
  expect(texts.join()).not.toContain("Case B text");
  const stored = () => page.evaluate(() => localStorage.getItem("debate-trainer-storage") ?? "");
  await expect.poll(stored).toContain("Regenerated elsewhere");
  expect(await stored()).toContain("Case B text");
  expect(await stored()).not.toContain("Case A text");
});

test("Delete all my data erases the account's saved work and nobody else's", async ({ signedIn: page, user }) => {
  const other = await createDemoUser("bystander");
  try {
    // A signed-in session creates the bystander's rows, so this also proves the erase is scoped by user.
    const bystander = await (await page.context().browser()!.newContext()).newPage();
    await bystander.addInitScript(() => localStorage.setItem("debate-trainer-onboarding", JSON.stringify({ state: { hasCompletedOnboarding: true, isTourRunning: false }, version: 0 })));
    await signIn(bystander, other);
    await startDebate(bystander, "Bystander motion");
    await bystander.goto("/app/library");
    await addSource(bystander, "Bystander study", "Kept after another account erases its data.");
    await bystander.context().close();

    await startDebate(page, "My motion");
    await page.goto("/app/library");
    await addSource(page, "My study", "Erased with the account data.");
    const userId = await user.userId();
    const otherId = await other.userId();

    await page.goto("/app/settings");
    await page.getByRole("button", { name: "Delete all my data" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Type your email to confirm").fill(user.email);
    await dialog.getByRole("button", { name: "Delete all my data" }).click();
    await expect(page.getByText("Data deleted").first()).toBeVisible();

    const { data: mine } = await admin.from("sources").select("id").eq("user_id", userId);
    expect(mine).toEqual([]);
    const { data: myDebates } = await admin.from("debates").select("id").eq("user_id", userId);
    expect(myDebates).toEqual([]);
    const { data: theirs } = await admin.from("sources").select("title").eq("user_id", otherId);
    expect(theirs?.map((row) => row.title)).toEqual(["Bystander study"]);

    await page.goto("/app/library");
    await expect(page.getByRole("switch", { name: "Toggle My study" })).toHaveCount(0);
  } finally {
    await deleteDemoUser(other);
  }
});

test("the output language setting follows the account and reaches the model", async ({ signedIn: page, user, browser }) => {
  await page.goto("/app/settings");
  await page.getByRole("combobox", { name: "AI output language" }).click();
  await page.getByRole("option", { name: "Magyar" }).click();
  await expect.poll(async () => {
    const { data } = await admin.from("user_settings").select("output_language").eq("user_id", await user.userId()).single();
    return data?.output_language;
  }).toBe("hu");

  // A new device starts with English defaults and must hydrate from the account.
  const context = await browser.newContext();
  try {
    const other = await context.newPage();
    await other.addInitScript(() => localStorage.setItem("debate-trainer-onboarding", JSON.stringify({ state: { hasCompletedOnboarding: true, isTourRunning: false }, version: 0 })));
    await signIn(other, user);
    await other.goto("/app/attack");
    await other.getByLabel("Your argument *").fill("Free transit cuts congestion.");
    await other.getByRole("button", { name: "Find weaknesses" }).click();
    await expect(other.getByText(`${MARK} weakness`)).toBeVisible({ timeout: 30_000 });
    expect((await providerCall("attack")).user).toContain("Language: Hungarian (hu)");
  } finally {
    await context.close();
  }
});

test("a saved flowchart is stored on the account", async ({ signedIn: page, user }) => {
  const title = `Flow ${Date.now()}`;
  await page.goto("/app/flowchart");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill(title);
  await dialog.getByRole("button", { name: "Save flowchart" }).click();
  await expect(page.getByText("Flowchart saved")).toBeVisible();

  const { data } = await admin.from("flowcharts").select("title").eq("user_id", await user.userId());
  expect(data?.map((row) => row.title)).toEqual([title]);
});
