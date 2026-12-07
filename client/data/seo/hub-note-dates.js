/**
 * The check dates the provenance note shows on /pricing and /partners
 * (docs/seo/decision-log/2026-11-27-authorship-narrow.md). They mirror
 * `lastVerified` in data/seo/page-provenance.js, which stays the source: that
 * module imports half the site's catalogs, too much for these two pages.
 * test/unit/authorship-notes.test.ts keeps them equal.
 */
export const PRICING_NOTE_CHECKED_AT = '2026-10-20'
export const PARTNERS_NOTE_CHECKED_AT = '2026-10-18'
