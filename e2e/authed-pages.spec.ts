import { test, expect, type Page } from '@playwright/test';
import { stubSupabaseSession, setLocale } from './helpers/auth';

const AUTH_ROUTES = [
  { path: '/app', name: 'home', heading: 'What are you working on?' },
  { path: '/app/generate', name: 'generate', heading: 'Generate' },
  { path: '/app/attack', name: 'attack', heading: 'Attack' },
  { path: '/app/crossfire', name: 'crossfire', heading: 'Crossfire' },
  { path: '/app/brainstorm', name: 'brainstorm', heading: 'Brainstorm' },
  { path: '/app/factoids', name: 'factoids', heading: 'Factoids' },
  { path: '/app/ask', name: 'ask', heading: 'Ask' },
  { path: '/app/library', name: 'library', heading: 'Library' },
  { path: '/app/history', name: 'history', heading: 'History' },
  { path: '/app/timer', name: 'timer', heading: 'Debate timer' },
  { path: '/app/sparring', name: 'sparring', heading: 'Sparring' },
  { path: '/app/flowchart', name: 'flowchart', heading: 'Argument flowchart' },
  { path: '/app/settings', name: 'settings', heading: 'Settings' },
] as const;

// The weekly page sweep (agentic/pages.e2e.ts) opens these pages in every language.
test.describe('authed pages', { tag: '@smoke' }, () => {
  test.beforeEach(async ({ page }) => {
    await setLocale(page, 'en');
    await stubSupabaseSession(page);
  });

  for (const route of AUTH_ROUTES) {
    test(`${route.name} renders without runtime errors`, async ({ page }) => {
      const consoleErrors: string[] = [];
      page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));
      page.on('console', (msg) => {
        if (msg.type() !== 'error') return;
        const text = msg.text();
        if (text.includes('Failed to load resource')) return;
        if (text.includes('favicon')) return;
        if (text.includes('net::ERR_')) return;
        if (/^Failed to fetch(:|$)/.test(text)) return;
        if (text.includes('Auth] hydrate')) return;
        if (/^Warning:/.test(text)) return;
        consoleErrors.push(`console: ${text}`);
      });

      await page.goto(route.path, { waitUntil: 'domcontentloaded' });
      // Pages are lazy chunks behind a sign-in check. Wait for this page's own
      // heading, so a crash, a blank page or a bounce to /login cannot pass.
      await expect(page.getByRole('heading', { level: 1, name: route.heading, exact: true })).toBeVisible({ timeout: 15_000 });
      expect(new URL(page.url()).pathname).toBe(route.path);
      expect(consoleErrors, consoleErrors.join('\n')).toEqual([]);
    });
  }

  test('a draft is kept when the page closes right after the last letter', async ({ page, context }) => {
    const motion = (tab: Page) => tab.locator('#motion');
    await page.goto('/app/generate');
    await motion(page).fill('This House would ban homewor');
    await motion(page).press('k');
    await page.close();

    const reopened = await context.newPage();
    await stubSupabaseSession(reopened);
    await reopened.goto('/app/generate');
    await expect(motion(reopened)).toHaveValue('This House would ban homework');
  });

  test('the chosen sources show while the answer is still being written', async ({ page }) => {
    // The server's events arrive only as the test sends them.
    await page.addInitScript(() => {
      const original = window.fetch;
      window.fetch = async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (!url.endsWith('/functions/v1/ai')) return original(input, init);
        const encoder = new TextEncoder();
        return new Response(new ReadableStream({
          start(controller) {
            Object.assign(window, { serverSends: (event: string, data: unknown) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)) });
          },
        }), { headers: { 'content-type': 'text/event-stream' } });
      };
    });
    const send = (event: string, data: unknown) => page.evaluate(([name, value]) => (window as unknown as { serverSends: (event: unknown, data: unknown) => void }).serverSends(name, value), [event, data]);
    await page.goto('/app/brainstorm');
    await page.locator('#motion').fill('Schools should offer free lunches');
    await page.locator('form button[type=submit]').click();
    await page.getByRole('button', { name: 'Not now, use it once' }).click();
    await page.waitForFunction(() => 'serverSends' in window);
    await send('phase', { phase: 'research' });
    await expect(page.getByText('Researching sources…')).toBeVisible();

    await send('sources', { sources: [
      { title: 'Lunch and learning: what a long study of free school meals in many countries found out', url: 'https://www.example.edu/lunch' },
      { title: 'Not a page', url: 'javascript:alert(1)' },
    ] });
    // An event this version does not know changes nothing.
    await send('something-new', { sources: [] });
    const link = page.getByRole('link', { name: /Lunch and learning/ });
    await expect(link).toHaveAttribute('href', 'https://www.example.edu/lunch');
    await expect(link).toContainText('example.edu');
    // On a phone the list sits below the form, so the page scrolls to it.
    await expect(link).toBeInViewport();
    await expect(page.getByText('Not a page')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();

    // A long title does not make a phone page wider than its screen.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

    // The answer starts below the list, which stays where it was.
    await send('phase', { phase: 'writing' });
    const top = async () => (await link.evaluate((element) => element.getBoundingClientRect().top - document.querySelector('[data-testid=live-draft]')!.getBoundingClientRect().top));
    const before = await top();
    await send('delta', { text: '{"clarifyingQuestions":["Meals help students focus."' });
    await expect(page.getByText('Meals help students focus.')).toBeVisible();
    expect(await top()).toBe(before);
  });
});
