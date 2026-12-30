import { admin, chooseForMotion, debateControl, expect, expectResult, fake, MARK, providerCall, stackReady, startDebate, switchDebate, test } from "./stack";

test.skip(!stackReady, "Local full stack is required (run scripts/dev/db-gate.sh)");

test("Attack analyses a pasted case", async ({ signedIn: page }) => {
  await page.goto("/app/attack");
  await page.getByLabel("Your argument *").fill("Free transit cuts congestion because riders leave their cars at home.");
  await page.getByRole("button", { name: "Find weaknesses" }).click();

  await expectResult(page, `${MARK} weakness`);
  expect((await providerCall("attack")).user).toContain("riders leave their cars at home");
});

test("Brainstorm returns ranked angles", async ({ signedIn: page }) => {
  await page.goto("/app/brainstorm");
  await page.getByLabel("Motion / topic *").fill("Universal basic income should replace targeted welfare");
  await page.getByRole("button", { name: "Start brainstorming" }).click();
  await chooseForMotion(page, "create");

  await expectResult(page, `${MARK} idea 1`);
  expect((await providerCall("brainstorm")).user).toContain("Motion: Universal basic income should replace targeted welfare");
});

test("Factoids completes research without verified web sources", async ({ signedIn: page }) => {
  await page.goto("/app/factoids");
  await page.getByLabel("Statement *").fill("Fare-free transit raises ridership");
  await page.getByRole("button", { name: "Find factoids" }).click();

  // The local stack has no search key, so the server must drop every unverified
  // factoid and still finish instead of inventing citations.
  await expectResult(page, `${MARK} search suggestion`);
  expect((await providerCall("factoids")).user).toContain('"Fare-free transit raises ridership"');
});

test("Ask streams a coaching answer and records usage", async ({ signedIn: page, user }) => {
  await page.goto("/app/ask");
  await page.getByPlaceholder("Ask your debate coach…").fill("How do I weigh access against cost?");
  await page.getByRole("button", { name: "Send message" }).click();

  await expect(page.getByText(`${MARK} streamed answer: weigh access against cost.`)).toBeVisible({ timeout: 30_000 });
  // The client silently falls back to the non-streaming path when streaming
  // fails, so prove the answer really came through ai-stream.
  const features = (await fake.requests()).map((request) => request.feature);
  expect(features).toContain("ask-stream");
  expect(features).not.toContain("ask");

  const userId = await user.userId();
  await expect.poll(async () => {
    const { data } = await admin.from("ai_requests").select("feature,status").eq("user_id", userId);
    return data;
  }).toContainEqual(expect.objectContaining({ feature: "ask", status: "success" }));
});

test("Ask with citations uses the structured endpoint", async ({ signedIn: page }) => {
  await page.goto("/app/ask");
  // The Ask switches live in the Options popover above the message box.
  await page.getByRole("button", { name: "Options" }).click();
  await page.locator("#citation-mode").click();
  await page.keyboard.press("Escape");
  await page.getByPlaceholder("Ask your debate coach…").fill("Which evidence supports fare-free transit?");
  await page.getByRole("button", { name: "Send message" }).click();

  await expect(page.getByText(`${MARK} answer`)).toBeVisible({ timeout: 30_000 });
  expect((await providerCall("ask")).user).toContain("Which evidence supports fare-free transit?");
});

test("a half-written answer is saved to its debate when the student leaves Ask and switches", async ({ signedIn: page, user }) => {
  await startDebate(page, "This House would abolish zoos");
  await startDebate(page, "This House would ban homework");
  await page.goto("/app/ask");
  await fake.streamDelay(3000);
  await page.getByPlaceholder("Ask your debate coach…").fill("How do I weigh access against cost?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText(MARK)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Library" }).first().click();
  await switchDebate(page, "This House would abolish zoos");

  await expect.poll(async () => (await admin.from("chats").select("debates(motion),messages(role,content)").eq("user_id", await user.userId()).order("created_at", { referencedTable: "messages" })).data)
    .toEqual([{ debates: { motion: "This House would ban homework" }, messages: [
      { role: "user", content: "How do I weigh access against cost?" },
      { role: "assistant", content: expect.stringMatching(/^FAKE-PROVIDER streamed answer:( weigh access)?$/) },
    ] }]);
});

test("an answer that could not be saved is saved when the connection returns", async ({ signedIn: page, user }) => {
  await startDebate(page, "This House would ban homework");
  await page.goto("/app/ask");
  await page.route("**/rest/v1/chats*", (route) => route.request().method() === "POST" ? route.abort() : route.continue());
  await page.getByPlaceholder("Ask your debate coach…").fill("How do I weigh access against cost?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Could not save this result to the debate")).toBeVisible({ timeout: 30_000 });
  await page.unroute("**/rest/v1/chats*");
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await expect.poll(async () => (await admin.from("chats").select("messages(role)").eq("user_id", await user.userId())).data?.[0]?.messages.length).toBe(2);
});

test("a deleted chat that was open in Ask does not come back", async ({ signedIn: page, user }) => {
  await startDebate(page, "This House would ban homework");
  await page.goto("/app/ask");
  await page.getByPlaceholder("Ask your debate coach…").fill("How do I weigh access against cost?");
  await page.getByRole("button", { name: "Send message" }).click();
  const chats = async () => (await admin.from("chats").select("id").eq("user_id", await user.userId())).data!.length;
  await expect.poll(chats, { timeout: 30_000 }).toBe(1);
  await page.getByRole("link", { name: "History" }).first().click();
  await page.getByTestId("history-item").getByRole("button", { name: /^Delete/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId("history-item")).toHaveCount(0);
  await page.getByRole("link", { name: "Tools" }).first().click();
  await page.locator('main a[href="/app/ask"]').first().click();
  await expect(page.getByPlaceholder("Ask your debate coach…")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(await chats()).toBe(0);
});

test("a result that could not be saved is saved to the debate it was made in", async ({ signedIn: page, user }) => {
  await startDebate(page, "This House would abolish zoos");
  await startDebate(page, "This House would ban homework");
  await page.goto("/app/brainstorm");
  await page.route("**/rest/v1/brainstorms*", (route) => route.request().method() === "POST" ? route.abort() : route.continue());
  await page.getByRole("button", { name: "Start brainstorming" }).click();
  await expectResult(page, `${MARK} idea 1`);
  await page.unroute("**/rest/v1/brainstorms*");
  await page.reload();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("result-saved")).toBeVisible();
  expect((await admin.from("brainstorms").select("side,debates(motion)").eq("user_id", await user.userId())).data)
    .toEqual([{ side: "both", debates: { motion: "This House would ban homework" } }]);
});

test("a result whose debate was deleted can be saved again", async ({ signedIn: page, user }) => {
  await startDebate(page, "This House would abolish zoos");
  await page.goto("/app/brainstorm");
  await page.getByRole("button", { name: "Start brainstorming" }).click();
  await expectResult(page, `${MARK} idea 1`);
  await expect(page.getByTestId("result-saved")).toBeVisible();
  await startDebate(page, "This House would ban homework");
  await page.getByRole("link", { name: "History" }).first().click();
  await page.getByRole("combobox", { name: "Show work from" }).click();
  await page.getByRole("option", { name: "This House would abolish zoos" }).click();
  await page.getByTestId("history-item").getByRole("button", { name: /^Open/ }).click();
  await expectResult(page, `${MARK} idea 1`);

  await debateControl(page).click();
  await page.getByRole("dialog").getByRole("button", { name: "Switch debate" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete This House would abolish zoos" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("button", { name: "Delete This House would abolish zoos" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("result-saved")).toBeVisible();
  expect((await admin.from("brainstorms").select("debate_id").eq("user_id", await user.userId())).data).toEqual([{ debate_id: null }]);
});
