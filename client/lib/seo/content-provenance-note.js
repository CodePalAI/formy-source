/**
 * @fileoverview The "how this page was made" note (SEO + GEO plan item #6):
 * one short Hebrew line, the same on every AI-assisted page, that says the text
 * was written with AI tools, when its claims about Formy were last checked
 * against the product, and who approved it for publication. Rendered by
 * components/global/ContentProvenanceNote.vue.
 *
 * Google: "AI or automation disclosures are useful for content where someone
 * might think 'How was this created?'"
 * (https://developers.google.com/search/blog/2023/02/google-search-and-ai-content),
 * and giving AI an author byline is not the way to make that clear. The byline
 * names Tomer Gal; this note says how the text was made.
 *
 * The wording follows /editorial-policy and the standing approval
 * (docs/seo/decision-log/2026-10-16-tomer-authorship-standing-approval.md):
 *   - the check date is the page's provenance record (`lastVerified`), never a
 *     publication or update date; a page nobody has checked shows no date and
 *     no "checked" claim;
 *   - the approval is an approval to publish, so the note never says the
 *     approver read or checked the page.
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

export const PROVENANCE_NOTE_WRITTEN = 'נכתב בסיוע כלי AI'
export const PROVENANCE_NOTE_POLICY_LINK = Object.freeze({ to: '/editorial-policy', label: 'איך אנחנו כותבים ומאשרים תוכן' })

/**
 * What the note says for a page, or null for an unknown author (the note then
 * renders nothing rather than an approval nobody gave). `lastVerified` is the
 * page's provenance record date ('YYYY-MM-DD' or null); `author` an id from
 * data/authors.js. `extra` is one more sentence about how the page was made
 * (a generated cover, say), placed before the approval.
 */
export function contentProvenanceNote({ lastVerified = null, author = 'tomer-gal', extra = '' } = {}) {
  const person = getAuthor(author)
  if (!person) return null
  const verified = isCalendarDate(lastVerified) ? lastVerified : null
  const verifiedLabel = verified ? hebrewDateLabel(verified) : ''
  const written = verified ? `${PROVENANCE_NOTE_WRITTEN} ונבדק מול המוצר ב-${verifiedLabel}.` : `${PROVENANCE_NOTE_WRITTEN}.`
  const approval = `אושר לפרסום על ידי ${person.name}, ${person.role}.`
  const extraText = String(extra || '').trim()
  return {
    lastVerified: verified,
    verifiedLabel,
    author: person,
    extra: extraText,
    text: [written, extraText, approval].filter(Boolean).join(' '),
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
 * #32): the same three facts in the same order, under the same rules, with
 * the author's name as his byline spells it in English. One wording, kept
 * here beside the Hebrew one, never a page's own variant.
 */
export const PROVENANCE_NOTE_WRITTEN_EN = 'Written with AI assistance'
export const PROVENANCE_NOTE_POLICY_LINK_EN = Object.freeze({ to: '/editorial-policy', label: 'How we write and approve content (Hebrew)' })

export function contentProvenanceNoteEn({ lastVerified = null, author = 'tomer-gal', extra = '' } = {}) {
  const person = getAuthor(author)
  if (!person) return null
  const verified = isCalendarDate(lastVerified) ? lastVerified : null
  const verifiedLabel = verified ? englishDateLabel(verified) : ''
  const name = person.alternateName || person.name
  const role = `${person.jobTitle} of Formy`
  const written = verified ? `${PROVENANCE_NOTE_WRITTEN_EN} and checked against the product on ${verifiedLabel}.` : `${PROVENANCE_NOTE_WRITTEN_EN}.`
  const approval = `Approved for publication by ${name}, ${role}.`
  const extraText = String(extra || '').trim()
  return {
    lastVerified: verified,
    verifiedLabel,
    author: { ...person, name, role },
    extra: extraText,
    text: [written, extraText, approval].filter(Boolean).join(' '),
  }
}
