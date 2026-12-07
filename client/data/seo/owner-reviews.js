// Pages a named person has read and checked himself, with the day of the check.
//
// When Tomer Gal goes over a page himself, the page says when, with no
// schedule promised (docs/seo/decision-log/2026-11-27-authorship-narrow.md,
// which replaces the weekly review of 2026-11-04). His approval of a page's
// publication is a separate record, data/seo/tomer-approvals.js; this file
// lists the pages he went back to and checked, with the day.
//
// A page listed here shows a dated line near its byline, "תומר גל קרא ובדק את
// העמוד הזה ב-<date>" (components/global/OwnerReviewNote.vue, also inside
// ContentProvenanceNote), and its WebPage node carries `reviewedBy` and
// `lastReviewed` (plugins/owner-review-jsonld.js). Both read this file and
// nothing else, so a page nobody reviewed can never claim a review.
//
// The rules:
//   - Add a page only after the person has actually read and checked it, with
//     the day he did ('YYYY-MM-DD'). Never earlier than OWNER_REVIEW_START.
//   - The key is the page's path, as in the sitemap: '/blog/<slug>', '/tools/<slug>', '/'.
//   - The value is one record, or a list of records when more than one person
//     reviewed the page: `{ reviewedOn, reviewer, note? }`. `reviewer` is an id
//     in PAGE_REVIEWERS; `note` is an optional short first-hand note of his own,
//     in Hebrew, shown with the line.
//   - A later review replaces the earlier one: keep one record per reviewer.
//   - This file is not a lastmod source: a review adds its dated line and
//     changes nothing the page says. When a review leads to a correction, make
//     it in the page's own source, which dates the page.
//   - The page's source must have a place for the line. Pages with a
//     ContentProvenanceNote show it inside the note; the others carry an
//     <OwnerReviewNote> near their byline or in their hero. The test requires
//     one on every page that can be reviewed, so a new page ships with it.
//
// test/unit/owner-reviews.test.ts keeps every key an indexable page that has a
// place to show the line, every date real, in range and not in the future, and
// every reviewer known.

/** The first day a review can carry: the day the step was committed to. */
export const OWNER_REVIEW_START = '2026-11-04'

/**
 * Who may review a page, by person id (data/authors.js, getPerson). `kind`
 * says how the line reads:
 *   - 'owner': the person responsible for the content (Tomer Gal).
 *   - 'professional': a named professional, added with his person record
 *     only once he has agreed and actually reviews pages, as
 *     `{ kind: 'professional', profession: '<his profession, in Hebrew>',
 *     disclosure: '<his relationship to Formy, in Hebrew>' }`. The line then
 *     names him, his profession and the disclosure.
 * `verb` is the Hebrew verb phrase for the line; the default is the masculine
 * 'קרא ובדק'.
 */
export const PAGE_REVIEWERS = Object.freeze({
  'tomer-gal': Object.freeze({ kind: 'owner' }),
})

/** No page has been reviewed yet. */
export const OWNER_REVIEWS = Object.freeze({})
