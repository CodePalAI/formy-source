import { parseAuthIntention } from './template-intent'

/**
 * What a visitor arriving on /register already decided, so the page can say
 * that the choice is kept instead of greeting everyone with the same generic
 * promise.
 *
 * Resolved from the same parser the post-auth redirect uses
 * (`parseAuthIntention`), so the page never promises a destination the
 * redirect would not deliver: a plan choice wins over a template, exactly as
 * `resolvePostAuthDestination` sends a new account to checkout first.
 *
 * AI assistants are the one context that lives outside the URL. Their visitors
 * almost always land on a marketing page first and reach /register by an
 * internal link, so the first-touch snapshot (`useAttribution`) is consulted as
 * well as the query string.
 */

const ASSISTANTS = [
  { name: 'ChatGPT', pattern: /(^|\.)(chatgpt\.com|chat\.openai\.com|openai\.com)$|^chatgpt(\.com)?$/ },
  { name: 'Perplexity', pattern: /(^|\.)perplexity\.ai$|^perplexity$/ },
  { name: 'Gemini', pattern: /^gemini\.google\.com$|^gemini$/ },
  { name: 'Claude', pattern: /(^|\.)claude\.ai$|^claude$/ },
  { name: 'Copilot', pattern: /^copilot\.microsoft\.com$|^copilot$/ },
]

// A first touch older than this says little about why someone is here today.
export const AI_FIRST_TOUCH_MAX_AGE_DAYS = 30

function hostOf(value) {
  try {
    return new URL(value).hostname.toLowerCase()
  } catch {
    return null
  }
}

/**
 * The display name of the AI assistant a `utm_source` value or referrer URL
 * names, or null.
 */
export function aiAssistantFrom(value) {
  if (typeof value !== 'string') return null
  const raw = value.trim().toLowerCase()
  if (!raw || raw.length > 255) return null
  const candidate = raw.includes('://') ? hostOf(raw) : raw.replace(/^www\./, '')
  if (!candidate) return null

  return ASSISTANTS.find(({ pattern }) => pattern.test(candidate.replace(/^www\./, '')))?.name ?? null
}

function assistantFromAttribution(attribution, now) {
  if (!attribution || typeof attribution !== 'object') return null
  const capturedAt = Date.parse(attribution.captured_at)
  if (!Number.isFinite(capturedAt)) return null
  const ageDays = (now.getTime() - capturedAt) / 86_400_000
  if (ageDays < 0 || ageDays > AI_FIRST_TOUCH_MAX_AGE_DAYS) return null

  return aiAssistantFrom(attribution.utm_source) || aiAssistantFrom(attribution.referrer)
}

function singleQueryValue(fullPath, key) {
  const queryIndex = typeof fullPath === 'string' ? fullPath.indexOf('?') : -1
  if (queryIndex === -1) return null
  const values = new URLSearchParams(fullPath.slice(queryIndex + 1).split('#')[0]).getAll(key)

  return values.length === 1 ? values[0] : null
}

/**
 * @param {object} input
 * @param {string} input.fullPath the register route's full path, query included
 * @param {object|null} [input.attribution] the first-touch snapshot, client only
 * @param {Date} [input.now]
 * @returns {{kind: 'plan', plan: string, yearly: boolean}
 *   | {kind: 'template', template: string}
 *   | {kind: 'ai', assistant: string}
 *   | null}
 */
export function resolveRegisterIntent({ fullPath, attribution = null, now = new Date() } = {}) {
  // Invitations and AppSumo redemptions have their own flow and copy.
  if (singleQueryValue(fullPath, 'invite_token') || singleQueryValue(fullPath, 'appsumo_license')) return null

  const intention = parseAuthIntention(fullPath)
  if (intention.checkoutPlan) {
    return { kind: 'plan', plan: intention.checkoutPlan, yearly: intention.checkoutYearly === 'true' }
  }
  if (intention.template) {
    return { kind: 'template', template: intention.template }
  }

  const assistant = aiAssistantFrom(singleQueryValue(fullPath, 'utm_source'))
    || assistantFromAttribution(attribution, now)

  return assistant ? { kind: 'ai', assistant } : null
}
