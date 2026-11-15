import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import sitemap, { getReportUrls } from '../../sitemap.js'
import { REPORTS, getReport, publishedReports } from '../../data/reports/index.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import {
  COHORT_FLOORS,
  SIGNING_REPORT_METRICS,
  isPublishableSigningReport,
  reportEntryProblems,
  reportPath,
  signingReportDatasetProblems,
} from '../../lib/reports/signing-report.js'
import { pathIsIndexableMarketingRoute } from '../../lib/seo/indexability-contract.js'

// Original data reports (SEO + GEO plan item #39). A report page exists only
// for a production dataset the owner approved (docs/reports/README.md).
//
// The slugs whose datasets the owner has approved for publication. EMPTY:
// no production run has been approved, so nothing under /reports is indexable,
// in the sitemaps or in llms.txt. Publishing adds the slug here, in the same
// commit as the dataset and its registry entry, and nowhere else.
const APPROVED_REPORT_SLUGS: string[] = []

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const datasetsDir = resolve(clientRoot, 'data/reports/datasets')
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

/*
 * TEST FIXTURE: invented numbers in the shape the command prints, used only to
 * exercise the publication rules below. It is never written to data/reports,
 * never registered and never rendered on a public route.
 */
const fixtureCells = (keys: string[], counts: number[]) => {
  const n = counts.reduce((sum, count) => sum + count, 0)
  return {
    n,
    cells: keys.map((key, index) => ({ key, n: counts[index], workspaces: counts[index] ? 60 : 0, share: Math.round((counts[index] / n) * 1000) / 1000 })),
  }
}
const fixtureEvents = (keys: string[], counts: number[]) => ({ unit: 'signatures', status: 'published', workspaces: 120, ...fixtureCells(keys, counts) })
const fixtureQuartiles = { unit: 'signing-round signatures', status: 'published', n: 4000, workspaces: 80, minutes: { p25: 10, median: 60, p75: 600 } }
const fixtureDataset = () => ({
  schema: 'formy.signing-report/1',
  slug: 'signing-fixture',
  generated_at: '2027-01-04T09:00:00Z',
  generator: { command: 'formy:signing-report-dataset', version: 1 },
  environment: 'production',
  database: { driver: 'pgsql', read_only: true, isolation: 'repeatable read' },
  period: { from: '2026-01-01', to_exclusive: '2027-01-01', timezone: 'Asia/Jerusalem' },
  cohort_rules: { min_workspaces: 50, min_events: 1000, max_workspace_share: 0.25 },
  metrics: {
    signature_type: fixtureEvents(['in_form', 'signing_round'], [6000, 4000]),
    device: fixtureEvents(['mobile', 'desktop', 'other', 'unknown'], [6000, 4000, 0, 0]),
    device_in_form: { unit: 'in-form signatures', status: 'suppressed', reason: 'complementary', n: 6000, workspaces: 90 },
    device_signing_round: { unit: 'signing-round signatures', status: 'suppressed', reason: 'min_events' },
    weekday: {
      ...fixtureEvents(['sun', 'mon', 'tue', 'wed', 'thu'], [2000, 2000, 2000, 1500, 1500]),
      n: 10000,
      remainder: { keys: ['fri', 'sat'], n: 1000, workspaces: 55, share: 0.1 },
    },
    hour: { unit: 'signatures', status: 'suppressed', reason: 'dominance' },
    invite_to_sign: fixtureQuartiles,
    invite_to_sign_buckets: { ...fixtureEvents(['under_1h', '1h_to_24h', '1d_to_7d', 'over_7d', 'unknown'], [1500, 1500, 1000, 0, 0]), unit: 'signing-round signatures' },
    open_to_sign: fixtureQuartiles,
    signature_input: { unit: 'signing-round signatures', status: 'suppressed', reason: 'complementary', n: 4000, workspaces: 80 },
    round_duration: { unit: 'completed signing rounds', status: 'suppressed', reason: 'min_events' },
    round_duration_buckets: { unit: 'completed signing rounds', status: 'suppressed', reason: 'min_events' },
    form_origin: { ...fixtureEvents(['template', 'other'], [1200, 1800]), unit: 'forms' },
    form_templates: { unit: 'workspaces', status: 'published', overlapping: true, workspaces: 300, cells: [{ key: 'health-declaration-form-template', workspaces: 60, share: 0.2 }] },
    form_template_types: { unit: 'workspaces', status: 'suppressed', reason: 'min_workspaces', workspaces: 300 },
  },
  suppressed: [{ metric: 'hour', key: '*', reason: 'dominance' }, { metric: 'form_templates', key: 'other', reason: 'min_workspaces', cells: 12 }],
})

describe('original data reports: nothing is published without an approved production dataset', () => {
  it('registers exactly the reports the owner approved, and none today', () => {
    expect(REPORTS.map((report) => report.dataset?.slug)).toEqual(APPROVED_REPORT_SLUGS)
    expect(publishedReports().map((report) => report.dataset.slug)).toEqual(APPROVED_REPORT_SLUGS)
  })

  it('commits no dataset that is not registered, and never a fixture', () => {
    const files = existsSync(datasetsDir) ? readdirSync(datasetsDir).filter((file) => !file.startsWith('.')) : []
    for (const file of files) {
      expect(file, 'a dataset is <slug>.json').toMatch(/^[a-z0-9-]+\.json$/)
      const dataset = JSON.parse(readFileSync(resolve(datasetsDir, file), 'utf8'))
      expect(dataset.fixture, `${file} is a fixture`).toBeUndefined()
      expect(APPROVED_REPORT_SLUGS, `${file} is committed but not approved`).toContain(file.replace(/\.json$/, ''))
    }
    expect(files.length).toBe(APPROVED_REPORT_SLUGS.length)
  })

  it('publishes a registered report only with its approvals, provenance and a dataset that passes every rule', () => {
    for (const report of REPORTS) {
      const slug = report.dataset?.slug
      expect(reportEntryProblems(report), slug).toEqual([])
      expect(report.publishedAt, slug).toMatch(ISO_DAY)
      expect(report.provenance?.approvedBy, slug).toBe(STANDING_APPROVAL.approval)
      // Tomer approved these exact bytes: any edit after the approval fails here.
      const file = readFileSync(resolve(datasetsDir, `${slug}.json`))
      expect(createHash('sha256').update(file).digest('hex'), `${slug}.json changed after it was approved`).toBe(report.dataApproval.sha256)
      expect(JSON.parse(file.toString('utf8')), `${slug}: the registry imports its committed file`).toEqual(report.dataset)
    }
  })

  it('keeps every unpublished report out of /sitemap.xml', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('sitemap.urls() must not fetch'))
    vi.stubGlobal('fetch', fetchMock)
    try {
      const reportUrls = (await sitemap.urls()).map((entry) => entry.url).filter((url) => url.startsWith('/reports'))
      expect(reportUrls.sort()).toEqual(APPROVED_REPORT_SLUGS.map(reportPath).sort())
    } finally {
      vi.unstubAllGlobals()
    }
    expect(getReportUrls().map((entry) => entry.url).sort()).toEqual(APPROVED_REPORT_SLUGS.map(reportPath).sort())
  }, 10000)

  it('keeps every unpublished report out of llms.txt', () => {
    const llms = readFileSync(resolve(clientRoot, 'public/llms.txt'), 'utf8')
    const linked = [...llms.matchAll(/formy\.co\.il\/reports\/([a-z0-9-]+)/g)].map((match) => match[1])
    for (const slug of linked) {
      expect(APPROVED_REPORT_SLUGS, `llms.txt links /reports/${slug}, which is not published`).toContain(slug)
    }
  })

  it('serves a 404 for any slug without a published report', () => {
    expect(getReport('signing-2026')).toBeNull()
    expect(getReport('signing-fixture')).toBeNull()
    const page = readFileSync(resolve(clientRoot, 'pages/reports/[slug].vue'), 'utf8')
    expect(page).toMatch(/const report = getReport\(slug\)\s+if \(!report\) \{\s+throw createError\(\{ statusCode: 404/)
    // The family is classified as indexable, so a published report needs no
    // contract change; without a dataset there is simply nothing to index.
    expect(pathIsIndexableMarketingRoute('/reports/signing-2026')).toBe(true)
  })
})

describe('the publication rules for a dataset', () => {
  it('accepts a production-shaped dataset, so the rules do not refuse everything', () => {
    expect(signingReportDatasetProblems(fixtureDataset())).toEqual([])
  })

  it('mirrors the API floors', () => {
    const config = readFileSync(resolve(clientRoot, '../api/config/reports.php'), 'utf8')
    expect(config).toContain(`'min_workspaces' => ${COHORT_FLOORS.minWorkspaces},`)
    expect(config).toContain(`'min_events' => ${COHORT_FLOORS.minEvents},`)
    expect(config).toContain(`'max_workspace_share' => ${COHORT_FLOORS.maxWorkspaceShare},`)
    const builder = readFileSync(resolve(clientRoot, '../api/app/Service/Reports/SigningReportDataset.php'), 'utf8')
    for (const metric of Object.keys(SIGNING_REPORT_METRICS)) {
      expect(builder, `the command emits ${metric}`).toContain(`'${metric}' => new `)
    }
  })

  it.each([
    ['a dataset from a test or a laptop', (d: any) => { d.environment = 'testing' }, 'production'],
    ['a fixture flag', (d: any) => { d.fixture = true }, '$.fixture is not part of the schema'],
    ['lowered floors', (d: any) => { d.cohort_rules.min_workspaces = 10 }, 'cohort rules'],
    ['a writable or non-PostgreSQL source', (d: any) => { d.database.read_only = false }, 'read-only'],
    ['a cell under 1,000 events', (d: any) => { d.metrics.device.cells[2].n = 12; d.metrics.device.cells[2].workspaces = 60; d.metrics.device.n += 12 }, 'under 1000 events'],
    ['a cell from too few workspaces', (d: any) => { d.metrics.device.cells[0].workspaces = 12 }, 'or 50 workspaces'],
    ['an empty cell that claims workspaces', (d: any) => { d.metrics.device.cells[2].workspaces = 3 }, 'or 50 workspaces'],
    ['a cell key that is not a known category', (d: any) => { d.metrics.device.cells[0].key = 'clinic-dizengoff' }, 'known, unique key'],
    ['a template key that is not a slug', (d: any) => { d.metrics.form_templates.cells[0].key = 'Dr. Cohen clinic' }, 'known, unique key'],
    ['a remainder naming a published cell', (d: any) => { d.metrics.weekday.remainder.keys = ['sun'] }, 'remainder lists known cells'],
    ['a hidden template named in the suppressed list', (d: any) => { d.suppressed.push({ metric: 'form_templates', key: 'gun-shop-permit', reason: 'min_workspaces' }) }, 'fixed cell'],
    ['an unknown suppression reason', (d: any) => { d.metrics.hour.reason = 'see note' }, 'unknown suppression reason'],
    ['an unexpected unit text', (d: any) => { d.metrics.device.unit = 'signatures at Cohen & Co' }, 'unit must be'],
    ['one device-by-type table without its other half', (d: any) => { d.metrics.device_in_form = { unit: 'in-form signatures', status: 'published', n: 6000, workspaces: 90, cells: [{ key: 'mobile', n: 6000, share: 1 }] } }, 'published only together'],
    ['a metric with too few workspaces', (d: any) => { d.metrics.weekday.workspaces = 49 }, 'fewer than 50 workspaces'],
    ['a template used by too few workspaces', (d: any) => { d.metrics.form_templates.cells[0].workspaces = 7 }, 'under 50 workspaces'],
    ['cells that do not add up', (d: any) => { d.metrics.device.n = 99999 }, 'add up'],
    ['figures on a suppressed metric', (d: any) => { d.metrics.hour.cells = [] }, 'carries no figures'],
    ['a period that has not ended', (d: any) => { d.generated_at = '2026-12-31T08:00:00Z' }, 'after the period'],
    ['no signatures to report', (d: any) => { d.metrics.signature_type = { unit: 'signatures', status: 'suppressed', reason: 'min_workspaces' } }, 'nothing to report'],
    ['a user agent', (d: any) => { d.metrics.device.user_agent = 'Mozilla/5.0' }, 'metrics.device.user_agent is not part of the schema'],
    ['an email in a suppressed entry', (d: any) => { d.suppressed.push({ metric: 'hour', key: '*', reason: 'dominance', email: 'a@b.c' }) }, 'suppressed[2].email is not part of the schema'],
    ['a form id on a cell', (d: any) => { d.metrics.form_templates.cells[0].form_id = 7 }, 'form_id is not part of the schema'],
    ['a note at the top level', (d: any) => { d.note = 'reviewed by a@b.c' }, '$.note is not part of the schema'],
    ['a count of excluded workspaces', (d: any) => { d.excluded_workspaces = 3 }, '$.excluded_workspaces is not part of the schema'],
  ])('refuses %s', (_label, mutate, problem) => {
    const dataset = fixtureDataset()
    mutate(dataset)
    expect(isPublishableSigningReport(dataset)).toBe(false)
    expect(signingReportDatasetProblems(dataset).join('\n')).toContain(problem)
  })

  it('refuses a registry entry without the approval of these exact bytes, the privacy basis or provenance', () => {
    const entry = {
      dataset: fixtureDataset(),
      publishedAt: '2027-01-10',
      dataApproval: { approvedBy: 'Tomer Gal (CTO)', date: '2027-01-05', scope: 'FIXTURE: production run of 2026', sha256: 'a'.repeat(64) },
      privacyBasis: 'FIXTURE: נוסח לבדיקה בלבד.',
      provenance: { capabilities: ['signing-flow'], lastVerified: null, author: 'tomer-gal', approvedBy: STANDING_APPROVAL.approval },
    }
    expect(reportEntryProblems(entry)).toEqual([])
    expect(reportEntryProblems({ ...entry, dataApproval: { ...entry.dataApproval, sha256: undefined } }).join('\n')).toContain('sha256')
    expect(reportEntryProblems({ ...entry, dataApproval: { ...entry.dataApproval, approvedBy: 'standing approval' } }).join('\n')).toContain('Tomer Gal (CTO)')
    expect(reportEntryProblems({ ...entry, privacyBasis: '' }).join('\n')).toContain('privacyBasis')
    expect(reportEntryProblems({ ...entry, publishedAt: '2027-01-01' }).join('\n')).toContain('publishedAt')
  })
})
