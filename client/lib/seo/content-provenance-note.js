/**
 * @fileoverview The "how this page was made" note (SEO + GEO plan item #6):
 * one short Hebrew line, the same on every page, that says who wrote it (Tomer
 * Gal, with AI tools helping with the draft and research), that he edited and
 * approved it, and when its facts about Formy were last checked against the
 * product. Rendered by components/global/ContentProvenanceNote.vue.
 *
 * Google: "AI or automation disclosures are useful for content where someone
 * might think 'How was this created?'"
 * (https://developers.google.com/search/blog/2023/02/google-search-and-ai-content),
 * and giving AI an author byline is not the way to make that clear. The byline
 * names Tomer Gal; this note says how the text was made.
 *
 * The wording follows /editorial-policy and Tomer Gal's decision of
 * 2026-11-26 (docs/seo/decision-log/2026-11-26-authorship-disclosure.md):
 * "Tomer writes, and AI tools help with drafts"; he edits and approves every
 * page and is responsible for it.
 *   - the check date is the page's provenance record (`lastVerified`), never a
 *     publication or update date; a page nobody has checked shows no date and
 *     no "checked" claim;
 *   - the note claims no legal, tax or other professional review.
 */

import { getAuthor } from '../../data/authors.js'
import { isCalendarDate } from './page-provenance.js'

const HEBREW_MONTHS = Object.freeze(['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'])

/**
 * '2026-10-16' -> '16 באוקטובר 2026'. Built by hand rather than with Intl, so
 * the server and the browser render the same text. '' for anything else.
 */
export function hebrewDateLabel(iso) {
  if (!isCalendarDate(iso)) return ''
  const [year, month, day] = iso.split('-').map(Number)
  return `${day} ב${HEBREW_MONTHS[month - 1]} ${year}`
}

/** '2026-10' -> 'אוקטובר 2026', by hand like hebrewDateLabel. '' for anything else. */
export function hebrewMonthLabel(yearMonth) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(yearMonth || ''))
  const month = match ? Number(match[2]) : 0
  return month >= 1 && month <= 12 ? `${HEBREW_MONTHS[month - 1]} ${match[1]}` : ''
}

export const PROVENANCE_NOTE_WRITTEN = 'כתב את העמוד, וכלי AI עזרו בטיוטה ובמחקר'
export const PROVENANCE_NOTE_APPROVED = 'הוא ערך ואישר אותו'
export const PROVENANCE_NOTE_VERIFIED = 'העובדות על Formy נבדקו מול המוצר ב-'
export const PROVENANCE_NOTE_POLICY_LINK = Object.freeze({ to: '/editorial-policy', label: 'איך אנחנו כותבים ומאשרים תוכן' })

/**
 * What the note says for a page, or null for an unknown author (the note then
 * renders nothing rather than a byline nobody gave). `lastVerified` is the
 * page's provenance record date ('YYYY-MM-DD' or null); `author` an id from
 * data/authors.js. `extra` is one more sentence about how the page was made
 * (a generated cover, say), placed last.
 */
export function contentProvenanceNote({ lastVerified = null, author = 'tomer-gal', extra = '' } = {}) {
  const person = getAuthor(author)
  if (!person) return null
  const verified = isCalendarDate(lastVerified) ? lastVerified : null
  const verifiedLabel = verified ? hebrewDateLabel(verified) : ''
  const written = `${person.name}, ${person.role}, ${PROVENANCE_NOTE_WRITTEN}. ${PROVENANCE_NOTE_APPROVED}.`
  const checked = verified ? `${PROVENANCE_NOTE_VERIFIED}${verifiedLabel}.` : ''
  const extraText = String(extra || '').trim()
  return {
    lastVerified: verified,
    verifiedLabel,
    author: person,
    extra: extraText,
    text: [written, checked, extraText].filter(Boolean).join(' '),
  }
}

const ENGLISH_MONTHS = Object.freeze(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'])

/** '2026-10-17' -> '17 October 2026', by hand like hebrewDateLabel. '' for anything else. */
export function englishDateLabel(iso) {
  if (!isCalendarDate(iso)) return ''
  const [year, month, day] = iso.split('-').map(Number)
  return `${day} ${ENGLISH_MONTHS[month - 1]} ${year}`
}

/**
 * The same note for the site's English pages (the developer docs, plan item
 * #32): the same facts in the same order, under the same rules, with
 * the author's name as his byline spells it in English. One wording, kept
 * here beside the Hebrew one, never a page's own variant.
 */
export const PROVENANCE_NOTE_WRITTEN_EN = 'wrote this page, with AI tools helping with the draft and research'
export const PROVENANCE_NOTE_APPROVED_EN = 'He edited and approved it'
export const PROVENANCE_NOTE_VERIFIED_EN = 'Facts about Formy were checked against the product on '
export const PROVENANCE_NOTE_POLICY_LINK_EN = Object.freeze({ to: '/editorial-policy', label: 'How we write and approve content (Hebrew)' })

export function contentProvenanceNoteEn({ lastVerified = null, author = 'tomer-gal', extra = '' } = {}) {
  const person = getAuthor(author)
  if (!person) return null
  const verified = isCalendarDate(lastVerified) ? lastVerified : null
  const verifiedLabel = verified ? englishDateLabel(verified) : ''
  const name = person.alternateName || person.name
  const role = `${person.jobTitle} of Formy`
  const written = `${name}, ${role}, ${PROVENANCE_NOTE_WRITTEN_EN}. ${PROVENANCE_NOTE_APPROVED_EN}.`
  const checked = verified ? `${PROVENANCE_NOTE_VERIFIED_EN}${verifiedLabel}.` : ''
  const extraText = String(extra || '').trim()
  return {
    lastVerified: verified,
    verifiedLabel,
    author: { ...person, name, role },
    extra: extraText,
    text: [written, checked, extraText].filter(Boolean).join(' '),
  }
}
