import { admin, expect, startDebate, test } from "./fixtures";

// Work the student saves, renames or deletes must say when it fails and must be undoable.

test("folder-errors: a folder that cannot be created, renamed or deleted says so, and a new folder opens", async ({ signedIn: page, evidence }) => {
  await startDebate(page, "Public transport should be free");
  await page.goto("/app/library");
  const evidenceFolder = page.getByRole("group", { name: "Folder" }).getByRole("button", { name: "Evidence", pressed: true });
  const create = async (name: string) => {
    await page.getByRole("button", { name: "New folder" }).click();
    await page.getByLabel("New folder").last().fill(name);
    await page.getByRole("button", { name: "Create folder" }).click();
  };

  await page.route("**/rest/v1/source_folders**", (route) => route.request().method() === "GET" ? route.fallback() : route.abort("failed"));
  await create("Evidence");
  await expect(page.getByText("Could not create this folder")).toBeVisible();
  // The name is kept, so the student can try again.
  await expect(page.getByLabel("New folder").last()).toHaveValue("Evidence");
  await evidence.shot("01-create-failed");
  await page.unroute("**/rest/v1/source_folders**");
  await page.getByRole("button", { name: "Create folder" }).click();
  await expect(evidenceFolder).toBeVisible();
  await evidence.shot("02-new-folder-open");

  await page.route("**/rest/v1/source_folders**", (route) => route.abort("failed"));
  await page.getByRole("textbox", { name: "Rename folder" }).fill("Statistics");
  await page.getByRole("button", { name: "Rename folder" }).click();
  const changeFailed = page.getByText("Could not change this folder");
  await expect(changeFailed).toBeVisible();
  await evidence.shot("03-rename-failed");
  await expect(changeFailed).toHaveCount(0);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(changeFailed).toBeVisible();
  await expect(evidenceFolder).toBeVisible();
});

for (const key of ["Backspace", "Delete"]) {
  test(`flow-keys-${key.toLowerCase()}: ${key} deletes the selected node with Undo, and never the thesis`, async ({ signedIn: page, evidence }) => {
    await page.goto("/app/flowchart");
    const node = (id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);
    const edges = page.locator(".react-flow__edge");
    await expect(edges).toHaveCount(5);

    await node("thesis").click();
    await page.keyboard.press(key);
    await node("c1").click();
    await page.keyboard.press(key);
    await expect(node("c1")).toHaveCount(0);
    await expect(edges).toHaveCount(3);
    // Checked after a delete that did land, so the thesis had its chance to go.
    await expect(node("thesis")).toHaveCount(1);
    await expect(page.getByText("Deleted Argument 1")).toBeVisible();
    await evidence.shot("01-deleted");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(node("c1")).toHaveCount(1);
    await expect(edges).toHaveCount(5);

    // A link on its own has the same Undo.
    await page.locator('.react-flow__edge[data-testid="rf__edge-e-a1-r1"]').focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press(key);
    await expect(edges).toHaveCount(4);
    await page.getByRole("button", { name: "Undo" }).first().click();
    await expect(edges).toHaveCount(5);
  });
}

test("ask-save-once: a one-off chat saved, continued and saved again is stored once", async ({ signedIn: page, user, evidence }) => {
  await page.goto("/app/ask");
  const ask = async (question: string) => {
    await page.getByPlaceholder("Ask your debate coach…").fill(question);
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByRole("button", { name: "Stop answering" })).toHaveCount(0);
  };
  const stored = async () => (await admin.from("chats").select("title,debate_id,messages(role)").eq("user_id", await user.userId())).data
    ?.map((chat) => ({ title: chat.title, debate: chat.debate_id, messages: chat.messages.length }));
  await ask("What is a burden of proof?");
  await expect(page.getByTestId("message-meta").first()).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Chat saved").first()).toBeVisible();
  await expect.poll(stored).toEqual([{ title: "What is a burden of proof?", debate: null, messages: 2 }]);
  await evidence.shot("01-saved");

  await ask("And who carries it?");
  const save = page.getByRole("button", { name: "Save", exact: true });
  if (await save.count()) await save.click();
  await expect.poll(stored).toEqual([{ title: "What is a burden of proof?", debate: null, messages: 4 }]);
  await evidence.json("02-chats", await stored());
});
