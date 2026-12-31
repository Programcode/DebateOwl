import { expect, test } from '@playwright/test';
import { stubSupabaseSession } from './helpers/auth';

const ANNOUNCEMENT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

test.beforeEach(async ({ page }) => {
  await stubSupabaseSession(page, { userId: '99999999-9999-4999-8999-999999999999' });
  await page.addInitScript(() => {
    window.localStorage.setItem('debate-trainer-onboarding', JSON.stringify({
      state: { hasCompletedOnboarding: true, isTourRunning: false },
      version: 0,
    }));
  });
});

test('user sees and permanently dismisses an active announcement', async ({ page }) => {
  let dismissBody: Record<string, unknown> | null = null;
  await page.route('**/functions/v1/announcements*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'POST' && url.searchParams.get('action') === 'dismiss') {
      dismissBody = request.postDataJSON();
      await route.fulfill({ json: { success: true } });
      return;
    }
    await route.fulfill({
      json: {
        announcements: [{
          id: ANNOUNCEMENT_ID,
          title: 'Scheduled maintenance',
          body: 'DebateLab will be unavailable for ten minutes.',
          starts_at: '2026-08-31T12:00:00.000Z',
          expires_at: null,
          created_at: '2026-08-31T11:00:00.000Z',
        }],
      },
    });
  });

  await page.goto('/app');
  await expect(page.getByRole('heading', { name: 'Scheduled maintenance' })).toBeVisible();
  await expect(page.getByText('DebateLab will be unavailable for ten minutes.')).toBeVisible();

  await page.getByRole('button', { name: 'Dismiss announcement: Scheduled maintenance' }).click();

  await expect(page.getByRole('heading', { name: 'Scheduled maintenance' })).toHaveCount(0);
  expect(dismissBody).toEqual({ announcementId: ANNOUNCEMENT_ID });
});

test('a server error on the admin page offers a retry, and only a refusal says access denied', async ({ page }) => {
  let status = 500;
  await page.route('**/functions/v1/admin*', (route) => status === 200
    ? route.fulfill({ json: { totals: { requests: 0, cost: 0, successRate: 100 }, daily: [], byFeature: {}, byUser: [], users: [], codes: [], subscribers: [] } })
    : route.fulfill({ status, json: { error: 'Stats query timed out' } }));

  await page.goto('/app/admin');
  await expect(page.getByRole('heading', { name: 'Failed to load admin data' })).toBeVisible();
  await expect(page.getByText('Stats query timed out')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Access Denied' })).toHaveCount(0);

  status = 200;
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { name: 'Admin Dashboard' })).toBeVisible();

  status = 403;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Access Denied' })).toBeVisible();
});
