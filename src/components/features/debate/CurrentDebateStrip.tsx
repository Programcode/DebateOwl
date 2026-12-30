import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { shouldPrefillMotion } from '@/lib/debate/motion';
import { useCurrentDebate, useDebateStore, type DebateSide } from '@/lib/stores/debate-store';
import { isPendingSource, useSessionStore } from '@/lib/stores/session-store';
import { useSparringStore } from '@/lib/stores/sparring-store';

// eslint-disable-next-line react-refresh/only-export-components
export function sideLabelKey(side: DebateSide): string {
  return `debate.side.${side}`;
}

/**
 * Sources and saved outputs that belong to one debate. `activeSources` counts
 * the sources switched on, the ones a request can use, so every page that
 * names a count agrees with what Ask, Generate and the others say they use.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useDebateCounts(debateId: string | null | undefined) {
  // A row still saving is not counted until it is a source the tools can send.
  const sources = useSessionStore((state) => debateId ? state.sourceLibrary.filter((source) => source.debateId === debateId && !isPendingSource(source)).length : 0);
  const activeSources = useSessionStore((state) => debateId ? state.sourceLibrary.filter((source) => source.debateId === debateId && source.isActive && !isPendingSource(source)).length : 0);
  const outputs = useSessionStore((state) => debateId ? [
    state.savedCases, state.savedAttacks, state.savedBrainstorms, state.savedFactoids,
    state.savedChats, state.savedFlowcharts, state.savedCrossfires,
  ].reduce((count, list) => count + list.filter((item) => item.debateId === debateId).length, 0) : 0);
  const sparring = useSparringStore((state) => debateId ? state.savedSessions.filter((session) => session.debateId === debateId).length : 0);
  return { sources, activeSources, outputs: outputs + sparring };
}

/** "3 sources (2 active) · 1 output", with each count in its own plural form. */
// eslint-disable-next-line react-refresh/only-export-components
export function debateCountsLabel(t: TFunction, counts: { sources: number; activeSources: number; outputs: number }): string {
  return t('debate.counts', {
    sources: t('debate.sourceCount', { count: counts.sources }),
    active: t('debate.activeCount', { count: counts.activeSources }),
    outputs: t('debate.outputCount', { count: counts.outputs }),
  });
}

/**
 * Fills a feature's motion from the Current Debate on open and after a switch,
 * without overwriting text the user typed themselves.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useDebateMotionPrefill(getMotion: () => string | undefined, setMotion: (motion: string) => void, disabled = false) {
  const debate = useCurrentDebate();
  const oneOff = useDebateStore((state) => state.oneOff);
  const getRef = useRef(getMotion);
  const setRef = useRef(setMotion);
  getRef.current = getMotion;
  setRef.current = setMotion;

  useEffect(() => {
    if (disabled || oneOff || !debate) return;
    const known = useDebateStore.getState().debates.map((item) => item.motion);
    if (shouldPrefillMotion(getRef.current(), debate.motion, known)) setRef.current(debate.motion);
  }, [debate, disabled, oneOff]);
}

/** Whether the student's debates are known yet, so no page says "No current debate" when it only could not look. */
// eslint-disable-next-line react-refresh/only-export-components
export function useDebateLoad(): 'loading' | 'failed' | 'done' {
  return useDebateStore((state) => state.hydrated ? 'done' : state.loadFailed ? 'failed' : 'loading');
}

export function DebateLoadState({ state }: { state: 'loading' | 'failed' }) {
  const { t } = useTranslation();
  const hydrate = useDebateStore((store) => store.hydrate);
  if (state === 'loading') return <span role="status" className="py-1.5 text-sm text-muted-foreground">{t('debate.loadingCurrent')}</span>;
  return (
    <>
      <span role="alert" className="min-w-0 flex-1 basis-48 text-sm text-muted-foreground">{t('debate.loadFailed')}</span>
      <Button size="sm" variant="outline" onClick={() => void hydrate().catch((): undefined => undefined)}>{t('common.retry')}</Button>
    </>
  );
}

/** Compact “Working in” line directly below each feature title. */
export function CurrentDebateStrip({ side, hidden = false, className = 'mb-6' }: { side?: DebateSide; hidden?: boolean; className?: string }) {
  const { t } = useTranslation();
  const debate = useCurrentDebate();
  const oneOff = useDebateStore((state) => state.oneOff);
  const setOneOff = useDebateStore((state) => state.setOneOff);
  const openDialog = useDebateStore((state) => state.openDialog);
  const load = useDebateLoad();
  if (hidden) return null;

  const base = `${className} flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2 text-sm`;

  if (oneOff) {
    return (
      <div className={`${base} border-dashed border-border bg-muted/40`} data-testid="current-debate-strip">
        <span className="min-w-0 flex-1 basis-48 text-muted-foreground">{t('debate.oneOffStrip', 'One-off mode: nothing here uses or saves to a debate.')}</span>
        {debate && <Button size="sm" variant="outline" onClick={() => setOneOff(false)}>{t('debate.returnToDebate', 'Return to debate')}</Button>}
      </div>
    );
  }

  if (!debate && load !== 'done') {
    return (
      <div className={`${base} border-border bg-card/60`} data-testid="current-debate-strip">
        <DebateLoadState state={load} />
      </div>
    );
  }

  if (!debate) {
    return (
      <div className={`${base} border-border bg-card/60`} data-testid="current-debate-strip">
        <span className="min-w-0 flex-1 basis-48 text-muted-foreground">{t('debate.noCurrentStrip', 'No current debate. Results stay one-off until you start one.')}</span>
        <Button size="sm" onClick={() => openDialog('create')}>{t('debate.startDebate', 'Start debate')}</Button>
      </div>
    );
  }

  return (
    // On a phone the header row right above also names the motion and changes it, so one short line is enough here.
    <div className={`${base} border-primary/20 bg-primary/5 max-md:flex-nowrap`} data-testid="current-debate-strip">
      <span className="min-w-0 flex-1 basis-48 max-md:basis-0 max-md:truncate">
        <span className="text-muted-foreground max-md:sr-only">{t('debate.workingIn', 'Working in:')} </span>
        <span className="wrap-break-word font-medium text-foreground">{debate.motion}</span>
      </span>
      {side && <Badge variant="outline" className="max-md:hidden">{t(sideLabelKey(side))}</Badge>}
      <div className="flex shrink-0 md:gap-2">
        <Button size="sm" variant="ghost" className="max-md:hidden" onClick={() => openDialog('switch')}>{t('debate.change', 'Change')}</Button>
        <Button size="sm" variant="ghost" onClick={() => setOneOff(true)}>{t('debate.useOnceShort', 'Use once')}</Button>
      </div>
    </div>
  );
}
