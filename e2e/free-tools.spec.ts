import { test, expect, type Page } from '@playwright/test';

const ORIGIN = 'https://debateowl.com';
const TOOL_PAGES = [
  { path: '/tools', h1: 'Free debate tools', type: 'CollectionPage' },
  { path: '/tools/debate-timer', h1: 'Free debate timer for every format', type: 'WebApplication' },
  { path: '/tools/debate-motion-generator', h1: 'Debate motion generator', type: 'WebApplication' },
  { path: '/tools/debate-flow-sheet', h1: 'Printable debate flow sheet', type: 'WebApplication' },
  { path: '/tools/speech-time-calculator', h1: 'How long is my speech? Speech time calculator', type: 'WebApplication' },
] as const;

/** Every request the page makes to a Supabase host or API path. The free tools need none. */
function watchSupabase(page: Page): string[] {
  const calls: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.hostname.endsWith('supabase.co') || /^\/(auth|rest|functions|storage)\/v1\//.test(url.pathname)) calls.push(request.url());
  });
  return calls;
}

const T0 = new Date('2026-10-22T10:00:00Z').getTime();

/** Opens a page on a fake clock that only moves when the test runs it forward. */
async function openPaused(page: Page, path: string) {
  await page.clock.install({ time: T0 });
  await page.goto(path);
  await page.clock.pauseAt(T0 + 5_000);
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource|net::ERR_/.test(message.text())) errors.push(message.text());
  });
  return errors;
}

test.describe('free debate tools', () => {
  for (const tool of TOOL_PAGES) {
    test(`${tool.path} renders signed out with its head and structured data`, async ({ page }) => {
      const supabase = watchSupabase(page);
      const errors = watchErrors(page);
      const response = await page.goto(tool.path);
      expect(response?.ok()).toBeTruthy();
      await expect(page.getByRole('heading', { level: 1, name: tool.h1 })).toBeVisible();
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${ORIGIN}${tool.path}`);
      await expect(page).toHaveTitle(/DebateOwl/);
      const graphs = await page.locator('script[type="application/ld+json"]').allTextContents();
      const types = graphs.flatMap((json) => (JSON.parse(json)['@graph'] as { '@type': string }[]).map((node) => node['@type']));
      expect(types).toContain(tool.type);
      expect(types).toContain('BreadcrumbList');
      expect(JSON.stringify(graphs)).not.toMatch(/aggregateRating|"review"/);
      expect(supabase, supabase.join('\n')).toEqual([]);
      expect(errors, errors.join('\n')).toEqual([]);
    });
  }

  test('the timer starts, pauses and opens points of information after the first minute', async ({ page }) => {
    await openPaused(page, '/tools/debate-timer?format=bp');
    const clock = page.getByRole('timer', { name: 'Speech time remaining' });
    await expect(clock).toHaveText('7:00');
    await expect(page.getByText('Protected time', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Start' }).click();
    await page.clock.runFor(61_000);
    await expect(clock).toHaveText('5:59');
    await expect(page.getByText('POIs open', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Pause' }).click();
    await page.clock.runFor(5_000);
    await expect(clock).toHaveText('5:59');

    // The round survives a reload.
    await page.reload();
    await expect(page.getByRole('timer', { name: 'Speech time remaining' })).toHaveText('5:59');

    // Keys act once the timer has focus.
    await page.getByRole('timer', { name: 'Speech time remaining' }).click();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('heading', { level: 2, name: 'Leader of the Opposition (Opening Opposition)' })).toBeVisible();
  });

  test('a custom format applies, lands in the share link, and survives a reload', async ({ page }) => {
    await page.goto('/tools/debate-timer?format=wsdc');
    await page.getByRole('button', { name: 'Build a custom format' }).click();
    const editor = page.getByRole('form', { name: 'Custom format' });
    await editor.getByLabel('Format name').fill('Club round');
    // Whole and fractional minutes both submit; the browser's step check once blocked every value.
    await editor.getByLabel('Minutes', { exact: true }).first().fill('5');
    await editor.getByLabel('Minutes', { exact: true }).nth(1).fill('2.5');
    await editor.getByRole('button', { name: 'Use this format' }).click();
    await expect(editor).toHaveCount(0);
    await expect(page).toHaveURL(/format=custom&custom=[A-Za-z0-9_-]+/);
    await expect(page.getByRole('timer', { name: 'Speech time remaining' })).toHaveText('5:00');
    await page.reload();
    await expect(page.getByRole('region', { name: /round timer/ }).getByLabel('Format')).toHaveValue('custom');
    await expect(page.getByRole('navigation', { name: 'Speeches' })).toContainText('2:30');
  });
});
