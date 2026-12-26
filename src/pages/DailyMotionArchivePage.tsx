import { Link } from 'react-router-dom';
import { DailyMotionShell } from '@/components/daily-motion/DailyMotion';
import { ARCHIVE_PATH, dailyMotionPath, formatName } from '@/lib/daily-motion/pages';
import { dailyMotions, MOTIONS_UPDATED, todaysMotion, type DailyMotion } from '@/lib/daily-motion/schedule';
import { BRAND, PAGE_HEADS, SITE_ORIGIN } from '@/lib/seo/pages';
import { jsonLd } from '@/lib/seo/tool-pages';
import { usePageHead } from '@/lib/seo/use-page-head';

const URL = `${SITE_ORIGIN}${ARCHIVE_PATH}`;

function structuredData(days: DailyMotion[]) {
  const head = PAGE_HEADS[ARCHIVE_PATH];
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${URL}#webpage`,
        url: URL,
        name: head.title,
        description: head.description,
        isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
        dateModified: MOTIONS_UPDATED,
        mainEntity: {
          '@type': 'ItemList',
          itemListElement: days.map((day, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: `Daily Motion #${day.number}: ${day.wording}`,
            url: `${SITE_ORIGIN}${dailyMotionPath(day.number)}`,
          })),
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: BRAND, item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Daily motion', item: URL },
        ],
      },
    ],
  };
}

export default function DailyMotionArchivePage() {
  usePageHead(ARCHIVE_PATH);
  const today = todaysMotion();

  return (
    <DailyMotionShell crumbs={[{ label: 'Daily motion' }]}>
      <div className="mx-auto mt-6 max-w-3xl">
        <h1 className="font-display text-4xl font-semibold text-heading sm:text-5xl">Daily debate motion</h1>
        <section className="mt-6 rounded-2xl border border-brand-tint-border bg-brand-tint p-5 sm:p-7">
          <h2 id="short-answer" className="text-sm font-bold text-primary">What’s today’s motion?</h2>
          <p className="mt-2 text-sm text-muted-foreground">#{today.number} · {formatName(today)}</p>
          <Link to={dailyMotionPath(today.number)} className="mt-2 block text-balance font-display text-2xl font-semibold text-heading hover:underline sm:text-3xl">
            {today.wording}
          </Link>
          <p className="mt-3 leading-7">{today.clash}</p>
          <Link to={dailyMotionPath(today.number)} className="mt-4 inline-block font-bold text-primary underline underline-offset-4">See both sides and speech times</Link>
        </section>
        <h2 className="mt-10 font-display text-2xl font-semibold">Motion archive</h2>
        <p className="mt-2 text-muted-foreground">
          We cycle through these {dailyMotions.length} motions at midnight UTC. Share a number with your team to practise the same topic again.
        </p>
        <ol className="mt-5 divide-y divide-border" data-testid="daily-motion-archive">
          {dailyMotions.map((day) => (
            <li key={day.number}>
              <Link to={dailyMotionPath(day.number)} className="group flex items-start gap-4 py-4">
                <span className="w-10 shrink-0 font-display text-lg font-semibold tabular-nums text-primary">#{day.number}</span>
                <span>
                  <span className="block text-sm text-muted-foreground">{formatName(day)}</span>
                  <span className="mt-1 block font-semibold leading-6 group-hover:underline">{day.wording}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structuredData(dailyMotions)) }} />
    </DailyMotionShell>
  );
}
