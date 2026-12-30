import {
  CrossfireConfigSchema,
  CrossfireDebriefSchema,
  CrossfireSetupConfigSchema,
  CrossfireStateSchema,
  CrossfireTurnSchema,
  CrossfireTurnSignalSchema,
  type CrossfireDebrief,
  type CrossfirePrefill,
  type CrossfireState,
  type CrossfireSetupConfig,
  type CrossfireTurn,
  type CrossfireTurnSignal,
} from './schemas';

export type CrossfireAction =
  | { type: 'config-patched'; patch: Partial<CrossfireSetupConfig> }
  | { type: 'voice-toggled'; voice: boolean }
  | { type: 'session-started'; sessionId: string; now: number }
  | { type: 'user-turn-submitted'; turn: CrossfireTurn; expectedReply: 'question' | 'answer' }
  | { type: 'ai-turn-received'; turn: CrossfireTurn; signal?: CrossfireTurnSignal }
  | { type: 'signal-received'; signal: CrossfireTurnSignal }
  | {
    type: 'request-failed';
    expectedReply: 'question' | 'answer';
    errorKind: 'timeout' | 'response' | 'request';
    message: string;
  }
  | { type: 'request-retried' }
  | { type: 'session-ended'; now: number; reason: 'manual' | 'timer' }
  | {
    type: 'debrief-failed';
    errorKind: 'timeout' | 'response' | 'request';
    message: string;
  }
  | { type: 'debrief-retried' }
  | { type: 'debrief-received'; debrief: CrossfireDebrief }
  | { type: 'state-restored'; state: CrossfireState }
  | { type: 'session-reset'; prefill?: CrossfirePrefill };

const DEFAULT_CONFIG: CrossfireSetupConfig = {
  resolution: '',
  argument: '',
  mode: 'question-ai',
  style: 'cooperative',
  durationSeconds: 180,
  useSourceLibrary: false,
  seedQuestions: [],
};

export function createCrossfireSetupState(prefill?: CrossfirePrefill): CrossfireState {
  return {
    phase: 'setup',
    config: {
      ...DEFAULT_CONFIG,
      resolution: prefill?.resolution ?? '',
      argument: prefill?.argument ?? '',
      seedQuestions: prefill?.seedQuestions ?? [],
    },
  };
}

/** When the round's clock stopped to wait for the opponent, or null while it runs. */
export function waitingSince(state: Extract<CrossfireState, { phase: 'active' }>): number | null {
  if (state.request.status === 'idle') return null;
  return state.turns.at(-1)?.createdAt ?? state.startedAt;
}

function appendTurn(turns: CrossfireTurn[], turn: CrossfireTurn): CrossfireTurn[] | null {
  const parsed = CrossfireTurnSchema.safeParse(turn);
  if (!parsed.success) return null;
  if (turns.some((existing) => existing.id === parsed.data.id)) return null;
  if (parsed.data.sequence !== turns.length + 1) return null;
  return [...turns, parsed.data];
}

function attachSignal(turns: CrossfireTurn[], value: CrossfireTurnSignal): CrossfireTurn[] | null {
  const signal = CrossfireTurnSignalSchema.safeParse(value);
  if (!signal.success) return null;
  const targetIndex = turns.findIndex((turn) => turn.id === signal.data.answerTurnId && turn.kind === 'answer');
  if (targetIndex < 0) return null;
  const target = CrossfireTurnSchema.safeParse({ ...turns[targetIndex], signal: signal.data });
  if (!target.success) return null;
  return turns.map((turn, index) => index === targetIndex ? target.data : turn);
}

export function crossfireReducer(state: CrossfireState, action: CrossfireAction): CrossfireState {
  switch (action.type) {
    case 'config-patched': {
      if (state.phase !== 'setup') return state;
      const config = CrossfireSetupConfigSchema.safeParse({ ...state.config, ...action.patch });
      return config.success ? { ...state, config: config.data } : state;
    }
    case 'voice-toggled':
      return state.phase === 'setup' ? { ...state, voice: action.voice } : state;
    case 'session-started': {
      if (state.phase !== 'setup') return state;
      const config = CrossfireConfigSchema.safeParse(state.config);
      if (!config.success) return state;
      return {
        phase: 'active',
        sessionId: action.sessionId,
        config: config.data,
        turns: [],
        startedAt: action.now,
        endsAt: action.now + config.data.durationSeconds * 1_000,
        request: config.data.mode === 'ai-questions-user'
          ? { status: 'pending', expectedReply: 'question' }
          : { status: 'idle' },
        ...(state.voice ? { voice: true } : {}),
      };
    }
    case 'user-turn-submitted': {
      if (state.phase !== 'active' || state.request.status !== 'idle') return state;
      const expectedKind = state.config.mode === 'question-ai' ? 'question' : 'answer';
      const expectedReply = state.config.mode === 'question-ai' ? 'answer' : 'question';
      if (action.turn.speaker !== 'user' || action.turn.kind !== expectedKind || action.expectedReply !== expectedReply) {
        return state;
      }
      const turns = appendTurn(state.turns, action.turn);
      if (!turns) return state;
      return {
        ...state,
        turns,
        request: { status: 'pending', expectedReply },
      };
    }
    case 'ai-turn-received': {
      if (state.phase !== 'active' || state.request.status !== 'pending') return state;
      if (action.turn.speaker !== 'ai' || action.turn.kind !== state.request.expectedReply) return state;
      let turns = appendTurn(state.turns, action.turn);
      if (!turns) return state;
      if (action.signal) {
        turns = attachSignal(turns, action.signal);
        if (!turns) return state;
      }
      // Time spent waiting for the opponent, retries included, is not the student's.
      const waited = Math.max(0, action.turn.createdAt - (waitingSince(state) ?? action.turn.createdAt));
      return { ...state, turns, endsAt: state.endsAt + waited, request: { status: 'idle' } };
    }
    case 'signal-received': {
      if (state.phase === 'setup') return state;
      const turns = attachSignal(state.turns, action.signal);
      return turns ? { ...state, turns } : state;
    }
    case 'request-failed': {
      if (state.phase !== 'active' || state.request.status !== 'pending') return state;
      if (action.expectedReply !== state.request.expectedReply) return state;
      return {
        ...state,
        request: {
          status: 'failed',
          expectedReply: action.expectedReply,
          errorKind: action.errorKind,
          message: action.message.slice(0, 1_000),
        },
      };
    }
    case 'request-retried': {
      if (state.phase !== 'active' || state.request.status !== 'failed') return state;
      return {
        ...state,
        request: { status: 'pending', expectedReply: state.request.expectedReply },
      };
    }
    case 'session-ended': {
      if (state.phase !== 'active' || state.turns.length === 0) return state;
      return {
        phase: 'debriefing',
        sessionId: state.sessionId,
        config: state.config,
        turns: state.turns,
        startedAt: state.startedAt,
        endedAt: action.now,
        endedReason: action.reason,
        requestStatus: 'pending',
        ...(state.voice ? { voice: true } : {}),
      };
    }
    case 'debrief-failed': {
      if (state.phase !== 'debriefing' || state.requestStatus !== 'pending') return state;
      return {
        ...state,
        requestStatus: 'failed',
        errorKind: action.errorKind,
        errorMessage: action.message.slice(0, 1_000),
      };
    }
    case 'debrief-retried': {
      if (state.phase !== 'debriefing' || state.requestStatus !== 'failed') return state;
      const { errorKind: _errorKind, errorMessage: _errorMessage, ...rest } = state;
      return { ...rest, requestStatus: 'pending' };
    }
    case 'debrief-received': {
      if (state.phase !== 'debriefing' || state.requestStatus !== 'pending') return state;
      const debrief = CrossfireDebriefSchema.safeParse(action.debrief);
      if (!debrief.success) return state;
      return {
        phase: 'complete',
        sessionId: state.sessionId,
        config: state.config,
        turns: state.turns,
        startedAt: state.startedAt,
        endedAt: state.endedAt,
        endedReason: state.endedReason,
        debrief: debrief.data,
        ...(state.voice ? { voice: true } : {}),
      };
    }
    case 'state-restored': {
      const restored = CrossfireStateSchema.safeParse(action.state);
      return restored.success ? restored.data : createCrossfireSetupState();
    }
    case 'session-reset':
      return createCrossfireSetupState(action.prefill);
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

export function expectedUserTurnKind(state: CrossfireState): 'question' | 'answer' | null {
  if (state.phase !== 'active' || state.request.status !== 'idle') return null;
  if (state.config.mode === 'question-ai') return 'question';
  const latest = state.turns.at(-1);
  return latest?.speaker === 'ai' && latest.kind === 'question' ? 'answer' : null;
}

export function canEndCrossfireSession(state: CrossfireState): boolean {
  return state.phase === 'active';
}
