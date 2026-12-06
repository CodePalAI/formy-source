import { describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { defineComponent, h } from 'vue'
import SigningReportMention from '~/components/pages/reports/SigningReportMention.vue'

// The link to the signing report on the signing pages (features, templates,
// guides, blog). With no published report it renders nothing; with one it
// quotes one finding and links that finding's anchor.
//
// TEST FIXTURE ONLY: the report below is invented and never registered in
// data/reports/index.js.

const { registry } = vi.hoisted(() => {
  const events = (unit: string, keys: string[], counts: number[]) => {
    const n = counts.reduce((sum, count) => sum + count, 0)
    return { unit, status: 'published', workspaces: 120, n, cells: keys.map((key, index) => ({ key, n: counts[index], workspaces: counts[index] ? 60 : 0, share: Math.round((counts[index] / n) * 1000) / 1000 })) }
  }
  const report = {
    dataset: {
      slug: 'signing-2027-q1',
      period: { from: '2027-01-01', to_exclusive: '2027-04-01', timezone: 'Asia/Jerusalem' },
      metrics: {
        signature_type: events('signatures', ['in_form', 'signing_round'], [6000, 4000]),
        device: events('signatures', ['mobile', 'desktop', 'other', 'unknown'], [6000, 4000, 0, 0]),
        invite_to_sign: { unit: 'signing-round signatures', status: 'published', n: 4000, workspaces: 80, minutes: { p25: 12, median: 95, p75: 1500 } },
      },
    },
  }
  return { registry: { reports: [] as unknown[], report } }
})

vi.mock('~/data/reports/index.js', () => ({
  REPORTS: [],
  publishedReports: () => registry.reports,
  getReport: () => null,
}))

const NuxtLink = defineComponent({
  props: { to: { type: [String, Object], required: true } },
  setup: (props, { slots }) => () => h('a', { href: String(props.to) }, slots.default?.()),
})
const global = { stubs: { NuxtLink } }

describe('SigningReportMention', () => {
  it('renders nothing while no report is published', async () => {
    registry.reports = []
    const wrapper = await mountSuspended(SigningReportMention, { props: { prefer: ['finding-mobile'] }, global })
    expect(wrapper.find('[data-testid="signing-report-mention"]').exists()).toBe(false)
    expect(wrapper.text()).toBe('')
  })

  it('quotes the preferred published finding and links its anchor', async () => {
    registry.reports = [registry.report]
    const wrapper = await mountSuspended(SigningReportMention, { props: { prefer: ['finding-typed', 'finding-time-to-sign'] }, global })
    const mention = wrapper.get('[data-testid="signing-report-mention"]')
    expect(mention.text()).toContain('מהנתונים של Formy לרבעון הראשון של 2027')
    // finding-typed is not published here, so the next preference is quoted.
    expect(mention.text()).toContain('ברבעון הראשון של 2027, מחצית מהחתימות בסבבי חתימות ב-Formy נחתמו תוך 1.6 שעות')
    expect(mention.get('a').attributes('href')).toBe('/reports/signing-2027-q1#finding-time-to-sign')
  })
})
