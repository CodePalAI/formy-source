// The marker that says "no one asked for this page in particular — work out
// where this account should start". It exists because the two places that need
// that answer cannot compute it: the server redirect from `/` sees an auth
// cookie and nothing else, and the login response carries no user record. Both
// hand the question to `middleware/03.default-entry.global.js`, which runs
// after the user query is populated and can answer it honestly.
//
// It is a URL marker rather than a state flag so that it survives a full
// document navigation, and it is stripped on arrival so it never becomes a
// shareable link or a second history entry.
export const DEFAULT_ENTRY_QUERY = 'entry'
export const DEFAULT_ENTRY_MARKER = 'default'

/**
 * Where an authenticated person belongs when they have not asked for anything
 * in particular.
 *
 * An account with no forms is taken straight to creation: the dashboard has
 * nothing to show it, and "create your first form" as an empty state one click
 * away from the same destination is a step that only exists to be clicked.
 *
 * `hasForms` must be positively known to send someone into creation. Unknown
 * resolves to the dashboard, which is wrong for at most one navigation and
 * recoverable without noticing — where the opposite mistake drops a user with
 * twenty forms into a wizard and makes the app look like it has forgotten them.
 */
export function resolveDefaultAuthenticatedDestination({ hasForms = null } = {}) {
  return hasForms === false ? { name: 'forms-create' } : { name: 'home' }
}

/**
 * The destination to send someone to when the account state is not available
 * yet — the dashboard, carrying the question along to be resolved on arrival.
 */
export function defaultEntryDestination() {
  return { name: 'home', query: { [DEFAULT_ENTRY_QUERY]: DEFAULT_ENTRY_MARKER } }
}
