import { test, expect, type Page } from '@playwright/test';
import { seedCurrentDebate, stubSupabaseSession, setLocale } from './helpers/auth';

/**
 * Chrome's page translator swaps each text node for its own
 * <font><font>text</font></font> copy. React still holds the original node, so
 * removing it, or inserting a sibling before it, threw "NotFoundError" and the
 * route fell into "Unable to load this page" (Sentry JAVASCRIPT-REACT-D/E, on
 * /login and /app). This page script translates the same way, as text appears,
 * and reports any DOM call React makes against a node that is no longer there.
 */
async function translateLikeChrome(page: Page) {
  await page.addInitScript(() => {
    const skip = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'TITLE', 'FONT']);
    const translate = (node: Node) => {
      const parent = node.parentNode;
      if (node.nodeType !== Node.TEXT_NODE || !parent || skip.has(parent.nodeName) || !node.textContent?.trim()) return;
      const outer = document.createElement('font');
      const inner = document.createElement('font');
      inner.textContent = node.textContent;
      outer.appendChild(inner);
      parent.replaceChild(outer, node);
    };
    const translateTree = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) return translate(root);
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const found: Node[] = [];
      while (walker.nextNode()) found.push(walker.currentNode);
      found.forEach(translate);
    };
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'characterData') translate(record.target);
        record.addedNodes.forEach(translateTree);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });

    const describe = (node: Node) => (node.nodeType === Node.TEXT_NODE ? `text "${node.textContent}"` : `<${node.nodeName.toLowerCase()}>`);
    const removeChild = Node.prototype.removeChild;
    Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
      if (child.parentNode !== this) console.error(`translated-page: removeChild of detached ${describe(child)}`);
      return removeChild.call(this, child) as T;
    };
    const insertBefore = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function <T extends Node>(this: Node, node: T, reference: Node | null): T {
      if (reference && reference.parentNode !== this) console.error(`translated-page: insertBefore detached ${describe(reference)}`);
      return insertBefore.call(this, node, reference) as T;
    };
  });
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.name}: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && /translated-page:|Route rendering failed/.test(message.text())) errors.push(message.text());
  });
  return errors;
}

test.describe('a translated page keeps working', () => {
  test.beforeEach(async ({ page }) => {
    await setLocale(page, 'en');
    await translateLikeChrome(page);
  });

  test('login: send a code, then try a wrong one', async ({ page }) => {
    const errors = collectErrors(page);
    const slowly = (status: number, body: string) => async (route: import('@playwright/test').Route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.fulfill({ status, contentType: 'application/json', body });
    };
    await page.route('**/auth/v1/otp*', slowly(200, '{}'));
    await page.route('**/auth/v1/verify*', slowly(400, '{"error":"invalid_grant","error_description":"Token has expired or is invalid"}'));

    await page.goto('/login');
    await page.locator('#login-email').fill('student@example.com');
    await page.locator('#login-email').press('Enter');
    await expect(page.locator('#login-otp')).toBeVisible();
    await page.locator('#login-otp').fill('123456');
    await page.locator('#login-otp').press('Enter');
    await expect(page.getByRole('alert')).toBeVisible();

    await expect(page.getByText('Unable to load this page')).toHaveCount(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('speech time calculator: a slot flips from over to fitting', async ({ page }) => {
    const errors = collectErrors(page);
    const speech = (words: number) => Array.from({ length: words }, (_, i) => `word${i}`).join(' ');
    await page.goto('/tools/speech-time-calculator');
    const slot = page.getByTestId('slot-fits').locator('li', { hasText: 'PF 2:00' });
    // 400 words at 130 wpm runs over two minutes; 200 fits, and the row gains a check before its label.
    await page.getByLabel('Your speech').fill(speech(400));
    await expect(slot).toContainText('over');
    await page.getByLabel('Your speech').fill(speech(200));
    await expect(slot).toContainText('spare');

    await expect(page.getByText('Unable to load this page')).toHaveCount(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('app: the first-run tour, changing Selects, and a tool submit', async ({ page }) => {
    await stubSupabaseSession(page);
    await seedCurrentDebate(page, 'This house would ban homework');
    const errors = collectErrors(page);

    await page.goto('/app');
    const tourNext = page.locator('[data-action="primary"]');
    await expect(tourNext.first()).toBeVisible();
    for (let step = 0; step < 6; step++) {
      // Joyride unmounts the tooltip between steps; a button that stays away means the tour ended.
      if (!(await tourNext.first().waitFor({ timeout: 3_000 }).then(() => true, () => false))) break;
      const label = await tourNext.first().textContent();
      await tourNext.first().click();
      await expect.poll(async () => (await tourNext.count()) === 0 || (await tourNext.first().textContent()) !== label).toBe(true);
    }

    // Picking an option replaces the text Radix portals into the trigger.
    const pick = async (shown: string, option: string) => {
      await page.locator('main').getByRole('combobox').filter({ hasText: shown }).click();
      await page.getByRole('option', { name: option }).click();
      await expect(page.locator('main').getByRole('combobox').filter({ hasText: option })).toBeVisible();
    };
    await page.goto('/app/generate');
    await pick('In favor', 'Against');
    await pick('Against', 'In favor');
    await page.goto('/app/factoids');
    await pick('Any reputable source', 'Academic only');

    // A tool's submit button swaps its icon for a spinner beside the label, and back.
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route((url) => url.pathname.startsWith('/functions/v1/ai'), async (route) => {
      await held;
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"test"}' });
    });
    await page.goto('/app/generate');
    const generate = page.locator('main [data-tour="generate-button"]');
    await generate.click();
    await expect(generate).toHaveAttribute('aria-busy', 'true');
    release();
    await expect(generate).not.toHaveAttribute('aria-busy', 'true');

    await expect(page.getByText('Unable to load this page')).toHaveCount(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});
