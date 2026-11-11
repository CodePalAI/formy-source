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
    route: { params: { slug: 'signing-fixture' } as Record<string, string> },
    seo: [] as Array<Record<string, any>>,
    fixtureReport: {
      publishedAt: '2027-01-10',
      dataApproval: { approvedBy: 'Tomer Gal (CTO)', date: '2027-01-05', scope: 'FIXTURE scope of the approval', sha256: 'a'.repeat(64) },
      privacyBasis: 'FIXTURE: נוסח בסיס הפרטיות לבדיקה בלבד.',
      provenance: { capabilities: ['signing-flow'], lastVerified: null, author: 'tomer-gal', approvedBy: 'approved by Tomer Gal (CTO) — standing approval, 2026-10-16' },
      dataset: {
        schema: 'formy.signing-report/1',
        slug: 'signing-fixture',
        generated_at: '2027-01-04T09:00:00Z',
        generator: { command: 'formy:signing-report-dataset', version: 1 },
        environment: 'production',
        database: { driver: 'pgsql', read_only: true, isolation: 'repeatable read' },
        period: { from: '2026-01-01', to_exclusive: '2027-01-01', timezone: 'Asia/Jerusalem' },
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
    route.params.slug = 'signing-fixture'
    const wrapper = await mountSuspended(ReportPage, { global })
    const text = wrapper.text()

    expect(wrapper.findAll('h1')).toHaveLength(1)
    expect(wrapper.get('h1').text()).toBe('איך עסקים חותמים על טפסים ב-Formy: נתוני שנת 2026')
    expect(wrapper.get('[data-testid="report-byline"]').text()).toContain('תומר גל')
    expect(text).toContain('נחתמו ב-Formy 10,000 חתימות, ב-120 סביבות עבודה')
    expect(text).toContain('60% מהן נחתמו בטלפון נייד ו-30% במחשב. ב-10% מהחתימות המכשיר לא ידוע.')
    expect(text).toContain('מחצית מהחתימות נחתמו תוך 1.6 שעות מרגע ההזמנה לחתום')
    // Sunday leads, and the combined remainder (fri + sat, 1,000) cannot beat 2,500.
    expect(wrapper.get('[data-testid="report-key-figures"]').text()).toContain('יום ראשון')
    expect(text).toContain('אחר, מאוחד (שישי, שבת)')
    // Suppressed figures say so, and print no number.
    expect(text).toContain('חתימות לפי שעה ביום: הנתון לא פורסם (סביבת עבודה אחת תרמה חלק גדול מדי)')
    expect(text).toContain('מוצגות רק שורות של 50 סביבות עבודה ומעלה')
    expect(text).toContain('אופן החתימה בסבבי חתימות: הנתון לא פורסם')
    expect(wrapper.find('[data-testid="report-key-figures"]').text()).not.toContain('השעה עם הכי הרבה חתימות')
    // The template table links the template page, under its Hebrew name.
    const template = wrapper.get('a[href="/templates/health-declaration-form-template"]')
    expect(template.text()).toBe('הצהרת בריאות')
    // The methodology prints the privacy basis recorded for this release.
    expect(text).toContain('FIXTURE: נוסח בסיס הפרטיות לבדיקה בלבד.')
    expect(text).toContain('בתקופה הזו הוסתר תא אחד.')

    const meta = seo.at(-1)!
    const jsonLd = meta.extraJsonLd.map((block: any) => block.value)
    expect(jsonLd.map((block: any) => block['@type'])).toEqual(['Article', 'Dataset'])
    expect(jsonLd[0].temporalCoverage).toBe('2026-01-01/2026-12-31')
    expect(jsonLd[0].datePublished).toBe('2027-01-10')
  })
  // A slug without a published report is a 404 before anything renders:
  // test/unit/data-reports.test.ts pins that guard and the empty registry.
})
