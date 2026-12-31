import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { UserRound } from 'lucide-react';
import { OwlAvatar } from '@/components/brand/Owl';
import { cn } from '@/lib/utils';

/** Both totals out of 100. The student sees the same boxes while the judge writes and in the result. */
export function ScoreTotals({ user, ai, winner }: { user: ReactNode; ai: ReactNode; winner?: 'user' | 'ai' | 'tie' }) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <ScoreTotal label={t('sparring.scorecard.yourScore', 'Your score')} score={user} icon={<UserRound className="h-4 w-4" aria-hidden="true" />} isWinner={winner === 'user'} topScoreLabel={t('sparring.scorecard.topScore', 'Top score')} />
      <ScoreTotal label={t('sparring.scorecard.opponentScore', 'Opponent score')} score={ai} icon={<OwlAvatar pose="arguing" size={22} />} isWinner={winner === 'ai'} topScoreLabel={t('sparring.scorecard.topScore', 'Top score')} />
    </div>
  );
}

function ScoreTotal({ label, score, icon, isWinner, topScoreLabel }: { label: string; score: ReactNode; icon: ReactNode; isWinner: boolean; topScoreLabel: string }) {
  return (
    <div className={cn('rounded-lg border-2 p-4', isWinner ? 'border-brand bg-brand-tint shadow-[0_4px_0_var(--do-primary-tint-border)]' : 'border-border bg-card')}>
      <div className="flex items-center gap-2 text-sm font-bold text-muted-foreground">{icon}{label}{isWinner && <span className="ml-auto text-xs font-extrabold text-primary">{topScoreLabel}</span>}</div>
      <p className="mt-2 font-display text-5xl font-[600] tracking-[-0.02em] text-heading tabular-nums">{score}<span className="ml-1 text-lg font-normal text-muted-foreground">/100</span></p>
    </div>
  );
}

/** One category's name with both scores out of 25 beside it, and the two bars. */
export function CategoryScore({ title, user, ai }: { title: ReactNode; user: number; ai: number }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div>
          {title}
          <p className="sr-only">{t('sparring.scorecard.accessibleCategoryScore', 'Your score {{user}} out of 25. Opponent score {{opponent}} out of 25.', { user, opponent: ai })}</p>
        </div>
        <div className="flex items-center gap-2 font-mono text-sm tabular-nums" aria-hidden="true">
          <span className="text-primary">{user}</span><span className="text-muted-foreground">/25</span><span className="text-border">·</span><span className="text-muted-foreground">{ai}</span>
        </div>
      </div>
      <div className="mt-3 space-y-2" aria-hidden="true">
        <div className="flex items-center gap-2"><span className="w-12 text-xs text-muted-foreground">{t('sparring.user', 'You')}</span><div className="h-1.5 flex-1 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(user / 25) * 100}%` }} /></div></div>
        <div className="flex items-center gap-2"><span className="w-12 text-xs text-muted-foreground">{t('sparring.scorecard.aiShort', 'AI')}</span><div className="h-1.5 flex-1 rounded-full bg-muted"><div className="h-full rounded-full bg-muted-foreground/50" style={{ width: `${(ai / 25) * 100}%` }} /></div></div>
      </div>
    </>
  );
}
