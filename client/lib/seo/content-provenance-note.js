/**
 * @fileoverview The "how this page was made" note (SEO + GEO plan item #6):
 * one short line, the same on every content page, that says how the page was
 * written. Rendered by components/global/ContentProvenanceNote.vue.
 *
 * Google: "AI or automation disclosures are useful for content where someone
 * might think 'How was this created?'"
 * (https://developers.google.com/search/blog/2023/02/google-search-and-ai-content),
 * and giving AI an author byline is not the way to make that clear.
 *
 * The wording follows Tomer Gal's decision of 2026-11-27
 * (docs/seo/decision-log/2026-11-27-authorship-narrow.md):
 *   - R, on a page that renders his byline: he is responsible for the page,
 *     and AI tools helped with the draft and research. The page passes
 *     `byline`; the default is I.
 *   - I, on every other page: the page was written with AI assistance. No
 *     name, and no Person author in its JSON-LD.
 *   - A, only from data/seo/tomer-approvals.js: he approved the publication of
 *     the page, on the day the record gives.
 * Order: R or I, the check against the product, A, the extra sentence, the
 * owner-review line, the policy link.
 *   - the check date is the page's provenance record (`lastVerified`), never a
 *     publication or update date; a page nobody has checked shows no date and
 *     no "checked" claim;
 *   - the note claims no legal, tax or other professional review.
 */

import { TOMER_GAL } from '../../data/authors.js'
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

export const PROVENANCE_NOTE_RESPONSIBLE = 'אחראי לעמוד הזה, וכלי AI עזרו בטיוטה ובמחקר'
export const PROVENANCE_NOTE_IMPERSONAL = 'העמוד נכתב בסיוע כלי AI.'
export const PROVENANCE_NOTE_VERIFIED = 'העובדות על Formy נבדקו מול המוצר ב-'
export const PROVENANCE_NOTE_APPROVED = 'אישר את פרסום העמוד ב-'
export const PROVENANCE_NOTE_POLICY_LINK = Object.freeze({ to: '/editorial-policy', label: 'איך אנחנו כותבים תוכן' })

const approvalOf = (approval) => (approval && approval.kind === 'approved' && approval.scope === 'page' && isCalendarDate(approval.on) ? approval.on : null)

/**
 * What the note says for a page. `byline` is true on a page that renders Tomer
 * Gal's byline (R); otherwise the note is impersonal (I). `lastVerified` is the
 * page's provenance record date ('YYYY-MM-DD' or null). `approval` is the
 * page's record in data/seo/tomer-approvals.js, or null. `extra` is one more
 * sentence about how the page was made (a generated cover, say).
 */
export function contentProvenanceNote({ lastVerified = null, byline = false, approval = null, extra = '' } = {}) {
  const person = TOMER_GAL
  const verified = isCalendarDate(lastVerified) ? lastVerified : null
  const verifiedLabel = verified ? hebrewDateLabel(verified) : ''
  const approvedOn = approvalOf(approval)
  const approvedLabel = approvedOn ? hebrewDateLabel(approvedOn) : ''
  const lead = byline ? `${person.name}, ${person.role}, ${PROVENANCE_NOTE_RESPONSIBLE}.` : PROVENANCE_NOTE_IMPERSONAL
  const checked = verified ? `${PROVENANCE_NOTE_VERIFIED}${verifiedLabel}.` : ''
  const approved = approvedOn ? `${person.name}, ${person.role}, ${PROVENANCE_NOTE_APPROVED}${approvedLabel}.` : ''
  const extraText = String(extra || '').trim()
  return {
    kind: byline ? 'responsible' : 'impersonal',
    lastVerified: verified,
    verifiedLabel,
    approvedOn,
    approvedLabel,
    author: person,
    extra: extraText,
    text: [lead, checked, approved, extraText].filter(Boolean).join(' '),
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
 * The same note for the site's English pages (the developer docs and
 * /hebrew-form-builder): the same facts in the same order, under the same
 * rules, with the author's name as his byline spells it in English. One
 * wording, kept here beside the Hebrew one, never a page's own variant.
 */
export const PROVENANCE_NOTE_RESPONSIBLE_EN = 'is responsible for this page, and AI tools helped with the draft and research'
export const PROVENANCE_NOTE_IMPERSONAL_EN = 'This page was written with AI assistance.'
export const PROVENANCE_NOTE_VERIFIED_EN = 'Facts about Formy were checked against the product on '
export const PROVENANCE_NOTE_APPROVED_EN = 'approved the publication of this page on '
export const PROVENANCE_NOTE_POLICY_LINK_EN = Object.freeze({ to: '/editorial-policy', label: 'How we write content (Hebrew)' })

export function contentProvenanceNoteEn({ lastVerified = null, byline = false, approval = null, extra = '' } = {}) {
  const name = TOMER_GAL.alternateName || TOMER_GAL.name
  const role = `${TOMER_GAL.jobTitle} of Formy`
  const verified = isCalendarDate(lastVerified) ? lastVerified : null
  const verifiedLabel = verified ? englishDateLabel(verified) : ''
  const approvedOn = approvalOf(approval)
  const approvedLabel = approvedOn ? englishDateLabel(approvedOn) : ''
  const lead = byline ? `${name}, ${role}, ${PROVENANCE_NOTE_RESPONSIBLE_EN}.` : PROVENANCE_NOTE_IMPERSONAL_EN
  const checked = verified ? `${PROVENANCE_NOTE_VERIFIED_EN}${verifiedLabel}.` : ''
  const approved = approvedOn ? `${name}, ${role}, ${PROVENANCE_NOTE_APPROVED_EN}${approvedLabel}.` : ''
  const extraText = String(extra || '').trim()
  return {
    kind: byline ? 'responsible' : 'impersonal',
    lastVerified: verified,
    verifiedLabel,
    approvedOn,
    approvedLabel,
    author: { ...TOMER_GAL, name, role },
    extra: extraText,
    text: [lead, checked, approved, extraText].filter(Boolean).join(' '),
  }
}
