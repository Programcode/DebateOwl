import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { admin, expect, test } from "./fixtures";

// Feature map: features/localization.md. Titles, validation, the switcher and
// ?lang= links need no backend: e2e/localization.spec.ts covers them weekly.

const catalog = (language: string) => JSON.parse(readFileSync(`src/locales/${language}.json`, "utf8"));
const en = catalog("en");
const hu = catalog("hu");

/** Phones at 375 px, the width the QA report used; desktop keeps the project's 1280. */
test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === "mobile-chromium") await page.setViewportSize({ width: 375, height: page.viewportSize()!.height });
});

test("loc-server-error: a refused promo code reads in the interface language", async ({ signedIn: page, user, evidence }) => {
  const userId = await user.userId();
  // The promo field shows for an account that would start a Checkout.
  await admin.from("user_settings")
    .update({ subscription_tier: "expired", trial_ends_at: null, grace_period_ends_at: null, daily_limit_override: null })
    .eq("user_id", userId);
  await page.goto("/app/settings?lang=hu");
  await page.getByRole("button", { name: hu.billing.upgradeToPro }).first().click();
  await page.getByRole("button", { name: hu.pricingModal.promoCode }).click();
  await page.getByPlaceholder(hu.pricingModal.promoPlaceholder).fill(`NOPE${randomUUID().slice(0, 6).toUpperCase()}`);
  const answer = page.waitForResponse((response) => response.url().includes("/functions/v1/redeem-promo"));
  await page.getByRole("button", { name: hu.pricingModal.apply, exact: true }).click();
  const body = await (await answer).json();
  await evidence.json("01-redeem-promo-answer", body);
  // The server still sends English beside the code; the screen shows the translation.
  expect(body).toMatchObject({ success: false, code: "promo_invalid", message: en.serverErrors.promoInvalid });
  await expect(page.getByText(hu.serverErrors.promoInvalid).first()).toBeVisible();
  await expect(page.getByText(en.serverErrors.promoInvalid)).toHaveCount(0);
  await evidence.shot("02-promo-refused-hu");
});
