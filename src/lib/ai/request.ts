import type { ProviderConfig } from './providers/types';
import { useSettingsStore } from '../stores/settings-store';
import { useSessionStore } from '../stores/session-store';
import { activeDebateId, useDebateStore } from '../stores/debate-store';
import { parseDebateContextUsage, useDebateContextStore } from '../stores/debate-context-store';
import { currentDebateContextPlan } from '../debate/context-state';
import { requestSide, type DebateContextRequest } from '../../../supabase/functions/_shared/debate-context';
import { getActiveAccessToken, invokeAuthenticatedFunction, invokeAuthenticatedFunctionWith, supabase } from '@/lib/supabase/client';
import { toast } from '@/hooks/use-toast';
import { captureException, captureProductEvent } from '@/lib/observability';
import { isAppLanguage, type AppLanguage } from '@/lib/languages';
import i18n from '@/i18n';
import type { WorkspaceToolContext } from '@/lib/workspace/tool-context';
import {
  AIError,
  AIAuthError,
  AIResponseError,
  TimeoutError,
  AINetworkError,
  AIUnknownError,
  classifyAIError,
  mapAIError,
  isBrowserNetworkFailure,
  browserIsOffline,
  privacySafeCauseType,
  offlineAIMessage,
} from './errors';
import { parseSourceAssessments } from './sources';
import { utf8ByteLength } from './text';
import { LiveStreamError, readLiveResponse, type LiveGeneration } from './live';
import { recoverRunResult } from './run-recovery';
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import { readEdgeFunctionError } from '@/lib/supabase/edge-function-error';
import { refreshAIUsage } from '@/lib/query-client';
import { aiFailureCode, aiFailureHttpStatus, aiFailureStage, type AIFailureStage } from './failure-reason';
import { captureFirstAISuccess } from '@/lib/activation-events';

// Request timeout in milliseconds (200 seconds)
export const REQUEST_TIMEOUT_MS = 200 * 1000;
const MAX_CLIENT_REQUEST_BODY_BYTES = 190_000;
// The session ids the ai function accepts (parseQuotaSessionKey).
const QUOTA_SESSION_KEY = /^[A-Za-z0-9._:-]{1,128}$/;

export interface AIRequestOptions<T = unknown> {
  includeActiveSources?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  transformResponse?: (data: unknown) => T;
  workspaceContext?: WorkspaceToolContext;
  /** Debate whose material grounds this request; null for one-off work. Defaults to the active debate. */
  debateId?: string | null;
  /**
   * Keep the Review choices after this request. Crossfire and Sparring show
   * Review once before a round, so its choices cover every turn; the request
   * that ends the round leaves this off and clears them.
   */
  keepContextChoices?: boolean;
  /** A voice round: ask for a reply the opponent's voice can perform. */
  voice?: boolean;
  /** Show the answer while the model writes it. */
  live?: LiveGeneration;
  /**
   * The Crossfire round this request belongs to. The server charges a round
   * once, however many turns it takes (Sparring rounds are named by their
   * input's sessionId instead).
   */
  quotaSession?: string;
}

/**
 * The Current Debate context a request sends: IDs and preferences only. The
 * server loads and authorizes the text. One-off and Workspace requests send none.
 */
export function debateContextForRequest(
  feature: Parameters<typeof requestSide>[0],
  input: unknown,
  debateId: string | null,
  options: { includeSources?: boolean; workspace?: boolean } = {},
): DebateContextRequest | undefined {
  if (!debateId || options.workspace) return undefined;
  const record = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
  return currentDebateContextPlan(feature, requestSide(feature, record), debateId, { includeSources: options.includeSources }).request;
}

/**
 * A debate request that comes back 404 means the debate is gone, usually
 * deleted on another device. Reload the list so the app stops using it.
 */
export function refreshDebatesIfMissing(error: unknown, debateContext: DebateContextRequest | undefined): void {
  if (debateContext && error instanceof AIError && error.statusCode === 404) {
    void useDebateStore.getState().hydrate();
  }
}

export function selectedOutputLanguage(): AppLanguage {
  const language = useSettingsStore.getState().outputLanguage;
  return isAppLanguage(language) ? language : 'en';
}

export function withOutputLanguage(input: Record<string, unknown>): Record<string, unknown> {
  return { ...input, language: selectedOutputLanguage() };
}

function waitForAbortable<T>(operation: () => PromiseLike<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new DOMException('The request was canceled.', 'AbortError'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('The request was canceled.', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve().then(operation).then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

// Enable debug logging in development
const DEBUG = import.meta.env.DEV;

interface AIFailureReport {
  error: unknown;
  feature: 'generate' | 'attack' | 'brainstorm' | 'factoids' | 'ask' | 'sparring' | 'crossfire';
  provider: string;
  model: string;
  startTime: number;
  requestId: string;
  streaming?: boolean;
  userInitiatedAbort?: boolean;
  /** How far the request got. A rejected answer always reports `parse`. */
  stage?: AIFailureStage;
}

/** Reports an AI failure without forwarding user-controlled error text. */
export function reportAIFailure(report: AIFailureReport): void {
  const classification = classifyAIError(report.error, report.userInitiatedAbort);
  const durationMs = Math.round(performance.now() - report.startTime);
  const httpStatus = aiFailureHttpStatus(report.error);
  const properties = {
    feature: report.feature,
    streaming: report.streaming ?? false,
    provider: report.provider,
    model: report.model,
    durationMs,
    errorName: classification.errorName,
    statusCode: classification.statusCode,
    // The reason fields the funnel reads. feature, durationMs and statusCode
    // above stay for the insights and Sentry metrics already built on them.
    tool: report.feature,
    error_code: aiFailureCode(report.error, report.userInitiatedAbort),
    stage: aiFailureStage(report.error, report.stage),
    ...(httpStatus === undefined ? {} : { http_status: httpStatus }),
    duration_ms: durationMs,
  };
  captureProductEvent('ai_request_failed', properties);

  if (classification.shouldCaptureException) {
    const safeError = new Error(classification.errorName);
    safeError.name = classification.errorName;
    captureException(safeError, {
      ...properties,
      requestId: report.requestId,
      ...(classification.causeType ? { causeType: classification.causeType } : {}),
    });
  }
}

export async function callSupabaseAI<T = unknown>(
  feature: 'generate' | 'attack' | 'brainstorm' | 'factoids' | 'ask' | 'sparring' | 'crossfire',
  input: unknown,
  config: ProviderConfig,
  options: AIRequestOptions<T> = {},
): Promise<T> {
  const startedAt = Date.now();
  const requestId = `req_${startedAt}_${Math.random().toString(36).slice(2, 8)}`;
  const startTime = performance.now();

  const session = useSessionStore.getState();

  const debateId = options.debateId !== undefined ? options.debateId : activeDebateId();
  // Material never crosses debates, and one-off work uses none of it.
  const debateContext = debateContextForRequest(feature, input, debateId, {
    includeSources: options.includeActiveSources !== false,
    workspace: Boolean(options.workspaceContext),
  });
  // Servers from before Current Debate context read only this field.
  const sourceIds = debateContext?.sourceIds ?? [];

  const provider = 'openrouter';
  captureProductEvent('ai_request_started', {
    feature,
    provider,
    model: config.model,
  });

  // Moves on to `stream` when a streamed answer breaks and to `parse` once the answer is checked.
  let stage: AIFailureStage = 'request';
  const reportFailure = (error: unknown, userInitiatedAbort = false): void => {
    reportAIFailure({
      error,
      feature,
      provider,
      model: config.model,
      startTime,
      requestId,
      streaming: Boolean(options.live),
      userInitiatedAbort,
      stage,
    });
  };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) abortFromCaller();
  else options.signal?.addEventListener('abort', abortFromCaller, { once: true });

  try {
    const accessToken = getActiveAccessToken() ?? (
      await waitForAbortable(() => supabase.auth.getSession(), controller.signal)
    ).data.session?.access_token;

    if (DEBUG) {
      console.log(`[AI Request ${requestId}]`, {
        feature,
        provider,
        model: config.model,
        hasAccessToken: !!accessToken,
        activeSources: sourceIds.length,
      });
    }

    if (!accessToken) {
      throw new AIAuthError(i18n.t('serverErrors.signInRequired'), { requestId });
    }

    const requestBody = {
      feature,
      input,
      provider,
      model: config.model,
      reasoningEffort: config.reasoningEffort ?? 'low',
      sourceIds,
      ...(debateContext ? { debateContext } : {}),
      workspaceContext: options.workspaceContext,
      // Beside `input`, so a server from before voice rounds ignores it.
      ...(options.voice ? { voice: true } : {}),
      // Beside `input` for the same reason: older servers charge per call. An id
      // the server would reject (a round restored from an old draft) is left
      // out, and that round is charged per call.
      ...(options.quotaSession && QUOTA_SESSION_KEY.test(options.quotaSession) ? { quotaSession: options.quotaSession } : {}),
    };

    if (utf8ByteLength(JSON.stringify(requestBody)) > MAX_CLIENT_REQUEST_BODY_BYTES) {
      throw new AIError(i18n.t('serverErrors.requestTooLarge'), { statusCode: 413, requestId });
    }

    const live = options.live;
    let { data, error } = live
      ? await invokeAuthenticatedFunctionWith<Record<string, unknown>>('ai', {
        headers: { Authorization: `Bearer ${accessToken}` },
        // The request id names the run's stored result, so a dropped stream
        // can be recovered below. Servers from before it ignore the field.
        body: { ...requestBody, stream: true, resultKey: requestId },
        signal: controller.signal,
      }, (response) => readLiveResponse<Record<string, unknown>>(response, live, controller.signal))
      : await invokeAuthenticatedFunction<Record<string, unknown>>('ai', {
        headers: { Authorization: `Bearer ${accessToken}` },
        body: requestBody,
        signal: controller.signal,
      });

    // The stream dropped before its answer arrived. The server keeps running
    // while the connection lasts and stores the final result before sending
    // it, so the answer may be waiting even though the browser never got it.
    if (live && error instanceof FunctionsFetchError && error.context instanceof LiveStreamError) stage = 'stream';
    if (live && error instanceof FunctionsFetchError && error.context instanceof LiveStreamError && !browserIsOffline()) {
      const recovered = await recoverRunResult(feature, requestId, startedAt, controller.signal, error.context.reason === 'stalled' ? Infinity : undefined);
      if (recovered && recovered.status >= 200 && recovered.status < 300) {
        captureProductEvent('ai_stream_recovered', { feature, durationMs: Math.round(performance.now() - startTime) });
        data = recovered.body as Record<string, unknown>;
        error = null;
      } else if (recovered) {
        error = new FunctionsHttpError(new Response(JSON.stringify(recovered.body ?? {}), {
          status: recovered.status,
          headers: { 'Content-Type': 'application/json' },
        }));
      } else {
        // Not a request the browser could not send: the stream broke on the way.
        throw error.context.reason === 'unreadable'
          ? new AIResponseError('The streamed answer could not be read', { requestId })
          : new AINetworkError(offlineAIMessage(), { requestId });
      }
    }

    const elapsed = Math.round(performance.now() - startTime);

    // Log response in development
    if (DEBUG) {
      console.log(`[AI Response ${requestId}] ${elapsed}ms`, {
        hasData: !!data,
        hasOutput: !!data?.output,
        hasError: !!error,
        errorMessage: error?.message,
      });
    }

    // Handle Supabase function invoke errors
    if (error) {
      const { body } = await readEdgeFunctionError(error);
      throw mapAIError(error, requestId, provider, config.model, body);
    }

    // Validate response has expected output
    if (!data?.output) {
      throw new AIResponseError('AI response missing output field', { requestId, details: { data } });
    }

    const sourceAssessments = parseSourceAssessments(data.sourceAssessments);
    if (sourceAssessments.length > 0) {
      try {
        await session.applySourceAssessments(sourceAssessments);
      } catch {
        toast({
          title: i18n.t('aiClient.sourceSaveFailed'),
          description: i18n.t('aiClient.sourceAssessmentSaveFailed'),
          variant: 'destructive',
        });
      }
    }

    if (data.meta && typeof data.meta === 'object' && (data.meta as { truncated?: unknown }).truncated === true) {
      toast({
        title: i18n.t('aiClient.inputShortened'),
        description: i18n.t('aiClient.inputShortenedDesc'),
      });
    }

    const responseMeta = data.meta && typeof data.meta === 'object' && !Array.isArray(data.meta)
      ? data.meta as Record<string, unknown>
      : undefined;
    const resolvedModel = typeof responseMeta?.resolvedModel === 'string'
      ? responseMeta.resolvedModel
      : config.model;
    stage = 'parse';
    const response = options.transformResponse ? options.transformResponse(data) : data as T;
    if (debateContext) {
      // Review choices cover one request (or one round); the next starts from the defaults.
      const contextStore = useDebateContextStore.getState();
      contextStore.recordUsage(feature, parseDebateContextUsage(responseMeta?.debateContext));
      if (!options.keepContextChoices) contextStore.resetOverride(feature);
    }
    captureProductEvent('ai_request_succeeded', {
      feature,
      provider,
      model: resolvedModel,
      ...(resolvedModel !== config.model ? { requestedModel: config.model } : {}),
      durationMs: Math.round(performance.now() - startTime),
    });
    captureFirstAISuccess(feature);
    return response;
  } catch (err) {
    // Re-throw our custom errors
    if (err instanceof AIError) {
      refreshDebatesIfMissing(err, debateContext);
      reportFailure(err);
      throw err;
    }

    // Handle abort (our timeout triggered)
    if (options.signal?.aborted) {
      const abortError = options.signal.reason instanceof Error
        ? options.signal.reason
        : new DOMException('The request was canceled.', 'AbortError');
      reportFailure(abortError, true);
      throw abortError;
    }

    if (err instanceof DOMException && err.name === 'AbortError') {
      const timeoutError = new TimeoutError();
      reportFailure(timeoutError);
      throw timeoutError;
    }

    // Wrap unknown errors
    const message = err instanceof Error ? err.message : 'Unknown error occurred';

    // Check if the error message indicates an abort/timeout
    if (message.includes('abort') || message.includes('signal')) {
      const timeoutError = new TimeoutError();
      reportFailure(timeoutError);
      throw timeoutError;
    }

    const wrappedError = isBrowserNetworkFailure(err) || browserIsOffline()
      ? new AINetworkError(offlineAIMessage(), { requestId })
      : new AIUnknownError(i18n.t('aiErrors.unexpected'), { requestId, causeType: privacySafeCauseType(err) });
    reportFailure(wrappedError);
    throw wrappedError;
  } finally {
    clearTimeout(timeoutId);
    options.signal?.removeEventListener('abort', abortFromCaller);
    refreshAIUsage();
  }
}
