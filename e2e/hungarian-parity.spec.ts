import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { setLocale } from './helpers/auth';

const site = JSON.parse(readFileSync('src/config/site.json', 'utf8')) as { product: string };

function collectRuntimeErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (text.includes('Failed to load resource')) return;
    if (text.includes('favicon')) return;
    if (text.includes('net::ERR_')) return;
    if (/^Failed to fetch(:|$)/.test(text)) return;
    if (text.includes('Auth] hydrate')) return;
    if (/^Warning:/.test(text)) return;
    errors.push(`console: ${text}`);
  });
  return errors;
}

async function expectHungarianDocument(page: Page) {
  await expect(page.locator('html')).toHaveAttribute('lang', 'hu');
}

test.describe('Hungarian parity', () => {
  test.beforeEach(async ({ page }) => {
    await setLocale(page, 'hu');
  });

  test('keeps public routes and landing navigation in Hungarian', async ({ page }) => {
    const errors = collectRuntimeErrors(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await expectHungarianDocument(page);
    await expect(page.getByRole('heading', { level: 1, name: `${site.product}: MI-alapú vitafelkészítés és gyakorlás` })).toBeVisible();
    await expect(page.locator('#short-answer-text')).toContainText('Egy konkrét indítványra készülve');
    if ((page.viewportSize()?.width ?? 0) < 768) {
      await expect(page.getByRole('button', { name: 'Menü megnyitása' })).toBeVisible();
    } else {
      const navigation = page.getByRole('navigation', { name: 'Fő navigáció' });
      await expect(navigation.getByRole('link', { name: 'Funkciók' })).toBeVisible();
      await expect(navigation.getByRole('link', { name: 'Árak' })).toBeVisible();
    }

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expectHungarianDocument(page);

    for (const [path, heading] of [
      ['/login', 'Bejelentkezés a DebateOwl-ba'],
      ['/terms', 'Felhasználási feltételek'],
      ['/privacy', 'Adatvédelmi irányelvek'],
    ] as const) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await expectHungarianDocument(page);
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    }

    expect(errors, errors.join('\n')).toEqual([]);
  });
});
