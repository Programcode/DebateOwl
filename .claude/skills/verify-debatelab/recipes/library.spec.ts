import type { Page } from "@playwright/test";
import { admin, expect, startDebate, test } from "./fixtures";

// Feature map: features/library-sources.md. The Library belongs to the Current
// Debate: `Add source` stays disabled until one exists, so each test starts one.
const motion = "Public transport should be free";

async function addSource(page: Page, title: string, content: string) {
  await page.getByRole("button", { name: "Add source" }).click();
  await page.getByRole("textbox", { name: "Title", exact: true }).fill(title);
  await page.getByRole("textbox", { name: "Content", exact: true }).fill(content);
  await page.getByRole("button", { name: "Save to Library" }).click();
  await expect(page.getByRole("switch", { name: `Toggle ${title}` })).toBeChecked();
}

test("lib-offline: offline, the switch does not move and says the change was not saved", async ({ signedIn: page, user, evidence }) => {
  await startDebate(page, motion);
  await page.goto("/app/library");
  await addSource(page, "Offline study", "Fares and ridership.");
  await expect(page.getByText("Saved Offline study to the Library")).toBeVisible();
  await page.context().setOffline(true);
  await page.getByRole("switch", { name: "Toggle Offline study" }).click();
  await expect(page.getByText("You are offline. Reconnect and try again.")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Toggle Offline study" })).toBeChecked();
  await evidence.shot("01-offline-toggle");
  // A save that fails keeps what the student typed, so they can retry.
  await page.getByRole("button", { name: "Offline study", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("textbox", { name: "Content" }).fill("Fares, ridership and a rewritten note.");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Could not save this source.")).toBeVisible();
  await expect(sheet.getByRole("textbox", { name: "Content" })).toHaveValue("Fares, ridership and a rewritten note.");
  await evidence.shot("02-offline-edit-kept");
  await page.context().setOffline(false);
  const row = async () => (await admin.from("sources").select("content,is_active").eq("user_id", await user.userId()).eq("title", "Offline study")).data;
  expect(await row()).toEqual([{ content: "Fares and ridership.", is_active: true }]);
  // Back online, the kept text saves on retry and the switch is left as it was.
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Source updated")).toBeVisible();
  await expect.poll(row).toEqual([{ content: "Fares, ridership and a rewritten note.", is_active: true }]);
  await evidence.json("03-row-after-retry", await row());
});

test("lib-edit-while-switching: the editor follows a switch that rolls back, and Save sends only what was edited", async ({ signedIn: page, user, evidence }) => {
  await startDebate(page, motion);
  await page.goto("/app/library");
  await addSource(page, "Race study", "Original text.");
  // The switch write hangs until the editor is open, then fails. A fixed delay ran out
  // on a phone, where the "Saved" toast can cover the row for a moment.
  let failWrite = () => {};
  const editorOpen = new Promise<void>((resolve) => { failWrite = resolve; });
  const failSwitch = async (route: import("@playwright/test").Route) => {
    if (route.request().method() === "PATCH" && (route.request().postData() ?? "").includes("is_active")) {
      await editorOpen;
      await route.abort("failed");
      return;
    }
    await route.continue();
  };
  await page.route("**/rest/v1/sources?**", failSwitch);
  await page.getByRole("switch", { name: "Toggle Race study" }).click();
  await page.getByRole("button", { name: "Race study", exact: true }).click();
  const sheet = page.getByRole("dialog");
  // The editor opened while the write was still running, so it shows the switch off.
  await expect(sheet.getByRole("switch", { name: "Use for AI grounding" })).not.toBeChecked();
  failWrite();
  await expect(page.getByText("Could not change this source")).toBeVisible();
  // The switch went back on; the editor shows that, since it was not edited there.
  await expect(sheet.getByRole("switch", { name: "Use for AI grounding" })).toBeChecked();
  await page.unroute("**/rest/v1/sources?**", failSwitch);
  await sheet.getByRole("textbox", { name: "Content" }).fill("Edited text.");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Source updated")).toBeVisible();
  const row = async () => (await admin.from("sources").select("content,is_active").eq("user_id", await user.userId()).eq("title", "Race study")).data;
  await expect.poll(row).toEqual([{ content: "Edited text.", is_active: true }]);
  await evidence.shot("01-editor-after-rollback");

  // Typing on while a save runs keeps that text as an edit, so the next Save sends it.
  const slowSave = async (route: import("@playwright/test").Route) => {
    if (route.request().method() === "PATCH") await new Promise((resolve) => setTimeout(resolve, 1_500));
    await route.continue();
  };
  await page.route("**/rest/v1/sources?**", slowSave);
  const content = sheet.getByRole("textbox", { name: "Content" });
  await content.fill("Second edit.");
  await sheet.getByRole("button", { name: "Save" }).click();
  await content.fill("Second edit, typed on.");
  await expect.poll(row).toEqual([{ content: "Second edit.", is_active: true }]);
  await expect(sheet.getByRole("button", { name: "Save" })).toBeEnabled();
  await page.unroute("**/rest/v1/sources?**", slowSave);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect.poll(row).toEqual([{ content: "Second edit, typed on.", is_active: true }]);
  await evidence.json("02-row", await row());
});
