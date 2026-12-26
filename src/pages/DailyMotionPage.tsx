import { useContext } from 'react';
import { AuthContext } from '@/lib/supabase/auth-context';
import { Link, Route, Routes, useParams } from 'react-router-dom';
import { buttonVariants } from '@/components/ui/button';
import { FormatReference } from '@/components/free-tools/FormatReference';
import { ToolArticle } from '@/components/free-tools/ToolPageLayout';
import { DailyMotionShell } from '@/components/daily-motion/DailyMotion';
import { ARCHIVE_PATH, dailyMotionHead, dailyMotionPath, formatName } from '@/lib/daily-motion/pages';
import { MOTION_MAX } from '@/lib/ai-debate-demo';
import { dailyMotions, MOTIONS_UPDATED, SPARRING_FORMATS, type DailyMotion, type DailyMotionFormat } from '@/lib/daily-motion/schedule';
import { FORMATS, type RoundFormat } from '@/lib/free-tools/formats';
import { BRAND, SITE_ORIGIN, type PageHead } from '@/lib/seo/pages';
import { jsonLd } from '@/lib/seo/tool-pages';
import { useDataPageHead } from '@/lib/seo/use-page-head';
import { cn } from '@/lib/utils';
import NotFound from '@/pages/NotFound';

/** The free timer's format for each day's format: its speech order, times and sources. */
const TIMER_FORMATS: Record<DailyMotionFormat, RoundFormat> = { pf: FORMATS.pf, ld: FORMATS.ld, school: FORMATS.school };

/** The free /ai-debate mini round with this motion filled in. */
const aiDebateHref = (day: DailyMotion) => `/ai-debate?${new URLSearchParams({ motion: day.wording.slice(0, MOTION_MAX) })}`;
/** Timed Sparring speeches in the day's format (sign-in and trial first). */
const sparringHref = (day: DailyMotion) => `/app/sparring?${new URLSearchParams({ motion: day.wording, format: SPARRING_FORMATS[day.format] })}`;

function structuredData(day: DailyMotion, head: PageHead) {
  const url = `${SITE_ORIGIN}${head.canonicalPath}`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: head.title,
        description: head.description,
        isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
        dateModified: MOTIONS_UPDATED,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: BRAND, item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Daily motion', item: `${SITE_ORIGIN}${ARCHIVE_PATH}` },
          { '@type': 'ListItem', position: 3, name: `#${day.number}`, item: url },
        ],
      },
    ],
  };
}

const sideNames = (day: DailyMotion) => (day.format === 'ld' ? ['Affirmative', 'Negative'] : ['Pro', 'Con']);

function DayPage({ day }: { day: DailyMotion }) {
  const head = dailyMotionHead(day);
  useDataPageHead(head);
  const format = TIMER_FORMATS[day.format];
  const signedIn = useContext(AuthContext)?.user;
  const [pro, con] = sideNames(day);
  const related = dailyMotions.filter((other) => other.format === day.format);
  const index = related.indexOf(day);
  const next = [1, 2, 3].map((offset) => related[(index + offset) % related.length]);

  return (
    <DailyMotionShell crumbs={[{ label: 'Daily motion', to: ARCHIVE_PATH }, { label: `#${day.number}` }]}>
      <div className="mx-auto mt-6 max-w-3xl">
        <p className="text-sm font-bold text-primary">Motion #{day.number} · {format.name}</p>
        <h1 className="mt-2 text-balance font-display text-3xl font-semibold text-heading sm:text-4xl" data-testid="daily-motion-wording">{day.wording}</h1>
        <h2 id="short-answer" className="mt-5 text-xl font-semibold leading-7 text-muted-foreground">{day.clash}</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {[[pro, day.pro], [con, day.con]].map(([side, line]) => (
            <section key={side} className="rounded-2xl border border-border bg-card p-5">
              <h3 className="font-display text-xl font-semibold text-primary">{side}</h3>
              <p className="mt-2 leading-7">{line}</p>
            </section>
          ))}
        </div>
        <section className="mt-5 rounded-xl bg-brand-tint p-5">
          <h2 className="font-semibold text-heading">Ask both sides</h2>
          <p className="mt-1 leading-7">{day.ballot}</p>
        </section>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to={`/tools/debate-timer?format=${day.format}`} className={buttonVariants({ size: 'lg' })}>
            Open the {format.shortName} timer
          </Link>
          <a href={aiDebateHref(day)} className={buttonVariants({ size: 'lg', variant: 'outline' })}>Free AI debate</a>
          {signedIn && (
            <a href={sparringHref(day)} className={cn(buttonVariants({ size: 'lg', variant: 'outline' }), 'h-auto min-h-12 whitespace-normal py-3')}>
              Practise {format.shortName} speeches in Sparring
            </a>
          )}
        </div>
        {signedIn && day.format !== 'school' && <p className="mt-3 text-sm text-muted-foreground">Use the timer for prep and {day.format === 'pf' ? 'crossfire' : 'cross-examination'}. Sparring covers the speeches.</p>}
      </div>
      <ToolArticle className="mt-10 max-w-3xl">
        <section>
          <h2>Speech times</h2>
          <FormatReference format={{ ...format, note: 'Check the times for your event before you start.' }} />
        </section>
        <nav aria-label="Other daily motions">
          <h2>More {formatName(day)} motions</h2>
          <ul>
            {next.map((other) => (
              <li key={other.number}><Link to={dailyMotionPath(other.number)}>#{other.number} · {other.wording}</Link></li>
            ))}
          </ul>
          <p><Link to={ARCHIVE_PATH}>All daily motions</Link> · <Link to={`/tools/debate-motion-generator?m=${day.motionId}`}>Open in the motion generator</Link></p>
        </nav>
      </ToolArticle>
      {/* In the body, so the dev server and the prerendered HTML carry the same JSON-LD. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structuredData(day, head)) }} />
    </DailyMotionShell>
  );
}

export default function DailyMotionPage() {
  const { number } = useParams();
  // Only plain numbers: /motion/007 or /motion/1x is not a day.
  const day = number && /^[1-9]\d*$/.test(number) ? dailyMotions[Number(number) - 1] : undefined;
  return day ? <DayPage key={day.number} day={day} /> : <NotFound />;
}

/** The page under its route, for the prerender, which renders pages outside the app's router. */
export function DailyMotionRoutes() {
  return <Routes><Route path="/motion/:number" element={<DailyMotionPage />} /></Routes>;
}
