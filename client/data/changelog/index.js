/**
 * @fileoverview Formy's public changelog (SEO + GEO plan item #33): what
 * changed in the product for customers, dated by the day each change went live
 * on formy.co.il. It renders /changelog, one digest page per month
 * (/changelog/<yyyy-mm>) and the RSS feed (/changelog/feed.xml).
 *
 * One file per month, `<yyyy-mm>.js`, exporting the month as its default. The
 * sitemap dates a digest by its own month file's git history, and /changelog by
 * this folder (client/lib/seo/indexability-contract.js), so keep anything that
 * is not reader-visible copy out of these files: the provenance records live in
 * client/data/seo/changelog-provenance.js.
 *
 * What belongs here (the rules every entry is checked against):
 *
 *   - Only changes a customer can see or use in production today: form owners,
 *     respondents, signers, or visitors to the template gallery. Never trunk
 *     work that has not shipped, internal or infrastructure work, CI, tests,
 *     the admin backoffice, security hardening, marketing pages, or anything
 *     behind a switch that is off in production
 *     (https://formy.co.il/api/content/feature-flags).
 *   - `date` is the day the change went live, in Israel time: the first
 *     successful deploy-prod run whose commit contains the change, or the first
 *     deploy after its production switch was turned on. Never the commit date,
 *     and never the day the entry was written.
 *   - Factual product news for customers, in natural Hebrew. Name the real UI
 *     labels in ״…״, say what it can't do where that matters, and make no claim
 *     the owner page or the code does not back. No keyword stuffing.
 *   - The plan line is not written here: it is resolved from the /features
 *     directory row in `capabilities[0]` against the live plan matrix and
 *     switches, so it always says where the capability is available today.
 *   - A month exists only when it has entries: no empty or thin digests.
 *
 * How to add an entry when something ships (the full checklist is in
 * docs/seo/briefs/changelog/_batch-2026-10-17.md):
 *
 *   1. Confirm it is live: the deployed version in
 *      https://formy.co.il/api/content/feature-flags contains the commit, and
 *      any switch it needs is on there. Take `date` from the deploy (Israel time).
 *   2. Add the entry at the top of its month's `entries` (newest first), or
 *      create `<yyyy-mm>.js` for a new month with `slug`, `publishedAt`,
 *      `updatedAt`, `metaDescription`, `summary` and `entries`, and import it
 *      in CHANGELOG_MONTHS below (newest first).
 *   3. Set the month's `updatedAt` to the day you added the entry, and refresh
 *      its `summary` and `metaDescription` when the entry is one of the
 *      month's headlines.
 *   4. Record the commits that shipped it (`CHANGELOG_EVIDENCE`) and the check
 *      date in client/data/seo/changelog-provenance.js.
 *   5. Run `npm run test -- test/unit/changelog.test.ts`.
 *
 * Month fields: `slug` ('YYYY-MM', also its URL), `publishedAt` (the day the
 * digest page was first published), `updatedAt` (the day its entries last
 * changed), `backfilledOn` (optional: the day the entries that went live
 * before it were written after the fact, from the git and deploy history),
 * `metaDescription` (the digest's meta description, up to about 160
 * characters), `summary` (the month's headlines, answer first) and `entries`.
 *
 * Entry fields:
 *
 *   id            stable kebab-case anchor, unique across the changelog
 *                 (/changelog/<yyyy-mm>#<id>); never rename a published one
 *   date          'YYYY-MM-DD', the day it went live (Israel time)
 *   title         Hebrew headline
 *   summary       what changed, 1–3 sentences
 *   why           optional: why it matters to the reader, one or two sentences
 *   items         optional: a group of small changes, `{ date, text }` each;
 *                 the entry's `date` is the newest item's
 *   capabilities  /features directory row ids (client/data/seo/capability-directory.js),
 *                 or manifest / CODE_CAPABILITIES ids; the first decides the plan
 *                 line and the default link when it is a directory row
 *   planLabel     only when no directory row describes who gets it
 *   planDetails   optional extra gates for part of the entry:
 *                 `{ feature, label }` or `{ ladder, label, unit? }`
 *   links         optional `{ to, label }`; default: the first row's live owner
 *                 page, or its row on /features
 *   help          optional: the slug of the help-center article that walks
 *                 through doing it (client/data/help/catalog.js); linked after
 *                 the owner page
 *   image         optional, a real product capture already in public/img:
 *                 `{ webp, jpg, width, height, alt, caption }`
 *
 * The commits that shipped each entry are its fact-check record and are not
 * rendered, so they are kept beside the provenance records
 * (`CHANGELOG_EVIDENCE` in client/data/seo/changelog-provenance.js).
 *
 * Written with AI assistance and authored and approved for publication by
 * Tomer Gal (CTO) under his standing approval of 2026-10-16.
 */

import month202608 from './2026-08.js'
import month202609 from './2026-09.js'
import month202610 from './2026-10.js'
import month202611 from './2026-11.js'

/** Every month with entries, newest first. */
export const CHANGELOG_MONTHS = Object.freeze([
  month202611,
  month202610,
  month202609,
  month202608,
])

export const CHANGELOG_PATH = '/changelog'
export const CHANGELOG_FEED_PATH = '/changelog/feed.xml'

/** The named author of the changelog (client/data/authors.js). */
export const CHANGELOG_AUTHOR_ID = 'tomer-gal'
