import { useTranslation } from 'react-i18next';
import { AlertCircle, MessageSquare } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { DebriefFindings } from '@/components/features/crossfire/DebriefFindings';
import {
  CrossfireDebriefSchema,
  CrossfireTranscriptSchema,
  type CrossfireDebrief,
  type CrossfireTurn,
} from '@/lib/crossfire/schemas';
import { cn } from '@/lib/utils';

export interface SavedCrossfire {
  turns: CrossfireTurn[];
  debrief: CrossfireDebrief | null;
}

/**
 * Reads a recorded Crossfire round at the trust boundary. Older or damaged
 * rows that do not match the current shape come back null, and the debrief
 * alone may be missing.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function parseSavedCrossfire(output: unknown): SavedCrossfire | null {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return null;
  const record = output as Record<string, unknown>;
  const turns = CrossfireTranscriptSchema.safeParse(record.turns);
  if (!turns.success) return null;
  const debrief = CrossfireDebriefSchema.safeParse(record.debrief);
  return { turns: turns.data, debrief: debrief.success ? debrief.data : null };
}

function Transcript({ turns }: { turns: CrossfireTurn[] }) {
  const { t } = useTranslation();
  return (
    <section data-testid="saved-crossfire-transcript" aria-label={t('crossfire.transcript')} className="space-y-3">
      <div className="flex items-center gap-2">
        <MessageSquare className="h-4 w-4 text-primary" />
        <h3 className="font-semibold">{t('crossfire.transcript')}</h3>
      </div>
      <div className="space-y-3">
        {turns.map((turn) => (
          <article
            key={turn.id}
            id={`crossfire-turn-${turn.id}`}
            className={cn(
              'scroll-mt-4 rounded-lg border p-4',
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
                <Badge variant="outline">{t(`crossfire.signalQuality.${turn.signal.answerQuality}`)}</Badge>
                <Badge variant="outline">{t(`crossfire.signalConcession.${turn.signal.concession}`)}</Badge>
                {turn.signal.followUpOpportunity > 0.70 ? <Badge variant="secondary">{t('crossfire.signalFollowUp')}</Badge> : null}
              </div>
            ) : null}
          </article>
        ))}
      </div>
    </section>
  );
}

/** A finished Crossfire round from History: the debrief, then the transcript it cites. */
export function SavedCrossfireView({ output }: { output: unknown }) {
  const { t } = useTranslation();
  const round = parseSavedCrossfire(output);
  if (!round) {
    return (
      <p className="flex items-start gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground" role="status">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {t('historyPage.crossfireUnreadable', 'This round was saved in an older format and cannot be shown.')}
      </p>
    );
  }
  return (
    <div className="space-y-8">
      {round.debrief ? (
        <div data-testid="saved-crossfire-debrief" className="space-y-6">
          <h3 className="text-lg font-bold tracking-tight">{t('crossfire.debriefTitle')}</h3>
          <DebriefFindings debrief={round.debrief} />
        </div>
      ) : (
        <p className="rounded-lg bg-muted/45 px-4 py-3 text-sm text-muted-foreground">{t('historyPage.crossfireNoDebrief', 'This round has no debrief.')}</p>
      )}
      <Transcript turns={round.turns} />
    </div>
  );
}
