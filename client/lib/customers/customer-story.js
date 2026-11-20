// Customer stories (SEO + GEO plan item #40): the publication rules for one
// story, and the words the page and the approval email share.
//
// A story is published only from a committed entry that passes every rule
// here: a real, named business, its signed consent with a scope for each part
// (name, logo, quote, metrics), the exact text the business approved, and no
// payment or other benefit for taking part (docs/customers/README.md). The
// registry (data/customers/index.js) checks every entry again at runtime, so
// an entry that breaks a rule has no page even if it was committed.
//
// Never write an invented story, quote, logo or number here or in anything
// that renders: test fixtures say FIXTURE and are never registered.

export const CUSTOMER_STORY_SCHEMA = 'formy.customer-story/1'

/** The four things a business can allow us to publish, each on its own. */
export const CONSENT_SCOPES = Object.freeze(['name', 'logo', 'quote', 'metrics'])

/** How consent is given: the signed consent and interview form (docs/customers/consent-and-interview-form.json). */
export const CONSENT_METHODS = Object.freeze(['formy-signed-form'])

/** How the interview was held. */
export const INTERVIEW_METHODS = Object.freeze(['form', 'phone', 'video-call', 'in-person'])

/** The only benefit a business may have received for its story. */
export const NO_BENEFIT = 'none'

/** The longest gap between the business's approval of the text and publication. */
export const MAX_DAYS_FROM_APPROVAL_TO_PUBLICATION = 90

export const customerStoryPath = (slug) => `/customers/${slug}`

/** The `ref` a story's call to action sends (client/lib/auth/signup-ref.js). */
export const customerStoryRef = (slug) => `customers_${String(slug).replaceAll('-', '_')}`

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/
const SHA256 = /^[0-9a-f]{64}$/
const HEBREW = /[\u0590-\u05FF]/
const LOGO_SRC = /^\/img\/customers\/[a-z0-9-]+\.(?:webp|png|svg|jpg)$/
// Where the signed consent is kept, by reference only: the consent form's
// slug in Formy and the submission's id. Never a name, an email or a phone.
const CONSENT_RECORD = /^form:[A-Za-z0-9-]+\/submission:[A-Za-z0-9-]+$/

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const validDay = (value) => typeof value === 'string' && DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
const text = (value, min = 2) => typeof value === 'string' && value.trim().length >= min
const hebrewText = (value, min = 2) => text(value, min) && HEBREW.test(value)
const paragraphs = (value) => Array.isArray(value) && value.length > 0 && value.every((item) => hebrewText(item, 20))
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)

// Every key an entry may carry. Anything else is refused, so data the page
// doesn't need (an email, a phone number, a note) can't ride along: an entry
// ships to every visitor's browser with the page.
const ALLOWED_KEYS = Object.freeze({
  $: ['schema', 'slug', 'publishedAt', 'updatedAt', 'customer', 'story', 'metrics', 'quote', 'interview', 'consent', 'disclosure', 'provenance'],
  customer: ['name', 'field', 'about', 'website', 'customerSince', 'logo'],
  logo: ['src', 'width', 'height', 'alt'],
  story: ['title', 'description', 'summary', 'before', 'built', 'after'],
  built: ['text', 'capabilities', 'templates'],
  metric: ['label', 'value', 'period', 'source'],
  quote: ['text', 'by'],
  person: ['name', 'role'],
  interview: ['on', 'method'],
  consent: ['method', 'grantedBy', 'grantedOn', 'record', 'scope', 'textApprovedOn', 'textSha256'],
  scope: CONSENT_SCOPES,
  disclosure: ['benefit', 'relationship'],
  provenance: ['capabilities', 'lastVerified', 'author', 'approvedBy'],
})

const unknownKeys = (value, allowed, path) => (isPlainObject(value)
  ? Object.keys(value).filter((key) => !allowed.includes(key)).map((key) => `${path}.${key} is not part of the schema`)
  : [])

const personProblems = (person, path) => (isPlainObject(person) && hebrewText(person.name) && hebrewText(person.role)
  ? unknownKeys(person, ALLOWED_KEYS.person, path)
  : [`${path} needs the person's name and role, in Hebrew`])

function consentProblems (consent) {
  if (!isPlainObject(consent)) return ['consent is required']
  const problems = [...unknownKeys(consent, ALLOWED_KEYS.consent, 'consent')]
  if (!CONSENT_METHODS.includes(consent.method)) problems.push(`consent.method is one of ${CONSENT_METHODS.join(', ')}`)
  problems.push(...personProblems(consent.grantedBy, 'consent.grantedBy'))
  if (!validDay(consent.grantedOn)) problems.push('consent.grantedOn is the day the consent form was signed')
  if (!CONSENT_RECORD.test(consent.record ?? '')) problems.push('consent.record is form:<consent form slug>/submission:<id>, nothing personal')
  if (!isPlainObject(consent.scope)) {
    problems.push('consent.scope lists name, logo, quote and metrics')
  } else {
    problems.push(...unknownKeys(consent.scope, ALLOWED_KEYS.scope, 'consent.scope'))
    for (const key of CONSENT_SCOPES) {
      if (typeof consent.scope[key] !== 'boolean') problems.push(`consent.scope.${key} is true or false`)
    }
    if (consent.scope.name !== true) problems.push('consent.scope.name must be true: a story names the business')
  }
  if (!validDay(consent.textApprovedOn)) problems.push('consent.textApprovedOn is the day the business approved this text in writing')
  if (!SHA256.test(consent.textSha256 ?? '')) problems.push('consent.textSha256 is the sha256 of the approved text (customerStoryApprovalText)')
  if (validDay(consent.grantedOn) && validDay(consent.textApprovedOn) && consent.textApprovedOn < consent.grantedOn) {
    problems.push('consent.textApprovedOn comes on or after consent.grantedOn')
  }
  return problems
}

function customerProblems (customer, scope) {
  if (!isPlainObject(customer)) return ['customer is required']
  const problems = [...unknownKeys(customer, ALLOWED_KEYS.customer, 'customer')]
  if (!text(customer.name)) problems.push('customer.name is the business name it approved')
  if (!hebrewText(customer.field)) problems.push('customer.field is what the business does, in Hebrew')
  if (!paragraphs(customer.about)) problems.push('customer.about is who the business is, in one or more Hebrew paragraphs')
  if (customer.website != null && !(typeof customer.website === 'string' && /^https:\/\/[^\s/]+\.[^\s]+$/.test(customer.website))) {
    problems.push('customer.website is null or an https URL')
  }
  if (customer.customerSince != null && !(typeof customer.customerSince === 'string' && MONTH.test(customer.customerSince))) {
    problems.push('customer.customerSince is null or YYYY-MM, as the business stated it')
  }
  if (customer.logo != null) {
    const logo = customer.logo
    if (scope.logo !== true) problems.push('customer.logo is shown only with consent.scope.logo')
    if (!isPlainObject(logo) || !LOGO_SRC.test(logo.src ?? '') || !Number.isInteger(logo.width) || !Number.isInteger(logo.height)
      || logo.width <= 0 || logo.height <= 0 || !hebrewText(logo.alt)) {
      problems.push('customer.logo needs src under /img/customers/, its width and height, and Hebrew alt text')
    } else {
      problems.push(...unknownKeys(logo, ALLOWED_KEYS.logo, 'customer.logo'))
    }
  }
  return problems
}

function storyProblems (story, knownCapabilities) {
  if (!isPlainObject(story)) return ['story is required']
  const problems = [...unknownKeys(story, ALLOWED_KEYS.story, 'story')]
  if (!hebrewText(story.title, 10) || story.title.length > 70) problems.push('story.title is a Hebrew H1 of at most 70 characters')
  if (!hebrewText(story.description, 50) || story.description.length > 170) problems.push('story.description is a Hebrew meta description of 50 to 170 characters')
  if (!hebrewText(story.summary, 60)) problems.push('story.summary is the answer-first opening, in Hebrew')
  if (!paragraphs(story.before)) problems.push('story.before is the problem, in one or more Hebrew paragraphs')
  if (!paragraphs(story.after)) problems.push('story.after is what changed, in one or more Hebrew paragraphs')
  const built = story.built
  if (!isPlainObject(built)) return [...problems, 'story.built is required']
  problems.push(...unknownKeys(built, ALLOWED_KEYS.built, 'story.built'))
  if (!paragraphs(built.text)) problems.push('story.built.text is what they built in Formy, in one or more Hebrew paragraphs')
  const ids = built.capabilities
  if (!Array.isArray(ids) || ids.length === 0 || new Set(ids).size !== ids.length || !ids.every((id) => typeof id === 'string' && SLUG.test(id))) {
    problems.push('story.built.capabilities lists the /features directory rows the business uses, at least one, without repeats')
  } else if (knownCapabilities) {
    for (const id of ids.filter((id) => !knownCapabilities.has(id))) problems.push(`story.built.capabilities: ${id} is not a /features directory row`)
  }
  const templates = built.templates ?? []
  if (!Array.isArray(templates) || !templates.every((slug) => typeof slug === 'string' && SLUG.test(slug))) {
    problems.push('story.built.templates lists template slugs')
  }
  return problems
}

/**
 * Every rule a story breaks, as readable sentences; [] when it may be
 * published. `knownCapabilities` (a Set of /features directory row ids, from
 * data/seo/capability-directory.js) is passed by the tests; the runtime check
 * skips it so the registry stays small.
 */
export function customerStoryProblems (entry, { knownCapabilities = null } = {}) {
  if (!isPlainObject(entry)) return ['the story is not an object']
  const { consent, interview, disclosure, provenance } = entry
  const scope = isPlainObject(consent?.scope) ? consent.scope : {}
  const problems = [
    ...unknownKeys(entry, ALLOWED_KEYS.$, '$'),
    ...consentProblems(consent),
    ...customerProblems(entry.customer, scope),
    ...storyProblems(entry.story, knownCapabilities),
  ]
  if (entry.schema !== CUSTOMER_STORY_SCHEMA) problems.push(`schema must be ${CUSTOMER_STORY_SCHEMA}`)
  if (typeof entry.slug !== 'string' || !SLUG.test(entry.slug)) problems.push('slug is lowercase latin words joined by hyphens')

  // Numbers only with the metrics scope, each with its period and its source.
  if (!Array.isArray(entry.metrics)) {
    problems.push('metrics is a list ([] without numbers)')
  } else {
    if (entry.metrics.length > 0 && scope.metrics !== true) problems.push('metrics are published only with consent.scope.metrics')
    entry.metrics.forEach((metric, index) => {
      if (!isPlainObject(metric) || !hebrewText(metric.label) || !text(metric.value, 1) || !hebrewText(metric.period) || !hebrewText(metric.source, 6)) {
        problems.push(`metrics[${index}] needs a label, the value, the period it covers and how the business measured it, in Hebrew`)
      } else {
        problems.push(...unknownKeys(metric, ALLOWED_KEYS.metric, `metrics[${index}]`))
      }
    })
  }

  // A quote only with the quote scope, in the approved words, attributed to a person.
  if (entry.quote != null) {
    if (scope.quote !== true) problems.push('quote is published only with consent.scope.quote')
    if (!isPlainObject(entry.quote) || !hebrewText(entry.quote.text, 10)) {
      problems.push('quote.text is the approved quote, in Hebrew')
    } else {
      problems.push(...unknownKeys(entry.quote, ALLOWED_KEYS.quote, 'quote'), ...personProblems(entry.quote.by, 'quote.by'))
    }
  }

  if (!isPlainObject(interview) || !validDay(interview.on) || !INTERVIEW_METHODS.includes(interview.method)) {
    problems.push(`interview needs the day and the method (${INTERVIEW_METHODS.join(', ')})`)
  } else {
    problems.push(...unknownKeys(interview, ALLOWED_KEYS.interview, 'interview'))
  }

  // No paid testimonials: a story that came with any benefit is not published.
  // Any connection besides being a customer is stated on the page.
  if (!isPlainObject(disclosure)) {
    problems.push('disclosure is required')
  } else {
    problems.push(...unknownKeys(disclosure, ALLOWED_KEYS.disclosure, 'disclosure'))
    if (disclosure.benefit !== NO_BENEFIT) problems.push('disclosure.benefit must be "none": a story given for a payment, discount or other benefit is not published')
    if (disclosure.relationship !== null && !hebrewText(disclosure.relationship, 10)) {
      problems.push('disclosure.relationship is null or the connection besides being a customer, in Hebrew')
    }
  }

  // The order things happened in, and an approval that is still fresh.
  if (!validDay(entry.publishedAt)) {
    problems.push('publishedAt is the day the page goes live')
  } else if (validDay(consent?.textApprovedOn)) {
    if (entry.publishedAt < consent.textApprovedOn) problems.push('publishedAt comes on or after consent.textApprovedOn')
    else if (daysBetween(consent.textApprovedOn, entry.publishedAt) > MAX_DAYS_FROM_APPROVAL_TO_PUBLICATION) {
      problems.push(`publishedAt is at most ${MAX_DAYS_FROM_APPROVAL_TO_PUBLICATION} days after the approval; ask the business again`)
    }
  }
  if (validDay(interview?.on) && validDay(consent?.textApprovedOn) && consent.textApprovedOn < interview.on) {
    problems.push('consent.textApprovedOn comes on or after interview.on')
  }
  if (entry.updatedAt != null && !(validDay(entry.updatedAt) && validDay(entry.publishedAt) && entry.updatedAt >= entry.publishedAt)) {
    problems.push('updatedAt is null or a day on or after publishedAt')
  }

  if (!isPlainObject(provenance) || provenance.author !== 'tomer-gal' || !Array.isArray(provenance.capabilities)
    || typeof provenance.approvedBy !== 'string' || !(provenance.lastVerified === null || validDay(provenance.lastVerified))) {
    problems.push('provenance needs capabilities, lastVerified, author and approvedBy')
  } else {
    problems.push(...unknownKeys(provenance, ALLOWED_KEYS.provenance, 'provenance'))
  }

  return problems
}

/**
 * The text the business approves, in the words the page publishes: every
 * sentence, number and quote, and whether the logo and the website are shown.
 * consent.textSha256 is the sha256 of this string, so an edit after the
 * approval fails test/unit/customer-stories.test.ts until the business
 * approves the new text. Print it, with its hash, by
 * `node client/scripts/customers/story-approval-text.mjs <story.json>`.
 */
export function customerStoryApprovalText (entry) {
  const { customer = {}, story = {}, quote = null, metrics = [], disclosure = {} } = entry || {}
  const built = story.built || {}
  const lines = [
    `כותרת: ${story.title ?? ''}`,
    `תיאור בתוצאות החיפוש: ${story.description ?? ''}`,
    `פתיח: ${story.summary ?? ''}`,
    '',
    `העסק: ${customer.name ?? ''}`,
    `תחום: ${customer.field ?? ''}`,
    `אתר: ${customer.website || 'לא מוצג'}`,
    `לקוחות Formy מאז: ${customer.customerSince || 'לא מוצג'}`,
    `לוגו: ${customer.logo ? `מוצג (${customer.logo.alt})` : 'לא מוצג'}`,
    '',
    'מי הם:',
    ...(customer.about || []),
    '',
    'איך זה עבד לפני:',
    ...(story.before || []),
    '',
    'מה בנו ב-Formy:',
    ...(built.text || []),
    `יכולות (קישורים לעמודי Formy): ${(built.capabilities || []).join(', ')}`,
    `תבניות: ${(built.templates || []).join(', ') || 'אין'}`,
    '',
    'מה השתנה:',
    ...(story.after || []),
    '',
    'מספרים:',
    ...(metrics.length ? metrics.map((metric) => `${metric.label}: ${metric.value} (${metric.period}; לפי ${metric.source})`) : ['אין']),
    '',
    `ציטוט: ${quote ? `"${quote.text}" (${quote.by?.name}, ${quote.by?.role})` : 'אין'}`,
    `קשר ל-Formy מעבר להיותכם לקוחות: ${disclosure.relationship || 'אין'}`,
  ]
  return `${lines.join('\n')}\n`
}

// --- Words for the page ------------------------------------------------------

const HEBREW_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר']

/** "17 באוקטובר 2026" for 2026-10-17. */
export function formatStoryDay (day) {
  const [year, month, date] = String(day).split('-').map(Number)
  return `${date} ב${HEBREW_MONTHS[month - 1]} ${year}`
}

/** "מרץ 2026" for 2026-03. */
export function formatStoryMonth (month) {
  const [year, number] = String(month).split('-').map(Number)
  return `${HEBREW_MONTHS[number - 1]} ${year}`
}

export const INTERVIEW_METHOD_LABELS = Object.freeze({
  form: 'בטופס ראיון כתוב',
  phone: 'בשיחת טלפון',
  'video-call': 'בשיחת וידאו',
  'in-person': 'בפגישה',
})
