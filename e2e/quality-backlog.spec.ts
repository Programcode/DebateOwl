import { expect, test } from '@playwright/test';
import { seedCurrentDebate, setLocale, stubSupabaseSession } from './helpers/auth';

const locales = ['en', 'es', 'hu'] as const;
const titledRoutes = ['generate', 'attack', 'brainstorm', 'factoids', 'ask'] as const;
const toolsHeadings = {
  en: 'Prepare and practice',
  es: 'Preparar y practicar',
  hu: 'Felkészülés és gyakorlás',
} as const;

for (const locale of locales) {
  test(`navigation and page titles agree in ${locale}`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'Labels do not depend on the viewport.');
    await setLocale(page, locale);
    await stubSupabaseSession(page);
    await page.addInitScript(() => {
      window.localStorage.setItem('debate-trainer-onboarding', JSON.stringify({
        state: { hasCompletedOnboarding: true, isTourRunning: false },
        version: 0,
      }));
    });
    await seedCurrentDebate(page, 'This House would make public transport free.');

    // The Current Debate dashboard lists every tool under its navigation label.
    // One page load: reloading the app for every tool took 20 of the 30 seconds allowed.
    await page.goto('/app/debate');
    for (const route of titledRoutes) {
      const toolLink = page.getByRole('region', { name: toolsHeadings[locale] }).locator(`a[href="/app/${route}"]`);
      const label = (await toolLink.innerText()).trim();
      expect(label).toBeTruthy();
      await toolLink.click();
      await expect(page).toHaveURL(new RegExp(`/app/${route}$`));
      await expect(page.getByRole('heading', { level: 1, name: label, exact: true }).last()).toBeVisible();
      await page.goBack();
    }
  });
}

test('Flowchart deletes a selected node at once and Undo puts it back', async ({ page }, testInfo) => {
  await setLocale(page, 'en');
  await stubSupabaseSession(page);
  await page.goto('/app/flowchart');

  await page.getByText('Argument 1', { exact: true }).click();
  const remove = page.getByRole('button', { name: 'Delete' }).last();
  if (testInfo.project.name === 'mobile-chromium') {
    // Locator taps scroll into view and wait for layout stability, just like
    // clicks. Raw viewport coordinates can hit the canvas after selection reflows.
    await remove.tap();
  } else {
    await remove.click();
  }

  // No confirmation: the node goes, and the toast offers Undo.
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.getByText('Argument 1', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Argument 1', { exact: true })).toHaveCount(1);
});
