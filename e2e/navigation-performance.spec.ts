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
const attackChunk = /\/src\/pages\/AttackPage\.tsx(?:[?#]|$)/i;
const INTENT_OBSERVATION_MS = 250;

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

test('a delayed public route keeps the main landmark', async ({ page }) => {
  await setLocale(page, 'en');
  let releaseTerms: (() => void) | undefined;
  const termsReleased = new Promise<void>((resolve) => { releaseTerms = resolve; });
  await page.route('**/src/pages/TermsPage.tsx*', async (route) => {
    await termsReleased;
    await route.continue();
  });

  await page.goto('/terms', { waitUntil: 'domcontentloaded' });
  const fallback = page.getByRole('main').filter({ has: page.locator('[data-route-skeleton-shape]') });
  await expect(fallback).toHaveAttribute('data-route-skeleton', 'public');
  releaseTerms?.();
  await expect(page.getByRole('main').getByRole('heading', { name: 'Terms of Service' })).toBeVisible();
});

test('a delayed destination chunk exposes the route fallback without replacing the shell', async ({ page }) => {
  await setLocale(page, 'en');
  await stubSupabaseSession(page);
  await skipOnboarding(page);
  await page.goto('/app', { waitUntil: 'domcontentloaded' });
  await waitForContent(page, { selector: 'main h1', text: 'What are you working on?' });

  await page.evaluate(() => {
    window.__baselineAppLayout = document.querySelector('header')?.parentElement;
    window.__baselineShell = document.querySelector('header');
  });
  let destinationRequested = false;
  await page.route('**/src/pages/AttackPage.tsx*', async (route) => {
    destinationRequested = true;
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });

  await homeToolLink(page, 'attack').click();
  await expect.poll(() => destinationRequested).toBe(true);
  const pendingStatus = page.locator('main').getByRole('status', { name: 'Opening Attack', exact: true });
  await expect(pendingStatus).toHaveCount(1);
  await expect(pendingStatus).toHaveAttribute('aria-live', 'polite');
  await expect(pendingStatus).not.toHaveAttribute('aria-busy');
  const pendingSkeleton = page.locator('[data-route-skeleton="tool-form"][aria-busy="true"]');
  await expect(pendingSkeleton).toHaveCount(1);
  await expect(pendingSkeleton).toBeVisible();
  expect(await pendingStatus.evaluate((status) => status.nextElementSibling?.matches('[data-route-skeleton="tool-form"][aria-busy="true"]'))).toBe(true);
  await expect(page.locator('[data-route-skeleton-shape]').first()).toBeVisible();
  const pendingGeometry = await pendingSkeleton.evaluate((region) => {
    const shape = region.querySelector('[data-route-skeleton-shape]');
    const regionRect = region.getBoundingClientRect();
    const shapeRect = shape?.getBoundingClientRect();
    return {
      regionHeight: regionRect.height,
      shapeWidth: shapeRect?.width ?? 0,
      shapeHeight: shapeRect?.height ?? 0,
      shapeBackground: shape ? getComputedStyle(shape).backgroundColor : '',
    };
  });
  expect(pendingGeometry.regionHeight).toBeGreaterThan(0);
  expect(pendingGeometry.shapeWidth).toBeGreaterThan(0);
  expect(pendingGeometry.shapeHeight).toBeGreaterThan(0);
  expect(pendingGeometry.shapeBackground).not.toBe('rgba(0, 0, 0, 0)');
  expect(await page.evaluate(() => ({
    appLayout: document.querySelector('header')?.parentElement === window.__baselineAppLayout,
    header: document.querySelector('header') === window.__baselineShell,
  }))).toEqual({ appLayout: true, header: true });
  await waitForContent(page, attackContent);
  expect(await page.evaluate(() => ({
    appLayout: document.querySelector('header')?.parentElement === window.__baselineAppLayout,
    header: document.querySelector('header') === window.__baselineShell,
  }))).toEqual({ appLayout: true, header: true });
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

async function gotoHome(page: Page) {
  await setLocale(page, 'en');
  await stubSupabaseSession(page);
  await skipOnboarding(page);
  await page.goto('/app', { waitUntil: 'domcontentloaded' });
  await waitForContent(page, { selector: 'main h1', text: 'What are you working on?' });
}

async function attackLink(page: Page) {
  const link = homeToolLink(page, 'attack');
  await expect(link).toBeVisible();
  return link;
}

async function setConnection(page: Page, connection: { saveData?: boolean; effectiveType?: string }) {
  await page.addInitScript((value) => {
    Object.defineProperty(navigator, 'connection', {
      configurable: true,
      value,
    });
  }, connection);
}

function countAttackRequests(page: Page) {
  let count = 0;
  page.on('request', (request) => {
    if (attackChunk.test(request.url())) count += 1;
  });
  return () => count;
}

async function signalAllowedIntent(page: Page, link: Awaited<ReturnType<typeof attackLink>>) {
  if ((page.viewportSize()?.width ?? 1280) < 1024) {
    await link.dispatchEvent('pointerdown', { pointerType: 'touch' });
    return;
  }
  await link.hover();
}

test('touch intent fetches one destination chunk before click', async ({ page }) => {
  const requestCount = countAttackRequests(page);
  await gotoHome(page);
  const link = await attackLink(page);
  expect(requestCount()).toBe(0);

  await link.dispatchEvent('pointerdown', { pointerType: 'touch' });
  await expect.poll(requestCount).toBe(1);

  await link.click();
  await waitForContent(page, attackContent);
  expect(requestCount()).toBe(1);
});

for (const [label, connection] of [
  ['Save-Data', { saveData: true }],
] as const) {
  test(`${label} skips speculative route requests for the same intent`, async ({ page }) => {
    await setConnection(page, connection);
    const requestCount = countAttackRequests(page);
    await gotoHome(page);
    const link = await attackLink(page);
    expect(requestCount()).toBe(0);

    await signalAllowedIntent(page, link);
    // eslint-disable-next-line no-restricted-properties -- observation window: this connection must not start a speculative request.
    await page.waitForTimeout(INTENT_OBSERVATION_MS);
    expect(requestCount()).toBe(0);

    await link.click();
    await waitForContent(page, attackContent);
    expect(requestCount()).toBe(1);
  });
}
