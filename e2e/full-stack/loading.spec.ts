import { admin, expect, expectResult, MARK, signIn, stackReady, startDebate, test, type DemoUser } from "./stack";

test.skip(!stackReady, "Local full stack is required (run scripts/dev/db-gate.sh)");

const MOTION = "This House would ban homework";

/** A chat in the student's debate with this many messages, a second apart, starting at `from`. */
async function seedChat(user: DemoUser, title: string, count: number, from: number) {
  const userId = await user.userId();
  const { data: debate } = await admin.from("debates").select("id").eq("user_id", userId).single();
  const { data: chat, error } = await admin.from("chats").insert({ user_id: userId, debate_id: debate!.id, title, side: "neutral" }).select("id").single();
  expect(error).toBeNull();
  const { error: messageError } = await admin.from("messages").insert(Array.from({ length: count }, (_, index) => ({
    chat_id: chat!.id,
    role: index % 2 ? "assistant" : "user",
    content: `${title} message ${index + 1}`,
    created_at: new Date(from + index * 1000).toISOString(),
  })));
  expect(messageError).toBeNull();
}

test("a long chat history keeps its newest messages, and a failed load keeps what was there", async ({ signedIn: page, user }) => {
  await startDebate(page, MOTION);
  const day = 24 * 60 * 60 * 1000;
  // The database answers at most 1,000 rows per request, oldest first.
  await seedChat(user, "Old coaching", 1000, Date.now() - 3 * day);
  await seedChat(user, "Yesterday's coaching", 4, Date.now() - day);

  const chats = () => page.goto("/app/history");
  await chats();
  await expect(page.getByText(/ 4 messages/)).toBeVisible();
  await expect(page.getByText(/ 1000 messages/)).toBeVisible();

  await page.route("**/rest/v1/messages*", (route) => route.fulfill({ status: 503, body: "{}" }));
  await chats();
  // Wait for the load itself, so this does not pass on the copy shown before it.
  await expect(page.getByText(/ 4 messages/)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(/ 4 messages/)).toBeVisible();
  await expect(page.getByText(/ 0 messages/)).toHaveCount(0);
});

test("a repeat visit downloads only what changed elsewhere", async ({ signedIn: page, user }) => {
  await startDebate(page, MOTION);
  const userId = await user.userId();
  const { data: debate } = await admin.from("debates").select("id").eq("user_id", userId).single();
  const source = (title: string) => ({ user_id: userId, debate_id: debate!.id, title, content: `${title} text`, type: "text", folder: "General" });
  const saved = await admin.from("sources").insert(["Edited", "Deleted", "Untouched"].map(source)).select("id,title");
  expect(saved.error).toBeNull();
  const id = (title: string) => saved.data!.find((row) => row.title === title)!.id as string;

  const cases = await admin.from("cases").insert(["Case A", "Case B"].map((title) => ({ user_id: userId, debate_id: debate!.id, side: "pro", title, input: {}, output: { summary: `${title} text` } }))).select("id,title");
  expect(cases.error).toBeNull();

  await seedChat(user, "Quiet chat", 2, Date.now() - 60_000);
  await seedChat(user, "Busy chat", 2, Date.now() - 60_000);

  const texts: string[] = [];
  page.on("response", async (response) => {
    if (response.request().method() === "GET" && /\/rest\/v1\/(sources|cases|messages)\?/.test(response.url())) texts.push(await response.text().catch(() => ""));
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
  expect(texts.join()).not.toMatch(/text|message/);

  // Another device: nothing in these rows but the text says that they changed.
  await admin.from("sources").update({ content: "Rewritten elsewhere" }).eq("id", id("Edited"));
  await admin.from("sources").delete().eq("id", id("Deleted"));
  await admin.from("sources").insert(source("Added"));
  await admin.from("cases").update({ output: { summary: "Regenerated elsewhere" } }).eq("id", cases.data!.find((row) => row.title === "Case A")!.id);
  const { data: busy } = await admin.from("chats").select("id").eq("user_id", userId).eq("title", "Busy chat").single();
  await admin.from("messages").insert({ chat_id: busy!.id, role: "user", content: "Asked elsewhere" });
  await library();
  await expect(page.getByText("Rewritten elsewhere")).toBeVisible();
  await expect(page.getByText("Added text")).toBeVisible();
  await expect(page.getByText("Deleted text")).toHaveCount(0);
  await expect(page.getByText("Untouched text")).toBeVisible();
  expect(texts.join()).not.toContain("Untouched text");
  expect(texts.join()).toContain("Regenerated elsewhere");
  expect(texts.join()).not.toContain("Case B text");
  expect(texts.join()).not.toContain("Quiet chat message");
  const stored = () => page.evaluate(() => localStorage.getItem("debate-trainer-storage") ?? "");
  await expect.poll(stored).toContain("Regenerated elsewhere");
  for (const kept of ["Case B text", "Quiet chat message 2", "Busy chat message 2", "Asked elsewhere"]) expect(await stored()).toContain(kept);
  expect(await stored()).not.toContain("Case A text");
});

test("work saved while the page is still loading stays on screen", async ({ signedIn: page }) => {
  await startDebate(page, MOTION);
  // The server answers with the chart list as it was, but the answer arrives late.
  let release!: () => void;
  const late = new Promise<void>((resolve) => { release = resolve; });
  let held = 0;
  await page.route("**/rest/v1/flowcharts*", async (route) => {
    if (route.request().method() !== "GET" || held > 0) return route.continue();
    held += 1;
    const response = await route.fetch();
    await late;
    await route.fulfill({ response });
  });
  await page.goto("/app/flowchart");
  await expect.poll(() => held).toBe(1);

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Saved on slow wifi");
  await page.getByRole("dialog").getByRole("button", { name: "Save flowchart" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  release();
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Load", exact: true }).click();
  await expect(page.getByRole("dialog").getByText("Saved on slow wifi")).toBeVisible();
});

test("a result stays on screen when another tab starts a debate", async ({ signedIn: page }) => {
  await page.goto("/app/attack");
  await page.locator("#caseText").fill("Homework widens the gap between pupils with help at home and pupils without it.");
  await page.getByRole("button", { name: "Find weaknesses" }).click();
  await expectResult(page, `${MARK} attack summary`);
  const other = await page.context().newPage();
  await other.goto("/app");
  await startDebate(other, MOTION);
  await other.waitForLoadState("networkidle");
  await expect(page.getByText(`${MARK} attack summary`)).toBeVisible();
  await other.close();
});

test("two open tabs do not keep saving each other's work, and a signed-out one does not empty the lists", async ({ signedIn: page }) => {
  await startDebate(page, MOTION);
  const other = await page.context().newPage();
  await other.goto("/app/generate");
  await page.goto("/app/flowchart");
  await page.evaluate(() => { window.addEventListener("storage", () => { document.title = `${Number(document.title) + 1}`; }); });
  await other.evaluate(() => { window.addEventListener("storage", () => { document.title = `${Number(document.title) + 1}`; }); });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Seen in both tabs");
  await page.getByRole("dialog").getByRole("button", { name: "Save flowchart" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.waitForLoadState("networkidle");
  await Promise.all([page, other].map((tab) => tab.evaluate(() => { document.title = "0"; })));
  // eslint-disable-next-line no-restricted-properties -- observation window: neither tab may save again by itself.
  await page.waitForTimeout(1500);
  expect(await Promise.all([page, other].map((tab) => tab.title()))).toEqual(["0", "0"]);

  await other.evaluate(() => {
    const key = "debate-trainer-storage";
    const saved = JSON.parse(localStorage.getItem(key)!) as { state: Record<string, unknown> };
    localStorage.setItem(key, JSON.stringify({ ...saved, state: { ...saved.state, ownerUserId: null, savedFlowcharts: [] } }));
  });
  await expect.poll(() => page.title()).toBe("1");
  await page.getByRole("button", { name: "Load", exact: true }).click();
  await expect(page.getByRole("dialog").getByText("Seen in both tabs")).toBeVisible();
  await other.close();
});

test("a debate that could not be loaded is not called missing, and Retry brings it back", async ({ signedIn: page, user }) => {
  await startDebate(page, MOTION);
  // Another computer, with nothing stored yet.
  const fresh = await page.context().browser()!.newContext();
  const other = await fresh.newPage();
  await other.addInitScript(() => localStorage.setItem("debate-trainer-onboarding", JSON.stringify({ state: { hasCompletedOnboarding: true, isTourRunning: false }, version: 0 })));
  await other.route("**/rest/v1/debates*", (route) => route.fulfill({ status: 500, headers: { "Access-Control-Allow-Origin": "*" }, body: "{}" }));
  await signIn(other, user);
  await other.goto("/app/debate");
  const main = other.getByRole("main");
  await expect(main.getByText("Your debates could not be loaded.")).toBeVisible({ timeout: 30_000 });
  await expect(main.getByText("No current debate")).toHaveCount(0);
  await other.unroute("**/rest/v1/debates*");
  await main.getByRole("button", { name: "Retry" }).click();
  await expect(other.getByTestId("current-debate-motion")).toHaveText(MOTION);
  await fresh.close();
});
