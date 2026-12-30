import { test, expect } from '@playwright/test';
import { seedCurrentDebate, setLocale, stubSupabaseSession } from './helpers/auth';

test('every row of a long Review sheet can be tapped on a phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Only phones show Review as a bottom sheet.');
  await setLocale(page, 'en');
  await stubSupabaseSession(page);
  await seedCurrentDebate(page, 'This House would ban homework');
  await page.addInitScript(() => {
    const sourceLibrary = Array.from({ length: 30 }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      debateId: '00000000-0000-4000-8000-00000000d001',
      title: `Source ${index + 1}`,
      content: 'Homework study',
      type: 'text',
      isActive: true,
      createdAt: Date.now() - index,
    }));
    window.localStorage.setItem('debate-trainer-storage', JSON.stringify({
      state: { ownerUserId: '00000000-0000-0000-0000-000000000001', sourceLibrary },
      version: 1,
    }));
  });
  await page.goto('/app/generate', { waitUntil: 'domcontentloaded' });
  const review = page.getByTestId('debate-context-control').getByRole('button', { name: 'Review' });
  const rows = page.getByRole('dialog', { name: 'What this request will use' }).getByRole('checkbox');
  // A cold dev server reloads the page once, which can close a sheet that was just opened.
  await expect(async () => {
    if (await rows.count() === 0) await review.tap({ timeout: 5_000 });
    await expect(rows).toHaveCount(30, { timeout: 2_000 });
  }).toPass({ timeout: 25_000 });
  // A trial tap scrolls to the row and fails when something else would receive it.
  for (const row of await rows.all()) await row.tap({ trial: true, timeout: 5_000 });
});
