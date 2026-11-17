/**
 * @fileoverview The dated "read and checked" line a reviewed page shows, and the
 * `reviewedBy` / `lastReviewed` it adds to the page's WebPage node.
 *
 * Both come from one record, data/seo/owner-reviews.js, so the line and the
 * markup can never disagree, and a page nobody reviewed never claims a review.
 * The line is rendered by components/global/OwnerReviewNote.vue (also inside
 * ContentProvenanceNote); the markup by plugins/owner-review-jsonld.js.
 */
import { getPerson, personJsonLd } from '../../data/authors.js'
import { OWNER_REVIEWS, PAGE_REVIEWERS } from '../../data/seo/owner-reviews.js'
import { englishDateLabel, hebrewDateLabel } from './content-provenance-note.js'
import { isCalendarDate } from './page-provenance.js'

const DEFAULT_VERB = 'קרא ובדק'
const NOTE_LABEL = 'הערה:'
const NOTE_LABEL_EN = 'Note:'
const LEAD_EN = 'read and checked this page on '

// The line as plain text, the way the component renders it.
const lineText = (sentence, disclosure, note, noteLabel) => [
  sentence,
  disclosure,
  note ? `${noteLabel} ${note}` : null,
].filter(Boolean).join(' ')

/**
 * The path as the registry keys it: no query, no fragment, no trailing slash
 * (the home page is '/'), percent-escapes decoded.
 */
export function normalizeReviewPath(path) {
  let value = String(path ?? '').split(/[?#]/)[0].trim()
  try {
    value = decodeURI(value)
  }
  catch {
    // A malformed escape stays as it is; it simply matches no key.
  }
  if (!value.startsWith('/')) value = `/${value}`
  value = value.replace(/\/+$/, '')
  return value || '/'
}

/**
 * The reviews on record for a path, newest first, each with its line:
 * `{ reviewer, kind, person, name, path, reviewedOn, dateLabel, verb, lead,
 *   profession, disclosure, note, noteLabel, text }`. `text` is the line as a
 * reader sees it: "תומר גל קרא ובדק את העמוד הזה ב-12 בנובמבר 2026."
 * A record whose reviewer or date is unknown is skipped, never guessed.
 * `reviews`, `reviewers` and `people` (id → person record) are the real
 * registries unless a test passes its own.
 */
export function ownerReviewsFor(path, { reviews = OWNER_REVIEWS, reviewers = PAGE_REVIEWERS, people = getPerson } = {}) {
  const entry = reviews?.[normalizeReviewPath(path)]
  if (!entry) return []
  return [].concat(entry)
    .map((record) => {
      const reviewer = reviewers?.[record?.reviewer]
      const person = reviewer ? people(record?.reviewer) : null
      const dateLabel = isCalendarDate(record?.reviewedOn) ? hebrewDateLabel(record.reviewedOn) : null
      if (!reviewer || !person || !dateLabel) return null
      const kind = reviewer.kind === 'professional' ? 'professional' : 'owner'
      const verb = reviewer.verb || DEFAULT_VERB
      const profession = kind === 'professional' ? reviewer.profession || null : null
      const disclosure = kind === 'professional' ? reviewer.disclosure || null : null
      const note = typeof record.note === 'string' && record.note.trim() ? record.note.trim() : null
      const lead = `${verb} את העמוד הזה ב-`
      const who = profession ? `${person.name}, ${profession},` : person.name
      return {
        reviewer: record.reviewer,
        kind,
        person,
        name: person.name,
        path: person.path || null,
        reviewedOn: record.reviewedOn,
        dateLabel,
        verb,
        lead,
        profession,
        disclosure,
        note,
        noteLabel: NOTE_LABEL,
        text: lineText(`${who} ${lead}${dateLabel}.`, disclosure, note, NOTE_LABEL),
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.reviewedOn.localeCompare(a.reviewedOn))
}

/**
 * The same reviews for an English page. Only the owner's line has an English
 * wording; a professional's line, his profession and his disclosure are
 * recorded in Hebrew only, so it is left out rather than half-translated.
 */
export function ownerReviewsForEnglish(path, options = {}) {
  return ownerReviewsFor(path, options)
    .filter((review) => review.kind === 'owner')
    .map((review) => {
      const name = review.person.alternateName || review.name
      const dateLabel = englishDateLabel(review.reviewedOn)
      return {
        ...review,
        name,
        dateLabel,
        lead: LEAD_EN,
        noteLabel: NOTE_LABEL_EN,
        text: lineText(`${name} ${LEAD_EN}${dateLabel}.`, null, review.note, NOTE_LABEL_EN),
      }
    })
}

/**
 * `{ reviewedBy, lastReviewed }` for the page's WebPage node, or null when the
 * page has no review on record. The reviewer's node has no `image`: the review
 * line (OwnerReviewNote) names him in text and shows no photo.
 */
export function ownerReviewJsonLd(path, origin, options = {}) {
  const reviews = ownerReviewsFor(path, options)
  if (!reviews.length) return null
  return {
    reviewedBy: reviews.map((review) => personJsonLd(review.person, origin)),
    lastReviewed: reviews[0].reviewedOn,
  }
}

const WEB_PAGE_TYPES = new Set([
  'WebPage',
  'AboutPage',
  'CheckoutPage',
  'CollectionPage',
  'ContactPage',
  'FAQPage',
  'ItemPage',
  'MedicalWebPage',
  'ProfilePage',
  'QAPage',
  'SearchResultsPage',
])
const QUESTION_PAGE_TYPES = new Set(['FAQPage', 'QAPage'])

const typesOf = (node) => [].concat(node?.['@type'] ?? [])
const isWebPageNode = (node) => typesOf(node).some((type) => WEB_PAGE_TYPES.has(type))
const isQuestionPage = (node) => typesOf(node).every((type) => QUESTION_PAGE_TYPES.has(type))
const comparableUrl = (value) => String(value ?? '').split('#')[0].replace(/\/+$/, '')

/**
 * The page's own WebPage nodes in one JSON-LD document: top-level nodes (in an
 * array or an `@graph`) and their `mainEntityOfPage`, whose `url` or `@id`
 * (fragment aside) is the page's canonical URL. Breadcrumb items and other
 * nested references are never touched.
 */
function pageNodes(document, canonical) {
  const roots = []
  const visit = (value) => {
    if (Array.isArray(value)) return value.forEach(visit)
    if (!value || typeof value !== 'object') return
    if (Array.isArray(value['@graph'])) return value['@graph'].forEach(visit)
    roots.push(value)
  }
  visit(document)

  const candidates = []
  for (const node of roots) {
    candidates.push(node)
    const main = node.mainEntityOfPage
    if (main && typeof main === 'object' && !Array.isArray(main)) candidates.push(main)
  }
  return candidates.filter((node) => isWebPageNode(node)
    && [node.url, node['@id']].some((value) => value && comparableUrl(value) === canonical))
}

const parseJsonLd = (json) => {
  if (typeof json !== 'string' || !json) return null
  try {
    return JSON.parse(json)
  }
  catch {
    return null
  }
}

/**
 * Adds `reviewedBy` and `lastReviewed` to the page's WebPage node across all
 * of a page's JSON-LD scripts, given as their texts, and returns the texts in
 * the same order. A script with nothing to add comes back exactly as it was,
 * and so does every script when the page has no review on record or no
 * WebPage node. When the page has a plain WebPage node as well as an FAQPage,
 * only the WebPage node gets them, even when the two sit in separate scripts.
 */
export function addOwnerReviewToJsonLdScripts(jsons, { path, origin = '', ...options } = {}) {
  const texts = [...(jsons ?? [])]
  const review = ownerReviewJsonLd(path, origin, options)
  if (!review) return texts

  const normalized = normalizeReviewPath(path)
  const canonical = comparableUrl(`${String(origin ?? '').replace(/\/+$/, '')}${normalized === '/' ? '' : normalized}`)
  const documents = texts.map(parseJsonLd)
  const found = documents.map((document) => (document ? pageNodes(document, canonical) : []))
  const all = found.flat()
  const plain = all.filter((node) => !isQuestionPage(node))
  const targets = new Set(plain.length ? plain : all)
  const reviewedBy = review.reviewedBy.length === 1 ? review.reviewedBy[0] : review.reviewedBy

  return texts.map((json, index) => {
    const nodes = found[index].filter((node) => targets.has(node))
    if (!nodes.length) return json
    for (const node of nodes) {
      node.reviewedBy = reviewedBy
      node.lastReviewed = review.lastReviewed
    }
    return JSON.stringify(documents[index])
  })
}

/**
 * The same for a page with one JSON-LD script: its text with `reviewedBy` and
 * `lastReviewed` on the page's WebPage node, or unchanged.
 */
export function addOwnerReviewToJsonLd(json, options = {}) {
  return addOwnerReviewToJsonLdScripts([json], options)[0]
}
