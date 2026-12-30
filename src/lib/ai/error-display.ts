import i18n from '@/i18n';
import { AIError, AIProviderError, AIResponseError, isAIModelRestrictionError, isAINetworkError, isAIRateLimitError, isAISubscriptionError, isTimeoutError } from './errors';
import { subscriptionLimitMessage } from './limit-message';

function providerLabel(message: string): string {
  if (/openai/i.test(message)) return 'OpenAI';
  if (/anthropic|claude/i.test(message)) return 'Anthropic';
  if (/google|gemini/i.test(message)) return 'Google';
  return i18n.t('aiErrors.genericProvider', 'AI provider');
}

/** The limit dialog's explanation, also used where a page shows the error inline. */
export { subscriptionLimitMessage };

export function getUserFacingAIError(error: unknown): string {
  const message = describeAIError(error);
  // The server gave the request back, so say so: a failed run costs nothing.
  return error instanceof AIError && error.notCharged ? `${message} ${i18n.t('aiErrors.notCharged')}` : message;
}

function describeAIError(error: unknown): string {
  if (isAINetworkError(error)) return i18n.t('aiErrors.offline');
  if (isAISubscriptionError(error)) return subscriptionLimitMessage(error);
  if (isTimeoutError(error)) return i18n.t('aiErrors.timeout');
  if (isAIRateLimitError(error)) return i18n.t('aiErrors.rateLimited');
  // Which check the answer failed is for us, not for the student.
  if (error instanceof AIResponseError) return i18n.t('aiErrors.invalidOutput');
  // The server's reason is English only; the Pro dialog explains the rest.
  if (isAIModelRestrictionError(error)) return i18n.t('modelModal.restrictedDesc');

  if (error instanceof AIProviderError || (error instanceof Error && error.name === 'AIProviderError')) {
    const normalized = error.message.toLowerCase();

    if (
      normalized.includes('overloaded') ||
      normalized.includes('temporarily unavailable') ||
      normalized.includes('service unavailable') ||
      normalized.includes('503')
    ) {
      return i18n.t('aiErrors.unavailable', { provider: providerLabel(error.message), defaultValue: '{{provider}} is temporarily unavailable. Try again in a minute.' });
    }

    return i18n.t('aiErrors.unexpectedProvider', 'The AI provider returned an unexpected error. Try again in a minute.');
  }

  // An AIError from here on carries the server's text for a known code. Anything else is a bug's own words.
  return error instanceof AIError ? error.message : i18n.t('aiErrors.unexpected');
}
