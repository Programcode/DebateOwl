// src/pages/GeneratePage.tsx
import { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '@/lib/stores/session-store';
import { useSettingsStore } from '@/lib/stores/settings-store';
import { GenerateForm } from '@/components/features/generate/GenerateForm';
import { GenerateResults } from '@/components/features/generate/GenerateResults';
import { generateCase, isAIAuthError, isAIRateLimitError, isTimeoutError, type DiscoveredSource } from '@/lib/ai/client';
import type { GenerateInput, GenerateOutput } from '@/lib/ai/schemas/generate';
import { mergeCaseSources } from '@debatelab/core/ai/case-view';
import { useToast } from '@/hooks/use-toast';
import { useSubscriptionError } from '@/hooks/use-subscription-error';
import { getUserFacingAIError } from '@/lib/ai/error-display';
import { DailyUsage, SubscriptionErrorModals } from '@/components/features/subscription';
import { caseHasFlowchart, flowchartFromCase } from '@/lib/flowchart';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Check, Save, Target } from 'lucide-react';
import { Owl } from '@/components/brand/Owl';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/layout/PageHeader';
import { ToolRunErrorPanel, isCanceled, toolRunError, useRevealResults, useToolRun } from '@/components/features/tools/tool-run';
import { LiveToolRun } from '@/components/features/tools/live-draft';
import { generateDraftSections } from '@/components/features/tools/live-sections';
import { generateDiscussPrompt, openDiscussion } from '@/components/features/tools/discuss';
import { prefillFromGenerate } from '@/lib/crossfire/prefill';
import { WorkspaceToolScope, useWorkspaceToolScope } from '@/components/features/workspace/WorkspaceToolScope';
import { workspaceRouteState } from '@/lib/workspace/tool-context';
import { activeDebateId, sameMotion, selectCurrentDebate, useDebateStore } from '@/lib/stores/debate-store';
import { publishResult } from '@/lib/debate/record';
import { CurrentDebateStrip } from '@/components/features/debate/CurrentDebateStrip';
import { useDebateMotionGate } from '@/components/features/debate/DebateMotionGate';

/** The request a case answers, kept with it so a section can be written again later. */
function stampCase(result: GenerateOutput, { motion, role, length }: GenerateInput): void {
  if (result.metadata) Object.assign(result.metadata, { generatedAt: new Date().toISOString(), motion, role, length });
}

/** The speaker a case was written for. Cases saved before it was recorded show it by their sections. */
function roleOfCase(result: GenerateOutput, formRole: GenerateInput['role'] | undefined): GenerateInput['role'] {
  if (result.metadata?.role) return result.metadata.role;
  if (result.whyWeWin?.length) return 'conc';
  if (result.reinforce?.length) return 'r2';
  return formRole && formRole !== 'conc' && formRole !== 'r2' ? formRole : 'r1';
}

/** The parts of a new case that replace one section. Throws when it came back without them, so nothing is emptied. */
function regeneratedSection(section: string, next: GenerateOutput): Partial<GenerateOutput> {
  // A new opening replaces an older case's exordio and its framework, burden and definitions.
  const parts: Record<string, { written: boolean; fields: Partial<GenerateOutput> }> = {
    opening: { written: Boolean(next.opening?.hook || next.caseStructure.thesis), fields: { opening: next.opening, exordio: next.exordio, caseStructure: next.caseStructure } },
    contentions: { written: next.contentions.length > 0, fields: { contentions: next.contentions } },
    counters: { written: next.counters.length > 0, fields: { counters: next.counters, predictedOpponentCase: next.predictedOpponentCase } },
    reinforce: { written: Boolean(next.reinforce?.length), fields: { reinforce: next.reinforce } },
    whyWeWin: { written: Boolean(next.whyWeWin?.length), fields: { whyWeWin: next.whyWeWin } },
    closing: { written: Boolean(next.closingLine), fields: { closingLine: next.closingLine } },
  };
  if (!parts[section]?.written) throw new Error(`The new case has no ${section} section`);
  return parts[section].fields;
}

export default function GeneratePage() {
  const workspace = useWorkspaceToolScope('generate');
  const { generateResult, generateLoading, generateRegeneratingSection: regeneratingSection, generateForm, generateResultCaseId, generateResultDebateId, previousCase, showCase, setCaseId, setGenerateLoading, setGenerateRegeneratingSection, saveCurrentCase, setPendingFlowchartData, updateRecordedResult } = useSessionStore(useShallow((state) => ({
    generateResult: state.generateResult,
    generateLoading: state.generateLoading,
    generateRegeneratingSection: state.generateRegeneratingSection,
    generateForm: state.generateForm,
    generateResultCaseId: state.generateResultCaseId,
    generateResultDebateId: state.generateResultDebateId,
    previousCase: state.previousCase,
    showCase: state.showCase,
    setCaseId: state.setCaseId,
    setGenerateLoading: state.setGenerateLoading,
    setGenerateRegeneratingSection: state.setGenerateRegeneratingSection,
    saveCurrentCase: state.saveCurrentCase,
    setPendingFlowchartData: state.setPendingFlowchartData,
    updateRecordedResult: state.updateRecordedResult,
  })));
  const debateGate = useDebateMotionGate({ disabled: Boolean(workspace.context) });
  const { getFeatureConfig } = useSettingsStore();
  const config = getFeatureConfig('generate');
  const { toast } = useToast();
  const navigate = useNavigate();
  const subError = useSubscriptionError('generate');
  const { t } = useTranslation();
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const run = useToolRun('generate');
  const sectionRun = useToolRun('regenerate');
  const results = useRevealResults(Boolean(run.liveState.draft));
  const lastRun = useRef<{ data: GenerateInput; debateId: string | null } | null>(null);
  const [saveTitle, setSaveTitle] = useState('');
  const [discoveredSources, setDiscoveredSources] = useState<DiscoveredSource[]>([]);

  /** Keeps the saved row equal to the case on screen; without it, Save comes back. */
  const updateSavedCase = async (caseId: string, result: GenerateOutput) => {
    try {
      await updateRecordedResult('case', caseId, result);
    } catch (error) {
      console.error('Failed to update the saved case:', error);
      setCaseId(result, null);
      toast({ title: t('debate.recordFailed'), variant: 'destructive' });
    }
  };

  const handleUndo = () => {
    if (!previousCase) return;
    showCase(previousCase);
    // The panel lists the sources of the case that was replaced.
    setDiscoveredSources([]);
    // Undoing a regenerated section changes the same saved case back.
    if (previousCase.caseId && previousCase.caseId === generateResultCaseId) void updateSavedCase(previousCase.caseId, previousCase.result);
    toast({ title: t('generate.undone', 'Reverted'), description: t('generate.undoneDesc', 'Loaded previous generation.') });
  };

  const handleSubmit = (data: GenerateInput) => debateGate.run(data.motion, (target) => void submitGenerate(data, target.debateId));

  const submitGenerate = async (data: GenerateInput, debateId: string | null) => {
    lastRun.current = { data, debateId };
    const startedIn = workspace.context ? undefined : activeDebateId();
    const signal = run.start();
    setGenerateLoading(true);
    try {
      const { result, discoveredSources: sources } = await generateCase(data, config, workspace.context ?? undefined, workspace.context ? undefined : debateId, signal, run.live());
      // A canceled request can still resolve (its last step ignores the signal); never publish it.
      if (signal.aborted) return;
      stampCase(result, data);
      const caseId = await publishResult('case', { title: data.motion, input: data, output: result, debateId, side: data.side }, startedIn, () => {
        setDiscoveredSources(sources);
        showCase({ result, caseId: null, debateId });
      });
      setCaseId(result, caseId);
      await workspace.attach(data, result);
      results.reveal();
    } catch (error) {
      if (isCanceled(error, signal)) return;
      console.error('Failed to generate case:', error);

      // Handle subscription errors with modals
      if (subError.handleSubscriptionError(error)) return;

      if (isAIAuthError(error)) {
        run.setError(toolRunError(t('generate.authRequired'), error));
      } else if (isAIRateLimitError(error)) {
        run.setError(toolRunError(t('rateLimit.title'), error));
      } else if (isTimeoutError(error)) {
        run.setError(toolRunError(t('generate.timeout'), error, t('generate.timeoutDesc')));
      } else {
        run.setError(toolRunError(t('generate.failed'), error));
      }
    } finally {
      setGenerateLoading(false);
    }
  };

  const handleRegenerateSection = (section: string) => {
    if (generateLoading || regeneratingSection) return;
    const motion = generateResult?.metadata?.motion?.trim() || generateForm?.motion;
    if (!motion || !generateResult) {
      toast({ title: t('generate.regenerateUnavailable', 'Cannot regenerate yet'), description: t('generate.regenerateUnavailableDesc', 'Generate a case first, then retry a section.'), variant: 'destructive' });
      return;
    }

    const data: GenerateInput = {
      motion,
      side: generateResult.metadata?.side || generateForm?.side || 'pro',
      format: generateForm?.format || 'custom',
      role: roleOfCase(generateResult, generateForm?.role),
      length: generateResult.metadata?.length ?? generateForm?.length ?? 'standard',
      audience: generateForm?.audience || 'intermediate',
      tone: generateForm?.tone || 'formal',
    };

    // Regenerate against the result's own debate, never whichever is current now.
    const current = selectCurrentDebate(useDebateStore.getState());
    const debateId = generateResultDebateId !== undefined
      ? generateResultDebateId
      : sameMotion(current?.motion, data.motion) ? activeDebateId() : null;
    // One section at a time: each regeneration merges into the result it started from.
    const base = generateResult;
    const signal = sectionRun.start();
    setGenerateRegeneratingSection(section);
    void generateCase(data, config, workspace.context ?? undefined, workspace.context ? undefined : debateId, signal, undefined, { section, current: base, discoveredSources })
      .then(async ({ result: next, discoveredSources: sources }) => {
        // Undo or a new generation replaced the case meanwhile; merging now would revert it.
        if (signal.aborted || useSessionStore.getState().generateResult !== base) return;
        const regenerated = {
          ...base,
          ...regeneratedSection(section, next),
          sources: mergeCaseSources(base.sources, next.sources),
          metadata: next.metadata,
        };
        stampCase(regenerated, data);
        const caseId = useSessionStore.getState().generateResultCaseId;
        showCase({ result: regenerated, caseId, debateId });
        setDiscoveredSources(sources);
        await workspace.attach({ ...data, regeneratedSection: section }, regenerated);
        if (caseId) await updateSavedCase(caseId, regenerated);
        toast({ title: t('generate.regenerated', 'Section regenerated'), description: t('generate.regeneratedDesc', 'The selected section has been refreshed.'), variant: 'success' });
      })
      .catch((error) => {
        if (isCanceled(error, signal)) return;
        // Out of uses: the same dialog as a full generation, not a toast.
        if (subError.handleSubscriptionError(error)) return;
        console.error('Failed to regenerate section:', error);
        toast({ title: t('generate.failed'), description: getUserFacingAIError(error), variant: 'destructive' });
      })
      .finally(() => setGenerateRegeneratingSection(null));
  };

  const handleSave = () => {
    if (!generateResult) return;
    setSaveTitle(generateForm?.motion || generateResult.caseStructure.thesis.slice(0, 50));
    setSaveDialogOpen(true);
  };

  const confirmSave = async () => {
    const title = saveTitle.trim();
    if (!title) return;
    try {
      await saveCurrentCase(title);
      setSaveDialogOpen(false);
      toast({
        title: t('generate.saved'),
        description: t('generate.savedDesc'),
        variant: 'success',
        // The owl celebrates beside the success check, so the meaning never rests on the owl or the colour.
        icon: (
          <span className="flex items-center gap-2">
            <Owl pose="celebrating" size={44} priority className="-my-2" />
            <span className="flex size-8 items-center justify-center rounded-full bg-success-tint text-success-text"><Check className="size-4" strokeWidth={3} /></span>
          </span>
        ),
      });
    } catch (error) {
      console.error('Failed to save case:', error);
      toast({
        title: t('ask.saveFailed', 'Save failed'),
        description: t('generate.saveFailedDesc', 'The case could not be saved. Please try again.'),
        variant: 'destructive',
      });
    }
  };

  const handleDiscuss = () => {
    if (generateResult) openDiscussion(navigate, generateDiscussPrompt(generateResult, t));
  };

  const handlePracticeCrossfire = () => {
    if (!generateResult) return;
    navigate('/app/crossfire', {
      state: {
        ...prefillFromGenerate(generateForm?.motion ?? generateResult.caseStructure.thesis, generateResult),
        ...(workspace.context ? workspaceRouteState(workspace.context) : {}),
      },
    });
  };

  const handleImportFlowchart = () => {
    if (!caseHasFlowchart(generateResult)) {
      toast({ title: t('generate.flowchartImportFailed'), description: t('generate.flowchartNoData'), variant: "destructive" });
      return;
    }
    // The flowchart files its chart in the current debate, so only that debate's case goes there.
    const { oneOff, currentDebateId } = useDebateStore.getState();
    if (!workspace.context && (generateResultDebateId === undefined || generateResultDebateId !== (oneOff ? null : currentDebateId))) {
      toast({ title: t('generate.flowchartImportFailed'), description: t('generate.flowchartOtherDebate'), variant: "destructive" });
      return;
    }

    try {
      setPendingFlowchartData({ data: flowchartFromCase(generateResult, t), saved: null });
      navigate('/app/flowchart');
    } catch (error) {
      console.error('Failed to import flowchart:', error);
      toast({ title: t('generate.flowchartImportFailed'), description: t('generate.flowchartImportFailedDesc'), variant: "destructive" });
    }
  };

  return (
    <>
    <div className="container py-8 px-4">
      <WorkspaceToolScope context={workspace.context} />
      <div className="max-w-6xl mx-auto">
        <PageHeader title={t('nav.generate')} meta={<DailyUsage />} />
        <CurrentDebateStrip side={generateForm?.side} hidden={Boolean(workspace.context)} />

        <div className="grid gap-8 grid-cols-1 lg:grid-cols-[440px_minmax(0,1fr)]">
          {/* Form */}
          <div className="lg:sticky lg:top-24 lg:self-start">
            <GenerateForm onSubmit={handleSubmit} isLoading={generateLoading || regeneratingSection !== null} debatePrefill={!workspace.context} />
          </div>

          {/* Results */}
          <div ref={results.ref} className="scroll-mt-24 wrap-anywhere max-md:scroll-mt-32">
            {run.error && (
              <ToolRunErrorPanel
                error={run.error}
                onRetry={lastRun.current ? () => void submitGenerate(lastRun.current!.data, lastRun.current!.debateId) : undefined}
                onDismiss={run.clearError}
              />
            )}
            {generateLoading ? (
              <LiveToolRun label={t('generate.working', 'Writing your case…')} live={run.liveState} sections={run.liveState.draft ? generateDraftSections(run.liveState.draft, t) : []} onCancel={run.cancel} pose="thinking" />
            ) : generateResult ? (
              <div key="generate-results" id="generate-results" className="space-y-4">
                <GenerateResults
                  result={generateResult}
                  discoveredSources={discoveredSources}
                  onRegenerateSection={handleRegenerateSection}
                  onCancelRegenerate={sectionRun.cancel}
                  regeneratingSection={regeneratingSection}
                  onDiscuss={handleDiscuss}
                  onSave={handleSave}
                  saved={generateResultCaseId !== null}
                  onUndo={previousCase ? handleUndo : undefined}
                  onImportFlowchart={handleImportFlowchart}
                  onPracticeCrossfire={handlePracticeCrossfire}
                />
              </div>
            ) : (
              <EmptyState size="compact-below-lg" icon={Target} pose={run.error ? 'surprised' : 'point'} title={t('generate.emptyTitle')} description={t('generate.emptyDesc')} />
            )}
          </div>
        </div>
      </div>
    </div>

    {debateGate.dialog}
    <SubscriptionErrorModals subError={subError} />
    <Dialog open={saveDialogOpen} onOpenChange={setSaveDialogOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('generate.saveCase', 'Save case')}</DialogTitle>
          <DialogDescription>{t('generate.savePrompt')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="case-title">{t('generate.caseTitle', 'Case title')}</Label>
          <Input id="case-title" value={saveTitle} onChange={(event) => setSaveTitle(event.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && saveTitle.trim()) void confirmSave(); }} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setSaveDialogOpen(false)}>{t('common.cancel', 'Cancel')}</Button>
          <Button onClick={confirmSave} disabled={!saveTitle.trim()}>
            <Save className="h-4 w-4 mr-1" />
            {t('common.save', 'Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
