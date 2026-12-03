// Sentry browser payload budget.
//
// This is a *delivery* concern, not just a cost one. @sentry/browser's
// makeFetchTransport only sets `keepalive` on the outgoing request while the
// in-flight body stays under 60,000 bytes — a hard limit in the fetch spec:
//
//   keepalive: pendingBodySize <= 60000 && pendingCount < 15
//
// Without `keepalive`, an event sent while the user is navigating away is
// cancelled by the browser. The SDK records that as a `network_error`
// client-discard and the event is lost before it ever reaches Sentry.
//
// Measured on a real production event (SecurityError, formy.co.il): the
// breadcrumb trail alone was 63.4 KB across 84 breadcrumbs, i.e. it blew the
// budget by itself. Over that week errors were discarded roughly 8x more often
// than they were accepted, while transactions — which are small — flowed fine.

// Keeps the trail useful for debugging while leaving headroom under the 60 KB
// keepalive budget for the exception, request, tags and contexts.
export const MAX_BREADCRUMBS = 30

// Console messages are the single largest contributor because an unhandled
// error is usually *also* logged to the console, repeating a stack trace we
// already send in full.
export const MAX_CONSOLE_MESSAGE_LENGTH = 500

// Breadcrumbs the SDK adds whenever it captures something. They duplicate data
// Sentry already stores as its own event, so they cost payload without adding
// context. Categories come from @sentry/browser's breadcrumbs integration:
//   category: `sentry.${event.type === 'transaction' ? 'transaction' : 'event'}`
const REDUNDANT_CATEGORIES = new Set(['sentry.event', 'sentry.transaction'])

// Returns the breadcrumb to record, or `null` to drop it (the contract Sentry's
// `beforeBreadcrumb` hook expects). Mutating a copy keeps the caller's object
// intact, which matters because the SDK reuses breadcrumb objects internally.
export const trimBreadcrumb = (breadcrumb) => {
  if (!breadcrumb || typeof breadcrumb !== 'object') return breadcrumb ?? null
  if (REDUNDANT_CATEGORIES.has(breadcrumb.category)) return null

  if (
    breadcrumb.category === 'console' &&
    typeof breadcrumb.message === 'string' &&
    breadcrumb.message.length > MAX_CONSOLE_MESSAGE_LENGTH
  ) {
    return {
      ...breadcrumb,
      message: `${breadcrumb.message.slice(0, MAX_CONSOLE_MESSAGE_LENGTH)}…`,
    }
  }

  return breadcrumb
}
