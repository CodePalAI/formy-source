/**
 * The "נוצר עם Formy" loop: a respondent sees the credit on a free-plan form,
 * follows it to /made-with-formy, and signs up from there.
 *
 * Every badge placement links to the same respondent landing page and tags the
 * visit twice, for two different reports:
 *
 * - `ref=badge_<placement>` is forwarded by the landing page to /register, so
 *   the account's `signup_ref` names the placement that brought it
 *   (SignupRefAttribution, family `badge`).
 * - `utm_source=form`, `utm_medium=badge`, `utm_content=<placement>` and
 *   `utm_campaign=form_<id>` land in first-touch acquisition, which names the
 *   form the visitor came from. The numeric id is already in the public form's
 *   payload; the slug is not used because it is derived from the form title.
 *
 * Paid white-label forms (`no_branding`) never render a badge, and the
 * editor/template/demo previews never do either (`showBranding` in
 * FormModeStrategy).
 */

export const MADE_WITH_FORMY_PATH = '/made-with-formy'

// `content` keeps the utm_content values the footer and the focused button
// already sent, so first-touch history stays comparable across this change.
export const BADGE_PLACEMENTS = Object.freeze({
  footer: Object.freeze({ ref: 'badge_footer', content: 'powered_by_footer' }),
  focused: Object.freeze({ ref: 'badge_focused', content: 'powered_by_btn' }),
  thank_you: Object.freeze({ ref: 'badge_thank_you', content: 'powered_by_thank_you' }),
})

// A landing visit that did not come through a known placement (a shared link,
// a typed URL) still signs up under the badge family.
export const BADGE_LANDING_REF = 'badge_landing'

const BADGE_REFS = new Set([
  ...Object.values(BADGE_PLACEMENTS).map((placement) => placement.ref),
  BADGE_LANDING_REF,
])

const DEFAULT_APP_URL = 'https://formy.co.il'

export function formBadgeCampaign(form) {
  const id = Number(form?.id)
  return Number.isSafeInteger(id) && id > 0 ? `form_${id}` : null
}

/**
 * Absolute URL of the respondent landing page for one placement. Absolute on
 * purpose: the badge also renders inside embeds and on custom domains, where a
 * relative path would resolve against the customer's site.
 */
export function madeWithFormyUrl(appUrl, placement, form = null) {
  const target = BADGE_PLACEMENTS[placement] ?? BADGE_PLACEMENTS.footer
  const base = String(appUrl || DEFAULT_APP_URL).replace(/\/+$/, '')
  const params = new URLSearchParams({
    ref: target.ref,
    utm_source: 'form',
    utm_medium: 'badge',
    utm_content: target.content,
  })
  const campaign = formBadgeCampaign(form)
  if (campaign) params.set('utm_campaign', campaign)
  return `${base}${MADE_WITH_FORMY_PATH}?${params.toString()}`
}

/**
 * The signup ref the landing page forwards to /register: the placement's ref
 * when the query carries a known one, otherwise `badge_landing`. Anything else
 * in the query is ignored rather than forwarded.
 */
export function badgeSignupRef(value) {
  const ref = Array.isArray(value) ? value[0] : value
  return typeof ref === 'string' && BADGE_REFS.has(ref) ? ref : BADGE_LANDING_REF
}

/**
 * Whether the "made with Formy" invitation belongs on this form: a presented
 * form (not an editor/template/demo preview) whose owner has not removed the
 * branding on a paid plan.
 */
export function showsFormyBadge(form, { showBranding = true } = {}) {
  return Boolean(form) && showBranding !== false && !form.no_branding
}
