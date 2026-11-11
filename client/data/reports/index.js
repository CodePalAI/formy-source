// Original data reports (SEO + GEO plan item #39) that are published: one entry
// per report. EMPTY until the owner approves a production run and its dataset
// passes review (docs/reports/README.md). With no entry, every /reports/<slug>
// is a 404 and no report is in /sitemap.xml, /sitemap or llms.txt;
// test/unit/data-reports.test.ts holds that.
//
// To publish one (docs/reports/README.md, "Publish"), in a single commit: the
// dataset exactly as `formy:signing-report-dataset` printed it, as
// datasets/<slug>.json; an entry here; the slug in APPROVED_REPORT_SLUGS in
// test/unit/data-reports.test.ts; the brief; the llms.txt line.
//
//   import signing2026 from './datasets/signing-2026.json'
//
//   {
//     dataset: signing2026,
//     // The day the page goes live.
//     publishedAt: 'YYYY-MM-DD',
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
