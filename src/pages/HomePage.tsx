import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import type { TFunction } from 'i18next';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/layout/PageHeader';
import { Owl } from '@/components/brand/Owl';
import { PRACTICE_TOOLS, PREPARE_TOOLS, ToolLink, UTILITY_TOOLS, type Tool } from '@/components/features/tools/tool-links';
import { formatRelativeDate } from '@/lib/date-format';
import { useCurrentDebate, useDebateStore } from '@/lib/stores/debate-store';
import { debateCountsLabel, DebateLoadState, useDebateCounts, useDebateLoad } from '@/components/features/debate/CurrentDebateStrip';

function ToolGroup({ title, tools }: { title: string; tools: readonly Tool[] }) {
  return (
    <Card className="h-full">
      <CardHeader className="pb-3">
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="enter-stagger px-3 pb-3 pt-0">
        {tools.map((tool) => <ToolLink key={tool.key} tool={tool} variant="row" tourId={`mode-${tool.key}`} />)}
      </CardContent>
    </Card>
  );
}

function CurrentDebateSummary({ t }: { t: TFunction }) {
  const debate = useCurrentDebate();
  const openDialog = useDebateStore((state) => state.openDialog);
  const oneOff = useDebateStore((state) => state.oneOff);
  // Until the server answers, an empty list means "not loaded yet", not "no debate".
  const load = useDebateLoad();
  const counts = useDebateCounts(debate?.id);

  if (!debate && load === 'loading') {
    return (
      <Card className="mb-6 border-border/70 bg-card/60" data-testid="home-current-debate-loading" data-tour="current-debate" aria-busy="true">
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2" aria-hidden="true">
            <div className="h-3 w-28 skeleton-shimmer rounded-full" />
            <div className="h-5 w-3/4 skeleton-shimmer rounded-full" />
            <div className="h-4 w-1/2 skeleton-shimmer rounded-full" />
          </div>
          <div className="h-11 w-32 shrink-0 skeleton-shimmer rounded-lg" aria-hidden="true" />
          <span className="sr-only" role="status">{t('debate.loadingCurrent', 'Loading your current debate…')}</span>
        </CardContent>
      </Card>
    );
  }

  if (!debate && load === 'failed') {
    return (
      <Card className="mb-6 border-border/70 bg-card/60" data-tour="current-debate">
        <CardContent className="flex flex-wrap items-center gap-3 p-5"><DebateLoadState state="failed" /></CardContent>
      </Card>
    );
  }

  if (!debate) {
    return (
      <Card className="mb-6 border-dashed border-border bg-card/60" data-testid="home-current-debate" data-tour="current-debate">
        <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            {/* Mirrored, so the owl points across its line at Start debate. */}
            <Owl pose="point" size={76} priority className="-my-2 -scale-x-100" />
            <div>
              <p className="font-extrabold text-heading">{t('debate.noCurrentTitle', 'No current debate')}</p>
              <p className="text-sm text-muted-foreground">{t('debate.noCurrentDesc', 'Start a debate to keep one motion, its sources, and your results together.')}</p>
            </div>
          </div>
          <Button onClick={() => openDialog('create')}>{t('debate.startDebate', 'Start debate')}</Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="mb-6 border-brand-tint-border bg-brand-tint" data-testid="home-current-debate" data-tour="current-debate">
      <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-extrabold uppercase tracking-[0.08em] text-primary">{t('nav.currentDebate', 'Current debate')}</p>
          <p className="wrap-break-word font-display text-xl font-[600] leading-snug text-heading">{debate.motion}</p>
          <p className="text-sm text-muted-foreground">
            {t('debate.lastActivity', { when: formatRelativeDate(debate.lastActivityAt), defaultValue: 'Last activity {{when}}' })}
            {' · '}
            {debateCountsLabel(t, counts)}
          </p>
          {oneOff && <p className="text-sm font-medium text-primary">{t('debate.oneOffActive', 'One-off mode is on')}</p>}
        </div>
        <Button asChild className="shrink-0">
          <Link to="/app/debate">{t('debate.open', 'Open debate')}<ArrowRight className="ml-1 h-4 w-4" aria-hidden="true" /></Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export default function HomePage() {
  const { t } = useTranslation();

  return (
    <div className="container px-4 py-8">
      {/* The header, current debate, tool groups and utilities follow each other in. */}
      <div className="enter-stagger mx-auto min-h-[72vh] max-w-5xl">
        <PageHeader title={t('home.heading', 'What are you working on?')} />

        <CurrentDebateSummary t={t} />

        <div className="grid gap-6 md:grid-cols-2">
          <ToolGroup title={t('home.prepare', 'Prepare')} tools={PREPARE_TOOLS} />
          <ToolGroup title={t('home.practice', 'Practice')} tools={PRACTICE_TOOLS} />
        </div>

        <section className="mt-8 border-t-2 border-border pt-6" aria-labelledby="home-utilities-title">
          <h2 id="home-utilities-title" className="text-lg font-extrabold text-heading">{t('home.utilities', 'Utilities')}</h2>
          {/* One even row at every width; on phones the icon sits above the label so Hungarian fits. */}
          <div className="mt-3 grid grid-cols-3 gap-2 sm:gap-3">
            {UTILITY_TOOLS.map((tool) => (
              <ToolLink
                key={tool.key}
                tool={tool}
                variant="tile"
                tourId={`mode-${tool.key}`}
                className="w-full max-sm:flex-col max-sm:justify-center max-sm:gap-1 max-sm:px-2 max-sm:text-center max-sm:text-sm"
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
