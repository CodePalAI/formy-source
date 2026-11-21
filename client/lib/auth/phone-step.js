import { isPostAuthLandingUrl } from './post-auth-destination'
import { normalizeIntendedUrl } from './intended-url'
export const PHONE_STEP_ROUTE_NAME = 'onboarding-phone'
const FALLBACK = '/forms/create'
const first = (v) => (Array.isArray(v) ? v[0] : v)
export function phoneStepNext(rawNext) {
  const next = first(rawNext)
  return typeof next === 'string' && isPostAuthLandingUrl(next) ? normalizeIntendedUrl(next) : FALLBACK
}
export function needsPhoneGate(user) { return user?.needs_phone === true }
export function phoneStepLocation(fullPath) {
  return { name: PHONE_STEP_ROUTE_NAME, query: typeof fullPath === 'string' && isPostAuthLandingUrl(fullPath) ? { next: fullPath } : {} }
}
