// Formy SERP-appearance contract — the pure, dependency-free rules that govern
// how our pages can actually show up in Google Search results in 2026.
//
// WHY THIS EXISTS
// ---------------
// "Rich results" are not a fixed list — Google retires them. Chasing a feature
// that no longer renders is wasted effort (and can mislead future title/JSON-LD
// work). This module is the single, tested source of truth for which SERP
// levers are still LIVE versus inert, plus the validators that keep the live
// ones eligible. It is consumed by `useOpnSeoMeta` (breadcrumb emission) and by
// `test/unit/seo-structured-data-contract.test.ts` (the guard).
//
// SERP-FEATURE STATUS — reviewed against Google Search Central on 2026-09-15:
//   • BreadcrumbList .......... LIVE   (desktop; mobile display removed Jan 2025)
//   • Organization / site name  LIVE   (logo + name; from WebSite/Organization)
//   • SoftwareApplication ..... LIVE*  (*needs aggregateRating/review to render
//                                       a star rich result — we intentionally
//                                       omit ratings to avoid fabrication, so it
//                                       stays a valid-but-plain entity)
//   • FAQ (FAQPage) ........... REMOVED 2026-05-07 — no longer shown for ANY
//                                       site (the gov/health carve-out ended).
//   • HowTo ................... REMOVED 2023-09 — deprecated on all devices.
//   • Sitelinks searchbox ..... REMOVED 2024 — SearchAction renders nothing.
// Google's guidance: inert structured data "does not cause problems for Search,
// but also has no visible effects", so we KEEP existing FAQ/HowTo/SearchAction
// blocks (removing them is churn with regression risk) but never treat them as
// CTR levers. The live levers below are what this contract protects.
//
// TITLE LINKS — we author the title; Google chooses the displayed title link.
// Accurate, distinctive titles should agree with visible content and language.
// Google may select other text when titles are inaccurate, stale or repetitive.
// Character/pixel budgets below are local editorial heuristics, not Google
// eligibility limits or promises about truncation, CTR or ranking.
// Put the brand suffix last so the descriptive topic comes first.

export const BRAND = 'Formy'

// Desktop title links truncate around ~600px. For Hebrew (narrower glyphs than
// Latin caps) this is roughly ~60 characters before the clip becomes likely.
export const DESKTOP_TITLE_BUDGET = 60

// Machine-readable status of every SERP feature our JSON-LD touches, so tests
// and future authors can assert intent instead of rediscovering it.
export const SERP_FEATURE_STATUS = Object.freeze({
  breadcrumb: 'live',
  organization: 'live',
  siteName: 'live',
  softwareApplication: 'live',
  faqPage: 'removed-2026-05-07',
  howTo: 'removed-2023-09',
  sitelinksSearchbox: 'removed-2024',
})

const HEBREW_CHAR = /[\u0590-\u05FF]/
const LATIN_CHAR = /[A-Za-z]/

export const containsHebrew = (value) => HEBREW_CHAR.test(String(value || ''))

// A title is a writing-system mismatch when it is Latin-only on a Hebrew-first
// site: no Hebrew character anywhere, but Latin letters present. Brand names
// inside an otherwise-Hebrew title (e.g. "חלופה ל-Google Forms") are fine.
export const isLatinOnlyTitle = (value) => {
  const text = String(value || '')
  return !HEBREW_CHAR.test(text) && LATIN_CHAR.test(text)
}

// Mirror of app.vue's titleTemplate: append " - <brand>" unless the title
// already contains the brand (avoids "Foo - Formy - Formy" duplication).
export const renderTitleWithBrand = (title, brand = BRAND) => {
  const text = String(title || '')
  if (!text) return brand
  return text.includes(brand) ? text : `${text} - ${brand}`
}

export const brandOccurrences = (renderedTitle, brand = BRAND) =>
  (String(renderedTitle || '').match(new RegExp(brand, 'g')) || []).length

// The inverse of `renderTitleWithBrand`, for the one place the brand must NOT
// appear: a visible on-page <h1>. Curated meta_titles carry a terminal
// " | Formy" for the SERP (see the title-link notes above), and the template
// type/industry pages render that same string as their heading — so visitors
// read the site name inside the page title.
//
// Only a brand token that is *separated* is stripped: the separator must be
// surrounded by whitespace, so a brand woven into the sentence ("...ב-Formy",
// "חלופה ל-Google Forms") is left intact. Returns the original text when
// stripping would empty the heading — a blank <h1> is worse than a suffixed
// one (same three-state trap as the localizer's inherited fields).
const SEPARATOR = '[|\\-\u2013\u2014\u00b7]'

export const stripBrandSuffix = (title, brand = BRAND) => {
  const text = String(title || '').trim()
  if (!text || !brand) return text
  const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const stripped = text
    .replace(new RegExp(`\\s+${SEPARATOR}\\s+${escaped}\\s*$`), '')
    .trim()
  return stripped || text
}

// True when the brand token appears but is NOT at the end of the title — the
// dangerous case where desktop truncation could clip descriptive keywords
// before reaching (and dropping) the brand.
export const hasNonTerminalBrand = (title, brand = BRAND) => {
  const text = String(title || '').trim()
  if (!text.includes(brand)) return false
  return !new RegExp(`${brand}\\s*$`).test(text)
}

// Audit a single title against the structural (non-keyword) desktop-CTR rules.
// Returns an array of human-readable problems ([] === clean).
export const auditTitle = (title, brand = BRAND) => {
  const problems = []
  const text = String(title || '')
  if (!text.trim()) {
    problems.push('empty title')
    return problems
  }
  if (isLatinOnlyTitle(text)) problems.push('latin-only title on a Hebrew site (Google will rewrite it)')
  const rendered = renderTitleWithBrand(text, brand)
  if (brandOccurrences(rendered, brand) > 1) problems.push('brand name duplicated')
  if (hasNonTerminalBrand(text, brand)) problems.push('brand is not terminal — truncation could clip keywords')
  return problems
}

// ─── FIRST-GLANCE SNIPPET CONTRACT ───────────────────────────────────────────
// The desktop budgets above govern WHERE a snippet is truncated; this block
// governs WHAT survives the truncation on the narrowest surface.
//
// CORRECTED 2026-07-30 (Row 5) — the previous note here claimed the money
// queries are "overwhelmingly mobile". Live GSC (Israel, 90d to 2026-07-27)
// says the opposite, and the mistake matters because it justified squeezing
// titles into the 40-char mobile window on queries that are almost entirely
// desktop:
//   sitewide            desktop 50,546 imp (78.2%) · mobile 14,004 (21.7%)
//   טופס 101 להדפסה      desktop  3,260 imp (98.7%) · mobile     44  (1.3%)
//   חתימה דיגיטלית       desktop    306 imp (76.1%) · mobile     94 (23.4%)
//   יצירת טופס חכם       desktop    190 imp (66.9%) · mobile     94 (33.1%)
// Mobile CTR does run higher (1.57% vs 0.99% sitewide, ~1.6x), so mobile is
// worth protecting — but it is the minority of impressions, not the majority.
//
// The front-load rule below survives the correction on its own merits: on BOTH
// devices the searcher decides on the first glance, and the one lever fully in
// our control is keeping the primary keyword inside the opening window so
// truncation only ever clips the tail (brand / secondary clause) and never the
// query-matching keyword. What the correction changes is the *budget*: a
// desktop-dominant title has ~60 chars to work with, not 40, and the chars
// after the keyword should carry a reason to click (free / official / no
// signup), not a product restatement.
//
// These are deliberately FRONT-LOAD windows, not hard maximums. A longer title
// or description is fine as long as the keyword leads — that is the precise,
// non-churny rule: we never force a rewrite of a compliant page, we only fail
// the ones whose keyword has drifted past the fold of the snippet.

// First-glance window of a phone title link (~the first line of a mobile SERP).
export const MOBILE_TITLE_FRONTLOAD_WINDOW = 40

// Mobile description snippets surface the value hook in roughly the first ~120
// characters before the tail is clipped, so the keyword/hook must lead.
export const MOBILE_DESCRIPTION_FRONTLOAD_WINDOW = 120

// Strip bidi/format controls and collapse whitespace so a Hebrew keyword matches
// regardless of surrounding RTL marks or incidental spacing. Pure, allocation-light.
const normalizeForFrontload = (value) =>
  String(value || '')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

// True when `keyword` is fully contained within the first `window` characters of
// `text` — i.e. it leads the snippet and survives mobile truncation. An empty
// keyword means "nothing to enforce" (true) so callers stay total.
export const isKeywordFrontLoaded = (text, keyword, window) => {
  const haystack = normalizeForFrontload(text)
  const needle = normalizeForFrontload(keyword)
  if (!needle) return true
  const index = haystack.indexOf(needle)
  return index !== -1 && index + needle.length <= window
}

// Audit a title for mobile keyword front-loading. Returns human-readable
// problems ([] === clean), mirroring auditTitle/auditDescription so one contract
// test can audit every surface with a single shape.
export const auditTitleKeywordFrontload = (
  title,
  keyword,
  window = MOBILE_TITLE_FRONTLOAD_WINDOW,
) => {
  const problems = []
  const text = normalizeForFrontload(title)
  if (!text) {
    problems.push('empty title')
    return problems
  }
  if (!normalizeForFrontload(keyword)) {
    problems.push('no keyword supplied to the front-load audit')
    return problems
  }
  if (!isKeywordFrontLoaded(text, keyword, window)) {
    problems.push(
      `keyword "${keyword}" not front-loaded within the first ${window} chars (mobile truncation clips it / weak first-glance match)`,
    )
  }
  return problems
}

// Audit a meta description for the mobile snippet: the keyword / value hook must
// lead so the truncated mobile snippet still earns the click.
export const auditMobileDescription = (
  description,
  keyword,
  window = MOBILE_DESCRIPTION_FRONTLOAD_WINDOW,
) => {
  const problems = []
  const text = normalizeForFrontload(description)
  if (!text) {
    problems.push('empty description')
    return problems
  }
  if (normalizeForFrontload(keyword) && !isKeywordFrontLoaded(text, keyword, window)) {
    problems.push(
      `keyword "${keyword}" not in the first ${window} chars (mobile snippet truncates the value hook before it)`,
    )
  }
  return problems
}
// ─────────────────────────────────────────────────────────────────────────────

// FALLBACK TEMPLATE META (SEO-043) — the title/description used for a template
// page that has NO curated `seo_title`/`seo_description`. ~49 of ~94 template
// pages fall through to these, so the fallback IS the dominant template-meta
// surface. The pre-SEO-043 fallback was the bare template `name` (e.g. "תבנית
// לטופס משוב לקוח"), which lacks the Hebrew intent qualifier searchers actually
// type and leaves desktop-title width unused before the global " - Formy"
// suffix. These helpers ENRICH (never rewrite or shorten) the fallback so the
// baseline meta on every un-curated template page matches query intent without
// ever overflowing the desktop title budget.

// The global titleTemplate in app.vue appends " - <brand>" to every <title>.
// The fallback chunk must reserve that width so the rendered title stays inside
// the desktop budget and truncation only ever clips the (separately-rendered)
// brand — never the descriptive keywords.
export const BRAND_SUFFIX_WIDTH = ` - ${BRAND}`.length

// Hebrew language qualifier Israeli searchers append to template/form queries
// ("טופס … בעברית"). Adding it both matches that intent and raises Google's
// language confidence on the page. It appends cleanly to every "תבנית ל…" name.
export const TEMPLATE_TITLE_QUALIFIER = 'בעברית'

// Build the fallback <title> chunk for a template that has no curated seo_title.
// Appends TEMPLATE_TITLE_QUALIFIER to the name only when it is not already
// present AND the rendered title (chunk + brand suffix) still fits the desktop
// budget. Pure enrichment: it can never return something worse than `name`.
export const deriveTemplateTitle = (name) => {
  const base = String(name || '').trim()
  if (!base) return base
  if (base.includes(TEMPLATE_TITLE_QUALIFIER)) return base
  const candidate = `${base} ${TEMPLATE_TITLE_QUALIFIER}`
  return candidate.length + BRAND_SUFFIX_WIDTH <= DESKTOP_TITLE_BUDGET ? candidate : base
}

// Meta descriptions truncate around ~160 chars on desktop.
export const DESKTOP_DESCRIPTION_BUDGET = 160

// Honest, page-accurate call-to-action appended to the fallback description.
// Every Formy template can be turned into a live online form for free with no
// install, so this is true for all templates and adds the מקוון/חינם intent
// signals to the SERP snippet.
export const TEMPLATE_DESCRIPTION_CTA = 'צרו טופס מקצועי אונליין בחינם, בלי התקנה.'

// Value tokens that mean the short_description already carries the CTA's intent,
// so re-appending it would be redundant.
const TEMPLATE_DESCRIPTION_CTA_TOKENS = ['חינם', 'אונליין', 'מקוון']

// Build the fallback meta description from a template's short_description.
// Appends the CTA only when (a) the description doesn't already signal free/
// online intent and (b) the result still fits the desktop description budget.
// Pure enrichment: never returns something worse than short_description.
export const deriveTemplateDescription = (shortDescription) => {
  const base = String(shortDescription || '').trim()
  if (!base) return base
  if (TEMPLATE_DESCRIPTION_CTA_TOKENS.some((token) => base.includes(token))) return base
  const candidate = `${base} ${TEMPLATE_DESCRIPTION_CTA}`
  return candidate.length <= DESKTOP_DESCRIPTION_BUDGET ? candidate : base
}

// Audit a single meta description against the desktop-snippet budget. Google
// truncates the SERP description around ~160 characters on desktop (fewer on
// mobile), cutting off the tail — and with it the value hook / CTA that earns
// the click. A page-1 result with a truncated, hook-less snippet is the classic
// "ranks but nobody clicks" CTR leak. Returns an array of human-readable
// problems ([] === clean), mirroring auditTitle so the contract test can audit
// titles and descriptions with the same shape.
export const auditDescription = (description, budget = DESKTOP_DESCRIPTION_BUDGET) => {
  const problems = []
  const text = String(description || '').trim()
  if (!text) {
    problems.push('empty description')
    return problems
  }
  if (text.length > budget) {
    problems.push(`description ${text.length} > ${budget} (Google truncates the tail — value hook lost)`)
  }
  return problems
}

const ensureLeadingSlash = (path) => (String(path).startsWith('/') ? path : `/${path}`)

export const toAbsoluteSeoUrl = (value, origin) => {
  if (value === null || value === undefined || value === '') return value
  if (typeof value !== 'string') return value
  if (/^(https?:|data:)/i.test(value)) return value
  if (value.startsWith('//')) {
    return `${/^https?:/i.exec(origin || '')?.[0] || 'https:'}${value}`
  }
  if (!origin) return value
  return `${String(origin).trim().replace(/\/+$/, '')}${ensureLeadingSlash(value)}`
}

// Build a Google-valid BreadcrumbList from already-resolved items
// ([{ name, url }]). The current page (last item) may omit `url`; it falls back
// to `currentUrl` (the canonical). Returns null when there is nothing to emit so
// callers never ship an empty/invalid breadcrumb.
//
// Google still supports breadcrumb markup and desktop presentation. Its mobile
// URL display no longer includes breadcrumbs; absence there is not a defect.
export const buildBreadcrumbListJsonLd = (items, { origin = '', currentUrl = null } = {}) => {
  if (!Array.isArray(items) || items.length === 0) return null
  const lastIndex = items.length - 1
  const itemListElement = items.map((item, index) => {
    const name = item?.name
    const rawUrl = item?.url || (index === lastIndex ? currentUrl : null)
    const node = { '@type': 'ListItem', position: index + 1, name }
    if (rawUrl) node.item = toAbsoluteSeoUrl(rawUrl, origin)
    return node
  })
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement,
  }
}

// Validate a BreadcrumbList node against Google's requirements. Every ListItem
// needs a 1-based sequential `position` and a non-empty `name`; every item
// except the last (the current page) must carry an `item` URL. Returns problems.
export const validateBreadcrumbList = (node) => {
  const problems = []
  if (!node || node['@type'] !== 'BreadcrumbList') return ['not a BreadcrumbList']
  const list = node.itemListElement
  if (!Array.isArray(list) || list.length === 0) return ['empty itemListElement']
  list.forEach((entry, index) => {
    if (entry?.['@type'] !== 'ListItem') problems.push(`item ${index}: not a ListItem`)
    if (entry?.position !== index + 1) problems.push(`item ${index}: position must be ${index + 1}`)
    if (!entry?.name) problems.push(`item ${index}: missing name`)
    const isLast = index === list.length - 1
    if (!isLast && !entry?.item) problems.push(`item ${index}: intermediate crumb missing item URL`)
  })
  return problems
}

const walkObjects = (value, visit) => {
  if (Array.isArray(value)) {
    value.forEach((entry) => walkObjects(entry, visit))
    return
  }
  if (value && typeof value === 'object') {
    visit(value)
    Object.keys(value).forEach((key) => walkObjects(value[key], visit))
  }
}

// Every object that declares both @type and @id is a node definition.
export const collectDeclaredIds = (graph) => {
  const ids = new Set()
  walkObjects(graph, (node) => {
    if (node['@id'] && node['@type']) ids.add(node['@id'])
  })
  return ids
}

// A bare { "@id": "…" } object (no @type, single key) is a *reference* to a node
// elsewhere. Returns any reference whose target is not declared in the same
// graph — i.e. a dangling @id that would break the JSON-LD entity graph.
export const findDanglingIdReferences = (graph) => {
  const declared = collectDeclaredIds(graph)
  const dangling = []
  walkObjects(graph, (node) => {
    const keys = Object.keys(node)
    if (node['@id'] && !node['@type'] && keys.length === 1 && !declared.has(node['@id'])) {
      dangling.push(node['@id'])
    }
  })
  return dangling
}

// Required-property checks for the LIVE entity types (so a refactor can't strip
// a field Google needs for the Organization rich result / site name / app card).
export const validateOrganizationNode = (org) => {
  const problems = []
  if (org?.['@type'] !== 'Organization') return ['not an Organization']
  if (!org.name) problems.push('missing name')
  if (!org.url) problems.push('missing url')
  const logoUrl = org.logo?.url || org.logo?.['@id']
  if (!logoUrl) problems.push('missing logo')
  return problems
}

export const validateWebSiteNode = (site) => {
  const problems = []
  if (site?.['@type'] !== 'WebSite') return ['not a WebSite']
  if (!site.name) problems.push('missing name')
  if (!site.url) problems.push('missing url')
  if (!site.inLanguage) problems.push('missing inLanguage')
  if (!site.publisher?.['@id']) problems.push('missing publisher @id link')
  return problems
}

export const validateSoftwareApplicationNode = (app) => {
  const problems = []
  if (app?.['@type'] !== 'SoftwareApplication') return ['not a SoftwareApplication']
  if (!app.name) problems.push('missing name')
  if (app.offers?.price === undefined || app.offers?.price === null) problems.push('missing offers.price')
  if (!app.offers?.priceCurrency) problems.push('missing offers.priceCurrency')
  return problems
}

// ───────────────────────────────────────────────────────────────────────────
// ANNUAL GOV-FORM TITLE CONVENTION — year + intent modifiers (the CTR lever)
// ───────────────────────────────────────────────────────────────────────────
// Israeli searchers consistently append a TAX YEAR (2026/2025) and an INTENT
// MODIFIER (להדפסה / להורדה / מקוון / PDF / דיגיטלי) to government-form queries
// — e.g. "טופס 101 להורדה 2026". A page-1 result whose <title> omits the year or
// the modifier loses the click to a competitor whose title mirrors the query:
// the classic "ranks but 0% CTR" leak (GSC: "טופס 101 להורדה 2026" 38 impressions
// @ pos 7.8, 0% CTR). This section is the single, tested source of truth for that
// convention so no annual-form page can silently drop a modifier or carry a year
// that has rolled into the past.
//
// Review baseline, not a render-time substitution. A calendar change cannot
// update tax rules, official editions, historic periods or article evidence.
// The freshness report flags review work; only reviewed source edits change
// the years shown in titles, descriptions, headings and structured data.
export const SEO_GOV_FORM_ANCHOR_YEAR = 2026

// The Hebrew intent qualifiers Israeli searchers append to gov-form queries. A
// compliant annual-form title must carry at least one of these so its SERP
// snippet mirrors the searcher's intent (download / print / online / digital).
export const GOV_FORM_INTENT_MODIFIERS = Object.freeze([
  'להדפסה', // for printing
  'להורדה', // for download
  'מקוון', // online
  'אונליין', // online (transliterated)
  'דיגיטלי', // digital
  'למילוי', // to fill
  'PDF',
])

// The live Gregorian year is used to flag review work, never to rewrite copy.
export const currentSeoYear = (now = new Date()) => now.getFullYear()

// Every 20xx year token in a title/string, as numbers ([] when none).
export const yearTokens = (text) => (String(text ?? '').match(/20\d\d/g) || []).map(Number)

// True when a title carries at least one Hebrew intent modifier searchers append.
export const hasIntentModifier = (title) =>
  GOV_FORM_INTENT_MODIFIERS.some((modifier) => String(title ?? '').includes(modifier))

// Audit an annual gov-form title against the FULL convention: the structural
// title rules (auditTitle) PLUS the year + intent-modifier requirements. The
// year check is a WINDOW — {currentYear−1, currentYear} — not an exact match, so
// it passes both the current-tax-year forms (101/116/119/1345: "…2026") and the
// reporting-year form (1346: "…2025", one behind) while still failing a year that
// has rolled into the past or a typo'd future year. Returns an array of
// human-readable problems ([] === compliant), mirroring auditTitle's shape.
export const auditGovFormTitle = (
  title,
  { currentYear = currentSeoYear(), requireModifier = true } = {},
) => {
  const problems = auditTitle(title)
  const text = String(title ?? '')
  const years = yearTokens(text)
  if (years.length === 0) {
    problems.push('missing tax-year token (searchers append 2026/2025)')
  } else {
    for (const year of years) {
      if (year < currentYear - 1) problems.push(`stale tax year ${year} (current is ${currentYear})`)
      else if (year > currentYear) problems.push(`future tax year ${year} (current is ${currentYear})`)
    }
  }
  if (requireModifier && !hasIntentModifier(text)) {
    problems.push(`missing intent modifier (one of: ${GOV_FORM_INTENT_MODIFIERS.join(' / ')})`)
  }
  return problems
}
