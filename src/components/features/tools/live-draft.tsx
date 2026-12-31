import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, ThinkingDots } from '@/components/ui/button';
import { OwlAvatar, type OwlPose } from '@/components/brand/Owl';
import type { LivePhase } from '@/lib/ai/client';
import { CategoryScore } from '@/components/features/sparring/SparringScores';
import { useDebateStore } from '@/lib/stores/debate-store';
import { cn } from '@/lib/utils';
import { ToolRunStatus, useElapsedSeconds, type LiveRunState } from './tool-run';
import type { DraftBlock, DraftSection } from './live-sections';

/** The status line for a phase that writes nothing yet, or the tool's own label. */
// eslint-disable-next-line react-refresh/only-export-components
export function useLivePhaseLabel(phase: LivePhase | undefined, fallback: string): string {
  const { t } = useTranslation();
  if (phase === 'research') return t('tools.live.researching', 'Researching sources…');
  if (phase === 'checking') return t('tools.live.checking', 'Checking which sources the answer used…');
  if (phase === 'writing') return t('tools.live.writing', 'Writing…');
  return fallback;
}

/** A blinking bar at the point the model is writing. */
export function LiveCaret({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-testid="live-caret"
      className={cn('ml-0.5 inline-block h-[1.05em] w-[3px] translate-y-[0.15em] animate-pulse rounded-full bg-brand motion-reduce:animate-none', className)}
    />
  );
}

function Block({ block, writing }: { block: DraftBlock; writing: boolean }) {
  const caret = writing ? <LiveCaret /> : null;
  if (block.heading && block.scores) {
    return (
      <div className="pt-2 first:pt-0">
        <CategoryScore title={<p className="font-semibold text-foreground">{block.heading}{caret}</p>} {...block.scores} />
      </div>
    );
  }
  if (block.heading) {
    return <p className="pt-2 font-semibold text-foreground first:pt-0">{block.heading}{caret}</p>;
  }
  return (
    <div>
      {/* Result labels read "Reasoning:" inline; as a heading the colon goes. */}
      {block.label && <h4 className="mb-1 text-sm font-semibold text-muted-foreground">{block.label.replace(/[:：]\s*$/, '')}</h4>}
      {block.items ? (
        <ul className="list-disc space-y-1 pl-5 text-sm leading-6 text-foreground/90">
          {block.items.map((item, index) => (
            <li key={index}>{item}{writing && index === block.items!.length - 1 ? caret : null}</li>
          ))}
        </ul>
      ) : (
        <p className="whitespace-pre-wrap text-sm leading-6 text-foreground/90">{block.text}{caret}</p>
      )}
    </div>
  );
}

/**
 * A tool's answer while the model writes it: the sections written so far,
 * the caret where text is arriving, and the way out. Before any text, the
 * usual run status shows what the request is doing.
 */
export function LiveToolRun({
  label,
  live,
  sections,
  onCancel,
  pose,
  children,
}: {
  label: string;
  live: LiveRunState;
  sections: DraftSection[];
  /** Shown above the sections once there is something to read. */
  children?: ReactNode;
  onCancel?: () => void;
  /** The tool's own owl for the whole run, in place of the phase poses. */
  pose?: OwlPose;
}) {
  const { t } = useTranslation();
  const status = useLivePhaseLabel(live.phase, label);
  const elapsed = useElapsedSeconds();
  const scope = useDebateStore((state) => state.oneOff ? null : state.currentDebateId);
  const startedIn = useDebateStore((state) => state.debates.find((debate) => debate.id === live.startedIn));
  // The student moved to another debate mid-run: its answer is not this debate's.
  if (live.startedIn !== undefined && live.startedIn !== scope) {
    return (
      <ToolRunStatus
        label={startedIn
          ? t('tools.live.elsewhere', { motion: startedIn.motion, defaultValue: 'Still working on “{{motion}}”. The result will be saved there.' })
          : t('tools.live.elsewhereOneOff', 'Still working on your one-off request. The result will be saved to History.')}
        onCancel={onCancel}
        pose={pose}
      />
    );
  }
  // The owl looks things up while researching or checking sources, and has an idea before it writes.
  const sources = live.sources ?? [];
  if (sections.length === 0 && sources.length === 0) {
    return <ToolRunStatus label={status} onCancel={onCancel} pose={pose ?? (live.phase === 'research' || live.phase === 'checking' ? 'skeptical' : 'idea')} />;
  }

  const lastSection = sections.length - 1;
  const lastBlock = (sections[lastSection]?.blocks.length ?? 0) - 1;
  const writing = live.phase === 'writing' && sections.length > 0;
  return (
    <div data-testid="live-draft" className="space-y-4" aria-busy="true">
      <div className="flex items-center gap-3 rounded-lg border-2 border-brand-tint-border bg-brand-tint px-3 py-2.5">
        <OwlAvatar pose={pose ?? (writing ? 'point' : 'idea')} size={36} blink />
        <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 text-sm font-bold text-foreground">
          <span role="status" aria-live="polite">{writing ? t('tools.live.writingLive', 'Writing live') : status}</span>
          <ThinkingDots className="text-primary" />
          {elapsed >= 5 && <span className="ml-2 tabular-nums text-muted-foreground">{t('tools.elapsed', { seconds: elapsed, defaultValue: '{{seconds}}s' })}</span>}
        </p>
        {onCancel && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            {t('common.cancel', 'Cancel')}
          </Button>
        )}
      </div>
      {sources.length > 0 && (
        <ul className="space-y-2 px-1 text-sm motion-safe:animate-in fade-in-0 duration-300" aria-label={t('tools.researchedSources', { total: sources.length, defaultValue: 'Researched sources ({{total}})' })}>
          {sources.map((source) => (
            <li key={source.url}>
              <a href={source.url} target="_blank" rel="noopener noreferrer" className="flex items-baseline gap-2 hover:underline">
                <span className="line-clamp-2 font-medium text-foreground">{source.title}</span>
                <span className="max-w-1/2 shrink-0 break-all text-xs text-muted-foreground">{new URL(source.url).hostname.replace(/^www\./, '')}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {children}
      {sections.map((section, sectionIndex) => (
        <section key={section.id} className="space-y-3 rounded-lg border-2 border-border bg-card p-4 motion-safe:animate-in fade-in-0 slide-in-from-bottom-1 duration-300 sm:p-5" aria-label={section.title}>
          <h3 className="text-base font-extrabold text-heading">{section.title}</h3>
          {section.blocks.map((block, blockIndex) => (
            <Block key={blockIndex} block={block} writing={writing && sectionIndex === lastSection && blockIndex === lastBlock} />
          ))}
        </section>
      ))}
    </div>
  );
}
