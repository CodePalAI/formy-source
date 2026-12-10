/**
 * Visitors an AI assistant sent to the marketing site.
 *
 * Assistants such as ChatGPT recommend Formy with specific claims (Hebrew,
 * free start, digital signature, price). The confirmation strip
 * (`components/global/AiReferralConfirmation.vue`) repeats the true version of
 * those claims to visitors whose *current visit* started from an assistant.
 *
 * This is presentation only. It never touches the first-touch acquisition
 * snapshot (`useAttribution`), whose channel classification is owned by the
 * server. The detection runs in the browser after hydration, so the
 * server-rendered HTML is the same for every visitor and every crawler.
 */

// Exact `utm_source` values, lowercased. ChatGPT tags its outbound links with
// `utm_source=chatgpt.com`; the rest are the names other assistants and people
// sharing their answers use.
const SOURCE_ALIASES = {
  'chatgpt.com': 'chatgpt',
  chatgpt: 'chatgpt',
  'chat.openai.com': 'chatgpt',
  openai: 'chatgpt',
  'perplexity.ai': 'perplexity',
  perplexity: 'perplexity',
  'gemini.google.com': 'gemini',
  gemini: 'gemini',
  'claude.ai': 'claude',
  claude: 'claude',
  'copilot.microsoft.com': 'copilot',
  copilot: 'copilot',
}

// Referrer hosts, matched on whole domain labels (`www.perplexity.ai` matches,
// `notperplexity.ai` does not). Bing search shares a host with Copilot answers,
// so bing.com is deliberately absent: a search click is not an assistant claim.
const REFERRER_HOSTS = [
  ['chatgpt.com', 'chatgpt'],
  ['chat.openai.com', 'chatgpt'],
  ['perplexity.ai', 'perplexity'],
  ['gemini.google.com', 'gemini'],
  ['bard.google.com', 'gemini'],
  ['claude.ai', 'claude'],
  ['copilot.microsoft.com', 'copilot'],
  ['copilot.cloud.microsoft', 'copilot'],
  ['chat.deepseek.com', 'assistant'],
  ['chat.mistral.ai', 'assistant'],
  ['meta.ai', 'assistant'],
  ['grok.com', 'assistant'],
  ['poe.com', 'assistant'],
]

const ASSISTANT_NAMES = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  gemini: 'Gemini',
  claude: 'Claude',
  copilot: 'Copilot',
}

export const AI_REFERRAL_SESSION_KEY = 'formy_ai_referral'
export const AI_REFERRAL_DISMISSED_KEY = 'formy_ai_referral_dismissed'
export const AI_REFERRAL_SIGNUP_REF = 'ai_confirmation'

function hostMatches(host, domain) {
  return host === domain || host.endsWith(`.${domain}`)
}

/**
 * The assistant key ('chatgpt', 'gemini', … or the generic 'assistant') a
 * visit's entry URL query and document referrer point to, or null.
 */
export function detectAiAssistant({ search = '', referrer = '' } = {}) {
  let sources = []
  try {
    sources = new URLSearchParams(search).getAll('utm_source')
  } catch {
    sources = []
  }
  for (const source of sources) {
    const key = SOURCE_ALIASES[String(source).trim().toLowerCase()]
    if (key) return key
  }

  if (typeof referrer !== 'string' || !referrer) return null
  let host
  try {
    host = new URL(referrer).hostname.toLowerCase()
  } catch {
    return null
  }
  const match = REFERRER_HOSTS.find(([domain]) => hostMatches(host, domain))
  return match ? match[1] : null
}

/** Known assistant keys only; anything else stored in the session is ignored. */
export function normalizeAssistantKey(value) {
  return value === 'assistant' || Object.hasOwn(ASSISTANT_NAMES, value) ? value : null
}

/** The display name for an assistant key, or null for the generic key. */
export function assistantName(key) {
  return ASSISTANT_NAMES[key] || null
}

/** The marketing pages assistants link to and the strip appears on. */
export function isAiReferralPath(path) {
  if (typeof path !== 'string') return false
  const clean = path.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  if (clean === '/' || clean === '/pricing') return true
  return ['/features', '/solutions', '/templates', '/tools'].some(
    prefix => clean === prefix || clean.startsWith(`${prefix}/`),
  )
}

/** A public template slug from a `/templates/<slug>` path, or null. */
export function templateSlugFromPath(path) {
  const match = typeof path === 'string' ? path.split(/[?#]/)[0].match(/^\/templates\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/) : null
  return match ? match[1] : null
}

/**
 * The strip's signup target. A template page keeps its template, so the new
 * account opens on the form the visitor was looking at.
 */
export function aiReferralSignupRoute(path) {
  const template = templateSlugFromPath(path)
  return {
    name: 'register',
    query: template ? { template, ref: AI_REFERRAL_SIGNUP_REF } : { ref: AI_REFERRAL_SIGNUP_REF },
  }
}

/**
 * The plan facts the strip quotes, read from the live plan matrix tiers.
 * A fact whose number is missing is dropped rather than guessed.
 *
 * @returns {{ freeSigned: number|null, monthly: number|null, yearly: number|null }}
 */
export function aiReferralPlanFacts({ free, paid = [], isPurchasable = () => true } = {}) {
  const freeSigned = Number.isFinite(free?.signedLimit) && free.signedLimit > 0 ? free.signedLimit : null
  const priced = paid.filter(tier => tier && isPurchasable(tier.key) && Number.isFinite(tier.monthly) && tier.monthly > 0)
  const entry = priced.reduce((low, tier) => (!low || tier.monthly < low.monthly ? tier : low), null)
  const yearly = entry && Number.isFinite(entry.yearly) && entry.yearly > 0 && entry.yearly < entry.monthly ? entry.yearly : null
  return { freeSigned, monthly: entry ? entry.monthly : null, yearly }
}
