import { toDate } from './time.js'

/**
 * "Is this person on the site right now?"
 *
 * The console's last-seen column answers *when* somebody was last around; this
 * answers *whether they are around*, which is a different question and the one
 * an operator watching the list is actually asking.
 *
 * Two independent signals feed it, and neither is sufficient alone:
 *
 *  - `last_present_at` — a real human moved: pointer, key, scroll or touch in
 *    a visible, focused tab. Pinged at most once a minute by
 *    `plugins/presence.client.js`. The stronger evidence, but it goes quiet
 *    for somebody reading without touching anything, and it never fires at all
 *    when the plugin is blocked or the client is automated.
 *  - `last_seen_at` — an API request arrived, written at most once a minute by
 *    `TrackUserActivity`. Weaker (an open tab making a background call is not
 *    a person) but it survives everything the ping does not.
 *
 * We take the freshest of the two. Deliberately not the "prefer presence, fall
 * back only when it has never been recorded" rule that
 * `RecoveryStateResolver::isActiveNow()` uses: that asymmetry is right for
 * deciding whether to *withhold an email* — where a false "they're busy" is
 * cheap and a false "they've gone" is not — but on a dashboard it would paint
 * somebody grey while they are demonstrably clicking around with a blocked
 * heartbeat. Taking the maximum cannot produce a false offline; the worst it
 * can do is hold a dot green for a few extra minutes.
 *
 * Both writers skip impersonated sessions, so an operator reading an account
 * can never make that account look online.
 */

/**
 * How recent the freshest signal must be to count as online.
 *
 * Five minutes, against writers that both refresh once a minute: long enough
 * to absorb a dropped ping, a paused background tab or a slow request without
 * flickering, short enough that the dot means "now" rather than "recently".
 */
export const ONLINE_WINDOW_MS = 5 * 60 * 1000

/**
 * The most recent credible sign of life, whichever signal carried it.
 *
 * @param {{ last_present_at?: string|number|Date|null, last_seen_at?: string|number|Date|null }|null|undefined} user
 * @returns {Date|null} null when the account has never reported either.
 */
export function lastActivityAt(user) {
  const present = toDate(user?.last_present_at)
  const seen = toDate(user?.last_seen_at)

  if (!present) return seen
  if (!seen) return present

  return present.getTime() >= seen.getTime() ? present : seen
}

/**
 * Whether to render this user as online.
 *
 * An account with no signals at all is offline, never "unknown": absence of
 * evidence is the most common state on this table (every account that predates
 * the columns) and showing it as online would make the indicator meaningless.
 *
 * @param {object|null|undefined} user
 * @param {number} [now] Milliseconds, so callers can pass the shared console
 *   clock rather than each reading `Date.now()` at a slightly different moment.
 */
export function isOnline(user, now = Date.now()) {
  const last = lastActivityAt(user)
  if (!last) return false

  const age = now - last.getTime()

  // A signal from the future is a clock-skew artefact — the server's clock, the
  // viewer's, or a row that arrived between ticks of the shared one. Treating
  // it as online is the honest reading; treating it as "older than the window"
  // would flip a genuinely active user grey.
  return age < ONLINE_WINDOW_MS
}

/**
 * The page this account has open right now, or null.
 *
 * `current_page` comes from the page heartbeat every signed-in tab sends once a
 * minute while visible (`plugins/page-activity.client.js`). The API already
 * drops beats older than the online window, but the row can sit on screen
 * between polls, so freshness is re-checked here against the console clock —
 * the same window as the dot, so a grey dot never sits beside a "current" page.
 *
 * @param {{ current_page?: { path?: string, last_seen_at?: string|null }|null }|null|undefined} user
 * @param {number} [now]
 * @returns {{ path: string, route: string|null, started_at: string|null, last_seen_at: string|null }|null}
 */
export function currentPage(user, now = Date.now()) {
  const page = user?.current_page
  if (!page || typeof page.path !== 'string' || !page.path) return null

  const seen = toDate(page.last_seen_at)
  if (!seen || now - seen.getTime() >= ONLINE_WINDOW_MS) return null

  return page
}
