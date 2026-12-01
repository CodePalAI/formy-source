import { normalizeSignupRef } from './signup-ref'

// The ref a template detail page (`/templates/<slug>`) puts on its own CTAs
// when the visitor arrived without an internal ref, e.g. straight from search.
// Mirrored in TemplateSourceAttribution::REFS on the API.
export const TEMPLATE_DETAIL_REF = 'templates_detail'

const TEMPLATE_REFS = new Set([
  'compare_google_forms', 'compare_google-forms', 'compare_jotform', 'compare_typeform',
  'compare_tally', 'compare_hub', 'home_templates_cta', 'home_contact_cta', 'welcome',
  'compare_tofsy', 'compare_easy2sign', 'compare_2sign', 'compare_iforms',
  'features_send_for_signature', 'features_send_for_signature_final',
  'features_quote_acceptance', 'features_quote_acceptance_final',
  'compare_microsoft-forms',
  'tools_signature_maker',
  'tools_price_quote_generator',
  'forms_create_intent',
  'templates_form101_season',
  'ai_confirmation',
  // TEMPLATE_DETAIL_REF, spelled out because the API parity test reads these literals.
  'templates_detail',
  // The dashboard template suggestions, shown when a search finds none of the workspace forms.
  'dashboard_search',
])

// The homepage starters and its template shelf give every template its own
// ref (`home_start_<slug>`, `home_templates_<slug>`, the slug's hyphens as
// underscores), so they are matched by shape rather than listed one by one.
// Mirrored by TemplateSourceAttribution::HOME_REF_PATTERN on the API.
export const HOME_TEMPLATE_REF_PATTERN = /^home_(?:start|templates)_[a-z0-9]+(?:_[a-z0-9]+)*$/
// The length `users.signup_ref` stores; a longer ref would be cut server-side.
export const HOME_TEMPLATE_REF_MAX_LENGTH = 96

export function normalizeTemplateRef(value) {
  if (typeof value !== 'string') return null
  if (TEMPLATE_REFS.has(value)) return value
  return value.length <= HOME_TEMPLATE_REF_MAX_LENGTH && HOME_TEMPLATE_REF_PATTERN.test(value) ? value : null
}

/**
 * The stable per-template ref a homepage surface puts on its CTA.
 * @param {'start'|'templates'} surface
 * @param {string} slug a public template slug
 * @returns {string|null}
 */
export function homeTemplateRef(surface, slug) {
  if (!['start', 'templates'].includes(surface) || !normalizeTemplateSlug(slug)) return null
  return normalizeTemplateRef(`home_${surface}_${slug.replace(/-/g, '_')}`)
}

export function normalizeTemplateSlug(value) {
  return typeof value === 'string' && value.length <= 160 && value === value.trim() && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
    ? value : null
}

export function normalizeCheckoutPlan(value) {
  return ['lite', 'basic', 'pro'].includes(value) ? value : null
}

export function buildAuthIntention(value) {
  if (typeof value !== 'string' || value.length > 2048) return null
  // The browser never sends a fragment, so the server's path has none; parsing
  // it into the last query value would make the client disagree with the
  // server about the template or plan.
  value = value.split('#')[0]
  const queryIndex = value.indexOf('?')
  const path = queryIndex === -1 ? value : value.slice(0, queryIndex)
  if (!['/login', '/register', '/setup'].includes(path)) return null
  const input = new URLSearchParams(queryIndex === -1 ? '' : value.slice(queryIndex + 1))
  const single = key => input.getAll(key).length === 1 ? input.get(key) : null
  const output = new URLSearchParams()
  const template = normalizeTemplateSlug(single('template'))
  const ref = normalizeTemplateRef(single('ref'))
  const plan = normalizeCheckoutPlan(single('plan'))
  if (template) output.set('template', template)
  if (ref) output.set('ref', ref)
  if (plan) {
    output.set('plan', plan)
    output.set('yearly', single('yearly') === 'true' ? 'true' : 'false')
  }
  return path + (output.size ? `?${output}` : '')
}

export function parseAuthIntention(value) {
  const intention = buildAuthIntention(value)
  if (!intention) return {}
  const query = new URLSearchParams(intention.split('?')[1])
  return {
    ...(query.has('template') ? { template: query.get('template') } : {}),
    ...(query.has('ref') ? { templateRef: query.get('ref') } : {}),
    ...(query.has('plan') ? { checkoutPlan: query.get('plan'), checkoutYearly: query.get('yearly') } : {}),
  }
}

export function buildAuthSwitchTarget(mode, value) {
  const intention = buildAuthIntention(value)
  const query = Object.fromEntries(new URLSearchParams(intention?.split('?')[1]))
  // The intention keeps only template refs. Any other marketing CTA ref still
  // names what led to this signup, so it rides along to the other auth page.
  if (intention && !query.ref) {
    const refs = new URLSearchParams(value.slice(value.indexOf('?') + 1)).getAll('ref')
    const signupRef = value.includes('?') && refs.length === 1 ? normalizeSignupRef(refs[0]) : null
    if (signupRef) query.ref = signupRef
  }
  return {
    name: mode === 'register' ? 'login' : 'register',
    ...(Object.keys(query).length ? { query } : {}),
  }
}
