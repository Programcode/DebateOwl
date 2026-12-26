// The client AI boundary. App code imports AI requests and errors from here only.
export {
  AIError,
  AIAuthError,
  AISubscriptionError,
  AIResponseError,
  TimeoutError,
  AINetworkError,
  AIUnknownError,
  isAIAuthError,
  isAIRateLimitError,
  isAIProviderError,
  isInvalidOutputError,
  isTimeoutError,
  isAISubscriptionError,
  isAIModelRestrictionError,
  mapAIError,
  isBrowserNetworkFailure,
  browserIsOffline,
  privacySafeCauseType,
  offlineAIMessage,
} from './errors';
export {
  REQUEST_TIMEOUT_MS,
  debateContextForRequest,
  refreshDebatesIfMissing,
  withOutputLanguage,
  reportAIFailure,
} from './request';
export type { DiscoveredSource } from './sources';
export type { LiveGeneration, LivePhase } from './live';
export { crossfire, crossfireSignal } from './features/crossfire';
export { generateCase } from './features/generate';
export { attackCase } from './features/attack';
export { brainstorm } from './features/brainstorm';
export { factoids } from './features/factoids';
export { askChat, boundAskMessage, boundAskHistory, isAskMessageWithinBudget } from './features/ask';
export { generateSparringTurn, judgeSparringSession } from './features/sparring';
export { checkSessionQuota, sessionQuotaError, sessionQuotaRemaining } from './features/session-quota';
