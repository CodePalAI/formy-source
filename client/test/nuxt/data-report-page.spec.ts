import { describe, expect, it, vi } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import ReportPage from '~/pages/reports/[slug].vue'
import { isPublishableSigningReport } from '~/lib/reports/signing-report.js'

// /reports/<slug> (SEO + GEO plan item #39) rendered from a report entry.
//
// TEST FIXTURE ONLY: the report below is invented, in the shape the command
// prints, to check that the page renders published cells and nothing else. It
// is mocked into this test and never registered in data/reports/index.js.

const { route, seo, fixtureReport } = vi.hoisted(() => {
  const events = (keys: string[], counts: number[], extra = {}) => {
    const n = counts.reduce((sum, count) => sum + count, 0)
    return {
      unit: 'signatures',
      status: 'published',
      workspaces: 120,
      n,
      cells: keys.map((key, index) => ({ key, n: counts[index], workspaces: counts[index] ? 60 : 0, share: Math.round((counts[index] / n) * 1000) / 1000 })),
      ...extra,
    }
  }
  const quartiles = { unit: 'signing-round signatures', status: 'published', n: 4000, workspaces: 80, minutes: { p25: 12, median: 95, p75: 1500 } }
  const suppressed = (reason: string, unit = 'signatures') => ({ unit, status: 'suppressed', reason })
  return {
    route: { params: { slug: 'signing-2027-q1' } as Record<string, string> },
    seo: [] as Array<Record<string, any>>,
    fixtureReport: {
      publishedAt: '2027-04-10',
      license: 'https://creativecommons.org/licenses/by/4.0/',
      dataApproval: { approvedBy: 'Tomer Gal (CTO)', date: '2027-04-05', scope: 'FIXTURE scope of the approval', sha256: 'a'.repeat(64) },
      privacyBasis: 'FIXTURE: נוסח בסיס הפרטיות לבדיקה בלבד.',
      provenance: { capabilities: ['signing-flow'], lastVerified: null, author: 'tomer-gal', approvedBy: 'approved by Tomer Gal (CTO) — standing approval, 2026-10-16' },
      dataset: {
        schema: 'formy.signing-report/1',
        slug: 'signing-2027-q1',
        generated_at: '2027-04-04T09:00:00Z',
        generator: { command: 'formy:signing-report-dataset', version: 1 },
        environment: 'production',
        database: { driver: 'pgsql', read_only: true, isolation: 'repeatable read' },
        period: { from: '2027-01-01', to_exclusive: '2027-04-01', timezone: 'Asia/Jerusalem' },
        cohort_rules: { min_workspaces: 50, min_events: 1000, max_workspace_share: 0.25 },
        metrics: {
          signature_type: events(['in_form', 'signing_round'], [6000, 4000]),
          device: events(['mobile', 'desktop', 'other', 'unknown'], [6000, 3000, 0, 1000]),
          device_in_form: suppressed('complementary', 'in-form signatures'),
          device_signing_round: suppressed('min_events', 'signing-round signatures'),
          weekday: events(['sun', 'mon', 'tue', 'wed', 'thu'], [2500, 2000, 2000, 1500, 1000], { n: 10000, remainder: { keys: ['fri', 'sat'], n: 1000, workspaces: 55, share: 0.1 } }),
          hour: suppressed('dominance'),
          invite_to_sign: quartiles,
          invite_to_sign_buckets: events(['under_1h', '1h_to_24h', '1d_to_7d', 'over_7d', 'unknown'], [1500, 1500, 1000, 0, 0], { unit: 'signing-round signatures' }),
          open_to_sign: quartiles,
          signature_input: suppressed('complementary', 'signing-round signatures'),
          round_duration: suppressed('min_events', 'completed signing rounds'),
          round_duration_buckets: suppressed('min_events', 'completed signing rounds'),
          form_origin: events(['template', 'other'], [1200, 1800], { unit: 'forms' }),
          form_templates: { unit: 'workspaces', status: 'published', overlapping: true, workspaces: 300, cells: [{ key: 'health-declaration-form-template', workspaces: 60, share: 0.2 }] },
          form_template_types: suppressed('min_workspaces', 'workspaces'),
        },
        suppressed: [{ metric: 'hour', key: '*', reason: 'dominance' }],
      },
    },
  }
})

vi.mock('~/data/reports/index.js', () => ({
  REPORTS: [],
  publishedReports: () => [],
  getReport: (slug: string) => (slug === fixtureReport.dataset.slug ? fixtureReport : null),
}))
vi.mock('~/lib/templates/template-card-index.js', () => ({
  loadTemplateCardIndex: () => Promise.resolve({ ownHe: { 'health-declaration-form-template': { name: 'הצהרת בריאות' } } }),
}))

mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useOpnSeoMeta', () => (value: Record<string, unknown>) => { seo.push(value) })

const NuxtLink = defineComponent({
  props: { to: { type: [String, Object], required: true } },
  setup: (props, { slots }) => () => h('a', { href: String(props.to) }, slots.default?.()),
})
const global = { stubs: { NuxtLink } }

describe('/reports/<slug>', () => {
  it('uses a fixture that passes the publication rules', () => {
    expect(isPublishableSigningReport(fixtureReport.dataset)).toBe(true)
  })

  it('renders only published cells, says which figures were suppressed, and links its sources', async () => {
    route.params.slug = 'signing-2027-q1'
    const wrapper = await mountSuspended(ReportPage, { global })
    const text = wrapper.text()

    expect(wrapper.findAll('h1')).toHaveLength(1)
    expect(wrapper.get('h1').text()).toBe('איך עסקים חותמים על טפסים ב-Formy: נתוני הרבעון הראשון של 2027')
    expect(wrapper.get('[data-testid="report-byline"]').text()).toContain('תומר גל')
    expect(wrapper.get('[data-testid="report-lead"]').text()).toContain('ברבעון הראשון של 2027 נחתמו 10,000 חתימות על טפסים ב-Formy, ב-120 סביבות עבודה')
    // The key findings: self-contained sentences, each at its own anchor.
    const findings = wrapper.get('[data-testid="report-key-findings"]')
    expect(findings.findAll('li').map((item) => item.attributes('id'))).toEqual(['finding-signatures', 'finding-mobile', 'finding-time-to-sign', 'finding-peak-day', 'finding-templates'])
    expect(findings.get('#finding-mobile').text()).toContain('ברבעון הראשון של 2027, 60% מהחתימות על טפסים ב-Formy נחתמו בטלפון נייד ו-30% במחשב, מתוך 10,000 חתימות ב-120 סביבות עבודה. אצל 10% מהן המכשיר לא ידוע.')
    expect(findings.get('#finding-time-to-sign').text()).toContain('מחצית מהחתימות בסבבי חתימות ב-Formy נחתמו תוך 1.6 שעות מהרגע שנשלחה ההזמנה לחתום')
    expect(findings.get('#finding-mobile strong').text()).toBe('60%')
    // Sunday leads, and the combined remainder (fri + sat, 1,000) cannot beat 2,500.
    expect(findings.text()).toContain('יום ראשון היה היום עם הכי הרבה חתימות')
    expect(text).toContain('אחר, מאוחד (שישי, שבת)')
    // Days are drawn, with the table under the drawing.
    expect(wrapper.find('#figure-weekday [data-testid="report-column-chart"]').attributes('aria-hidden')).toBe('true')
    expect(wrapper.find('#figure-weekday table').exists()).toBe(true)
    // Suppressed figures say so, and print no number.
    expect(wrapper.get('#figure-hour').text()).toBe('חתימות לפי שעה ביום הנתון לא פורסם: סביבת עבודה אחת תרמה חלק גדול מדי.')
    // No sentence puts a figure right after the Latin "Formy" (it would read backwards in RTL).
    for (const sentence of [wrapper.get('[data-testid="report-lead"]').text(), ...findings.findAll('li').map((item) => item.text())]) {
      expect(sentence).not.toMatch(/Formy[:,]? \d/)
    }
    expect(text).toContain('מוצגות רק שורות של 50 סביבות עבודה ומעלה')
    expect(wrapper.get('#figure-signature-input').text()).toContain('הנתון לא פורסם: הוסתר כדי שאי אפשר יהיה לחשב תא קטן בחיסור.')
    expect(findings.text()).not.toContain('השעה עם הכי הרבה חתימות')
    // How to cite, the files, and who made it.
    expect(wrapper.get('[data-testid="report-citation-he"]').text()).toContain('תומר גל, Formy. "איך עסקים חותמים על טפסים ב-Formy: נתוני הרבעון הראשון של 2027". פורסם ב-10 באפריל 2027.')
    expect(wrapper.get('[data-testid="report-download-csv"]').attributes('href')).toBe('/reports/data/signing-2027-q1.csv')
    expect(wrapper.get('[data-testid="report-download-json"]').attributes('href')).toBe('/reports/data/signing-2027-q1.json')
    expect(text).toContain('a'.repeat(64))
    // Careful readings of the published findings only.
    expect(wrapper.find('#takeaways').text()).toContain('דעו מתי חתימה "מאחרת"')
    expect(text).not.toMatch(/[\u00AB\u00BB]/)
    // The template table links the template page, under its Hebrew name.
    const template = wrapper.get('a[href="/templates/health-declaration-form-template"]')
    expect(template.text()).toBe('הצהרת בריאות')
    // The methodology prints the privacy basis recorded for this release.
    expect(text).toContain('FIXTURE: נוסח בסיס הפרטיות לבדיקה בלבד.')
    expect(text).toContain('בתקופה הזו הוסתר תא אחד.')

    const meta = seo.at(-1)!
    const jsonLd = meta.extraJsonLd.map((block: any) => block.value)
    expect(jsonLd.map((block: any) => block['@type'])).toEqual([['Article', 'Report'], 'Dataset'])
    expect(jsonLd[0].temporalCoverage).toBe('2027-01-01/2027-03-31')
    expect(jsonLd[0].datePublished).toBe('2027-04-10')
    expect(jsonLd[0].dateModified).toBe('2027-04-10')
    const dataset = jsonLd[1]
    expect(dataset.license).toBe('https://creativecommons.org/licenses/by/4.0/')
    expect(dataset.datePublished).toBe('2027-04-10')
    expect(dataset.distribution.map((file: any) => file.encodingFormat)).toEqual(['text/csv', 'application/json'])
    expect(dataset.distribution[0].contentUrl).toMatch(/\/reports\/data\/signing-2027-q1\.csv$/)
    expect(dataset.variableMeasured.map((variable: any) => variable.propertyID)).not.toContain('hour')
    expect(dataset.creator).toHaveLength(2)
    expect(dataset.description.length).toBeGreaterThan(50)
    expect(meta.breadcrumbs.map((crumb: any) => crumb.url)).toEqual(['/', '/reports', '/reports/signing-2027-q1'])
  })
  // A slug without a published report is a 404 before anything renders:
  // test/unit/data-reports.test.ts pins that guard and the empty registry.
})
