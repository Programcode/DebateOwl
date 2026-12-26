import { test, expect } from '@playwright/test';
import { setLocale, stubSupabaseSession } from './helpers/auth';

test.beforeEach(async ({ page }) => {
  await setLocale(page, 'en');
  await stubSupabaseSession(page);
  await page.addInitScript(() => {
    window.localStorage.setItem('debate-trainer-onboarding', JSON.stringify({
      state: { hasCompletedOnboarding: true, isTourRunning: false },
      version: 0,
    }));
  });
});

test('home groups the eight main tools and keeps utility routes visible', async ({ page }) => {
  await page.goto('/app', { waitUntil: 'domcontentloaded' });

  const main = page.locator('main');
  await expect(main.getByRole('heading', { name: 'What are you working on?', level: 1 })).toBeVisible({ timeout: 15_000 });
  await expect(main.getByRole('heading', { name: 'Prepare' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Practice' })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Utilities' })).toBeVisible();

  for (const href of ['/app/generate', '/app/brainstorm', '/app/factoids', '/app/flowchart', '/app/attack', '/app/ask', '/app/crossfire', '/app/sparring']) {
    await expect(page.locator('main').locator(`a[href="${href}"]`)).toBeVisible();
  }
  for (const href of ['/app/library', '/app/timer', '/app/history']) {
    await expect(page.locator('main').locator(`a[href="${href}"]`)).toBeVisible();
  }
});

test('onboarding waits for a slow Tools page and opens below the Current Debate card', async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem('debate-trainer-onboarding', JSON.stringify({
      state: { hasCompletedOnboarding: false, isTourRunning: false },
      version: 0,
    }));
  });
  // Hold the page back until the tour has loaded and had time to open without its card.
  const tourLoaded = page.waitForResponse('**/src/components/features/onboarding/OnboardingTour.tsx*');
  await page.route('**/src/pages/HomePage.tsx*', async (route) => {
    await tourLoaded;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.continue();
  });

  await page.goto('/app', { waitUntil: 'domcontentloaded' });

  const card = page.locator('[data-tour="current-debate"]');
  const tooltip = page.locator('.react-joyride__tooltip');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(tooltip).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => {
    const [tip, target] = await Promise.all([tooltip.boundingBox(), card.boundingBox()]);
    return !!tip && !!target && tip.y >= target.y + target.height;
  }).toBe(true);
});

test('phone tab bar holds Tools, Current debate, Library, and Settings', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Sets its own phone width.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Prepare' })).toBeVisible({ timeout: 15_000 });

  const tabBar = page.getByRole('navigation', { name: 'Mobile navigation' });
  await expect(tabBar).toBeVisible();
  const hrefs = await tabBar.getByRole('link').evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  expect(hrefs).toEqual(['/app', '/app/debate', '/app/library', '/app/settings']);
  const widths = await tabBar.getByRole('link').evaluateAll((links) => links.map((link) => link.getBoundingClientRect().width));
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(2);

  await tabBar.getByRole('link', { name: 'Library', exact: true }).click();
  await expect(page).toHaveURL(/\/app\/library$/);
  await expect(tabBar.getByRole('link', { name: 'Library', exact: true })).toHaveAttribute('aria-current', 'page');

  // The page can scroll its end clear of the bar, including the footer.
  await page.goto('/app/settings', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible({ timeout: 15_000 });
  const terms = page.getByRole('contentinfo').getByRole('link', { name: 'Terms' });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(terms).toBeVisible();
  const [termsBox, tabBox] = await Promise.all([terms.boundingBox(), tabBar.boundingBox()]);
  expect(termsBox).not.toBeNull();
  expect(tabBox).not.toBeNull();
  expect(termsBox!.y + termsBox!.height).toBeLessThanOrEqual(tabBox!.y + 1);
});
