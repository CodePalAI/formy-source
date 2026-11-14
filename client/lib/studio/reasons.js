/**
 * Why QA graded a document the way it did, as machine codes beside the Hebrew
 * reasons (`qa.reason_codes`). Three families matter to a reviewer: a
 * technical problem with the file, a legal decision left for a person, and
 * anything else a person should look at (an Arabic line left as it is, a
 * short reference or an anchor the model was unsure of). Policy codes are
 * decisions, not failures; informative codes may sit on a verified document.
 * A code this client does not know is treated as technical, so a new kind of
 * failure is never hidden from the filters. The API sorts the same way
 * (`StudioReasonCodes::bucket()`).
 */

export const LEGAL_REASON = 'legal_review'

export const REVIEW_REASON = 'review_needed'

/** Codes that leave a spot as it was for a person to look at. */
export const REVIEW_REASONS = [REVIEW_REASON]

export const POLICY_REASONS = [LEGAL_REASON, ...REVIEW_REASONS]

export const TECHNICAL_REASONS = [
  'font_glyphs_missing',
  'no_room',
  'ltr_line',
  'residual',
  'render_mismatch',
  'timeout',
  'engine_error',
]

/**
 * Notes that never lower a grade and may sit on a verified or unchanged
 * document: a font note, and notes about the PDF itself (engine 0.5.3.11:
 * pages that are only an image, a damaged file repaired on opening, an
 * original that restricted printing or changes). As the API's
 * `StudioReasonCodes::INFO`.
 */
export const INFO_REASONS = ['font_fallback_new_line', 'faux_bold', 'scanned_pages', 'repaired_file', 'restrictions_dropped']

export const REASON_FILTERS = ['legal', 'technical', 'review']

/** What each filter asks the server for (`GET /runs/{id}/items?reason=`), and its key in `counts.reasons`. */
export const REASON_PARAMS = { legal: LEGAL_REASON, technical: 'technical', review: 'review' }

export function reasonCodes(item) {
  const codes = item?.qa?.reason_codes ?? item?.reason_codes ?? item?.reasonCodes
  return Array.isArray(codes) ? codes.filter(code => typeof code === 'string' && code) : []
}

export function hasLegalReview(item) {
  return reasonCodes(item).includes(LEGAL_REASON)
}

export function hasManualReview(item) {
  return reasonCodes(item).some(code => REVIEW_REASONS.includes(code))
}

export function hasTechnicalIssue(item) {
  return reasonCodes(item).some(code => !POLICY_REASONS.includes(code) && !INFO_REASONS.includes(code))
}

/**
 * The one family a document to check belongs to: a problem with the file
 * first (it needs fixing whatever else it waits for, so a broken file never
 * hides behind a legal hold), then a legal decision, and anything else is
 * for a person to look at, a document with no code included. One family
 * each, so the three filters add up to the documents to check and none is
 * out of reach.
 */
export function reasonBucket(item) {
  if (hasTechnicalIssue(item)) return 'technical'
  if (hasLegalReview(item)) return 'legal'
  return 'review'
}

/** `filter` is one of REASON_FILTERS, or empty for every item. */
export function matchesReasonFilter(item, filter) {
  return !filter || reasonBucket(item) === filter
}

/**
 * The server lists items by grade or status. The reason filters split the
 * documents to check, so without the server's own reason filter the yellow
 * list is read and its matches kept.
 */
export function reasonScanScopes() {
  return [{ grade: 'yellow' }]
}

function finishedAt(item) {
  const time = new Date(item?.finished_at ?? 0).getTime()
  return Number.isNaN(time) ? 0 : time
}

/** The matches from every list read, newest first, as the server orders them. */
export function mergeReasonItems(items, filter) {
  return items
    .filter(item => matchesReasonFilter(item, filter))
    .sort((a, b) => finishedAt(b) - finishedAt(a))
}
