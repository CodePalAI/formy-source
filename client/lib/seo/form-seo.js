// Per-form SEO / social-sharing contract — the pure rules behind the editor's
// "SEO ושיתוף" panel.
//
// WHY THIS EXISTS
// ---------------
// The panel has to answer three questions that used to be spread across a
// component template: *what will people actually see* when this form is shared
// or found, *what is still missing*, and *what should we pre-fill*. Those are
// data questions, not rendering ones, so they live here — dependency-free and
// unit-tested (`test/unit/form-seo.test.ts`) — while `SeoPreview.vue` and
// `FormCustomSeo.vue` stay presentational.
//
// The resolution order below intentionally mirrors `pages/forms/[slug]/index.vue`
// (the page that emits the real tags). If that page changes its fallbacks, this
// module must change with it, otherwise the editor preview starts lying.

import { resolveFormLanguage } from '../forms/form-language.js'

/**
 * Google clips desktop title links around ~600px ≈ 60 chars. The minimum is
 * advisory and deliberately lower than the Latin-oriented advice you will find
 * elsewhere: Hebrew carries more meaning per character, and the panel's own
 * "fill from form" suggestion (`<form title> | Formy`) has to land above it or
 * the tool contradicts itself.
 */
export const SEO_TITLE = Object.freeze({
  min: 20,
  recommendedMax: 60,
  hardMax: 120,
})

/** Meta descriptions are truncated around 160 chars on desktop SERPs. */
export const SEO_DESCRIPTION = Object.freeze({
  min: 60,
  recommendedMax: 160,
  hardMax: 320,
})

/** The Open Graph size every major network crops to (1.91:1). */
export const OG_IMAGE = Object.freeze({
  width: 1200,
  height: 630,
  ratio: 1200 / 630,
  /** Anything further off than this gets cropped visibly in the OG card. */
  ratioTolerance: 0.2,
  minWidth: 600,
})

export const DEFAULT_OG_IMAGE = '/img/social-preview.jpg'

const HTML_TAG = /<[^>]*>/g
const WHITESPACE = /\s+/g
/** Elements whose text content is never user-visible copy. */
const NON_COPY_BLOCK = /<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi
/** Closing tags that imply a line break, so their text must not glue together. */
const BLOCK_CLOSE = /<\/(p|div|li|ul|ol|h[1-6]|blockquote|tr|td|th|table|section|article)>/gi

/**
 * Rich-text form descriptions arrive as HTML. Social networks and Google both
 * render plain text, so previews and auto-fill must strip first — otherwise a
 * user's suggested description starts with `<p>`.
 */
export const stripHtml = (value) => {
  if (typeof value !== 'string' || value === '') return ''
  return value
    .replace(NON_COPY_BLOCK, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(BLOCK_CLOSE, ' ')
    .replace(HTML_TAG, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(WHITESPACE, ' ')
    .trim()
}

/**
 * Truncate on a word boundary so a suggested description never ends mid-word.
 * Falls back to a hard cut for languages/strings without spaces.
 */
export const truncateAtWord = (value, limit) => {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text || text.length <= limit) return text

  const slice = text.slice(0, limit)
  const lastSpace = slice.lastIndexOf(' ')
  // Only respect the boundary when it keeps a useful amount of the string;
  // a space at index 1 of a 60-char budget would throw the sentence away.
  if (lastSpace > limit * 0.5) return slice.slice(0, lastSpace).trim()
  return slice.trim()
}

const clamp = (value, min, max) => Math.min(Math.max(value, min), max)

/**
 * Grades a title/description against its budget.
 *
 * `status` is what the UI colours on:
 *   empty → nothing typed, short → under the useful minimum,
 *   good  → in the sweet spot, long → past the truncation point but saveable,
 *   over  → past the hard cap the API rejects.
 */
export const measureField = (value, limits) => {
  const text = typeof value === 'string' ? value : ''
  const length = text.trim().length

  let status = 'good'
  if (length === 0) status = 'empty'
  else if (length < limits.min) status = 'short'
  else if (length > limits.hardMax) status = 'over'
  else if (length > limits.recommendedMax) status = 'long'

  return {
    length,
    status,
    min: limits.min,
    limit: limits.recommendedMax,
    hardMax: limits.hardMax,
    remaining: limits.recommendedMax - length,
    percent: clamp(Math.round((length / limits.recommendedMax) * 100), 0, 100),
    isValid: length <= limits.hardMax,
  }
}

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '')

const stripTrailingSlash = (value) => String(value || '').replace(/\/+$/, '')

const hostFromUrl = (value, fallback) => {
  const raw = trimmed(value)
  if (!raw) return fallback
  try {
    return new URL(raw.includes('://') ? raw : `https://${raw}`).host
  } catch {
    return fallback
  }
}

export function isFormIndexable(form) {
  const optedIn = [true, 1, '1'].includes(form?.can_be_indexed)
  return optedIn
    && form?.visibility === 'public'
    && !form.has_password
    && !form.password
    && !form.is_password_protected
    && !form.is_closed
    && !form.max_number_of_submissions_reached
}

export function resolveFormSeoLocale(language, preferredLanguage) {
  if (!language) return null
  try {
    const locale = new Intl.Locale(String(language).replace(/_/g, '-')).maximize()
    const preferred = preferredLanguage ? resolveFormSeoLocale(preferredLanguage) : null
    if (preferred?.startsWith(`${locale.language}_`)) return preferred
    return locale.region ? `${locale.language}_${locale.region}` : null
  } catch {
    return null
  }
}

/**
 * The description the public form page actually emits — and therefore the only
 * one the editor previews may show. Returns `null` when there is nothing to
 * emit, which the page passes straight through to unhead to mean "no tag".
 *
 * Shared with `pages/forms/[slug]/index.vue` on purpose: the preview lying
 * about this is exactly the bug that having two copies of the rule produces.
 */
export const resolveMetaDescription = (customDescription, formDescription) => {
  const custom = trimmed(customDescription)
  if (custom) return custom

  const own = truncateAtWord(stripHtml(formDescription), SEO_DESCRIPTION.hardMax)
  return own || null
}

/**
 * The share-card line for a free-plan form that has no description of its own:
 * a short, factual credit in the form's language rather than a marketing
 * blurb, so a WhatsApp or Facebook unfurl names what the link is and who made
 * the tool. Paid white-label forms (`no_branding`) never get it. The language
 * is the one the respondent is shown (`resolveFormLanguage`, which reads the
 * form's own copy); languages without an entry use English.
 */
const CREDIT_DESCRIPTIONS = Object.freeze({
  he: 'טופס מקוון · נוצר עם {app}',
  en: 'Online form · Made with {app}',
})

export const brandingCreditDescription = (form, appName = 'Formy') => {
  // A form that has not loaded (the public page's 404/503 state passes only
  // `{ seo_meta }`) is not known to be branded: on a white-label customer's
  // custom domain that page must not name Formy.
  if (!form || form.no_branding || !(form.id || form.slug || trimmed(form.title))) return null
  const template = CREDIT_DESCRIPTIONS[resolveFormLanguage(form)] || CREDIT_DESCRIPTIONS.en
  return template.replace('{app}', appName)
}

/**
 * Resolves every value the previews render, using the exact same fallback
 * chain as the public form page. `*Source` flags let the UI distinguish "the
 * user set this" from "we fell back", which is what the checklist grades.
 */
export const resolveFormSeo = (form, context = {}) => {
  const {
    appUrl = 'https://formy.co.il',
    appName = 'Formy',
    defaultImage = DEFAULT_OG_IMAGE,
  } = context

  const meta = (form && typeof form.seo_meta === 'object' && !Array.isArray(form.seo_meta))
    ? form.seo_meta
    : {}

  const customTitle = trimmed(meta.page_title)
  const customDescription = trimmed(meta.page_description)
  const customImage = trimmed(meta.page_thumbnail)
  const favicon = trimmed(meta.page_favicon)

  const formTitle = trimmed(form?.title)
  const coverPicture = trimmed(form?.cover_picture)

  let title = customTitle
  let titleSource = 'custom'
  if (!title) {
    titleSource = formTitle ? 'form' : 'default'
    title = formTitle ? `${formTitle} - ${appName}` : appName
  }

  let description = customDescription
  let descriptionSource = 'custom'
  if (!description) {
    // Mirrors `pages/forms/[slug]/index.vue`: the form's own description comes
    // first. Without one, a free-plan form's share card carries the short
    // credit line (never a marketing blurb under someone's form); a paid
    // white-label form emits no description and the previews say so.
    const own = resolveMetaDescription(null, form?.description)
    const credit = own ? null : brandingCreditDescription(form, appName)
    descriptionSource = own ? 'form' : (credit ? 'branding' : 'none')
    description = own || credit || ''
  }

  let image = customImage
  let imageSource = 'custom'
  if (!image) {
    imageSource = coverPicture ? 'cover' : 'default'
    image = coverPicture || defaultImage
  }

  const customDomain = trimmed(form?.custom_domain)
  const origin = customDomain
    ? `https://${hostFromUrl(customDomain, hostFromUrl(appUrl, 'formy.co.il'))}`
    : stripTrailingSlash(appUrl)
  const slug = trimmed(form?.slug)
  const domain = hostFromUrl(form?.custom_domain || appUrl, 'formy.co.il')

  // Built from the *edited* domain and slug rather than the server-appended
  // `share_url`, which is computed from the persisted values. Picking a custom
  // domain in the panel has to move the whole preview at once, otherwise the
  // WhatsApp card shows the new host on one line and the old URL on the next.
  const path = slug ? `/forms/${encodeURIComponent(slug)}` : ''
  const shareUrl = slug ? `${origin}${path}` : (trimmed(form?.share_url) || origin)

  return {
    title,
    titleSource,
    description,
    descriptionSource,
    image,
    imageSource,
    favicon,
    domain,
    path,
    shareUrl,
    displayUrl: `${domain}${path}`,
    indexable: isFormIndexable(form),
    appName,
  }
}

/**
 * Compares an uploaded image against the 1.91:1 Open Graph frame.
 * Returns `null` when dimensions are unknown (nothing to say yet).
 */
export const gradeOgImage = ({ width, height } = {}) => {
  const w = Number(width)
  const h = Number(height)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null

  const ratio = w / h
  if (Math.abs(ratio - OG_IMAGE.ratio) > OG_IMAGE.ratioTolerance) {
    return { status: 'ratio', width: w, height: h, ratio }
  }
  if (w < OG_IMAGE.minWidth) {
    return { status: 'small', width: w, height: h, ratio }
  }
  return { status: 'ok', width: w, height: h, ratio }
}

/**
 * The panel's readiness list. Each entry is `{ id, status, field, weight }`;
 * copy lives in i18n, keyed by `id`, so this stays language-agnostic.
 *
 * `status`:
 *   done → nothing to do, warn → set but sub-optimal, todo → missing.
 * `weight: 0` items are advisory and never drag the score down.
 */
export const buildSeoChecklist = (form, context = {}) => {
  const resolved = context.resolved || resolveFormSeo(form, context)
  const meta = (form && typeof form.seo_meta === 'object' && !Array.isArray(form.seo_meta))
    ? form.seo_meta
    : {}

  const title = measureField(meta.page_title, SEO_TITLE)
  const description = measureField(meta.page_description, SEO_DESCRIPTION)

  const titleStatus = title.status === 'empty'
    ? 'todo'
    : (title.status === 'good' ? 'done' : 'warn')

  const descriptionStatus = description.status === 'empty'
    ? 'todo'
    : (description.status === 'good' ? 'done' : 'warn')

  const imageGrade = context.imageDimensions ? gradeOgImage(context.imageDimensions) : null
  let imageStatus = 'todo'
  if (resolved.imageSource === 'custom') {
    imageStatus = imageGrade && imageGrade.status !== 'ok' ? 'warn' : 'done'
  } else if (resolved.imageSource === 'cover') {
    imageStatus = 'warn'
  }

  return [
    { id: 'title', status: titleStatus, field: 'page_title', weight: 1, meta: title },
    { id: 'description', status: descriptionStatus, field: 'page_description', weight: 1, meta: description },
    { id: 'thumbnail', status: imageStatus, field: 'page_thumbnail', weight: 1, meta: imageGrade },
    {
      id: 'favicon',
      status: resolved.favicon ? 'done' : 'todo',
      field: 'page_favicon',
      weight: 0,
    },
    {
      id: 'indexable',
      status: resolved.indexable ? 'done' : 'warn',
      field: 'can_be_indexed',
      weight: 0,
    },
  ]
}

/**
 * Score is share-of-weighted-checks. A `warn` counts as half so a too-long
 * title still reads as progress rather than a hard failure.
 */
export const computeSeoScore = (checklist = []) => {
  const weighted = checklist.filter(item => (item.weight ?? 0) > 0)
  const total = weighted.reduce((sum, item) => sum + item.weight, 0)
  if (!total) return { score: 0, done: 0, total: 0 }

  const earned = weighted.reduce((sum, item) => {
    if (item.status === 'done') return sum + item.weight
    if (item.status === 'warn') return sum + item.weight * 0.5
    return sum
  }, 0)

  return {
    score: Math.round((earned / total) * 100),
    done: weighted.filter(item => item.status === 'done').length,
    total: weighted.length,
  }
}

export const scoreTone = (score) => {
  if (score >= 90) return 'success'
  if (score >= 50) return 'warning'
  return 'danger'
}

/**
 * Pre-fill values for the "fill from my form" action. Returns only the keys it
 * can meaningfully suggest, so the caller never blanks a field it can't improve.
 */
export const suggestSeoFromForm = (form, context = {}) => {
  const { appName = 'Formy' } = context
  const suggestion = {}

  const formTitle = trimmed(form?.title)
  if (formTitle) {
    const withBrand = `${formTitle} | ${appName}`
    suggestion.page_title = withBrand.length <= SEO_TITLE.recommendedMax
      ? withBrand
      : truncateAtWord(formTitle, SEO_TITLE.recommendedMax)
  }

  const formDescription = stripHtml(form?.description)
  if (formDescription) {
    suggestion.page_description = truncateAtWord(formDescription, SEO_DESCRIPTION.recommendedMax)
  }

  return suggestion
}
