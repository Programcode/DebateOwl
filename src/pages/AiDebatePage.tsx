import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { OwlMark } from '@/components/brand/Owl';
import Footer from '@/components/landing/Footer';
import { MAIN_CONTENT_ID, SkipLink } from '@/components/layout/SkipLink';
import { ToolArticle, ToolFaq } from '@/components/free-tools/ToolPageLayout';
import { MiniRound, TrialCta } from '@/components/ai-debate/MiniRound';
import { DailyMotionCard } from '@/components/daily-motion/DailyMotion';
import site from '@/config/site.json';
import { ORGANIZATION_ID, PAGE_HEADS, PRICING, SITE_ORIGIN } from '@/lib/seo/pages';
import { jsonLd, type FaqEntry } from '@/lib/seo/tool-pages';
import { usePageHead } from '@/lib/seo/use-page-head';
import { listPublishedRounds, publishedRoundPath, sideLabel, type RoundLink } from '@/lib/published-rounds';

const ROUTE = '/ai-debate';
const URL = `${SITE_ORIGIN}${ROUTE}`;
const NAME = 'AI debate partner';
// The day this page's copy last changed; move it when the text does.
const MODIFIED = '2026-12-26';

const SHORT_ANSWER: FaqEntry = {
  question: 'What is an AI debate partner?',
  answer: 'An AI debate partner takes the other side of a motion. Make one point, read the objection and reply once. Look for a step in your reasoning that you could explain more clearly.',
};

const FAQ: FaqEntry[] = [
  {
    question: 'What can I try for free?',
    answer: `The mini round needs no account. You can start up to three rounds per network each day while capacity lasts. The full ${site.product} app has a ${PRICING.trialDays}-day free trial, then costs $${PRICING.proMonthly}/month plus tax.`,
  },
  {
    question: 'Who can read my round?',
    answer: 'Your words go to our AI provider so it can answer you. DebateOwl does not save them unless you choose Publish round. A public page includes your motion, your words and the AI responses. Anyone can copy it. It may also appear on this page and in search results.',
  },
  {
    question: 'How do I take a round down?',
    answer: 'Open its link in the browser you used to publish it and choose Unpublish this round. Clearing browser data can remove that option. If you need help, send the page address to ' + site.contactEmail + '.',
  },
  {
    question: 'Can I use a judge note as evidence?',
    answer: 'Use it to spot a gap in your argument. Check facts against the original sources before using them in a speech.',
  },
];

function structuredData() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        '@id': `${URL}#app`,
        name: `${site.product} ${NAME}`,
        url: URL,
        description: PAGE_HEADS[ROUTE].description,
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Any (web browser)',
        offers: {
          '@type': 'Offer',
          price: PRICING.proMonthly,
          priceCurrency: PRICING.currency,
          description: `Pro, billed monthly plus tax. New accounts get a ${PRICING.trialDays}-day free trial first, no credit card required. The mini round on this page needs no account.`,
        },
        publisher: { '@id': ORGANIZATION_ID },
        dateModified: MODIFIED,
      },
      {
        '@type': 'WebPage',
        '@id': `${URL}#webpage`,
        url: URL,
        name: PAGE_HEADS[ROUTE].title,
        description: PAGE_HEADS[ROUTE].description,
        isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
        dateModified: MODIFIED,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: site.brand, item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: NAME, item: URL },
        ],
      },
      {
        '@type': 'FAQPage',
        '@id': `${URL}#faq`,
        mainEntity: [SHORT_ANSWER, ...FAQ].map((entry) => ({
          '@type': 'Question',
          name: entry.question,
          acceptedAnswer: { '@type': 'Answer', text: entry.answer },
        })),
      },
    ],
  };
}

function useRecentRounds() {
  const [rounds, setRounds] = useState<RoundLink[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    // The mini round still works when the optional listing is unavailable.
    listPublishedRounds(controller.signal).then(setRounds, (): void => undefined);
    return () => controller.abort();
  }, []);
  return rounds;
}

function Speech({ speaker, children }: { speaker: string; children: string }) {
  return (
    <p>
      <strong>{speaker}:</strong> {children}
    </p>
  );
}

export default function AiDebatePage() {
  const { t } = useTranslation('tools');
  usePageHead(ROUTE);
  const recentRounds = useRecentRounds();

  return (
    <div className="min-h-screen bg-background">
      <SkipLink />
      <header className="border-b border-border/60">
        <div className="container flex h-14 items-center justify-between gap-4 px-4">
          <Link to="/" aria-label={t('translation:common.homeLink')} className="flex items-center gap-2 rounded-md pointer-coarse:min-h-11">
            <OwlMark size={32} alt={t('translation:common.logoAlt')} />
            <span className="font-display text-lg font-[600] tracking-[-0.01em] text-heading">{site.product}</span>
          </Link>
          <Link to="/tools" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground pointer-coarse:min-h-11">
            {t('layout.allTools')}
          </Link>
        </div>
      </header>
      <main id={MAIN_CONTENT_ID} className="container mx-auto px-4 pb-16 pt-6 focus-visible:outline-hidden">
        <nav aria-label={t('layout.breadcrumb')} className="text-sm text-muted-foreground">
          <ol className="flex flex-wrap items-center gap-1">
            <li><Link to="/" className="inline-flex min-h-6 items-center hover:text-foreground pointer-coarse:min-h-11">{site.product}</Link></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="text-foreground">{NAME}</li>
          </ol>
        </nav>
        <div className="mx-auto mt-6 max-w-[68ch]">
          <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">Debate an AI that argues back</h1>
          <p className="mt-3 text-lg leading-8 text-muted-foreground">
            Pick a side and make one argument. You get a rebuttal and a chance to answer it. Keep names and private details out of your example.
          </p>
          <div className="mt-6">
            <MiniRound />
          </div>
          <section aria-labelledby="short-answer" className="mt-10">
            <h2 id="short-answer" className="text-xl font-semibold tracking-tight text-foreground">{SHORT_ANSWER.question}</h2>
            <p className="mt-2 leading-7 text-foreground">{SHORT_ANSWER.answer}</p>
          </section>
          <DailyMotionCard className="mt-10" />
        </div>

        <ToolArticle className="mt-14">
          <section>
            <h2>A worked example round</h2>
            <p>The motion below is invented for this example, and so is the town.</p>
            <p><strong>Motion:</strong> This House would replace bus fares in the town of Larkmoor with a flat yearly pass. <strong>Your side:</strong> For.</p>
            <Speech speaker="You">A yearly pass makes the bus the default. People who have already paid stop weighing each trip against the car, so ridership rises, traffic falls and the buses run fuller for the same cost.</Speech>
            <Speech speaker="AI opponent">The pass only changes behaviour for people who buy it, and the ones who buy it are the ones already riding. A driver who takes the bus twice a year will not pay up front for something they barely use, so the drivers you need to win over stay in their cars. Meanwhile the town loses the fare income from occasional riders, and fuller buses on popular routes mean nothing for the villages where the bus runs twice a day.</Speech>
            <p><strong>Judge note:</strong> You assume buying the pass changes habits, but you never say who buys it. Name the group you expect to switch.</p>
            <Speech speaker="You">Then the pass has to be priced for the people on the margin: commuters who drive because a weekly ticket costs more than parking. At a price below a month of parking, they buy it, and once they have it the bus wins every trip.</Speech>
            <Speech speaker="AI opponent">Now the case depends on a price you have not set and on parking costs that differ across the town. If the pass is cheap enough to beat parking, the fare income gap gets bigger, and the motion does not say who pays for it.</Speech>
            <p><strong>Judge note:</strong> Good repair on who switches. The funding question is now the clash; answer it before the AI does.</p>
            <p>Try the next reply. How could the town pay for the cheaper pass without cutting service to villages?</p>
          </section>

          {recentRounds.length > 0 && (
            <section aria-labelledby="published-rounds">
              <h2 id="published-rounds">Recent public rounds</h2>
              <p>Read the opening argument and try answering it before you read the AI’s response.</p>
              <ul className="divide-y divide-border pl-0!">
                {recentRounds.map((round) => (
                  <li key={round.slug} className="flex items-baseline gap-3 py-3">
                    <span className="w-16 shrink-0 text-sm font-bold text-muted-foreground">{sideLabel(round.side)}</span>
                    <Link className="min-w-0 wrap-anywhere" to={publishedRoundPath(round.slug)}>{round.motion}</Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h2>Practise a timed speech</h2>
            <p>Use the <Link to="/tools/debate-timer">free timer</Link> with a partner. For an AI opponent, Sparring in the full app times the speeches in School 4-6-6-3, Lincoln-Douglas and Public Forum. Practise cross-examination and crossfire separately.</p>
          </section>

          <ToolFaq faq={FAQ} />

          <TrialCta />
        </ToolArticle>
      </main>
      <Footer />
      {/* In the body, so the dev server and the prerendered HTML carry the same JSON-LD. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structuredData()) }} />
    </div>
  );
}
