import { admin, chooseForMotion, expect, expectResult, MARK, providerCall, stackReady, startDebate, test } from "./stack";

test.skip(!stackReady, "Local full stack is required (run scripts/dev/db-gate.sh)");

test("a Lincoln-Douglas sparring round is judged and saved", async ({ signedIn: page, user }) => {
  await page.goto("/app/sparring");
  await page.getByLabel("Motion").fill("This House would make public transport free at the point of use.");
  await page.getByRole("combobox", { name: "Round format" }).click();
  await page.getByRole("option", { name: /Lincoln-Douglas · 5 speeches/ }).click();
  await page.getByRole("button", { name: "Start round" }).click();
  await chooseForMotion(page, "create");

  const speeches = [
    ["Affirmative constructive", "Universal access removes the direct price barrier to participation."],
    ["First affirmative rebuttal", "Targeted discounts preserve eligibility gaps and administrative friction."],
    ["Second affirmative rebuttal", "The universal policy covers every marginal trip, so it is more reliable."],
  ] as const;
  for (const [turn, content] of speeches) {
    await page.getByRole("textbox", { name: `Draft for ${turn}` }).fill(content);
    await page.getByRole("button", { name: "Submit speech" }).click();
    if (turn !== "Second affirmative rebuttal") {
      // Opponent speeches carry a server-signed integrity token; the score
      // request below is rejected if the client cannot round-trip them.
      await expect(page.getByText(`${MARK} opponent speech`).last()).toBeVisible({ timeout: 30_000 });
    }
  }

  await expect(page.getByText(`${MARK} verdict: the user had the edge.`)).toBeVisible({ timeout: 30_000 });
  expect((await providerCall("sparring")).user).toContain("SPARRING ACTION:");

  await expect.poll(async () => {
    const { data } = await admin.from("sparring_sessions").select("status,final_evaluation").eq("user_id", await user.userId());
    return data?.map((row) => row.status);
  }).toEqual(["complete"]);
  // The judged round is filed in the debate created for its motion, with the user's side.
  await expect.poll(async () => {
    const { data } = await admin.from("sparring_sessions").select("side,debates(motion)").eq("user_id", await user.userId()).single();
    return data;
  }).toEqual({ side: "pro", debates: { motion: "This House would make public transport free at the point of use." } });
});

test("Crossfire answers a question and produces a debrief", async ({ signedIn: page, user }) => {
  await page.goto("/app/crossfire");
  await page.getByTestId("crossfire-resolution").fill("Resolved: cities should ban private cars downtown.");
  await page.getByTestId("crossfire-argument").fill("Private cars create congestion and unsafe streets.");
  await page.getByTestId("mode-question-ai").click();
  await page.getByTestId("start-crossfire").click();
  await chooseForMotion(page, "create");

  await page.getByTestId("crossfire-input").fill("What evidence supports the safety mechanism?");
  await page.getByTestId("submit-turn").click();
  await expect(page.getByText(`${MARK} crossfire answer`)).toBeVisible({ timeout: 30_000 });
  expect((await providerCall("crossfire")).user).toContain("What evidence supports the safety mechanism?");
  // The Jev signal attaches to the answer turn, which every later request resends.
  await expect(page.getByText("Direct answer")).toBeVisible();
  await providerCall("jev");

  await page.getByTestId("end-crossfire").click();
  await expect(page.getByTestId("crossfire-debrief")).toBeVisible({ timeout: 30_000 });
  // The finished round is recorded in its debate.
  await expect.poll(async () => {
    const { data } = await admin.from("crossfires").select("title,debates(motion)").eq("user_id", await user.userId());
    return data;
  }).toEqual([{ title: "Resolved: cities should ban private cars downtown.", debates: { motion: "Resolved: cities should ban private cars downtown." } }]);
  // The round stays on screen when the student moves on, and still counts as saved.
  await startDebate(page, "This House would ban homework");
  await expect(page.getByTestId("result-saved")).toBeVisible();
});

test("one-off work can be saved, opened again and deleted", async ({ signedIn: page, user }) => {
  const userId = await user.userId();
  await page.goto("/app/attack");
  await page.locator("#caseText").fill("Free transit cuts congestion because more people ride the bus.");
  await page.getByRole("button", { name: "Find weaknesses" }).click();
  await expectResult(page, `${MARK} attack summary`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("result-saved")).toBeVisible();
  await expect.poll(async () => (await admin.from("attacks").select("debate_id").eq("user_id", userId)).data).toEqual([{ debate_id: null }]);
  // Saved stays saved after a reload, so nobody saves it twice.
  await page.reload();
  await expect(page.getByTestId("result-saved")).toBeVisible();

  await page.goto("/app/crossfire");
  await page.getByTestId("crossfire-resolution").fill("Resolved: cities should ban private cars downtown.");
  await page.getByTestId("crossfire-argument").fill("Private cars create congestion and unsafe streets.");
  await page.getByTestId("mode-question-ai").click();
  await page.getByTestId("start-crossfire").click();
  await chooseForMotion(page, "once");
  await page.getByTestId("crossfire-input").fill("What evidence supports the safety mechanism?");
  await page.getByTestId("submit-turn").click();
  await expect(page.getByText(`${MARK} crossfire answer`)).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("end-crossfire").click();
  await expect(page.getByTestId("crossfire-debrief")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("result-saved")).toBeVisible();
  await expect.poll(async () => (await admin.from("crossfires").select("debate_id").eq("user_id", userId)).data).toEqual([{ debate_id: null }]);

  await page.goto("/app/history");
  const row = (kind: string) => page.getByTestId("history-item").filter({ hasText: kind });
  await row("Crossfire").getByRole("button", { name: /^Open/ }).click();
  await expect(page.getByTestId("saved-crossfire")).toContainText("What evidence supports the safety mechanism?");
  await page.keyboard.press("Escape");
  await row("Attack").getByRole("button", { name: /^Delete/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(row("Attack")).toHaveCount(0);
  expect((await admin.from("attacks").select("id").eq("user_id", userId)).data).toEqual([]);
  // Still on its page, and no longer called saved.
  await page.getByRole("link", { name: "Tools" }).first().click();
  await page.locator('main a[href="/app/attack"]').first().click();
  await expect(page.getByText(`${MARK} attack summary`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
});

test("a flowchart is kept while the student works elsewhere, and saving it again does not copy it", async ({ signedIn: page, user }) => {
  const charts = async () => (await admin.from("flowcharts").select("title,nodes").eq("user_id", await user.userId())).data!
    .map((chart) => ({ title: chart.title, nodes: chart.nodes.length }));
  const addNode = async (label: string) => {
    await page.getByRole("button", { name: "Add node" }).click();
    await page.getByRole("dialog").getByLabel("Label").fill(label);
    await page.getByRole("dialog").getByRole("button", { name: "Add node" }).click();
    await expect(page.locator(".react-flow__node").getByText(label)).toBeVisible();
  };
  await startDebate(page, "This House would ban homework");
  await page.goto("/app/flowchart");
  await addNode("Sleep comes first");
  await page.getByRole("link", { name: "Library" }).first().click();
  await expect(page).toHaveURL(/library/);
  await page.goto("/app/flowchart");
  await expect(page.locator(".react-flow__node").getByText("Sleep comes first")).toBeVisible();

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Homework map");
  await page.getByRole("dialog").getByRole("button", { name: "Save flowchart" }).dblclick();
  await expect.poll(async () => (await charts()).length).toBe(1);
  const [{ nodes }] = await charts();
  await addNode("Families without help");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await expect.poll(charts).toEqual([{ title: "Homework map", nodes: nodes + 1 }]);

  // A chart stays with its debate.
  await startDebate(page, "This House would abolish zoos");
  await expect(page.locator(".react-flow__node").getByText("Sleep comes first")).toHaveCount(0);

  // Opened from another debate, it replaces neither this debate's draft nor its own debate.
  await addNode("Animals need space");
  await page.getByRole("link", { name: "History" }).first().click();
  await page.getByRole("combobox", { name: "Show work from" }).click();
  await page.getByRole("option", { name: "This House would ban homework" }).click();
  await page.getByTestId("history-item").getByRole("button", { name: /^Open/ }).click();
  await expect(page.locator(".react-flow__node").getByText("Sleep comes first")).toBeVisible();
  await addNode("Only in the copy");
  // Long enough for the unsaved change to be kept under the first chart.
  await expect.poll(() => page.evaluate(() => localStorage.getItem("debate-trainer-storage")?.includes("Only in the copy"))).toBe(true);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("Homework map, short");
  await page.getByRole("dialog").getByRole("button", { name: "Save as a new chart" }).click();
  await expect.poll(async () => (await admin.from("flowcharts").select("debates(motion)").eq("user_id", await user.userId()).eq("title", "Homework map, short")).data)
    .toEqual([{ debates: { motion: "This House would ban homework" } }]);
  // The first chart opens as it was saved.
  await page.getByRole("link", { name: "History" }).first().click();
  await page.getByRole("combobox", { name: "Show work from" }).click();
  await page.getByRole("option", { name: "This House would ban homework" }).click();
  await page.getByRole("button", { name: "Open Homework map", exact: true }).click();
  await expect(page.locator(".react-flow__node").getByText("Sleep comes first")).toBeVisible();
  await expect(page.locator(".react-flow__node").getByText("Only in the copy")).toHaveCount(0);

  await page.getByRole("link", { name: "Library" }).first().click();
  await page.goto("/app/flowchart");
  await expect(page.locator(".react-flow__node").getByText("Animals need space")).toBeVisible();
});

test("the timer survives a reload, and a stray key never skips a running speech", async ({ signedIn: page }) => {
  await page.goto("/app/timer");
  const clock = page.getByRole("timer", { name: "Speech time remaining" });
  const speech = page.getByRole("heading", { level: 2 });
  await expect(speech).toHaveText("Pro introductor");
  await page.keyboard.press("ArrowRight");
  await expect(speech).toHaveText("Con introductor");
  await page.keyboard.press("Space");
  await expect(clock).toHaveText("3:58");
  await page.keyboard.press("ArrowRight");
  await page.reload();
  await expect(speech).toHaveText("Con introductor");
  await expect(clock).toHaveText(/^3:[345]/);
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
});

test("a sparring draft is still there after the tab was closed, also in a tab that was open all along", async ({ signedIn: page }) => {
  const other = await page.context().newPage();
  await other.goto("/app/history");
  await page.goto("/app/sparring");
  await page.getByLabel("Motion").fill("This House would make public transport free at the point of use.");
  await page.getByRole("button", { name: "Start round" }).click();
  await chooseForMotion(page, "once");
  const draft = "Free transport removes the price barrier for every trip.";
  await page.getByRole("textbox", { name: /^Draft for/ }).fill(draft);
  // Closing a tab runs its pagehide handlers.
  await page.goto("/privacy");
  await other.getByRole("link", { name: "Tools" }).first().click();
  await other.locator('main a[href="/app/sparring"]').first().click();
  await expect(other.getByRole("textbox", { name: /^Draft for/ })).toHaveValue(draft);
  await other.close();
});

test("waiting for a Crossfire opponent does not use the student's time, and a typed answer counts when time runs out", async ({ signedIn: page, user }) => {
  await page.goto("/app/crossfire");
  await page.getByTestId("crossfire-resolution").fill("Resolved: cities should ban private cars downtown.");
  await page.getByTestId("crossfire-argument").fill("Private cars create congestion and unsafe streets.");
  await page.getByTestId("mode-question-ai").click();
  await page.clock.install();
  await page.getByTestId("start-crossfire").click();
  await chooseForMotion(page, "create");
  await page.route("**/functions/v1/ai", async (route) => { await page.clock.fastForward(40_000); await route.continue(); }, { times: 1 });
  const clock = page.getByRole("timer");
  const before = await clock.textContent();
  await page.getByTestId("crossfire-input").fill("What evidence supports the safety mechanism?");
  await page.getByTestId("submit-turn").click();
  await expect(page.getByText(`${MARK} crossfire answer`)).toBeVisible({ timeout: 30_000 });
  const seconds = (text: string | null) => { const [minutes, rest] = (text ?? "").trim().split(":").map(Number); return minutes * 60 + rest; };
  expect(seconds(before) - seconds(await clock.textContent())).toBeLessThan(25);

  await page.getByTestId("crossfire-input").fill("Typed but not sent yet");
  await page.clock.fastForward(10 * 60_000);
  await expect(page.getByTestId("crossfire-debrief")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => JSON.stringify((await admin.from("crossfires").select("output").eq("user_id", await user.userId())).data)).toContain("Typed but not sent yet");
});
