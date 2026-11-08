/*
 * The new hire's portal (`/k/<token>`) shows identity documents and personal
 * answers to whoever holds the link. Like a personal fill link, it shares
 * nothing with analytics, session recording, chat, consent prompts or account
 * modals, and its token is scrubbed from every URL Formy reports.
 */
export const EMPLOYEE_PORTAL_ROUTE_RE = /^\/k\/[^/?#]+/i

export function isEmployeePortalPage(path) {
  return EMPLOYEE_PORTAL_ROUTE_RE.test(String(path || ''))
}
