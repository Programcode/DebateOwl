import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertCircle, BookOpen, Send } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { OwlLoader } from '@/components/ui/loading-spinner';
import { Textarea } from '@/components/ui/textarea';
import { canEndCrossfireSession, crossfireReducer, expectedUserTurnKind, waitingSince } from '@/lib/crossfire/reducer';
import { CrossfireConfigSchema, CrossfireStateSchema, MAX_CROSSFIRE_TURN_CHARS, type CrossfireState } from '@/lib/crossfire/schemas';
import { clearCrossfireDraft, saveCrossfireDraft } from '@/lib/crossfire/storage';
import { useSessionStore } from '@/lib/stores/session-store';
import { useSettingsStore } from '@/lib/stores/settings-store';
import { useDebateContextStore } from '@/lib/stores/debate-context-store';
import { activeDebateId, sameMotion, selectCurrentDebate, useDebateStore } from '@/lib/stores/debate-store';
import { useAuth } from '@/lib/supabase/AuthProvider';
import { cn } from '@/lib/utils';
import { SaveResultAction, useSaveResult } from '@/components/features/tools/result-actions';
import { WorkspaceToolScope, useWorkspaceToolScope } from '@/components/features/workspace/WorkspaceToolScope';
import { CurrentDebateStrip, useDebateMotionPrefill } from '@/components/features/debate/CurrentDebateStrip';
import { useDebateMotionGate } from '@/components/features/debate/DebateMotionGate';
import { saveWorkspaceArtifact } from '@/lib/workspace/practice-client';
import { createArtifactSaveQueue } from '@/lib/workspace/artifact-save-queue';
import { useSpeechCapture } from '@/hooks/use-speech-capture';
import { isAppLanguage } from '@/lib/languages';
import { OpponentVoiceBar } from '@/components/features/voice/OpponentVoiceBar';
import { VoiceMicControl } from '@/components/features/voice/VoiceMicControl';
import { useVoiceAvailability } from '@/lib/voice/availability';
import { measureDelivery } from '@/lib/voice/delivery';
import { opponentVoice } from '@/lib/voice/opponent-voice';
import { useSubscriptionError } from '@/hooks/use-subscription-error';
import { useSessionQuota } from '@/hooks/use-session-quota';
import { PageHeader } from '@/components/layout/PageHeader';
import { DailyUsage, SubscriptionErrorModals } from '@/components/features/subscription';
import { CrossfireSetupForm } from '@/components/features/crossfire/CrossfireSetupForm';
import {
  CrossfireActiveStatus,
  CrossfireClock,
  CrossfireDebriefingCard,
  CrossfireDebriefView,
  CrossfireTranscript,
} from '@/components/features/crossfire/CrossfireViews';
import {
  nextTurn,
  restoreCrossfireState,
  routePrefill,
  setupPrefill,
  useCrossfireRunner,
} from '@/components/features/crossfire/use-crossfire-runner';

const SESSION_ID_PREFIX = 'crossfire';

export default function CrossfirePage() {
  const workspace = useWorkspaceToolScope('crossfire');
  const { t } = useTranslation();
  const { user } = useAuth();
  const subError = useSubscriptionError('crossfire');
  const { handleSubscriptionError } = subError;
  const location = useLocation();
  const navigate = useNavigate();
  const workspaceLaunch = (location.state as { workspaceLaunch?: unknown } | null)?.workspaceLaunch === true;
  const workspaceArtifact = CrossfireStateSchema.safeParse((location.state as { workspaceArtifact?: unknown } | null)?.workspaceArtifact).data;
  const importedPrefill = useMemo(() => routePrefill(location.state), [location.state]);
  const [state, dispatch] = useReducer(
    crossfireReducer,
    undefined,
    () => restoreCrossfireState(user?.id, importedPrefill, workspaceLaunch, workspaceArtifact),
  );

  useEffect(() => {
    if ((!workspaceLaunch && !workspaceArtifact) || !workspace.context) return;
    navigate(location.pathname, { replace: true, state: { workspaceContext: workspace.context } });
  }, [location.pathname, navigate, workspace.context, workspaceArtifact, workspaceLaunch]);

  const previousPhaseRef = useRef(state.phase);
  const phaseChanged = previousPhaseRef.current !== state.phase;
  useEffect(() => { previousPhaseRef.current = state.phase; }, [state.phase]);
  const stateMotionClass = phaseChanged ? 'motion-swap' : undefined;

  const [draftTurn, setDraftTurn] = useState('');
  // Mirrors of the latest draft and state for the spoken path, which awaits
  // the recogniser's last words before it submits.
  const draftTurnRef = useRef('');
  const setDraft = useCallback((value: string) => {
    draftTurnRef.current = value;
    setDraftTurn(value);
  }, []);
  const stateRef = useRef(state);
  stateRef.current = state;
  const [formError, setFormError] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [stateOwnerId, setStateOwnerId] = useState(user?.id);
  const artifactRequestIdRef = useRef(workspace.context?.requestId ?? crypto.randomUUID());
  // Autosaves fire on every change; the queue keeps an older one from landing last.
  const [saveArtifact] = useState(() => createArtifactSaveQueue(saveWorkspaceArtifact));
  const debateGate = useDebateMotionGate({ disabled: Boolean(workspace.context) });
  // Debate chosen when the round started; undefined after a reload.
  const debateTargetRef = useRef<string | null | undefined>(undefined);
  // After a reload, a restored round belongs to the Current Debate only when the
  // motions match; otherwise it runs one-off so another debate's sources stay out.
  const roundDebateId = useCallback((resolution: string): string | null => {
    if (debateTargetRef.current !== undefined) return debateTargetRef.current;
    const current = selectCurrentDebate(useDebateStore.getState());
    return sameMotion(current?.motion, resolution) ? activeDebateId() : null;
  }, []);
  useDebateMotionPrefill(
    () => (state.phase === 'setup' ? state.config.resolution : undefined),
    (resolution) => dispatch({ type: 'config-patched', patch: { resolution } }),
    Boolean(workspace.context) || state.phase !== 'setup',
  );

  const { getFeatureConfig, outputLanguage } = useSettingsStore();
  const modelConfig = getFeatureConfig('ask');
  // A round costs one use however many turns it takes; the setup says so.
  const sessionQuota = useSessionQuota('crossfire', modelConfig, state.phase === 'setup');
  const [checkingQuota, setCheckingQuota] = useState(false);
  // Names the latest Start; a newer Start, leaving the page, or switching
  // accounts makes an earlier one that is still checking quota stale.
  const startRequestRef = useRef(0);
  const voiceLanguage = isAppLanguage(outputLanguage) ? outputLanguage : 'en';
  const voiceAvailability = useVoiceAvailability();
  // A voice round falls back to typing when the microphone is lost.
  const voiceActive = Boolean(state.voice) && voiceAvailability.available && !workspace.context;
  const capture = useSpeechCapture(voiceLanguage, (text) => {
    const draft = draftTurnRef.current;
    setDraft(`${draft}${draft && !/\s$/.test(draft) ? ' ' : ''}${text}`.slice(0, MAX_CROSSFIRE_TURN_CHARS));
  });
  const { listening, stop: stopCapture, cancel: cancelCapture } = capture;
  // A take belongs to one round of one account. Anything said but not sent
  // is dropped when the round or the account changes.
  const captureScope = `${stateOwnerId ?? ''}:${state.phase === 'setup' ? 'setup' : state.sessionId}`;
  useEffect(() => cancelCapture, [cancelCapture, captureScope]);

  const runner = useCrossfireRunner({
    dispatch,
    modelConfig,
    workspaceContext: workspace.context,
    roundDebateId,
    voiceActive,
    voiceLanguage,
    handleSubscriptionError,
  });
  const { abortAll, abortCurrent, runNextTurn, runDebrief } = runner;

  useEffect(() => () => {
    startRequestRef.current += 1;
    abortAll();
    opponentVoice.stop();
  }, [abortAll]);

  useEffect(() => {
    if (stateOwnerId === user?.id) return;
    startRequestRef.current += 1;
    setCheckingQuota(false);
    abortAll();
    dispatch({ type: 'state-restored', state: restoreCrossfireState(user?.id, undefined) });
    setStateOwnerId(user?.id);
    setDraft('');
    setFormError('');
  }, [abortAll, setDraft, stateOwnerId, user?.id]);

  useEffect(() => {
    if (!user?.id || stateOwnerId !== user.id) return;
    const saved = saveCrossfireDraft(user.id, state);
    setStorageError(!saved && state.phase !== 'complete');
  }, [state, stateOwnerId, user?.id]);

  useEffect(() => {
    if (!workspace.context) return;
    saveArtifact({
      documentEpoch: workspace.context.documentEpoch,
      documentId: workspace.context.documentId,
      inputSnapshot: state.phase === 'setup' ? state.config : { config: state.config },
      outputSnapshot: state.phase === 'complete' ? state : undefined,
      progress: state,
      requestId: artifactRequestIdRef.current,
      status: state.phase === 'complete' ? 'complete' : 'progress',
      tool: 'crossfire',
      workspaceId: workspace.context.workspaceId,
    });
  }, [saveArtifact, state, workspace.context]);

  // A round that finishes on this page is recorded in its debate once.
  const recordedPhaseRef = useRef(state.phase);
  const { saved: roundSaved, saving: savingRound, save: saveRound } = useSaveResult('crossfire', () => (state.phase === 'complete' ? {
    input: state.config,
    output: { turns: state.turns, debrief: state.debrief, endedReason: state.endedReason },
  } : null));
  useEffect(() => {
    const finishedHere = recordedPhaseRef.current === 'debriefing' && state.phase === 'complete';
    recordedPhaseRef.current = state.phase;
    if (!finishedHere || state.phase !== 'complete' || workspace.context) return;
    const debateId = roundDebateId(state.config.resolution);
    useSessionStore.getState().setResultPlace('crossfire', { id: null, debateId, side: debateId ? 'neutral' : null });
    if (debateId) void saveRound(state.config.resolution, true);
  }, [roundDebateId, saveRound, state, workspace.context]);

  const endSession = useCallback((reason: 'manual' | 'timer') => {
    if (state.phase !== 'active') return;
    abortCurrent();
    opponentVoice.stop();
    let round: CrossfireState = state;
    // What the student was still typing when time ran out counts as their last turn.
    const kind = reason === 'timer' ? expectedUserTurnKind(state) : null;
    const typed = draftTurnRef.current.trim().slice(0, MAX_CROSSFIRE_TURN_CHARS);
    if (kind && typed) {
      const lastTurn = {
        type: 'user-turn-submitted' as const,
        turn: nextTurn(state.turns.length + 1, 'user', kind, typed),
        expectedReply: kind === 'question' ? 'answer' as const : 'question' as const,
      };
      round = crossfireReducer(state, lastTurn);
      dispatch(lastTurn);
      setDraft('');
    }
    if (round.phase !== 'active' || round.turns.length === 0) {
      useDebateContextStore.getState().resetOverride('crossfire');
      dispatch({ type: 'session-reset', prefill: setupPrefill(state.config) });
      // Ending by hand before any exchange just leaves; only the clock running out needs explaining.
      setFormError(reason === 'timer' ? t('crossfire.debriefEmptyDesc') : '');
      return;
    }
    const next = crossfireReducer(round, { type: 'session-ended', now: Date.now(), reason });
    dispatch({ type: 'session-ended', now: next.phase === 'debriefing' ? next.endedAt : Date.now(), reason });
    if (next.phase === 'debriefing') void runDebrief(next);
  }, [abortCurrent, runDebrief, setDraft, state, t]);

  const beginSession = async (debateId: string | null) => {
    // The round starts from the setup as it was when Start was pressed, with
    // the debate chosen for that motion.
    const target = stateRef.current;
    if (target.phase !== 'setup') return;
    const startRequest = startRequestRef.current + 1;
    startRequestRef.current = startRequest;
    // Check today's quota before the clock starts, so a round the server
    // would refuse never starts. An unknown answer does not block.
    setCheckingQuota(true);
    const refusal = await sessionQuota.checkBeforeStart();
    if (startRequestRef.current !== startRequest) return;
    setCheckingQuota(false);
    if (refusal) {
      handleSubscriptionError(refusal);
      return;
    }
    // Edited, restarted, or restored while the check ran: this Start is stale.
    if (stateRef.current !== target) return;
    debateTargetRef.current = debateId;
    artifactRequestIdRef.current = crypto.randomUUID();
    opponentVoice.beginRound();
    const action = { type: 'session-started' as const, sessionId: `${SESSION_ID_PREFIX}-${Date.now()}`, now: Date.now() };
    const next = crossfireReducer(target, action);
    dispatch(action);
    if (next.phase === 'active' && next.request.status === 'pending') void runNextTurn(next, next.request.expectedReply);
  };

  const startSession = () => {
    if (state.phase !== 'setup') return;
    const parsed = CrossfireConfigSchema.safeParse(state.config);
    if (!parsed.success) {
      setFormError(t('crossfire.validationError', 'Enter a resolution and argument before starting.'));
      return;
    }
    setFormError('');
    debateGate.run(parsed.data.resolution, (target) => void beginSession(target.debateId));
  };

  const submitTurn = async () => {
    // A spoken turn waits for the recogniser's last words, so read the
    // freshest draft and state afterwards rather than this render's copies.
    // Stopping also withdraws a start that is still waiting for permission.
    if (listening) await stopCapture();
    else void stopCapture();
    const current = stateRef.current;
    if (current.phase !== 'active') return;
    const kind = expectedUserTurnKind(current);
    const text = draftTurnRef.current.trim();
    if (!kind || !text || text.length > MAX_CROSSFIRE_TURN_CHARS) return;
    const expectedReply: 'question' | 'answer' = kind === 'question' ? 'answer' : 'question';
    const delivery = voiceActive ? measureDelivery(capture.getTake(), voiceLanguage) : null;
    capture.resetTake();
    const action = {
      type: 'user-turn-submitted' as const,
      turn: { ...nextTurn(current.turns.length + 1, 'user', kind, text), ...(delivery ? { delivery } : {}) },
      expectedReply,
    };
    const next = crossfireReducer(current, action);
    dispatch(action);
    setDraft('');
    if (next.phase === 'active') void runNextTurn(next, expectedReply);
  };

  const startSpeaking = () => {
    // Speaking over the opponent ends its audio.
    opponentVoice.stop();
    void capture.start();
  };

  // The microphone closes when it is no longer the student's turn.
  const awaitingUserTurn = expectedUserTurnKind(state) !== null;
  useEffect(() => { if (!awaitingUserTurn) void stopCapture(); }, [awaitingUserTurn, stopCapture]);

  const retryTurn = () => {
    if (state.phase !== 'active' || state.request.status !== 'failed') return;
    const expectedReply = state.request.expectedReply;
    const next = crossfireReducer(state, { type: 'request-retried' });
    dispatch({ type: 'request-retried' });
    if (next.phase === 'active') void runNextTurn(next, expectedReply);
  };

  const retryDebrief = () => {
    if (state.phase !== 'debriefing' || state.requestStatus !== 'failed') return;
    const next = crossfireReducer(state, { type: 'debrief-retried' });
    dispatch({ type: 'debrief-retried' });
    if (next.phase === 'debriefing') void runDebrief(next);
  };

  const restart = () => {
    abortAll();
    opponentVoice.stop();
    if (user?.id) clearCrossfireDraft(user.id);
    // The round is over, so its Review choices go with it.
    useDebateContextStore.getState().resetOverride('crossfire');
    artifactRequestIdRef.current = crypto.randomUUID();
    dispatch({ type: 'session-reset' });
    setDraft('');
    setFormError('');
  };

  if (stateOwnerId !== user?.id) {
    return (
      <div className="container flex min-h-[60vh] items-center justify-center px-4 py-8">
        <OwlLoader message={t('crossfire.loading')} />
      </div>
    );
  }

  if (state.phase === 'setup') {
    return (
      <div className={cn(stateMotionClass, 'container px-4 py-8')}>
        <WorkspaceToolScope context={workspace.context} />
        <div className="mx-auto max-w-6xl space-y-6">
          <PageHeader className="mb-0" title={t('crossfire.title')} meta={<DailyUsage />} />
          <CurrentDebateStrip hidden={Boolean(workspace.context)} />
          {debateGate.dialog}
          <SubscriptionErrorModals subError={subError} />

          {(formError || storageError) && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>{t('crossfire.error')}</AlertTitle>
              <AlertDescription>{formError || t('crossfire.storageError', 'This browser could not save the unfinished session locally.')}</AlertDescription>
            </Alert>
          )}

          {importedPrefill?.source && (
            <Alert>
              <BookOpen className="h-4 w-4" />
              <AlertTitle>{importedPrefill.source === 'generate' ? t('crossfire.importFromGenerate') : t('crossfire.importFromAttack')}</AlertTitle>
              <AlertDescription>
                {importedPrefill.source === 'generate' ? t('crossfire.importGenerateDesc') : t('crossfire.importAttackDesc')}
              </AlertDescription>
            </Alert>
          )}

          <CrossfireSetupForm
            state={state}
            dispatch={dispatch}
            inWorkspace={Boolean(workspace.context)}
            checkingQuota={checkingQuota}
            sessionQuota={sessionQuota}
            onStart={startSession}
          />
        </div>
      </div>
    );
  }

  if (state.phase === 'complete') {
    return (
      <div className={cn(stateMotionClass, 'container px-4 py-8')}>
        <WorkspaceToolScope context={workspace.context} />
        <div className="mx-auto max-w-6xl space-y-10">
          <CrossfireDebriefView
            debrief={state.debrief}
            turns={state.turns}
            onRestart={restart}
            saveAction={workspace.context ? undefined : (
              <SaveResultAction saved={roundSaved} disabled={savingRound} onSave={() => void saveRound(state.config.resolution)} />
            )}
          />
          <CrossfireTranscript turns={state.turns} />
        </div>
      </div>
    );
  }

  if (state.phase === 'debriefing') {
    return (
      <div className={cn(stateMotionClass, 'container px-4 py-8')}>
        <WorkspaceToolScope context={workspace.context} />
        <div className="mx-auto max-w-6xl space-y-6">
          <CrossfireTranscript turns={state.turns} />
          <CrossfireDebriefingCard state={state} liveDebrief={runner.liveDebrief} signInRequired={runner.signInRequired} onRetry={retryDebrief} />
          <SubscriptionErrorModals subError={subError} />
        </div>
      </div>
    );
  }

  const inputKind = expectedUserTurnKind(state);
  // The composer stays open while the AI works, so the next turn can be drafted; only sending waits.
  const composerKind = inputKind ?? (state.config.mode === 'question-ai' ? 'question' : state.turns.length > 0 ? 'answer' : null);
  return (
    <div className={cn(stateMotionClass, 'container px-4 py-6 md:py-8')}>
      <WorkspaceToolScope context={workspace.context} />
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-col gap-4 border-b border-border/70 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Badge variant="outline">{state.config.mode === 'question-ai' ? t('crossfire.modeQuestionAi') : t('crossfire.modeAiQuestionsUser')}</Badge>
              <Badge variant="secondary">{t(`crossfire.style${state.config.style[0].toUpperCase()}${state.config.style.slice(1)}`)}</Badge>
            </div>
            <h1 className="mt-3 font-display text-2xl font-[600] tracking-[-0.015em] text-heading">{t('crossfire.title')}</h1>
            <p className="mt-1 max-w-3xl wrap-break-word text-sm text-muted-foreground">{state.config.resolution}</p>
          </div>
          <div className="flex items-center gap-3">
            <CrossfireClock endsAt={state.endsAt} stoppedAt={waitingSince(state)} onExpire={() => endSession('timer')} />
            <Button data-testid="end-crossfire" variant="outline" disabled={!canEndCrossfireSession(state)} onClick={() => endSession('manual')}>
              {t('crossfire.endSession')}
            </Button>
          </div>
        </header>

        <CrossfireTranscript turns={state.turns} live />

        {state.voice && !workspace.context && !voiceAvailability.available && (
          <p data-testid="voice-unavailable" className="text-xs leading-5 text-muted-foreground">
            {voiceAvailability.reason === 'denied' ? t('voiceRound.unavailable.denied') : t('voiceRound.unavailable.unsupported')}
          </p>
        )}
        {voiceActive && <OpponentVoiceBar />}

        <CrossfireActiveStatus
          request={state.request}
          nextTurnNumber={state.turns.length + 1}
          liveReply={runner.liveReply}
          signInRequired={runner.signInRequired}
          onRetry={retryTurn}
        />

        {composerKind && (
          <Card>
            <CardContent className="space-y-3 p-4 sm:p-5">
              <Label htmlFor="crossfire-input">{composerKind === 'question' ? t('crossfire.questionLabel') : t('crossfire.answerLabel')}</Label>
              {voiceActive && <VoiceMicControl capture={capture} onStart={startSpeaking} onStop={() => void stopCapture()} />}
              <Textarea
                id="crossfire-input"
                data-testid="crossfire-input"
                value={draftTurn}
                maxLength={MAX_CROSSFIRE_TURN_CHARS}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void submitTurn();
                  }
                }}
                placeholder={voiceActive ? t('voiceRound.mic.draftPlaceholder') : composerKind === 'question' ? t('crossfire.questionPlaceholder') : t('crossfire.answerPlaceholder')}
                className="min-h-28 resize-y"
              />
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-xs text-muted-foreground">{t('crossfire.charactersRemaining', { count: MAX_CROSSFIRE_TURN_CHARS - draftTurn.length })}</span>
                <Button data-testid="submit-turn" onClick={() => void submitTurn()} disabled={!inputKind || (!draftTurn.trim() && !listening)}>
                  <Send className="mr-2 h-4 w-4" />
                  {composerKind === 'question' ? t('crossfire.submitQuestion') : t('crossfire.submitAnswer')}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
      <SubscriptionErrorModals subError={subError} />
    </div>
  );
}
