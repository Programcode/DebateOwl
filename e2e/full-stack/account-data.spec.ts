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

test("the Library lists a student's own sources before what research found, and a new page takes the focus", async ({ signedIn: page, user }) => {
  await startDebate(page, "Public transport should be free");
  await page.goto("/app/library");
  await addSource(page, "My own notes", "What I read about fares.");
  const { data } = await admin.from("sources").select("*").eq("user_id", await user.userId()).single();
  await admin.from("sources").insert({
    ...data,
    id: crypto.randomUUID(),
    title: "Found by research",
    created_at: new Date(Date.now() + 60_000).toISOString(),
    origin: "https://example.org/found",
    metadata: { url: "https://example.org/found", capturedVia: "generate", semantic: { relevance: 1, importance: 3, strength: 3, lastUsedInCase: true, evaluatedAt: new Date().toISOString() } },
  }).throwOnError();
  await page.reload();
  await expect(page.getByRole("switch", { name: /^Toggle / })).toHaveCount(2);
  await expect(page.getByRole("switch", { name: /^Toggle / }).first()).toHaveAccessibleName("Toggle My own notes");

  await page.getByRole("banner").getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "History" })).toBeVisible();
  await expect(page.locator("main")).toBeFocused();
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

test("a link that cannot be imported is explained in the student's language", async ({ signedIn: page }) => {
  await startDebate(page, "This House would ban homework");
  await page.route("**/functions/v1/import-source", (route) => route.fulfill({ status: 422, headers: { "Access-Control-Allow-Origin": "*" }, contentType: "application/json", body: JSON.stringify({ error: "This page did not contain enough readable text to import." }) }));
  await page.goto("/app/library");
  await page.getByRole("button", { name: "Language" }).click();
  await page.getByRole("radiogroup", { name: "Interface language" }).getByRole("radio", { name: "Magyar" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Forrás hozzáadása" }).click();
  await page.getByPlaceholder("https://example.com/cikk").fill("https://example.org/story");
  await page.getByRole("button", { name: "URL importálása" }).click();
  await expect(page.getByText("Ezen az oldalon túl kevés olvasható szöveg van. Illeszd be a szöveget kézzel.").first()).toBeVisible();
});

test("closing an edited source asks before dropping the edits", async ({ signedIn: page, user }) => {
  await startDebate(page, "This House would ban homework");
  const { data: debate } = await admin.from("debates").select("id").eq("user_id", await user.userId()).single();
  await admin.from("sources").insert({ user_id: await user.userId(), debate_id: debate!.id, title: "Homework study", content: "Original text.", type: "text", is_active: true });
  await page.goto("/app/library");
  await page.getByText("Homework study").first().click();
  await page.getByRole("dialog").getByText("Original text.").fill("Corrected text.");
  await page.keyboard.press("Escape");
  await page.getByRole("alertdialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect.poll(async () => (await admin.from("sources").select("content").eq("user_id", await user.userId())).data).toEqual([{ content: "Corrected text." }]);
});
