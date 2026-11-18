// Original data reports (SEO + GEO plan item #39) that are published: one entry
// per report. Only an approved edition can be registered
// (APPROVED_REPORT_EDITIONS in lib/reports/signing-report.js); the first is
// signing-2027-q1, 1 January to 31 March 2027. EMPTY until the owner approves a production run and its dataset
// passes review (docs/reports/README.md). With no entry, every /reports/<slug>
// is a 404, /reports itself is a 404, no report is in /sitemap.xml, /sitemap
// or llms.txt, and every link to a report elsewhere on the site
// (components/pages/reports/SigningReportMention.vue) renders nothing;
// test/unit/data-reports.test.ts holds that.
//
// To publish one (docs/reports/README.md, "Publish"), in a single commit: the
// dataset exactly as `formy:signing-report-dataset` printed it, as
// datasets/<slug>.json; an entry here; the slug in APPROVED_REPORT_SLUGS in
// test/unit/data-reports.test.ts; the brief; the llms.txt line.
//
//   (the import of datasets/signing-2027-q1.json as signing2027Q1, at the
//   top of this file; written out of quotes here so tools that follow
//   imports, such as scripts/blog-content-review.mjs, do not read it)
//
//   {
//     dataset: signing2027Q1,
//     // The day the page goes live: on or after 2026-12-01 (privacy policy
//     // §15), and on or after the day the data was read.
//     publishedAt: 'YYYY-MM-DD',
//     // Optional: the day a correction changed the page (see the runbook).
//     // modifiedAt: 'YYYY-MM-DD',
//     // The licence the published aggregates are released under, as decided
//     // with the data approval. CC BY 4.0 says what the page always said:
//     // anyone may reuse the figures with a link back.
//     license: 'https://creativecommons.org/licenses/by/4.0/',
//     // Tomer's explicit approval of THIS data release. The standing content
//     // approval of 2026-10-16 does not cover data access or release.
//     dataApproval: { approvedBy: 'Tomer Gal (CTO)', date: 'YYYY-MM-DD', scope: 'production run of <period>, and its publication', sha256: '<the file's sha256, as check-report-dataset.mjs prints it>' },
//     // The privacy basis as decided for this release, in Hebrew, naming the
//     // policy section it relies on. Rendered in the methodology.
//     privacyBasis: '…',
//     provenance: { capabilities: [...], lastVerified: 'YYYY-MM-DD', author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
//   }
import { reportEntryProblems } from '../../lib/reports/signing-report.js'

export const REPORTS = Object.freeze([])

// A report whose entry or dataset fails the publication rules has no page,
// even if it was committed: everything is checked again here, not only in
// the tests (which also check the approved sha256 against the file).
export const publishedReports = () => REPORTS.filter((report) => reportEntryProblems(report).length === 0)

export const getReport = (slug) => publishedReports().find((report) => report.dataset.slug === slug) ?? null
