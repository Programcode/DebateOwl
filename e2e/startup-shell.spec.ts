import { expect, test } from '@playwright/test';
import { setLocale, stubSupabaseSession } from './helpers/auth';

test('shows a dark private startup shell while the entry module is delayed', { tag: '@smoke' }, async ({ page }) => {
  await setLocale(page, 'en');
  await page.addInitScript(() => {
    const settings = JSON.parse(window.localStorage.getItem('debate-trainer-settings') || '{}');
    settings.state = { ...settings.state, theme: 'dark' };
    window.localStorage.setItem('debate-trainer-settings', JSON.stringify(settings));
  });
  await stubSupabaseSession(page);
  await page.route('**/src/bootstrap.ts*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

  await page.goto('/app', { waitUntil: 'commit' });
  await expect(page.locator('[data-startup-shell]')).toBeVisible();
  await expect(page.locator('[data-startup-status]')).toHaveText('Loading DebateOwl');
  await expect.poll(() => page.evaluate(() => ({
    appShell: document.documentElement.classList.contains('app-shell'),
    dark: document.documentElement.classList.contains('dark'),
  }))).toEqual({ appShell: true, dark: true });
});

test('shows a recoverable message when the static main entry fails', { tag: '@smoke' }, async ({ page }) => {
  await page.route('**/src/main.tsx*', (route) => route.fulfill({ status: 503, body: 'entry unavailable' }));

  await page.goto('/app', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-bootstrap-error]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Unable to load DebateOwl' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload' })).toBeEnabled();
});
