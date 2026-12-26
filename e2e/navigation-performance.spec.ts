import { expect, test, type Page } from '@playwright/test';
import { setLocale, stubSupabaseSession } from './helpers/auth';

declare global {
  interface Window {
    __baselineAppLayout?: Element | null;
    __baselineShell?: Element | null;
  }
}

type ContentMarker = {
  selector: string;
  text?: string;
};

const attackContent: ContentMarker = { selector: 'main h1', text: 'Attack' };

async function waitForContent(page: Page, marker: string | ContentMarker) {
  const locator = typeof marker === 'string'
    ? page.locator(marker).first()
    : page.locator(marker.selector).filter({ hasText: marker.text ?? '' }).first();
  await expect(locator).toBeVisible({ timeout: 15_000 });
}

async function skipOnboarding(page: Page) {
  await page.addInitScript(() => {
    window.localStorage.setItem('debate-trainer-onboarding', JSON.stringify({
      state: { hasCompletedOnboarding: true, isTourRunning: false },
      version: 0,
    }));
  });
}

// Tools open from the Tools page; the header carries only Tools, Current debate, Library and History.
function homeToolLink(page: Page, tool: string) {
  return page.locator(`main [data-tour="mode-${tool}"]`);
}

test('workspaces stay unavailable without a collaboration endpoint', async ({ page }) => {
  await setLocale(page, 'en');
  await stubSupabaseSession(page);
  await page.goto('/app', { waitUntil: 'domcontentloaded' });
  await waitForContent(page, { selector: 'main h1', text: 'What are you working on?' });

  await expect(page.locator('a[href="/app/workspaces"]')).toHaveCount(0);
  await page.goto('/app/workspaces', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('404', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
});

test('a failed route chunk recovers after the offered reload', async ({ page }) => {
  await setLocale(page, 'en');
  await stubSupabaseSession(page);
  let attempts = 0;
  await page.route('**/src/pages/AttackPage.tsx*', async (route) => {
    attempts += 1;
    // The first failure reloads automatically. Fail that retry too, so the
    // boundary offers its manual Reload action instead of recovering first.
    if (attempts <= 2) {
      await route.fulfill({ status: 503, contentType: 'text/plain', body: 'chunk unavailable' });
      return;
    }
    await route.continue();
  });

  await skipOnboarding(page);
  await page.goto('/app', { waitUntil: 'domcontentloaded' });
  await waitForContent(page, { selector: 'main h1', text: 'What are you working on?' });
  await homeToolLink(page, 'attack').click();

  await expect(page.getByRole('heading', { name: 'Unable to load this page' })).toBeVisible();
  expect(attempts).toBe(2);
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect.poll(() => attempts).toBe(3);
  await waitForContent(page, attackContent);
  await expect(page.getByRole('banner')).toBeVisible();
});
