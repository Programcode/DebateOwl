import { expect, test } from '@playwright/test';

test('a stalled Jam recorder cannot delay the real application', { tag: '@smoke' }, async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Jam recording requires MediaRecorder, which this WebKit runtime does not expose.');
  await page.route('https://js.jam.dev/**', async () => new Promise(() => undefined));
  const jamRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith('https://js.jam.dev/')) jamRequests.push(request.url());
  });

  await page.goto('/', { waitUntil: 'domcontentloaded' });

  // Jam waits for an interaction, so the landing page is up before any recorder request.
  await expect(page.getByRole('heading', { name: /: AI debate prep and practice$/ })).toBeVisible();
  expect(jamRequests).toEqual([]);

  const jamRequest = page.waitForRequest('https://js.jam.dev/**');
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await jamRequest;
  await expect(page.getByRole('heading', { name: /: AI debate prep and practice$/ })).toBeVisible();
});
