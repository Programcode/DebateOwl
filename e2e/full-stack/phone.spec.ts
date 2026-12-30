import { debateControl, expect, expectResult, stackReady, startDebate, test } from "./stack";

test.skip(!stackReady, "Local full stack is required (run scripts/dev/db-gate.sh)");

const MOTION = "This House would ban smartphones in secondary schools";

// What an iPhone 14 and an iPhone SE show in Safari with its bars open.
for (const viewport of [{ width: 390, height: 664 }, { width: 375, height: 553 }]) {
  test(`Ask can be read and answered on a ${viewport.width}x${viewport.height} phone`, async ({ signedIn: page }) => {
    await page.setViewportSize(viewport);
    await startDebate(page, MOTION);
    await page.goto("/app/ask");
    const box = page.getByRole("textbox", { name: "Message to your debate coach" });
    await box.fill("What is our strongest argument?");
    await expect(box).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Send message" }).click();
    await expectResult(page, "streamed answer");

    const room = await page.getByText("What is our strongest argument?").evaluate((message) => {
      let pane = message.parentElement!;
      while (getComputedStyle(pane).overflowY !== "auto") pane = pane.parentElement!;
      return pane.clientHeight;
    });
    expect(room, "height left for the conversation in px").toBeGreaterThan(105);
  });
}

test("a dialog taller than the phone scrolls to its buttons and hands focus back", async ({ signedIn: page }) => {
  await page.setViewportSize({ width: 375, height: 553 });
  const opener = debateControl(page);
  await opener.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Start debate" }).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole("button", { name: "Start debate" })).toBeInViewport({ ratio: 1 });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});
