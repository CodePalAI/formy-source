/**
 * @fileoverview Pure helpers behind Formy's public changelog (SEO + GEO plan
 * item #33): /changelog, the monthly digests (/changelog/<yyyy-mm>) and the RSS
 * feed (/changelog/feed.xml). No Vue and no network, so the pages, the feed's
 * server route, the sitemap and the unit tests read the changelog the same way.
 *
 * The entries live in client/data/changelog/<yyyy-mm>.js (the rules are in
 * client/data/changelog/index.js). Their plan line is never written by hand:
 * it is resolved from the /features directory row an entry names, against the
 * plan matrix and production switches the caller passes (the live ones on the
 * pages, the verified fallback in the feed), exactly as /features resolves it.
 */

import { FALLBACK_PLAN_MATRIX } from './billing/plan-matrix.js'
import {
  AVAILABILITY_LABELS,
  isLiveOwnerPath,
  resolveAvailability,
  resolveDetails,
  resolveOwner,
} from './seo/capability-directory.js'
import { israelMidnightIso } from './video/media-time.js'
import { CAPABILITY_ROWS } from '../data/seo/capability-directory.js'
import { getHelpArticle, helpArticlePath } from '../data/help/catalog.js'
import { CHANGELOG_AUTHOR_ID, CHANGELOG_FEED_PATH, CHANGELOG_MONTHS, CHANGELOG_PATH } from '../data/changelog/index.js'
import { authorPersonJsonLd, getAuthor } from '../data/authors.js'

export { CHANGELOG_FEED_PATH, CHANGELOG_PATH }

export const HEBREW_MONTHS = Object.freeze([
  'ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר',
])

/** What the plan line says it reflects: availability today, not at launch. */
export const AVAILABILITY_PREFIX = 'זמינות היום:'

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/

// Built on first use, so a page that only lists the months (the HTML sitemap)
// never indexes the whole capability directory.
let rowsById = null
const rowById = (id) => {
  rowsById ??= new Map(CAPABILITY_ROWS.map((row) => [row.id, row]))
  return rowsById.get(id)
}

const stripTrailingSlash = (origin) => String(origin || '').replace(/\/$/, '')

/** "12 באוגוסט 2026", the same on the server and in every browser. */
export function hebrewDate(date) {
  const match = DATE_PATTERN.exec(String(date || ''))
  if (!match) return ''
  const [, year, month, day] = match
  return `${Number(day)} ב${HEBREW_MONTHS[Number(month) - 1]} ${year}`
}

/** "אוגוסט 2026" for '2026-08'. */
export function hebrewMonth(slug) {
  const match = MONTH_PATTERN.exec(String(slug || ''))
  if (!match) return ''
  return `${HEBREW_MONTHS[Number(match[2]) - 1]} ${match[1]}`
}

/** "באוגוסט 2026" for '2026-08'. */
export const hebrewMonthIn = (slug) => {
  const name = hebrewMonth(slug)
  return name ? `ב${name}` : ''
}

export const monthPath = (slug) => `${CHANGELOG_PATH}/${slug}`
export const entryPath = (slug, entry) => `${monthPath(slug)}#${entry.id}`

const byDateDesc = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)

/**
 * The months with entries, newest first, each with its entries newest first.
 * A month without entries is left out: the changelog has no empty digests.
 */
export function changelogMonths(months = CHANGELOG_MONTHS) {
  return [...months]
    .filter((month) => Array.isArray(month?.entries) && month.entries.length > 0)
    .sort((a, b) => (a.slug < b.slug ? 1 : a.slug > b.slug ? -1 : 0))
    .map((month) => ({
      ...month,
      // A stable sort keeps the data's own order for entries of the same day.
      entries: [...month.entries].sort(byDateDesc),
    }))
}

/** One month by its slug ('2026-10'), or null when it has no digest. */
export function getChangelogMonth(slug, months = CHANGELOG_MONTHS) {
  return changelogMonths(months).find((month) => month.slug === slug) ?? null
}

/** The months before and after a digest, for its previous/next links. */
export function neighbourMonths(slug, months = CHANGELOG_MONTHS) {
  const list = changelogMonths(months)
  const index = list.findIndex((month) => month.slug === slug)
  if (index < 0) return { newer: null, older: null }
  return { newer: list[index - 1] ?? null, older: list[index + 1] ?? null }
}

/** Every entry with its month's slug, newest first. */
export function changelogEntries(months = CHANGELOG_MONTHS) {
  return changelogMonths(months)
    .flatMap((month) => month.entries.map((entry) => ({ ...entry, month: month.slug })))
    .sort(byDateDesc)
}

/** The day the changelog last changed: the newest `updatedAt` of its months. */
export function changelogUpdatedAt(months = CHANGELOG_MONTHS) {
  return changelogMonths(months).reduce((latest, month) => (month.updatedAt > latest ? month.updatedAt : latest), '')
}

/** Every capability id the entries depend on, for the page-provenance records. */
export function changelogCapabilities(entries) {
  return [...new Set(entries.flatMap((entry) => entry.capabilities || []))]
}

/**
 * What the plan line shows for an entry today: the availability of its first
 * capability's /features row against the matrix and switches passed in, plus
 * the plan details the entry names for parts of it (`planDetails`; a row's own
 * details describe the row, not the change, so they are not repeated here).
 * Any other /features row the entry names that production has switched off is
 * listed as unavailable, so a partly switched-off change never reads as fully
 * available. An entry with its own `planLabel` shows that; an entry of small
 * fixes (`items`) has no plan line.
 */
export function resolveEntryAvailability(entry, { matrix = FALLBACK_PLAN_MATRIX, flags = {} } = {}) {
  if (entry.planLabel) return { status: 'stated', label: entry.planLabel, trialWithheld: false, details: [], unavailable: [] }
  if (entry.items?.length) return null
  const row = rowById(entry.capabilities?.[0])
  if (!row) return null
  const availability = resolveAvailability(row, { matrix, flags })
  const unavailable = (entry.capabilities || []).slice(1)
    .map((id) => rowById(id))
    .filter((other) => other && resolveAvailability(other, { matrix, flags }).status === 'unavailable')
    .map((other) => other.name)
  const details = [
    ...resolveDetails({ details: entry.planDetails || [] }, availability, { matrix }).map((detail) => detail.text),
    ...unavailable.map((name) => `${name}: ${AVAILABILITY_LABELS.unavailable}`),
  ]
  return { status: availability.status, label: availability.label, trialWithheld: availability.trialWithheld, details, unavailable }
}

/**
 * The plan line as one short text, for the places that show it in a line
 * (the /changelog lists and the RSS feed): the label, and that the 14-day
 * trial does not include it where that applies.
 */
export function availabilityText(availability) {
  if (!availability) return ''
  return availability.trialWithheld ? `${availability.label} · ${AVAILABILITY_LABELS.trial}` : availability.label
}

/**
 * The pages an entry links to: its own `links`, or else the live owner page of
 * its first /features row, or else that row on /features itself; then, when
 * the entry names one (`help`), the help-center article that walks through
 * doing it.
 */
export function resolveEntryLinks(entry) {
  const links = [...(entry.links || [])]
  if (!links.length) {
    const row = rowById(entry.capabilities?.[0])
    const owner = row ? resolveOwner(row.owners) : null
    if (owner) links.push({ to: owner.path, label: owner.label })
    else if (row) links.push({ to: `/features#cap-${row.id}`, label: `${row.name} ברשימת היכולות` })
  }
  const article = entry.help ? getHelpArticle(entry.help) : null
  if (article) links.push({ to: helpArticlePath(article.slug), label: article.title })
  return links
}

/** Whether a link target is a page this site serves today (for the tests and the link audit). */
export const changelogLinkIsLive = (to) => {
  const path = String(to || '').split('#')[0]
  if (path === '/features') return true
  const helpSlug = /^\/help\/([^/]+)$/.exec(path)?.[1]
  if (helpSlug) return Boolean(getHelpArticle(helpSlug))
  return isLiveOwnerPath(path)
}

/** An entry as the pages render it. */
export function resolveChangelogEntry(entry, options = {}) {
  return {
    ...entry,
    dateLabel: hebrewDate(entry.date),
    items: (entry.items || []).map((item) => ({ ...item, dateLabel: hebrewDate(item.date) })),
    availability: resolveEntryAvailability(entry, options),
    links: resolveEntryLinks(entry),
  }
}

/**
 * The real screenshots a month's digest shows, one per entry that has one, in
 * the order of its entries (components/pages/changelog/ChangelogEntry.vue).
 * The image sitemap (lib/seo/content-image-sitemap.js) lists them all.
 */
export const changelogMonthImages = (month) => (month?.entries || []).map((entry) => entry.image).filter(Boolean)

/** The first real screenshot in a month, for its BlogPosting `image`. */
export const monthImage = (month) => changelogMonthImages(month)[0] ?? null

// Both changelog pages show the author's byline avatar, so his node names that file.
const authorNode = (origin) => {
  const author = getAuthor(CHANGELOG_AUTHOR_ID)
  return authorPersonJsonLd(author, origin, { image: 'avatar' })
}

/**
 * schema.org ItemList of the entries a page shows, newest first. Each item is
 * the entry itself (its anchor on its digest), with the day it went live as its
 * `temporalCoverage`: the date the entry is about, not the day it was written.
 */
export function buildChangelogItemList(entries, { origin = '', id, name } = {}) {
  const base = stripTrailingSlash(origin)
  return {
    '@type': 'ItemList',
    ...(id ? { '@id': id } : {}),
    name,
    itemListOrder: 'https://schema.org/ItemListOrderDescending',
    numberOfItems: entries.length,
    itemListElement: entries.map((entry, index) => {
      const url = `${base}${entryPath(entry.month, entry)}`
      return {
        '@type': 'ListItem',
        position: index + 1,
        url,
        item: {
          '@type': 'CreativeWork',
          '@id': url,
          url,
          name: entry.title,
          description: entry.summary,
          temporalCoverage: entry.date,
          inLanguage: 'he-IL',
        },
      }
    }),
  }
}

/** JSON-LD for /changelog: the collection page and the list of every entry. */
export function buildChangelogIndexJsonLd({ origin = '', name, description, months = CHANGELOG_MONTHS } = {}) {
  const base = stripTrailingSlash(origin)
  const url = `${base}${CHANGELOG_PATH}`
  const updatedAt = changelogUpdatedAt(months)
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${url}#webpage`,
    url,
    name,
    description,
    inLanguage: 'he-IL',
    ...(updatedAt ? { dateModified: israelMidnightIso(updatedAt) } : {}),
    ...(base ? { isPartOf: { '@id': `${base}/#website` } } : {}),
    author: authorNode(base),
    publisher: base ? { '@id': `${base}/#organization` } : { '@type': 'Organization', name: 'Formy' },
    mainEntity: buildChangelogItemList(changelogEntries(months), {
      origin: base,
      id: `${url}#entries`,
      name: 'עדכוני המוצר של Formy',
    }),
  }
}

/** JSON-LD for a monthly digest: the dated post and the list of its entries. */
export function buildDigestJsonLd(month, { origin = '', headline, description } = {}) {
  const base = stripTrailingSlash(origin)
  const url = `${base}${monthPath(month.slug)}`
  const image = monthImage(month)
  const entries = month.entries.map((entry) => ({ ...entry, month: month.slug }))
  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    '@id': `${url}#article`,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    url,
    headline,
    description,
    inLanguage: 'he-IL',
    datePublished: israelMidnightIso(month.publishedAt),
    dateModified: israelMidnightIso(month.updatedAt),
    temporalCoverage: month.slug,
    ...(image ? { image: `${base}${image.jpg}` } : {}),
    author: authorNode(base),
    publisher: base ? { '@id': `${base}/#organization` } : { '@type': 'Organization', name: 'Formy' },
    ...(base ? { isPartOf: { '@id': `${base}${CHANGELOG_PATH}#webpage` } } : {}),
    hasPart: buildChangelogItemList(entries, { origin: base, id: `${url}#entries`, name: `עדכוני Formy ${hebrewMonthIn(month.slug)}` }),
  }
}

const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }
export const escapeXml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => XML_ESCAPES[char])

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * RFC 822 date-time for a day in Israel ('2026-10-16' → 'Fri, 16 Oct 2026
 * 00:00:00 +0300'): midnight Israel time with the offset Israel used that day,
 * the same instant the sitemap and the video dates use (israelMidnightIso).
 */
export function rfc822IsraelDate(date) {
  const iso = israelMidnightIso(date)
  if (!iso) return ''
  const [, year, month, day] = DATE_PATTERN.exec(date)
  const weekday = WEEKDAYS[new Date(Date.UTC(Number(year), Number(month) - 1, Number(day))).getUTCDay()]
  const offset = iso.slice(-6).replace(':', '')
  return `${weekday}, ${day} ${MONTHS_EN[Number(month) - 1]} ${year} 00:00:00 ${offset}`
}

const feedItemHtml = (entry, availability) => {
  const parts = [`<p>${escapeXml(entry.summary)}</p>`]
  if (entry.items?.length) {
    parts.push(`<ul>${entry.items.map((item) => `<li>${escapeXml(hebrewDate(item.date))}: ${escapeXml(item.text)}</li>`).join('')}</ul>`)
  }
  if (entry.why) parts.push(`<p>${escapeXml(entry.why)}</p>`)
  if (availability) {
    const line = [availabilityText(availability), ...availability.details].join(' · ')
    parts.push(`<p>${escapeXml(`${AVAILABILITY_PREFIX} ${line}`)}</p>`)
  }
  return `<div dir="rtl">${parts.join('')}</div>`
}

/**
 * The RSS 2.0 feed of every entry, newest first. Each item is dated by the day
 * its change went live (the channel description says so), links to its anchor
 * on its month's digest, and carries the same text and plan line as the page.
 */
export function buildChangelogFeed({ origin = '', months = CHANGELOG_MONTHS, matrix = FALLBACK_PLAN_MATRIX, flags = {} } = {}) {
  const base = stripTrailingSlash(origin)
  const author = getAuthor(CHANGELOG_AUTHOR_ID)
  const entries = changelogEntries(months)
  const updatedAt = changelogUpdatedAt(months)
  const items = entries.map((entry) => {
    const url = `${base}${entryPath(entry.month, entry)}`
    return [
      '    <item>',
      `      <title>${escapeXml(entry.title)}</title>`,
      `      <link>${escapeXml(url)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(url)}</guid>`,
      `      <pubDate>${rfc822IsraelDate(entry.date)}</pubDate>`,
      `      <dc:creator>${escapeXml(author.name)}</dc:creator>`,
      `      <category>${escapeXml(hebrewMonth(entry.month))}</category>`,
      `      <description>${escapeXml(feedItemHtml(entry, resolveEntryAvailability(entry, { matrix, flags })))}</description>`,
      '    </item>',
    ].join('\n')
  })
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    '  <channel>',
    '    <title>מה חדש ב-Formy</title>',
    `    <link>${escapeXml(`${base}${CHANGELOG_PATH}`)}</link>`,
    `    <atom:link href="${escapeXml(`${base}${CHANGELOG_FEED_PATH}`)}" rel="self" type="application/rss+xml"/>`,
    `    <description>${escapeXml('השינויים ב-Formy שלקוחות רואים, כל אחד מתוארך ביום שבו עלה לאוויר ב-formy.co.il, עם מה שהוא נותן ובאיזה מסלול הוא זמין היום.')}</description>`,
    '    <language>he</language>',
    ...(updatedAt ? [`    <lastBuildDate>${rfc822IsraelDate(updatedAt)}</lastBuildDate>`] : []),
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n')
  return { xml, lastModified: updatedAt ? israelMidnightIso(updatedAt) : null }
}
