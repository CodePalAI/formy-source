import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { GOV_FORM_SOURCES } from '../../data/seo/gov-form-sources.js'
import {
  DATED_TITLES,
  YMYL_PAGES,
  YMYL_TOPICS,
  getYmylPage,
  isOfficialSourceUrl,
  ymylPendingPaths,
} from '../../data/seo/ymyl-sources.js'

// Helpful content scorecard row TR-2
// (docs/seo/page-brief-and-definition-of-done.md#the-helpful-content-scorecard):
// on a "your money or your life" page every figure and rule rests on the
// official source, read at a known edition or date. The registry records which
// pages are YMYL, their sources and the last comparison. These are structural
// checks: they can't tell whether a page agrees with its sources, only that
// the comparison is recorded, dated and honest about who made it.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const auditPath = resolve(clientRoot, '../docs/seo/audits/2026-11-helpful-content/verdicts.json')

type Source = { authority: string, title: string, url: string, edition?: string, readOn?: string }
type Entry = {
  topic: string
  status: 'checked' | 'pending' | 'no-claims'
  sources: Source[]
  checkedOn?: string
  checkedBy?: string
  reason?: string
  note?: string
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const DAY = 24 * 60 * 60 * 1000
const notInFuture = (value: string) => new Date(`${value}T00:00:00Z`).getTime() <= Date.now() + DAY

// The YMYL pages still waiting for their comparison, as the 2026-11 audit left
// them. Delete a page's line when you check it, find it has no claims, or
// retire it; never add one: a new YMYL page ships checked (or no-claims).
const PENDING_BASELINE = new Set<string>([
  '/accessibility-statement',
  '/blog/form-161-explained',
  '/blog/freelancer-vs-employee-contract',
  '/compare/comsign',
  '/compare/easydo',
  '/features/conversion-tracking',
  '/features/morning-integration',
  '/features/sms-notifications',
  '/guides/employee-onboarding',
  '/guides/quote-to-invoice',
  '/privacy-policy',
  '/refund-policy',
  '/solutions/forms-for-accountants',
  '/templates/employee-onboarding-form-template',
  '/templates/employee-performance-appraisal-form-template',
  '/templates/employment-confirmation-letter-template',
  '/templates/freelance-service-agreement-form-template',
  '/templates/hr-policy-acknowledgment-form-template',
  '/templates/job-application-form-template',
  '/templates/job-interview-evaluation-form-template',
  '/templates/joint-account-opening-form-template',
  '/templates/leave-request-form-template',
  '/templates/legal-matter-client-enquiry-form-template',
  '/templates/loan-application-form-template',
  '/templates/mortgage-pre-approval-application-template',
  '/templates/overtime-request-authorization-form-template',
  '/templates/performance-evaluation-form-template',
  '/templates/pest-control-log-form-template',
  '/templates/pre-task-safety-assessment-form-template',
  '/templates/price-quote-form-template',
  '/templates/product-return-and-exchange-form-template',
  '/templates/termination-letter-template',
  '/templates/vendor-registration-form-template',
  '/terms-conditions',
  '/tools',
  '/tools/price-quote-generator',
  '/tools/work-hours-calculator',
])

const entries = Object.entries(YMYL_PAGES as Record<string, Entry>)

describe('YMYL source registry (TR-2)', () => {
  it('gives every entry a known topic, a status and well-formed sources', () => {
    for (const [path, entry] of entries) {
      expect(path, path).toMatch(/^\/[a-z0-9/_-]+$/)
      expect(YMYL_TOPICS, path).toContain(entry.topic)
      expect(['checked', 'pending', 'no-claims'], path).toContain(entry.status)
      expect(Array.isArray(entry.sources), path).toBe(true)
      for (const source of entry.sources) {
        expect(source.authority?.trim().length, `${path} authority`).toBeGreaterThan(0)
        expect(source.title?.trim().length, `${path} title`).toBeGreaterThan(0)
        expect(isOfficialSourceUrl(source.url), `${path} source ${source.url}`).toBe(true)
        if (source.readOn !== undefined) {
          expect(source.readOn, `${path} readOn`).toMatch(ISO_DATE)
          expect(notInFuture(source.readOn), `${path} readOn in the future`).toBe(true)
        }
      }
    }
  })

  it('records a dated comparison, its sources and an honest "who" on every checked page', () => {
    for (const [path, entry] of entries.filter(([, value]) => value.status === 'checked')) {
      expect(entry.sources.length, path).toBeGreaterThan(0)
      for (const source of entry.sources) expect(source.readOn, `${path} ${source.url}`).toMatch(ISO_DATE)
      expect(entry.checkedOn, path).toMatch(ISO_DATE)
      expect(notInFuture(entry.checkedOn as string), `${path} checkedOn in the future`).toBe(true)
      // A professional is named only when that person reviewed the page.
      expect(entry.checkedBy, path).toMatch(/^(agent|tomer|professional:\S.*)$/)
    }
  })

  it('records a dated reading and what the page covers on every page with nothing to source', () => {
    for (const [path, entry] of entries.filter(([, value]) => value.status === 'no-claims')) {
      expect(entry.sources, `${path}: a page with sources is 'checked'`).toEqual([])
      expect(entry.note?.trim().length, path).toBeGreaterThan(0)
      expect(entry.reason, `${path}: nothing is open on a no-claims page`).toBeUndefined()
      expect(entry.checkedOn, path).toMatch(ISO_DATE)
      expect(notInFuture(entry.checkedOn as string), `${path} checkedOn in the future`).toBe(true)
      expect(entry.checkedBy, path).toMatch(/^(agent|tomer|professional:\S.*)$/)
    }
  })

  it('says what is open on every pending page, and the pending list only shrinks', () => {
    for (const path of ymylPendingPaths()) {
      expect((YMYL_PAGES as Record<string, Entry>)[path].reason?.trim().length, path).toBeGreaterThan(0)
    }
    const added = ymylPendingPaths().filter(path => !PENDING_BASELINE.has(path))
    expect(added, 'A new YMYL page ships checked or no-claims; it is never added as pending').toEqual([])
    const settled = [...PENDING_BASELINE].filter(path => getYmylPage(path)?.status !== 'pending')
    expect(settled, 'Delete the PENDING_BASELINE line of every page you checked, found to have no claims, or retired').toEqual([])
  })

  it('covers every government form page', () => {
    for (const slug of Object.keys(GOV_FORM_SOURCES)) {
      expect(getYmylPage(`/templates/${slug}`), `/templates/${slug}`).not.toBeNull()
    }
  })

  it('covers every page the helpful content audit rates YMYL and keeps in the index', () => {
    expect(existsSync(auditPath), auditPath).toBe(true)
    const audit = JSON.parse(readFileSync(auditPath, 'utf8')) as { pages: Array<{ path: string, ymyl: boolean, verdict: string }> }
    const kept = audit.pages.filter(page => page.ymyl && (page.verdict === 'keep' || page.verdict === 'improve'))
    expect(kept.length).toBeGreaterThan(0)
    const missing = kept.map(page => page.path).filter(path => !getYmylPage(path))
    expect(missing).toEqual([])
  })

  it('backs every dated title with a basis and a check', () => {
    for (const [path, record] of Object.entries(DATED_TITLES as Record<string, { year: string, basis: string, checkedOn: string }>)) {
      expect(record.year, path).toMatch(/^20\d\d$/)
      expect(record.basis?.trim().length, path).toBeGreaterThan(0)
      expect(record.checkedOn, path).toMatch(ISO_DATE)
      expect(notInFuture(record.checkedOn), path).toBe(true)
    }
  })

  it('accepts official hosts only', () => {
    expect(isOfficialSourceUrl('https://www.gov.il/he/service/itc101')).toBe(true)
    expect(isOfficialSourceUrl('https://www.btl.gov.il/benefits/Unemployment/Pages/default.aspx')).toBe(true)
    expect(isOfficialSourceUrl('https://main.knesset.gov.il/')).toBe(true)
    expect(isOfficialSourceUrl('https://www.nevo.co.il/law_html/law01/999_000.htm')).toBe(true)
    expect(isOfficialSourceUrl('https://www.boi.org.il/')).toBe(true)
    expect(isOfficialSourceUrl('https://he.wikisource.org/wiki/')).toBe(false)
    expect(isOfficialSourceUrl('http://www.gov.il/he/service/itc101')).toBe(false)
    expect(isOfficialSourceUrl('https://www.kolzchut.org.il/he/')).toBe(false)
    expect(isOfficialSourceUrl('https://gov.il.example.com/')).toBe(false)
    expect(isOfficialSourceUrl('https://notgov.il/')).toBe(false)
  })
})
