import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Clock3, MessageSquare, Mic, RefreshCw, RotateCcw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { LoadingSpinner, OwlLoader } from '@/components/ui/loading-spinner';
import { SignInAgainButton } from '@/components/auth/SignInAgainButton';
import { DebriefFindings } from '@/components/features/crossfire/DebriefFindings';
import { ClockAnnouncer, RoundClock } from '@/components/features/practice/RoundClock';
import { LiveCaret, LiveToolRun } from '@/components/features/tools/live-draft';
import { crossfireDebriefDraftSections } from '@/components/features/tools/live-sections';
import type { LiveRunState } from '@/components/features/tools/tool-run';
import { DeliveryFacts } from '@/components/features/voice/DeliveryFacts';
import { combineDelivery } from '@/lib/voice/delivery';
import type { CrossfireDebrief, CrossfireState, CrossfireTurn } from '@/lib/crossfire/schemas';
import { cn } from '@/lib/utils';

const NEW_TURN_MS = 1_000;

/**
 * The live round clock ticks on its own, so the page doesn't re-render twice a second
 * during a round. It calls onExpire once when time runs out, and stands still while the opponent answers.
 */
export function CrossfireClock({ endsAt, stoppedAt, onExpire }: { endsAt: number; stoppedAt: number | null; onExpire: () => void }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;
  const firedRef = useRef(false);
  useEffect(() => {
    firedRef.current = false;
    if (stoppedAt !== null) {
      setNow(stoppedAt);
      return;
    }
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (current >= endsAt && !firedRef.current) {
        firedRef.current = true;
        expireRef.current();
      }
    };
    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [endsAt, stoppedAt]);
  const seconds = Math.max(0, Math.ceil((endsAt - now) / 1_000));
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-2 text-center">
      <span className="flex items-center gap-2 text-xs text-muted-foreground"><Clock3 className="h-3.5 w-3.5" aria-hidden="true" />{t('crossfire.timerLabel')}</span>
      <RoundClock secondsLeft={seconds} label={t('crossfire.timerLabel')} className="mt-0.5 block text-xl" />
      <ClockAnnouncer secondsLeft={seconds} running={stoppedAt === null} />
    </div>
  );
}

export function CrossfireActiveStatus({
  request,
  nextTurnNumber,
  liveReply,
  signInRequired,
  onRetry,
}: {
  request: Extract<CrossfireState, { phase: 'active' }>['request'];
  nextTurnNumber: number;
  liveReply: string;
  signInRequired: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  if (request.status === 'failed') {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertTitle>{request.errorKind === 'timeout' ? t('crossfire.timeout') : request.errorKind === 'response' ? t('crossfire.invalidResponse') : t('crossfire.error')}</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{request.errorKind === 'timeout' ? t('crossfire.timeoutDesc') : t(request.message, { defaultValue: request.message })}</p>
          {signInRequired ? <SignInAgainButton /> : (
            <Button data-testid="retry-ai" size="sm" variant="outline" onClick={onRetry}>
              <RefreshCw className="mr-2 h-4 w-4" />
              {t('crossfire.retryResponse')}
            </Button>
          )}
        </AlertDescription>
      </Alert>
    );
  }
  if (request.status !== 'pending') return null;
  if (liveReply) {
    // The opponent's turn as it is written, styled as the turn it becomes.
    return (
      <article data-testid="crossfire-live-turn" className="mr-auto max-w-[92%] rounded-lg border border-border bg-card p-4" aria-busy="true">
        <div className="mb-2 flex items-center justify-between gap-4 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">T{nextTurnNumber}</span>
          <span>{request.expectedReply === 'question' ? t('crossfire.question') : t('crossfire.answer')}</span>
        </div>
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{liveReply}<LiveCaret /></p>
      </article>
    );
  }
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border/70 bg-card px-4 py-3 text-sm text-muted-foreground" role="status" aria-live="polite">
      <LoadingSpinner size="sm" className="text-primary" />
      {t('crossfire.thinking')}
    </div>
  );
}

export function CrossfireDebriefView({
  debrief,
  turns,
  onRestart,
  saveAction,
}: {
  debrief: CrossfireDebrief;
  turns: CrossfireTurn[];
  onRestart: () => void;
  saveAction?: ReactNode;
}) {
  const { t } = useTranslation();
  // Measured facts from the turns the student spoke aloud; typed rounds have none.
  const spokenDelivery = combineDelivery(turns.flatMap((turn) => (turn.delivery ? [turn.delivery] : [])));
  return (
    <div data-testid="crossfire-debrief" className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-border/70 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{t('crossfire.debriefTitle')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('crossfire.debriefSubtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {saveAction}
          <Button data-testid="new-crossfire" variant="outline" size="sm" onClick={onRestart}>
            <RotateCcw className="mr-2 h-4 w-4" />
            {t('crossfire.restart')}
          </Button>
        </div>
      </div>

      <DebriefFindings debrief={debrief} twoColumns />

      {spokenDelivery && (
        <section data-testid="spoken-delivery" className="space-y-3 rounded-xl border border-border/70 p-5" aria-label={t('voiceRound.delivery.title')}>
          <div className="flex items-center gap-2">
            <Mic className="h-5 w-5 text-primary" />
            <h3 className="font-semibold">{t('voiceRound.delivery.title')}</h3>
          </div>
          <p className="text-sm text-muted-foreground">{t('voiceRound.delivery.description')}</p>
          <DeliveryFacts delivery={spokenDelivery} />
        </section>
      )}
    </div>
  );
}

export function CrossfireDebriefingCard({
  state,
  liveDebrief,
  signInRequired,
  onRetry,
}: {
  state: Extract<CrossfireState, { phase: 'debriefing' }>;
  liveDebrief: LiveRunState;
  signInRequired: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const debriefSections = liveDebrief.draft ? crossfireDebriefDraftSections(liveDebrief.draft, t) : [];
  if (state.requestStatus === 'pending' && debriefSections.length > 0) {
    return <LiveToolRun label={t('crossfire.debriefLoading')} live={liveDebrief} sections={debriefSections} />;
  }
  return (
    <Card>
      <CardContent className="flex min-h-56 flex-col items-center justify-center gap-4 p-8 text-center">
        {state.requestStatus === 'pending' ? (
          <>
            <OwlLoader size={88} />
            <div>
              <h2 className="font-display text-lg font-[600] text-heading">{t('crossfire.debriefLoading')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t('crossfire.debriefSubtitle')}</p>
            </div>
          </>
        ) : (
          <>
            <AlertCircle className="h-7 w-7 text-destructive" />
            <div>
              <h2 className="font-semibold">{state.errorKind === 'timeout' ? t('crossfire.debriefTimeout') : t('crossfire.debriefError')}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t(state.errorMessage ?? 'crossfire.errorDesc', { defaultValue: state.errorMessage ?? t('crossfire.errorDesc') })}
              </p>
            </div>
            {signInRequired ? <SignInAgainButton size="default" variant="default" /> : (
              <Button data-testid="retry-debrief" onClick={onRetry}>
                <RefreshCw className="mr-2 h-4 w-4" />
                {t('crossfire.debriefRetry')}
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

// `live`: the round is running, so the setup hint never shows; the first turn is on its way or the student's to write.
export function CrossfireTranscript({ turns, live = false }: { turns: CrossfireTurn[]; live?: boolean }) {
  const { t } = useTranslation();
  return (
    <section data-testid="crossfire-transcript" aria-label={t('crossfire.transcript')} className="space-y-3">
      <div className="flex items-center gap-2">
        <MessageSquare className="h-4 w-4 text-primary" />
        <h2 className="font-semibold">{t('crossfire.transcript')}</h2>
      </div>
      {turns.length === 0 ? (
        live ? null : <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{t('crossfire.emptyDesc')}</div>
      ) : (
        <div className="space-y-3" aria-live="polite">
          {turns.map((turn) => (
            <article
              key={turn.id}
              id={`crossfire-turn-${turn.id}`}
              className={cn(
                'scroll-mt-24 rounded-lg border p-4',
                // Only a turn that just arrived fades in; a phase change re-renders the
                // transcript without replaying every card.
                Date.now() - turn.createdAt <= NEW_TURN_MS && 'turn-enter',
                turn.speaker === 'user' ? 'ml-auto max-w-[92%] border-primary/25 bg-primary/5' : 'mr-auto max-w-[92%] border-border bg-card',
              )}
            >
              <div className="mb-2 flex items-center justify-between gap-4 text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">{turn.id}</span>
                <span>{turn.kind === 'question' ? t('crossfire.question') : t('crossfire.answer')}</span>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{turn.text}</p>
              {turn.kind === 'answer' && turn.signal ? (
                <div className="mt-3 flex flex-wrap gap-1.5" aria-label={t('crossfire.liveSignals')}>
                  <Badge variant="outline" aria-label={t('crossfire.signalConfidence', { label: t(`crossfire.signalQuality.${turn.signal.answerQuality}`), percent: Math.round(turn.signal.answerQualityConfidence * 100) })}>
                    {t(`crossfire.signalQuality.${turn.signal.answerQuality}`)}
                  </Badge>
                  <Badge variant="outline" aria-label={t('crossfire.signalConfidence', { label: t(`crossfire.signalConcession.${turn.signal.concession}`), percent: Math.round(turn.signal.concessionConfidence * 100) })}>
                    {t(`crossfire.signalConcession.${turn.signal.concession}`)}
                  </Badge>
                  {turn.signal.followUpOpportunity > 0.70 ? (
                    <Badge variant="secondary" aria-label={t('crossfire.signalProbability', { label: t('crossfire.signalFollowUp'), percent: Math.round(turn.signal.followUpOpportunity * 100) })}>
                      {t('crossfire.signalFollowUp')}
                    </Badge>
                  ) : null}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
