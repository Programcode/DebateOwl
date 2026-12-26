// Only what observability.ts uses. Importing @sentry/react whole also ships its
// feedback form, canvas replay and more, 54 KB compressed for every visitor.
export { browserTracingIntegration, captureException, init, logger, metrics, replayIntegration } from "@sentry/react";
