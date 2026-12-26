import { expect, test, type Page } from '@playwright/test';
import { setLocale } from './helpers/auth';

// These labels are chosen from the answer's own values, so the catalog tests cannot see a missing one.
// A shared link shows each tool's own result view, so no sign-in or AI answer is needed.
async function openShared(page: Page, type: string, data: unknown) {
  await setLocale(page, 'hu');
  await page.route('**/rest/v1/rpc/get_shared_item*', (route) => route.fulfill({
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    json: [{ id: 's1', share_code: 'abc', item_type: type, item_data: data, title: 'Teszt', created_at: '2026-12-01T10:00:00.000Z', view_count: 1 }],
  }));
  await page.goto('/share/abc', { waitUntil: 'domcontentloaded' });
}

test('Attack severity and Brainstorm strength follow the interface language', async ({ page }) => {
  const weakness = { type: 'evidential', description: 'Nincs forrás', whyWeak: 'Nem ellenőrizhető.', howOpponentAttacks: 'Ki mondja?', improvedVersion: 'Nevezd meg.' };
  await openShared(page, 'attack', {
    overallAssessment: { score: 60, summary: 'Rendben.', strengthAreas: [] },
    weaknesses: ['critical', 'major', 'minor'].map((severity, i) => ({ ...weakness, id: `w${i}`, severity })),
    fallaciesDetected: [], crossExQuestions: [],
    weighingAnalysis: { currentWeighing: '', missingComparisons: [], improvementSuggestions: [] },
  });
  for (const label of ['Kritikus', 'Jelentős', 'Kisebb']) await expect(page.getByText(label, { exact: true })).toBeVisible();

  await page.unrouteAll();
  const idea = { title: 'Kevesebb autó', description: 'Az ingyenes busz kiváltja.', side: 'pro', tradeoffs: [], relatedTo: [] };
  await openShared(page, 'brainstorm', {
    needsMoreInfo: false, nextSteps: [], warningsAndTradeoffs: [],
    mindmap: [{ category: 'Környezet', items: ['strong', 'moderate', 'weak'].map((strength, i) => ({ ...idea, id: `i${i}`, strength })) }],
  });
  for (const label of ['Erős', 'Közepes', 'Gyenge']) await expect(page.getByText(label, { exact: true })).toBeVisible();
});

test('a copied case has headings in the interface language', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openShared(page, 'case', {
    opening: { hook: 'Egy jegy ne döntse el.', definition: 'ingyenes a jegy' },
    caseStructure: { thesis: 'Egy érvet mutatunk be.' },
    contentions: [{ id: 'c1', title: 'Hozzáférés', claim: 'A jegyár kizár.', reasoning: 'Először ők fizetnek.', evidence: 'Egy város adatai.', needsSource: false, impact: 'Többen dolgoznak.' }],
    counters: [{ targetArgument: 'Túl drága.', counterpoint: 'A dugó drágább.' }],
    closingLine: 'Szálljunk fel.',
    metadata: { side: 'pro', format: 'classroom', generatedAt: '2026-12-01T10:00:00.000Z' },
  });
  await page.getByRole('button', { name: 'Vágólap' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe([
    'NYITÁS', '  Egy jegy ne döntse el.', '  Mit értünk alatta: ingyenes a jegy', '  Egy érvet mutatunk be.', '',
    '1. ÉRV: HOZZÁFÉRÉS', '  Állítás: A jegyár kizár.', '  Magyarázat: Először ők fizetnek.', '  Bizonyíték: Egy város adatai.', '  Miért fontos: Többen dolgoznak.', '',
    'HA AZT MONDJÁK…', '  "Túl drága." -> A dugó drágább.', '',
    'ZÁRÓMONDAT', '  Szálljunk fel.',
  ].join('\n'));
});
