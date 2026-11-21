import { INDEXABLE_STATIC_MARKETING_PATHS, pathIsIndexableMarketingRoute } from '../seo/indexability-contract.js'
import { JOURNEY_CONTRACT, JOURNEY_EVENT_NAMES, journeyPayload, legacySignatureJourney } from './journey.js'

export const GA4_MEASUREMENT_ID = 'G-YWJHPS5RTT'
export const GA4_CONTRACT = 'formy-ga4-v1'
export const GA4_DATA_LAYER_EVENT = 'formy_analytics_event'
export const GA4_EVENT_NAMES = ['page_view', 'sign_up', 'form_created', 'form_published', 'form_publish_blocked', ...JOURNEY_EVENT_NAMES]
export const GA4_PUBLIC_EVENT_NAMES = JOURNEY_EVENT_NAMES

const ORIGIN = 'https://formy.co.il'
const PUBLIC_DETAIL_ROUTES = new Set([
  'blog-slug', 'compare-slug', 'solutions-slug', 'integrations-slug',
  'templates-slug', 'templates-types-slug', 'templates-industries-slug',
])
const CREATOR_PAGES = {
  home: '/home',
  welcome: '/welcome',
  contacts: '/contacts',
  'bulk-send': '/bulk-send',
  trash: '/trash',
  'forms-create': '/forms/create',
  'forms-create-guest': '/forms/create/guest',
  'forms-slug-edit': '/forms/:form/edit',
  'forms-slug-show': '/forms/:form/show',
  'forms-slug-show-index': '/forms/:form/show',
  'forms-slug-show-share': '/forms/:form/share',
  'forms-slug-show-stats': '/forms/:form/stats',
  'forms-slug-show-summary': '/forms/:form/summary',
  'forms-slug-show-submissions': '/forms/:form/submissions',
  'forms-slug-show-integrations': '/forms/:form/integrations',
  'templates-my-templates': '/templates/my-templates',
}
const AUTH_PAGES = {
  login: '/login',
  register: '/register',
  verify: '/verify',
  'password-email': '/password/email',
  'oauth-provider-callback': '/auth/callback',
  'auth-slug-callback': '/auth/callback',
}
const AUTH_METHODS = new Set(['credentials', 'google', 'github', 'microsoft', 'apple'])
const IGNORED_REFERRERS = new Set(['formy.co.il', 'www.formy.co.il', 'accounts.google.com'])

export function ga4DeploymentAllowed({ env, hostname, measurementId }) {
  return env === 'production' && hostname === 'formy.co.il' && measurementId === GA4_MEASUREMENT_ID
}

export function ga4Page(route, actorId = null) {
  const name = typeof route?.name === 'string' ? route.name : ''
  const path = typeof route?.path === 'string' ? route.path.replace(/\/+$/, '') || '/' : ''
  if (!name || !path || name === 'forms-slug'
    || /^(admin|signing|password-reset|email-verify|pro-offer)(-|$)/.test(name)) return null

  let safePath = CREATOR_PAGES[name] || AUTH_PAGES[name]
  let group = CREATOR_PAGES[name] ? 'creator' : 'authentication'
  if (!safePath && INDEXABLE_STATIC_MARKETING_PATHS.includes(path)) {
    safePath = path
    group = 'marketing'
  } else if (!safePath && PUBLIC_DETAIL_ROUTES.has(name)
    && /^\/[a-zA-Z0-9/_-]{1,240}$/.test(path) && pathIsIndexableMarketingRoute(path)) {
    // Authenticated template detail can also be an unpublished private template.
    safePath = name === 'templates-slug' && actorId !== null ? '/templates/:template' : path
    group = 'marketing'
  }
  if (!safePath) return null
  if (group === 'marketing') {
    const section = safePath.split('/')[1]
    if (['blog', 'tools', 'templates', 'features', 'solutions', 'compare'].includes(section)) group = section
  }
  return {
    location: `${ORIGIN}${safePath}`,
    title: `Formy | ${name}`,
    group,
    pageView: safePath !== '/auth/callback',
  }
}

export function ga4Referrer(value) {
  if (typeof value !== 'string' || !value) return ''
  try {
    const url = new URL(value)
    if (!['https:', 'http:'].includes(url.protocol) || IGNORED_REFERRERS.has(url.hostname)) return ''
    return `${url.origin}/`
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    return ''
  }
}

export function ga4Campaign(query = {}) {
  const campaign = {}
  for (const [queryKey, key] of [
    ['utm_source', 'source'], ['utm_medium', 'medium'], ['utm_campaign', 'name'],
  ]) {
    const value = query[queryKey]
    if (typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_.-]{0,79}$/.test(value)) campaign[key] = value
  }
  return campaign
}

export function ga4ProductEvent(eventName, data) {
  const legacy = legacySignatureJourney(eventName, data)
  if (legacy) return legacy
  if (eventName === 'template.selected' && data?.template_contract === 'public-template-selection-v1') {
    const payload = journeyPayload('template_selected', {
      journey_version: JOURNEY_CONTRACT, source_family: data.source_family,
    })
    return payload ? { name: 'template_selected', ...payload } : null
  }
  if (JOURNEY_EVENT_NAMES.includes(eventName)) {
    const payload = journeyPayload(eventName, data)
    return payload ? { name: eventName, ...payload } : null
  }
  if (eventName === 'form_publish_blocked') {
    return {
      name: eventName,
      blocked_reason: ['email_verification', 'active_form_limit'].includes(data?.blocked_reason) ? data.blocked_reason : 'other',
      journey_version: JOURNEY_CONTRACT,
    }
  }
  if (eventName === 'register') {
    return { name: 'sign_up', method: AUTH_METHODS.has(data?.source) ? data.source : 'other' }
  }
  if (eventName !== 'form_created' && eventName !== 'form_published') return null
  const fields = data?.fields_count
  return {
    name: eventName,
    fieldsCount: Number.isSafeInteger(fields) && fields >= 0 && fields <= 10000 ? fields : null,
  }
}
