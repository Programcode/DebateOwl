import { useCallback, useRef, useState, type Dispatch } from 'react';
import { AIResponseError, crossfire, crossfireSignal, isTimeoutError } from '@/lib/ai/client';
import { getUserFacingAIError } from '@/lib/ai/error-display';
import { aiFailureRecovery } from '@/lib/ai/failure-reason';
import type { ProviderConfig } from '@/lib/ai/providers/types';
import { useDebateContextStore } from '@/lib/stores/debate-context-store';
import { createCrossfireSetupState, type CrossfireAction } from '@/lib/crossfire/reducer';
import {
  CrossfirePrefillSchema,
  type CrossfireConfig,
  type CrossfirePrefill,
  type CrossfireState,
  type CrossfireTurn,
} from '@/lib/crossfire/schemas';
import { loadCrossfireDraft } from '@/lib/crossfire/storage';
import type { LiveRunState } from '@/components/features/tools/tool-run';
import type { AppLanguage } from '@/lib/languages';
import type { WorkspaceToolContext } from '@/lib/workspace/tool-context';
import { readableLiveText } from '@/lib/voice/live-text';
import { opponentVoice } from '@/lib/voice/opponent-voice';

export const setupPrefill = ({ resolution, argument, seedQuestions }: CrossfireConfig): CrossfirePrefill =>
  ({ resolution, argument, seedQuestions });

export function routePrefill(value: unknown): CrossfirePrefill | undefined {
  const input = value && typeof value === 'object'
    ? (({ argument, resolution, seedQuestions, source }) => ({ argument, resolution, seedQuestions, source }))(value as Record<string, unknown>)
    : value;
  const parsed = CrossfirePrefillSchema.safeParse(input);
  return parsed.success ? parsed.data : undefined;
}

export function restoreCrossfireState(
  userId: string | undefined,
  prefill: CrossfirePrefill | undefined,
  fresh = false,
  resumed?: CrossfireState,
): CrossfireState {
  const restored = resumed ?? (userId ? loadCrossfireDraft(userId) : null);
  if (fresh && prefill) return createCrossfireSetupState(prefill);
  if (restored?.phase === 'active') {
    return restored.request.status === 'pending'
      ? { ...restored, request: { status: 'failed', expectedReply: restored.request.expectedReply, errorKind: 'request', message: 'crossfire.interruptedRequest' } }
      : restored;
  }
  if (restored?.phase === 'debriefing') {
    return restored.requestStatus === 'pending'
      ? { ...restored, requestStatus: 'failed', errorKind: 'request', errorMessage: 'crossfire.interruptedDebrief' }
      : restored;
  }
  return createCrossfireSetupState(prefill ?? (restored?.phase === 'setup' ? setupPrefill(restored.config) : undefined));
}

export const nextTurn = (sequence: number, speaker: 'user' | 'ai', kind: 'question' | 'answer', text: string): CrossfireTurn =>
  ({ id: `T${sequence}`, sequence, speaker, kind, text: text.trim(), createdAt: Date.now() });

function classifyError(error: unknown): { kind: 'timeout' | 'response' | 'request'; message: string } {
  const kind = isTimeoutError(error) ? 'timeout' : error instanceof AIResponseError ? 'response' : 'request';
  return { kind, message: getUserFacingAIError(error) };
}

interface CrossfireRunnerOptions {
  dispatch: Dispatch<CrossfireAction>;
  modelConfig: ProviderConfig;
  workspaceContext: WorkspaceToolContext | null;
  roundDebateId: (resolution: string) => string | null;
  voiceActive: boolean;
  voiceLanguage: AppLanguage;
  handleSubscriptionError: (error: unknown) => boolean;
}

export function useCrossfireRunner({
  dispatch,
  modelConfig,
  workspaceContext,
  roundDebateId,
  voiceActive,
  voiceLanguage,
  handleSubscriptionError,
}: CrossfireRunnerOptions) {
  const requestRef = useRef<AbortController | null>(null);
  const signalRequestsRef = useRef(new Set<AbortController>());
  // The opponent's turn and the debrief as the model writes them.
  const [liveReply, setLiveReply] = useState('');
  const [liveDebrief, setLiveDebrief] = useState<LiveRunState>({});
  // The failed turn or debrief was a refused session: Sign in again replaces Retry.
  const [signInRequired, setSignInRequired] = useState(false);

  const abortCurrent = useCallback(() => { requestRef.current?.abort(); }, []);
  const abortAll = useCallback(() => {
    requestRef.current?.abort();
    signalRequestsRef.current.forEach((controller) => controller.abort());
    signalRequestsRef.current.clear();
  }, []);

  const beginRequest = useCallback((snapshot: Extract<CrossfireState, { phase: 'active' | 'debriefing' }>) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    return {
      controller,
      owns: () => requestRef.current === controller && !controller.signal.aborted,
      options: {
        signal: controller.signal,
        workspaceContext: workspaceContext ?? undefined,
        debateId: workspaceContext ? undefined : roundDebateId(snapshot.config.resolution),
        quotaSession: snapshot.sessionId,
      },
    };
  }, [roundDebateId, workspaceContext]);

  const runNextTurn = useCallback(async (
    snapshot: Extract<CrossfireState, { phase: 'active' }>,
    expectedReply: 'question' | 'answer',
  ) => {
    const { controller, owns, options } = beginRequest(snapshot);
    setLiveReply('');
    try {
      const result = await crossfire(
        { operation: 'next-turn', config: snapshot.config, transcript: snapshot.turns, expectedReply },
        modelConfig,
        {
          ...options,
          voice: voiceActive,
          live: { onDraft: (draft) => { if (owns()) setLiveReply(typeof draft.text === 'string' ? readableLiveText(draft.text) : ''); } },
        },
      );
      if (controller.signal.aborted) return;
      if (!('type' in result)) {
        setSignInRequired(false);
        dispatch({ type: 'request-failed', expectedReply, errorKind: 'response', message: 'crossfire.invalidResponseDesc' });
        return;
      }
      dispatch({ type: 'ai-turn-received', turn: nextTurn(snapshot.turns.length + 1, 'ai', result.type, result.text) });
      if (voiceActive) opponentVoice.speak({ feature: 'crossfire', text: result.text, voice: result.voice, language: voiceLanguage });
      if (result.signalToken) {
        const signalController = new AbortController();
        signalRequestsRef.current.add(signalController);
        void crossfireSignal(
          { config: snapshot.config, transcript: snapshot.turns, reply: { type: result.type, text: result.text }, signalToken: result.signalToken },
          modelConfig,
          { signal: signalController.signal },
        )
          .then((signal) => { if (signal && !signalController.signal.aborted) dispatch({ type: 'signal-received', signal }); })
          .catch((): void => {})
          .finally(() => signalRequestsRef.current.delete(signalController));
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      // Out of requests or not allowed this model: the same dialog every tool uses.
      if (handleSubscriptionError(error) && snapshot.turns.length === 0) {
        // Nothing was exchanged, so the round never really started: no clock, back to setup.
        opponentVoice.stop();
        useDebateContextStore.getState().resetOverride('crossfire');
        dispatch({ type: 'session-reset', prefill: setupPrefill(snapshot.config) });
        return;
      }
      const classified = classifyError(error);
      setSignInRequired(aiFailureRecovery(error) === 'sign_in');
      dispatch({ type: 'request-failed', expectedReply, errorKind: classified.kind, message: classified.message });
    } finally {
      if (requestRef.current === controller) setLiveReply('');
    }
  }, [beginRequest, dispatch, handleSubscriptionError, modelConfig, voiceActive, voiceLanguage]);

  const runDebrief = useCallback(async (snapshot: Extract<CrossfireState, { phase: 'debriefing' }>) => {
    const { controller, owns, options } = beginRequest(snapshot);
    setLiveDebrief({});
    try {
      const result = await crossfire(
        { operation: 'debrief', config: snapshot.config, transcript: snapshot.turns },
        modelConfig,
        { ...options, live: { onDraft: (draft) => { if (owns()) setLiveDebrief({ phase: 'writing', draft }); } } },
      );
      if (controller.signal.aborted) return;
      if ('type' in result) {
        setSignInRequired(false);
        dispatch({ type: 'debrief-failed', errorKind: 'response', message: 'crossfire.invalidDebriefResponseDesc' });
        return;
      }
      dispatch({ type: 'debrief-received', debrief: result });
    } catch (error) {
      if (controller.signal.aborted) return;
      // The same limit dialog as a turn; the inline error stays so the debrief can be retried.
      handleSubscriptionError(error);
      const classified = classifyError(error);
      setSignInRequired(aiFailureRecovery(error) === 'sign_in');
      dispatch({ type: 'debrief-failed', errorKind: classified.kind, message: classified.message });
    } finally {
      if (requestRef.current === controller) setLiveDebrief({});
    }
  }, [beginRequest, dispatch, handleSubscriptionError, modelConfig]);

  return { liveReply, liveDebrief, signInRequired, abortCurrent, abortAll, runNextTurn, runDebrief };
}
