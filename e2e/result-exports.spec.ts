import { expect, test, type Page } from '@playwright/test';
import { setLocale } from './helpers/auth';

// A shared link shows each tool's own result view, so no sign-in or AI answer is needed.
const idea = { id: 'i1', title: 'Fewer cars', description: 'Free buses replace car trips.', side: 'pro', strength: 'strong', tradeoffs: [], relatedTo: [] };
const results: Record<string, unknown> = {
  case: {
    opening: { hook: 'A bus ticket should not decide who works.' },
    caseStructure: { thesis: 'We will show one argument.' },
    contentions: [{ id: 'c1', title: 'Access', claim: 'Fares keep people out.', reasoning: 'Low earners pay first.', evidence: 'One city doubled its riders.', needsSource: false, impact: 'More people work.' }],
    counters: [{ targetArgument: 'It costs too much.', counterpoint: 'Congestion costs more.' }],
    metadata: { side: 'pro', format: 'classroom', motion: 'Public transport should be free', generatedAt: '2026-12-01T10:00:00.000Z' },
  },
  attack: {
    overallAssessment: { score: 60, summary: 'Solid but thin.', strengthAreas: ['Clear goal'] },
    weaknesses: [{ id: 'w1', severity: 'major', type: 'evidential', description: 'No source', whyWeak: 'It cannot be checked.', howOpponentAttacks: 'Says who?', improvedVersion: 'Name the study.' }],
    fallaciesDetected: [],
    crossExQuestions: [],
    weighingAnalysis: { currentWeighing: 'None', missingComparisons: [], improvementSuggestions: [] },
  },
  brainstorm: { needsMoreInfo: false, topFive: [{ rank: 1, idea, whyTop: 'Easy to prove.' }], nextSteps: [], warningsAndTradeoffs: [] },
  factoids: {
    factoids: [{ id: 'f1', shortClaim: 'Riders doubled', keyFigure: '2x', context: 'One city', limitations: 'One city only', citation: { title: 'City report', publisher: 'City', url: 'https://example.com/report', verified: 'verified' }, howToUse: 'Open with it.', relevanceScore: 80 }],
    searchSuggestions: [], warnings: [], verificationStatus: 'complete',
  },
};

async function openShared(page: Page, type: string) {
  await setLocale(page, 'en');
  await page.route('**/rest/v1/rpc/get_shared_item*', (route) => route.fulfill({
    headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    json: [{ id: 's1', share_code: 'abc', item_type: type, item_data: results[type], title: 'Shared result', created_at: '2026-12-01T10:00:00.000Z', view_count: 1 }],
  }));
  await page.goto('/share/abc', { waitUntil: 'domcontentloaded' });
}

for (const type of Object.keys(results)) {
  test(`a failed ${type} export says so`, async ({ page }) => {
    await page.addInitScript(() => {
      URL.createObjectURL = () => { throw new Error('No room for the file'); };
    });
    await openShared(page, type);
    for (const format of ['PDF', 'DOCX']) {
      await page.getByRole('button', { name: format, exact: true }).click();
      await expect(page.getByText(`Could not export to ${format}. Please try again.`)).toBeVisible();
    }
  });
}
