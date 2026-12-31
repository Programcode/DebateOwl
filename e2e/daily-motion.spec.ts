import { test, expect } from '@playwright/test';

test('a new UTC day changes the featured motion but shared links still open the same debate', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-15T23:59:59Z'));
  await page.goto('/motion');
  const featured = page.getByRole('link', { name: 'See both sides and speech times' });
  await featured.click();
  const link = page.url();
  const wording = await page.getByTestId('daily-motion-wording').innerText();

  await page.clock.setFixedTime(new Date('2027-01-16T00:00:01Z'));
  await page.goto('/motion');
  await featured.click();
  await expect(page.getByTestId('daily-motion-wording')).not.toHaveText(wording);

  await page.goto(link);
  await expect(page.getByTestId('daily-motion-wording')).toHaveText(wording);
  await page.getByRole('link', { name: 'Free AI debate', exact: true }).click();
  await expect(page.getByLabel('Your motion', { exact: true })).toHaveValue(wording);
});
