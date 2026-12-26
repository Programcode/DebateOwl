import { useTranslation } from 'react-i18next';
import { ShieldCheck } from 'lucide-react';
import type { CrossfireDebrief } from '@/lib/crossfire/schemas';
import { cn } from '@/lib/utils';

interface ReferenceItem {
  turnIds: string[];
  claim: string;
}

function TurnReferences({ turnIds }: { turnIds: string[] }) {
  const { t } = useTranslation();
  return (
    <span className="flex flex-wrap gap-1.5" aria-label={t('crossfire.transcriptReferences')}>
      {turnIds.map((turnId) => (
        <a
          key={turnId}
          href={`#crossfire-turn-${turnId}`}
          className="rounded-md border border-primary/25 bg-primary/10 px-2 py-1 text-xs font-semibold text-primary hover:bg-primary/15 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          {turnId}
        </a>
      ))}
    </span>
  );
}

function DebriefSection({ title, items, emptyLabel }: { title: string; items: ReferenceItem[]; emptyLabel: string }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      {items.length === 0 ? (
        <p className="rounded-lg bg-muted/45 px-4 py-3 text-sm text-muted-foreground">{emptyLabel}</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item, index) => (
            <li key={`${item.turnIds.join('-')}-${index}`} className="space-y-2 rounded-lg border border-border/70 bg-card p-4">
              <p className="text-sm leading-relaxed text-foreground">{item.claim}</p>
              <TurnReferences turnIds={item.turnIds} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** What the judge found in a round, live or reopened from History. References jump to the turns. */
export function DebriefFindings({ debrief, twoColumns = false }: { debrief: CrossfireDebrief; twoColumns?: boolean }) {
  const { t } = useTranslation();
  const empty = t('crossfire.noGroundedFinding', 'No grounded finding in this transcript.');
  return (
    <>
      <div className={cn('grid gap-6', twoColumns && 'lg:grid-cols-2')}>
        <DebriefSection title={t('crossfire.concessionsSecured')} items={debrief.concessionsSecured} emptyLabel={empty} />
        <DebriefSection title={t('crossfire.controlledQuestions')} items={debrief.controlledQuestions} emptyLabel={empty} />
        <DebriefSection title={t('crossfire.weakOrRepetitiveQuestions')} items={debrief.weakOrRepetitiveQuestions} emptyLabel={empty} />
        <DebriefSection title={t('crossfire.evasiveOrIncompleteAnswers')} items={debrief.evasiveOrIncompleteAnswers} emptyLabel={empty} />
        <DebriefSection title={t('crossfire.missedFollowUps')} items={debrief.missedFollowUps} emptyLabel={empty} />
        <section className="space-y-3" aria-label={t('crossfire.betterFollowUpQuestions')}>
          <h3 className="text-base font-semibold">{t('crossfire.betterFollowUpQuestions')}</h3>
          {debrief.betterFollowUpQuestions.length === 0 ? (
            <p className="rounded-lg bg-muted/45 px-4 py-3 text-sm text-muted-foreground">{empty}</p>
          ) : (
            <ul className="space-y-2">
              {debrief.betterFollowUpQuestions.map((item, index) => (
                <li key={`${item.turnIds.join('-')}-${index}`} className="space-y-2 rounded-lg border border-border/70 bg-card p-4">
                  <p className="font-medium text-foreground">{item.question}</p>
                  <p className="text-sm text-muted-foreground">{item.reason}</p>
                  <TurnReferences turnIds={item.turnIds} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <section className="rounded-xl border border-primary/25 bg-primary/5 p-5" aria-label={t('crossfire.strongestExchange')}>
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" />
          <h3 className="font-semibold">{t('crossfire.strongestExchange')}</h3>
        </div>
        {debrief.strongestExchange ? (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed">{debrief.strongestExchange.claim}</p>
            <TurnReferences turnIds={debrief.strongestExchange.turnIds} />
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{empty}</p>
        )}
      </section>
    </>
  );
}
