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

  test('sparring scores show while the judge is still writing', async ({ page }) => {
    const turn = { id: 't0', label: 'Opening', side: 'pro', speaker: 'user', kind: 'opening', timeLimitSeconds: 240 };
    const speech = { id: 's0', turnId: 't0', speaker: 'user', side: 'pro', role: 'Opening', content: 'Uniforms help.', createdAt: 1, timeLimitSeconds: 240, timeUsedSeconds: 60 };
    await page.addInitScript((session) => {
      sessionStorage.setItem('debate-sparring-storage', JSON.stringify({ version: 4, state: { ownerUserId: '00000000-0000-0000-0000-000000000001', currentSession: session, privateSessionBackup: null, savedSessions: [] } }));
      // The judge's answer arrives only as far as the test has sent it.
      const original = window.fetch;
      window.fetch = async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (!url.endsWith('/functions/v1/ai')) return original(input, init);
        const encoder = new TextEncoder();
        return new Response(new ReadableStream({
          start(controller) {
            Object.assign(window, { judge: (event: string, data: unknown) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)) });
          },
        }), { headers: { 'content-type': 'text/event-stream' } });
      };
    }, { id: '11111111-1111-4111-8111-111111111111', motion: 'Schools should require uniforms', userSide: 'pro', format: 'standard', difficulty: 'medium', turns: [turn], speeches: [speech], currentTurnIndex: 1, phase: 'judging', draft: '', timerRemainingSeconds: 0, timerRunning: false, timerDeadline: null, debateId: null, createdAt: 1, updatedAt: 1 });
    await page.goto('/app/sparring');
    await page.waitForFunction(() => 'judge' in window);
    const send = (event: string, data: unknown) => page.evaluate(([name, value]) => (window as unknown as { judge: (event: unknown, data: unknown) => void }).judge(name, value), [event, data]);
    const write = (text: string) => send('delta', { text });
    const draft = page.getByTestId('live-draft');

    // The judge's own totals are wrong here; the server would replace them with the sums.
    await write('{"action":"score","scorecard":{"userScore":99,"aiScore":98,"categories":[{"name":"Logic","userScore":17,"aiScore":1');
    await expect(draft.getByText('Logic', { exact: true })).toBeVisible();
    await expect(draft.getByText('Your score', { exact: true })).toBeVisible();
    await expect(draft).not.toContainText('out of 25');
    await write('9,"feedback":"Clear reasons."}');
    await expect(draft.getByText('Your score 17 out of 25. Opponent score 19 out of 25.')).toBeAttached();
    await write(',{"name":"Evidence","userScore":15,"aiScore":16,"feedback":"One source."},{"name":"Delivery","userScore":18,"aiScore":17,"feedback":"Easy to follow."}');
    await expect(draft.getByText('Easy to follow.')).toBeVisible();
    await expect(draft).not.toContainText('99');
    await expect(draft).not.toContainText('67/100');
    await write(',{"name":"Strategy","userScore":14,"aiScore":16,"feedback":"Dropped a point."}');
    await expect(draft).toContainText('64/100');
    await expect(draft).toContainText('68/100');

    const top = async () => (await draft.getByRole('region', { name: 'Category notes' }).boundingBox())!.y;
    const before = await top();
    await write('],"overallFeedback":"A close round with a clear gap in weighing."');
    await expect(draft.getByText('A close round with a clear gap in weighing.')).toBeVisible();
    expect(await top()).toBe(before);

    // A second attempt starts from nothing.
    await send('reset', {});
    await expect(draft).toHaveCount(0);
  });
});
