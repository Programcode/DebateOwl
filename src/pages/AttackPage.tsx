// src/pages/AttackPage.tsx
import { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { History, Swords } from 'lucide-react';
import { useSessionStore } from '@/lib/stores/session-store';
import { useSettingsStore } from '@/lib/stores/settings-store';
import { useTranslation } from 'react-i18next';
import { AttackForm } from '@/components/features/attack/AttackForm';
import { AttackResults } from '@/components/features/attack/AttackResults';
import { attackCase, type DiscoveredSource } from '@/lib/ai/client';
import { useSubscriptionError } from '@/hooks/use-subscription-error';
import { DailyUsage, SubscriptionErrorModals } from '@/components/features/subscription';
import type { AttackInput, AttackOutput } from '@/lib/ai/schemas/attack';
import { useSaveResult } from '@/components/features/tools/result-actions';
import { useNavigate } from 'react-router-dom';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/layout/PageHeader';
import { ToolRunErrorPanel, isCanceled, toolRunError, useRevealResults, useToolRun } from '@/components/features/tools/tool-run';
import { LiveToolRun } from '@/components/features/tools/live-draft';
import { attackDraftSections } from '@/components/features/tools/live-sections';
import { attackDiscussPrompt, openDiscussion } from '@/components/features/tools/discuss';
import { prefillFromAttack } from '@/lib/crossfire/prefill';
import { WorkspaceToolScope, useWorkspaceToolScope } from '@/components/features/workspace/WorkspaceToolScope';
import { workspaceRouteState } from '@/lib/workspace/tool-context';
import { publishResult } from '@/lib/debate/record';
import { CurrentDebateStrip } from '@/components/features/debate/CurrentDebateStrip';
import { activeDebateId, useDebateStore } from '@/lib/stores/debate-store';

const critiqueTitle = (critique: AttackOutput, text: string) => (critique.overallAssessment?.summary || text || 'Attack').slice(0, 80);

export default function AttackPage() {
  const workspace = useWorkspaceToolScope('attack');
  const { attackResult, attackLoading, attackForm, showResult, setAttackLoading } = useSessionStore(useShallow((state) => ({
    attackResult: state.attackResult,
    attackLoading: state.attackLoading,
    attackForm: state.attackForm,
    showResult: state.showResult,
    setAttackLoading: state.setAttackLoading,
  })));
  const { getFeatureConfig } = useSettingsStore();
  const config = getFeatureConfig('attack');
  const run = useToolRun('attack');
  const results = useRevealResults(Boolean(run.liveState.sources?.length || run.liveState.draft));
  const lastInput = useRef<AttackInput | null>(null);
  const navigate = useNavigate();
  const subError = useSubscriptionError('attack');
  const { t } = useTranslation();
  const [discoveredSources, setDiscoveredSources] = useState<DiscoveredSource[]>([]);
  // The text the critique on screen was written for. A critique restored with the page
  // belongs to the text restored with it.
  const critiquedText = useRef<string | null>(attackResult ? attackForm?.caseText ?? null : null);
  // The critique that a later run, for different text, failed or was refused to replace.
  const [staleCritique, setStaleCritique] = useState<object | null>(null);
  // Only that exact critique is labelled; one reopened from History is not.
  const motion = useDebateStore((state) => state.oneOff ? undefined : state.debates.find((debate) => debate.id === state.currentDebateId)?.motion);
  const { saved, saving, save } = useSaveResult('attack', () => attackResult && { input: {}, output: attackResult });
  const critiqueIsStale = staleCritique !== null && staleCritique === attackResult;

  const handleSubmit = async (data: AttackInput) => {
    lastInput.current = data;
    // Attack critiques pasted text, not a motion, so it follows the Current Debate directly.
    const debateId = workspace.context ? null : activeDebateId();
    const signal = run.start();
    setAttackLoading(true);
    try {
      const { result, discoveredSources } = await attackCase(data, config, workspace.context ?? undefined, workspace.context ? undefined : debateId, signal, run.live());
      // A canceled request can still resolve (its last step ignores the signal); never publish it.
      if (signal.aborted) return;
      await publishResult('attack', { title: critiqueTitle(result, data.caseText), input: data, output: result, debateId, side: debateId ? 'neutral' : null }, workspace.context ? undefined : debateId, () => {
        setDiscoveredSources(discoveredSources);
        showResult('attack', result, { debateId, side: debateId ? 'neutral' : null });
        critiquedText.current = data.caseText;
        setStaleCritique(null);
      });
      await workspace.attach(data, result);
      results.reveal();
    } catch (error) {
      const shown = useSessionStore.getState().attackResult;
      setStaleCritique(shown && critiquedText.current !== null && data.caseText !== critiquedText.current ? shown : null);
      if (isCanceled(error, signal)) return;
      console.error('Failed to attack case:', error);
      if (!subError.handleSubscriptionError(error)) {
        run.setError(toolRunError(t('attack.failed'), error));
      }
    } finally {
      setAttackLoading(false);
    }
  };

  const handleDiscuss = () => {
    if (attackResult) openDiscussion(navigate, attackDiscussPrompt(attackResult, t));
  };

  const handlePracticeCrossfire = () => {
    if (!attackResult) return;
    navigate('/app/crossfire', {
      state: {
        ...prefillFromAttack(attackForm?.caseText ?? '', attackResult),
        ...(workspace.context ? workspaceRouteState(workspace.context) : {}),
      },
    });
  };

  return (
    <div className="container py-8 px-4">
      <WorkspaceToolScope context={workspace.context} />
      <div className="max-w-6xl mx-auto">
        <PageHeader title={t('nav.attack')} meta={<DailyUsage />} />
        <CurrentDebateStrip hidden={Boolean(workspace.context)} />

        <div className="grid gap-8 lg:grid-cols-[400px_minmax(0,1fr)]">
          {/* Form */}
          <div className="lg:sticky lg:top-24 lg:self-start">
            <AttackForm onSubmit={handleSubmit} isLoading={attackLoading} debateContext={!workspace.context} />
          </div>

          {/* Results */}
          <div ref={results.ref} className="scroll-mt-24 wrap-anywhere max-md:scroll-mt-32">
            {run.error && (
              <ToolRunErrorPanel
                error={run.error}
                onRetry={lastInput.current ? () => void handleSubmit(lastInput.current!) : undefined}
                onDismiss={run.clearError}
              />
            )}
            {attackLoading ? (
              <LiveToolRun label={t('attack.working', 'Reviewing your case…')} live={run.liveState} sections={run.liveState.draft ? attackDraftSections(run.liveState.draft, t) : []} onCancel={run.cancel} />
            ) : attackResult ? (
              <div key="attack-results">
                {critiqueIsStale && (
                  <div className="mb-4 flex items-start gap-2 rounded-lg border border-dashed border-border bg-muted/40 px-3 py-2 text-sm" data-testid="attack-stale-critique">
                    <History className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <p>
                      <span className="font-medium text-foreground">{t('attack.previousCritique', 'Critique of your previous argument')}</span>
                      <span className="block text-muted-foreground">{t('attack.previousCritiqueDesc', 'Your latest version was not reviewed, so this critique may not match the text in the form.')}</span>
                    </p>
                  </div>
                )}
                <AttackResults
                  result={attackResult}
                  motion={motion}
                  discoveredSources={discoveredSources}
                  onDiscuss={handleDiscuss}
                  onSave={() => void save(critiqueTitle(attackResult, attackForm?.caseText ?? ''))}
                  saved={saved}
                  saving={saving}
                  onPracticeCrossfire={handlePracticeCrossfire}
                />
              </div>
            ) : (
              <EmptyState size="compact-below-lg" icon={Swords} title={t('attack.emptyTitle')} description={t('attack.emptyDesc')} />
            )}
          </div>
        </div>
      </div>

      <SubscriptionErrorModals subError={subError} />
    </div>
  );
}
