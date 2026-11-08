import { translateEnum } from './labels.js'

/**
 * First-touch attribution, shared by every surface that shows where a user
 * came from: the users table, the detail panel, and the analytics breakdowns.
 *
 * The point of putting it here is that attribution is *navigable*. A channel,
 * a campaign, a referring domain or a landing page is never just a label —
 * each one is a cohort, and an operator reading one always ends up wanting the
 * users behind it. Every surface therefore builds the same route into the
 * users tab from the same place, so a value shown in analytics and the same
 * value shown in a table row lead to exactly the same filtered list.
 */

/**
 * Every channel, in the order every report and filter lists them. Kept in
 * lockstep with `AcquisitionChannel::ALL` on the API, which pins it with
 * `test/unit/ai-assistant-sources-wiring.test.ts`.
 */
export const ACQUISITION_CHANNELS = ['organic', 'ai_assistant', 'paid', 'social', 'referral', 'email', 'direct']

/**
 * The value an attribution filter uses to mean "rows with nothing here".
 *
 * Kept in lockstep with `UserController::ATTRIBUTION_NONE`. Analytics labels a
 * blank bucket this way, and that label is a link into the users list, so the
 * string has to survive the round trip and mean the same thing at both ends.
 */
export const ATTRIBUTION_NONE = '(none)'

const CHANNEL_COLORS = {
  organic: 'success',
  // Blue rather than referral's cyan: the AI-assistant rows are the ones an
  // operator most needs to tell apart from the referrals they used to sit in.
  ai_assistant: 'info',
  paid: 'primary',
  social: 'info',
  email: 'warning',
  referral: 'secondary',
  direct: 'neutral',
}

export function channelColor(key) {
  return CHANNEL_COLORS[key] || 'neutral'
}

/**
 * @param {(key: string) => string} t  vue-i18n's translate function.
 * @param {unknown} key  The channel token from the API.
 */
export function channelLabel(t, key) {
  return ACQUISITION_CHANNELS.includes(key)
    ? t(`admin.backoffice.channels.${key}`)
    : translateEnum(t, 'admin.backoffice.channels.', key, t('admin.backoffice.channels.unknown'))
}

/**
 * The attribution filter keys the users list understands, in the order they
 * read as a sentence: which channel, from what source, under what campaign,
 * off which page.
 */
export const ATTRIBUTION_KEYS = ['channel', 'source', 'medium', 'campaign', 'referrer', 'landing', 'self_source']

/**
 * A route into the users tab filtered to one attribution value.
 *
 * Returns null for a value that cannot narrow anything, so a caller can render
 * a plain label rather than a link that would land on an unfiltered list —
 * which reads as a broken filter rather than as "there was nothing to filter
 * by".
 *
 * The landing page is deliberately stripped of its query string: landing URLs
 * carry the very parameters that attributed them, so linking the full URL
 * would build a cohort of exactly one person. The server matches this as a
 * prefix, so the path is the useful unit.
 */
export function attributionRoute(key, value) {
  if (!ATTRIBUTION_KEYS.includes(key)) return null

  const raw = value === null || value === undefined ? '' : String(value).trim()
  if (!raw) return null

  if (key === 'channel' && !ACQUISITION_CHANNELS.includes(raw)) return null

  return { path: '/admin/users', query: { [key]: key === 'landing' ? landingPrefix(raw) : raw } }
}

/**
 * The part of a landing URL that identifies the *page*, with any query string
 * and fragment dropped. Left as-is when it is not parsable as a URL, since a
 * bare path is already the thing we want.
 */
export function landingPrefix(value) {
  const raw = String(value || '').trim()
  if (!raw) return ''

  const cut = raw.search(/[?#]/)

  return cut === -1 ? raw : raw.slice(0, cut)
}

/**
 * A landing URL shortened to what an operator reads it by. The origin is
 * noise — every landing page is on our own site — and the query string is the
 * attribution that is already spelled out beside it.
 */
export function landingDisplay(value) {
  const stripped = landingPrefix(value)
  if (!stripped) return ''

  try {
    return new URL(stripped).pathname || '/'
  } catch {
    return stripped
  }
}

/**
 * Whether a user carries any first-touch attribution at all.
 *
 * Accounts created before capture shipped have an entirely empty object rather
 * than a missing one, so "is there anything to show" cannot be answered by a
 * truthiness check on `acquisition`.
 */
export function hasAttribution(user) {
  const acquisition = user?.acquisition || {}

  return ATTRIBUTION_FIELDS.some((field) => acquisition[field]) || Boolean(user?.signup_source)
}

const ATTRIBUTION_FIELDS = [
  'channel',
  'source',
  'medium',
  'campaign',
  'landing_page',
  'referrer_domain',
  'referrer',
  'search_term',
  'content',
  'gclid',
  'fbclid',
]
