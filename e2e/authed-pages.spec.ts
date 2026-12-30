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
});
