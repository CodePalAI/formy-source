// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const {
  queryState,
  refetch,
  refresh,
  routeQuery,
  routerReplace,
  downloadCsv,
} = vi.hoisted(() => {
  const makeRef = <T>(value: T) => ({ __v_isRef: true, value })
  return {
    queryState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isError: makeRef(false),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    refetch: vi.fn(() => Promise.resolve({})),
    refresh: vi.fn(() => Promise.resolve({})),
    routeQuery: {} as Record<string, string>,
    routerReplace: vi.fn(() => Promise.resolve()),
    downloadCsv: vi.fn(),
  }
})

vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeAnalytics: () => ({
    ...queryState,
    refetch,
    refresh,
  }),
  useBackofficeCreatorActivation: () => ({ ...queryState, refetch }),
  useBackofficeCreatorReturn: () => ({ ...queryState, refetch }),
  useBackofficeSignupRefFunnel: () => ({ ...queryState, refetch }),
  useBackofficePartnerFunnel: () => ({ ...queryState, refetch }),
}))

vi.mock('~/composables/useBackofficeExport.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('~/composables/useBackofficeExport.js')>(),
  downloadCsv,
}))

mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
mockNuxtImport('useRouter', () => () => ({ replace: routerReplace }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === 'admin.backoffice.analytics.retry') return 'ניסיון נוסף'
      if (key === 'admin.backoffice.analytics.error_description') {
        return 'הנתונים לא זמינים כרגע. אפשר לנסות שוב מבלי לאבד את טווח הזמן שנבחר.'
      }
      if (key === 'admin.backoffice.analytics.partial_description') {
        return `missing ${params?.sections || ''}`
      }
      if (key === 'admin.backoffice.analytics.funnel_from_previous') {
        return `${params?.percent}% מהשלב הקודם`
      }
      if (key === 'admin.backoffice.analytics.financial_coverage_note') {
        return `financial_coverage_note: ${params?.metrics}`
      }
      return key
    },
  }
}

vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import AnalyticsPage from '../../pages/admin/analytics.vue'

function financialPayload(positiveRecords = 0) {
  const unavailable = { value: null, status: 'unavailable', reason: 'captures_and_adjustments_not_reconciled' }
  return {
    contract_version: 'local-financial-evidence-v1',
    observed_at: '2026-07-20T07:00:00+00:00',
    source: 'local_cashier_records',
    exclusion_policy: 'seo-eligible-users-v1',
    consistency: 'best_effort_current_local_reads',
    population: { accounts: 5, eligible_accounts: 4, excluded_accounts: 1 },
    transactions: {
      historical_positive_completed_transaction_accounts: positiveRecords,
      original_amounts_by_currency: [],
    },
    subscription_entitlements: {
      active_paddle_accounts: 3,
      active_license_accounts: 0,
      configured_access_grant_accounts: 0,
      by_source_and_status: [{ source: 'paddle', status: 'active', rows: 4, accounts: 3 }],
      account_groups_overlap: true,
    },
    signup_cohort: {
      signup_from: '2026-06-20T07:00:00+00:00',
      signup_to_exclusive: '2026-07-20T07:00:00+00:00',
      accounts: 4,
      d7: { mature_accounts: 2 },
      d30: { mature_accounts: 0 },
    },
    financial_outcomes: {
      captured_payment_accounts: unavailable,
      settled_customer_accounts: unavailable,
      net_retained_revenue: unavailable,
      net_mrr: unavailable,
    },
    contracted_run_rate: {
      basis: 'active_paid_paddle_subscriptions_at_list_price',
      observed_at: '2026-07-20T07:00:00+00:00',
      exclusion_policy: 'seo-eligible-users-v1',
      currency: 'ILS',
      unit: 'minor',
      mrr: 32700,
      arr: 392400,
      arpa: 10900,
      subscriptions: 3,
      accounts: 3,
      extra_seats: 2,
      extra_seats_mrr: 5800,
      unpriced_subscriptions: 1,
      stale_subscriptions: 0,
      by_tier: [
        { tier: 'pro', subscriptions: 2, mrr: 26800 },
        { tier: 'lite', subscriptions: 1, mrr: 5900 },
      ],
      by_interval: [{ interval: 'month', subscriptions: 3, mrr: 32700 }],
    },
  }
}

function completeEmptyPayload() {
  return {
    generated_at: '2026-07-20T10:00:00+03:00',
    period: {
      start_at: '2026-07-19T10:00:00+03:00',
      end_at: '2026-07-20T10:00:00+03:00',
      comparison_available: true,
      granularity: 'hour',
      bucket_count: 24,
      timezone: 'Asia/Jerusalem',
    },
    coverage: {},
    signups: { total_in_range: 0, previous_total: 0, timeseries: [] },
    product: {
      submissions: { total_in_range: 0, previous_total: 0, timeseries: [] },
      forms_created: { total_in_range: 0, previous_total: 0 },
      active_forms: 0,
    },
    acquisition: { by_channel: [], coverage: { total: 0 }, untracked: 0 },
    funnel: { signed_up: 0, verified: 0, built_form: 0, got_response: 0, subscription_status: 0, previous: {} },
    retention: { total: 0, observed: 0 },
    revenue: financialPayload(),
    engagement: { mau: 0 },
    email_verification: {},
  }
}

function populatedPayload() {
  return {
    ...completeEmptyPayload(),
    period: {
      start_at: '2026-07-18T00:00:00+03:00',
      end_at: '2026-07-20T10:00:00+03:00',
      comparison_available: true,
      granularity: 'day',
      bucket_count: 3,
      complete_bucket_count: 2,
      partial_bucket_at: '2026-07-20T00:00:00+03:00',
      timezone: 'Asia/Jerusalem',
    },
    signups: {
      total_in_range: 9,
      previous_total: 6,
      timeseries: [
        { date: '2026-07-18T00:00:00+03:00', count: 5 },
        { date: '2026-07-19T00:00:00+03:00', count: 0 },
        { date: '2026-07-20T00:00:00+03:00', count: 4 },
      ],
      previous_timeseries: [
        { date: '2026-07-15T00:00:00+03:00', count: 2 },
        { date: '2026-07-16T00:00:00+03:00', count: 1 },
        { date: '2026-07-17T00:00:00+03:00', count: 3 },
      ],
    },
    product: {
      submissions: {
        total_in_range: 12,
        previous_total: 8,
        timeseries: [
          { date: '2026-07-18T00:00:00+03:00', count: 7 },
          { date: '2026-07-19T00:00:00+03:00', count: 2 },
          { date: '2026-07-20T00:00:00+03:00', count: 3 },
        ],
        previous_timeseries: [
          { date: '2026-07-15T00:00:00+03:00', count: 4 },
          { date: '2026-07-16T00:00:00+03:00', count: 2 },
          { date: '2026-07-17T00:00:00+03:00', count: 2 },
        ],
      },
      forms_created: { total_in_range: 4, previous_total: 4 },
      active_forms: 6,
    },
    acquisition: {
      by_channel: [{ key: 'organic', count: 6 }, { key: 'paid', count: 3 }],
      coverage: { total: 12, tracked: 9, rate: 0.75 },
      untracked: 3,
      top_sources: [{ key: 'google', count: 5 }, { key: '(none)', count: 2 }],
      top_mediums: [{ key: 'cpc', count: 4 }],
      top_campaigns: [{ key: 'summer-sale', count: 3 }],
      top_landing_pages: [{ key: 'https://formy.co.il/pricing?utm_source=google', count: 3 }],
    },
    funnel: {
      signed_up: 9,
      verified: 7,
      built_form: 5,
      got_response: 3,
      subscription_status: 1,
      exclusion_policy: 'seo-eligible-users-v1',
      subscription_status_basis: 'current_active_or_trialing_status_created_before_period_end',
      totals: { signed_up: 9, verified: 7, built_form: 6, got_response: 4, subscription_status: 2 },
      previous: { signed_up: 6, verified: 4, totals: { signed_up: 6, subscription_status: 1 } },
    },
    revenue: financialPayload(1),
    retention: { seen_7d: 4, seen_30d: 3, seen_90d: 2, older: 1, never: 5, total: 15, observed: 10 },
  }
}

function mountPage() {
  return mount(AnalyticsPage, {
    global: {
      stubs: {
        UButton: {
          props: ['loading', 'to'],
          // No `$emit('click')`: the parent's handler already falls through to
          // the native button, and emitting as well fires every handler twice.
          template: '<button type="button" :data-to="typeof to === \'string\' ? to : to?.path"><slot /></button>',
        },
        UTooltip: { template: '<div><slot /></div>' },
        UInput: {
          props: ['modelValue'],
          emits: ['update:modelValue'],
          template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
        },
        UIcon: { template: '<span />' },
        USkeleton: { template: '<div />' },
        UAlert: {
          props: ['title', 'description'],
          template: '<div data-testid="alert">{{ title }} {{ description }}</div>',
        },
        ClientOnly: { template: '<div><slot /></div>' },
        NuxtLink: {
          props: ['to'],
          template: '<a :href="typeof to === \'string\' ? to : to?.path" :data-query="typeof to === \'string\' ? \'\' : JSON.stringify(to?.query || {})"><slot /></a>',
        },
        BackofficeAnalyticsMetric: {
          props: ['label', 'value', 'hint'],
          template: '<div data-testid="overview-metric" :data-label="label" :data-value="value">{{ hint }}</div>',
        },
        BackofficeCreatorActivation: {
          template: '<section data-testid="creator-activation-section"><h3 id="analytics-creator-activation-title" /></section>',
        },
        BackofficeCreatorReturn: {
          template: '<section data-testid="creator-return-section"><h3 id="analytics-creator-return-title" /></section>',
        },
        BackofficeSignupRefFunnel: {
          template: '<section data-testid="signup-ref-funnel-section"><h3 id="analytics-signup-ref-funnel-title" /></section>',
        },
        BackofficePartnerFunnel: {
          template: '<section data-testid="partner-funnel-section" />',
        },
        BackofficeAnalyticsRankedList: {
          props: ['items', 'total', 'linkFor', 'formatKey', 'title'],
          template: '<div data-testid="ranked-list" :data-title="title" :data-links="items.filter((item) => linkFor && linkFor(item.key)).length" />',
        },
        BackofficeLineChart: {
          props: ['labels', 'series', 'tooltipTitles', 'ariaLabel'],
          template: '<div data-testid="line-chart" :data-series="series.length" :data-dashed="series.filter((entry) => entry.dashed).length" :data-aria="ariaLabel" :data-first-title="tooltipTitles?.[0]" />',
        },
        BackofficeBarChart: {
          props: ['items', 'ariaLabel'],
          template: '<div data-testid="bar-chart" :data-aria="ariaLabel" :data-counts="items.map((item) => item.count).join(\',\')" />',
        },
        BackofficeDonutChart: {
          props: ['ariaLabel'],
          template: '<div data-testid="donut" :data-aria="ariaLabel" />',
        },
        BackofficeFunnel: {
          props: ['steps', 'stageLabel'],
          computed: {
            resolvedStageLabel() {
              return typeof this.stageLabel === 'function' ? this.stageLabel(42) : this.stageLabel
            },
          },
          template: '<div data-testid="funnel" :data-values="steps.map((step) => step.value).join(\',\')" :data-labels="steps.map((step) => step.label).join(\',\')" :data-hints="steps.filter((step) => step.hint).length" :data-stage-label="resolvedStageLabel" />',
        },
      },
    },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.keys(routeQuery).forEach((key) => delete routeQuery[key])
  queryState.data.value = null
  queryState.error.value = null
  queryState.isError.value = false
  queryState.isFetching.value = false
  queryState.isLoading.value = false
})

describe('/admin/analytics', () => {
  it('allows today in the reporting timezone even before UTC midnight', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-20T22:30:00Z'))
    routeQuery.range = 'custom'
    queryState.data.value = populatedPayload()
    const wrapper = mountPage()
    try {
      expect(wrapper.get('[data-testid="analytics-custom-to"]').attributes('max')).toBe('2026-07-21')
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  it('keeps legacy calendar buckets on their reported day west of UTC', () => {
    const payload = populatedPayload()
    payload.period.timezone = 'America/New_York'
    payload.signups.timeseries[0].date = '2026-07-18'
    queryState.data.value = payload
    const wrapper = mountPage()
    const title = wrapper.get('[data-testid="line-chart"]').attributes('data-first-title')
    expect(title).toContain('18')
    expect(title).not.toContain('17')
    wrapper.unmount()
  })

  it('renders a layout-shaped loading state', () => {
    queryState.isLoading.value = true

    const wrapper = mountPage()

    expect(wrapper.find('[data-testid="analytics-loading"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="creator-activation-section"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="creator-return-section"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="signup-ref-funnel-section"]').exists()).toBe(true)
  })

  it('renders a retryable error state', async () => {
    queryState.isError.value = true
    queryState.error.value = new Error('Network unavailable')

    const wrapper = mountPage()
    await wrapper.find('[data-testid="analytics-retry"]').trigger('click')

    expect(wrapper.text()).toContain('הנתונים לא זמינים כרגע')
    expect(wrapper.text()).not.toContain('Network unavailable')
    expect(wrapper.find('[data-testid="creator-activation-section"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="creator-return-section"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="signup-ref-funnel-section"]').exists()).toBe(true)
    expect(refetch).toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('surfaces a server-authored 4xx message but never a 5xx internal one', () => {
    queryState.isError.value = true
    queryState.error.value = Object.assign(new Error('http'), {
      statusCode: 403,
      data: { message: 'פג תוקף ההרשאה שלך' },
    })

    expect(mountPage().text()).toContain('פג תוקף ההרשאה שלך')

    queryState.error.value = Object.assign(new Error('http'), {
      statusCode: 500,
      data: { message: 'SQLSTATE[42P01]: undefined_table' },
    })

    const failed = mountPage()
    expect(failed.text()).not.toContain('SQLSTATE')
    expect(failed.text()).toContain('הנתונים לא זמינים כרגע')
  })

  it('keeps the percentage inside the funnel stage label', () => {
    queryState.data.value = populatedPayload()

    const funnel = mountPage().find('[data-testid="funnel"]')

    expect(funnel.attributes('data-stage-label')).toBe('42% מהשלב הקודם')
  })

  it('bypasses the server cache for an explicit refresh', async () => {
    queryState.data.value = completeEmptyPayload()

    const wrapper = mountPage()
    await wrapper.find('[data-testid="analytics-refresh"]').trigger('click')

    expect(refresh).toHaveBeenCalled()
    expect(refetch).not.toHaveBeenCalled()
  })

  it('renders an explicit empty state for a valid zero-data payload', () => {
    queryState.data.value = completeEmptyPayload()

    const wrapper = mountPage()

    expect(wrapper.find('[data-testid="analytics-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="analytics-partial"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="creator-activation-section"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="creator-return-section"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="signup-ref-funnel-section"]').exists()).toBe(true)
  })

  it('keeps rendering available metrics while warning about partial data', () => {
    queryState.data.value = {
      generated_at: '2026-07-20T10:00:00+03:00',
      period: {
        start_at: '2026-07-19T10:00:00+03:00',
        end_at: '2026-07-20T10:00:00+03:00',
        comparison_available: false,
        granularity: 'hour',
        bucket_count: 24,
        timezone: 'Asia/Jerusalem',
      },
      revenue: { ...financialPayload(), new_in_range: 2 },
    }

    const wrapper = mountPage()

    expect(wrapper.find('[data-testid="analytics-partial"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="analytics-empty"]').exists()).toBe(false)
  })

  it('offers a way out of an empty range instead of a dead end', async () => {
    queryState.data.value = completeEmptyPayload()

    const wrapper = mountPage()
    await wrapper.find('[data-testid="analytics-empty-widen"]').trigger('click')

    expect(routerReplace).toHaveBeenCalledWith({ query: { range: 'all' } })
  })

  it('canonicalizes a legacy URL range without discarding other query state', async () => {
    routeQuery.range = '1d'
    routeQuery.source = 'ops'

    mountPage()
    await flushPromises()

    expect(routerReplace).toHaveBeenCalledWith({
      query: {
        range: '24h',
        source: 'ops',
      },
    })
  })

  it('marks the still-filling bucket instead of letting it read as a collapse', () => {
    queryState.data.value = populatedPayload()

    const wrapper = mountPage()
    const chart = wrapper.find('[data-testid="line-chart"]')

    expect(wrapper.find('[data-testid="analytics-partial-bucket"]').exists()).toBe(true)
    // The tooltip heading must carry the real date, not the truncated axis tick.
    expect(chart.attributes('data-first-title')).toContain('2026')
    expect(chart.attributes('data-aria')).toContain('admin.backoffice.analytics.trend_chart_aria')
  })

  it('renders a data table alternative for every plotted point', () => {
    queryState.data.value = populatedPayload()

    const wrapper = mountPage()
    const rows = wrapper.findAll('[data-testid="analytics-data-table"] tbody tr')

    // Three points, including the quiet day that must show as an explicit zero.
    expect(rows).toHaveLength(3)
    expect(rows[1].text()).toContain('0')
  })

  it('overlays the previous period only when asked, and remembers it in the URL', async () => {
    queryState.data.value = populatedPayload()

    const wrapper = mountPage()
    expect(wrapper.find('[data-testid="line-chart"]').attributes('data-dashed')).toBe('0')

    await wrapper.find('[data-testid="analytics-compare"]').trigger('click')

    expect(routerReplace).toHaveBeenCalledWith({ query: { compare: '1' } })
    expect(wrapper.find('[data-testid="line-chart"]').attributes('data-series')).toBe('4')
    expect(wrapper.find('[data-testid="line-chart"]').attributes('data-dashed')).toBe('2')
    expect(wrapper.find('[data-testid="analytics-compare-period"]').exists()).toBe(true)
  })

  it('restores the comparison overlay from the URL on load', () => {
    routeQuery.compare = '1'
    queryState.data.value = populatedPayload()

    const wrapper = mountPage()

    expect(wrapper.find('[data-testid="line-chart"]').attributes('data-dashed')).toBe('2')
  })

  it('links channel rows and activity buckets to the users tab', () => {
    queryState.data.value = populatedPayload()

    const wrapper = mountPage()
    const channelList = wrapper.findAll('[data-testid="ranked-list"]')
      .find((list) => list.attributes('data-title') === 'admin.backoffice.analytics.channel_list_title')

    // organic, paid *and* the untracked bucket: "we know nothing about these
    // accounts" is the coverage gap, which is the most actionable row on the
    // whole panel, so it is a cohort like any other.
    expect(channelList?.attributes('data-links')).toBe('3')
    expect(wrapper.find('[data-testid="analytics-retention-link-dormant"]').attributes('data-to'))
      .toBe('/admin/users')
  })

  /**
   * A breakdown that reports "summer-sale: 3" and then leaves an operator to
   * rebuild that filter by hand on another tab is a report, not a tool. Every
   * ranked acquisition row is a cohort in the users list.
   */
  it('turns every acquisition breakdown row into the cohort behind it', () => {
    queryState.data.value = populatedPayload()

    const wrapper = mountPage()
    const listByTitle = (title: string) => wrapper.findAll('[data-testid="ranked-list"]')
      .find((list) => list.attributes('data-title') === title)

    expect(listByTitle('admin.backoffice.analytics.top_mediums_title')?.attributes('data-links')).toBe('1')
    expect(listByTitle('admin.backoffice.analytics.top_campaigns_title')?.attributes('data-links')).toBe('1')
    expect(listByTitle('admin.backoffice.analytics.top_landing_title')?.attributes('data-links')).toBe('1')

    // `(none)` is a real bucket the users list understands as "rows with
    // nothing here", so it links like any other value rather than dead-ending.
    expect(listByTitle('admin.backoffice.analytics.top_sources_title')?.attributes('data-links')).toBe('2')
  })

  describe('the AI-assistant share', () => {
    const withShare = (share: unknown) => ({
      ...populatedPayload(),
      acquisition: { ...populatedPayload().acquisition, by_channel: [{ key: 'ai_assistant', count: 68 }], ai_share: share },
    })
    const measuredShare = {
      first_touch: { count: 68, total: 317, rate: 0.2145 },
      self_reported: { count: 27, answered: 47, total: 317, rate: 0.0852 },
      planning: { basis: 'first_touch', count: 68, total: 317, rate: 0.2145 },
    }

    it('shows both measurements and plans with the larger one', () => {
      queryState.data.value = withShare(measuredShare)

      const wrapper = mountPage()
      const figure = (key: string) => wrapper.find(`[data-testid="analytics-ai-share-${key}"]`)

      expect(figure('planning').text()).toContain('21%')
      expect(figure('planning').text()).toContain('admin.backoffice.analytics.ai_share_basis_first_touch')
      expect(figure('planning').find('a').exists()).toBe(false)
      expect(figure('first_touch').text()).toContain('21%')
      expect(figure('self_reported').text()).toContain('9%')
      expect(figure('self_reported').text()).toContain('admin.backoffice.analytics.ai_share_answered')
      // Each count is the cohort behind it.
      expect(figure('first_touch').find('a').attributes('data-query')).toBe('{"channel":"ai_assistant"}')
      expect(figure('self_reported').find('a').attributes('data-query')).toBe('{"self_source":"ai_assistant"}')
      // A percentage is a measurement: an isolated left-to-right run inside the RTL page.
      expect(figure('planning').find('[data-testid="analytics-ai-share-value"]').attributes('dir')).toBe('ltr')
    })

    it('says a rate is unavailable rather than inventing a zero, and links nothing empty', () => {
      const empty = { count: 0, total: 0, rate: null }
      queryState.data.value = withShare({
        first_touch: empty,
        self_reported: { ...empty, answered: 0 },
        planning: { ...empty, basis: 'first_touch' },
      })

      const wrapper = mountPage()
      const planning = wrapper.find('[data-testid="analytics-ai-share-planning"]')

      expect(planning.text()).toContain('admin.backoffice.analytics.not_available')
      expect(planning.find('[data-testid="analytics-ai-share-value"]').attributes('dir')).toBe('auto')
      expect(wrapper.find('[data-testid="analytics-ai-share"]').findAll('a')).toHaveLength(0)
    })

    it('stays out of the way of an API that does not report it yet', () => {
      queryState.data.value = populatedPayload()

      expect(mountPage().find('[data-testid="analytics-ai-share"]').exists()).toBe(false)
    })

    it('exports the channel mix and both measurements', async () => {
      queryState.data.value = withShare(measuredShare)

      await mountPage().find('[data-testid="analytics-export"]').trigger('click')
      const csv = downloadCsv.mock.calls[0][0] as string

      expect(csv).toContain('acquisition.channel.ai_assistant,68')
      expect(csv).toContain('acquisition.ai_share.first_touch.rate,0.2145')
      expect(csv).toContain('acquisition.ai_share.self_reported.count,27')
      expect(csv).toContain('acquisition.ai_share.planning.basis,first_touch')
    })
  })

  // These three rows are the only place a chat turn's *outcome* is visible. A
  // turn that answers "I do not know, write to support" completes without
  // error, so the failure rate and request count on this same card both score
  // it as a success. They were originally hidden whenever the window held no
  // chat turns, which made a quiet week indistinguishable from a metric that
  // was never built — the exact confusion that sent someone looking for a panel
  // that was right there. They now always render.
  describe('the AI chat outcome rows', () => {
    const withAiChat = (chat: unknown) => ({
      ...populatedPayload(),
      health: { ai: { total: 12, failed: 1, failure_rate: 0.083, chat } },
    })

    const aiPanelText = () => mountPage().find('[data-testid="analytics-health-ai"]').text()

    it('reports the turn count and both outcome shares when the window has traffic', () => {
      queryState.data.value = withAiChat({
        turns: 40,
        answered_only: 10,
        answered_only_rate: 0.25,
        handed_off: 6,
        handed_off_rate: 0.15,
        stuck_runs: 3,
        stuck_owners: 2,
      })

      const text = aiPanelText()

      expect(text).toContain('admin.backoffice.analytics.health_ai_chat_turns')
      expect(text).toContain('admin.backoffice.analytics.health_ai_answered_only')
      expect(text).toContain('admin.backoffice.analytics.health_ai_handed_off')
      expect(text).toContain('40')
      // Count and share are shown together: the share alone rounds away small
      // numbers, and the count alone cannot be compared across periods.
      expect(text).toContain('10')
      expect(text).toContain('25%')
      expect(text).toContain('6')
      expect(text).toContain('15%')
    })

    // The wider signal, and the one that matches the incident this came from:
    // turns that produced prose and changed nothing. `handed_off` only counts
    // turns where the assistant knew it was stuck; a confident wrong answer
    // hands off to nobody, so it is invisible there and counted here.
    it('reports turns that answered without touching the form', () => {
      queryState.data.value = withAiChat({
        turns: 4,
        answered_only: 4,
        answered_only_rate: 1,
        handed_off: 0,
        handed_off_rate: 0,
        stuck_runs: 1,
        stuck_owners: 1,
      })

      const text = aiPanelText()

      expect(text).toContain('admin.backoffice.analytics.health_ai_answered_only')
      expect(text).toContain('100%')
    })

    it('still shows every row when nobody used the chat in the window', () => {
      queryState.data.value = withAiChat({
        turns: 0,
        answered_only: 0,
        answered_only_rate: null,
        handed_off: 0,
        handed_off_rate: null,
        stuck_runs: 0,
        stuck_owners: 0,
      })

      const text = aiPanelText()

      expect(text).toContain('admin.backoffice.analytics.health_ai_chat_turns')
      expect(text).toContain('admin.backoffice.analytics.health_ai_answered_only')
      expect(text).toContain('admin.backoffice.analytics.health_ai_stuck_runs')
      expect(text).toContain('admin.backoffice.analytics.health_ai_stuck_owners')
      expect(text).toContain('admin.backoffice.analytics.health_ai_handed_off')
      expect(text).not.toContain('admin.backoffice.analytics.not_available')
    })

    // The row that earns its place: `answered_only` alone cannot separate ten
    // owners asking one question each — which is the feature working — from one
    // owner asking ten times, which is somebody drowning. Both report 10 there.
    it('separates a stuck owner from a busy but healthy window', () => {
      queryState.data.value = withAiChat({
        turns: 30,
        answered_only: 10,
        answered_only_rate: 0.333,
        handed_off: 0,
        handed_off_rate: 0,
        stuck_runs: 0,
        stuck_owners: 0,
      })

      const healthy = aiPanelText()

      queryState.data.value = withAiChat({
        turns: 30,
        answered_only: 10,
        answered_only_rate: 0.333,
        handed_off: 0,
        handed_off_rate: 0,
        stuck_runs: 4,
        stuck_owners: 1,
      })

      const struggling = aiPanelText()

      // Identical everywhere else. If the rows were absent these two windows
      // would be indistinguishable on the card.
      expect(healthy).not.toBe(struggling)
      expect(struggling).toContain('admin.backoffice.analytics.health_ai_stuck_runs')
      expect(struggling).toContain('admin.backoffice.analytics.health_ai_stuck_owners')
      expect(struggling).toContain('4')
    })

    it('says the figure is unavailable rather than inventing a zero', () => {
      // An API response without the `chat` block has not measured anything.
      // Printing `0` there would read as "nobody asked for help", which is a
      // different and much more reassuring claim than "we did not look".
      queryState.data.value = withAiChat(undefined)

      const text = aiPanelText()

      expect(text).toContain('admin.backoffice.analytics.health_ai_chat_turns')
      expect(text).toContain('admin.backoffice.analytics.health_ai_answered_only')
      expect(text).toContain('admin.backoffice.analytics.health_ai_stuck_runs')
      expect(text).toContain('admin.backoffice.analytics.not_available')
    })
  })

  // The 2026-09-30 OpenAI credit outage hid inside a 90-day failure rate: the
  // card now says what the provider is doing right now, why requests failed,
  // and which days they failed on.
  describe('the AI provider and failure reasons', () => {
    const withAi = (ai: Record<string, unknown>) => ({
      ...populatedPayload(),
      health: { ai: { total: 12, failed: 4, failure_rate: 0.33, chat: {}, ...ai } },
    })

    it('marks the card critical and explains an outage the provider is in now', () => {
      queryState.data.value = withAi({
        provider: { unavailable: true, unavailable_since: '2026-10-10T09:00:00+00:00', probe: { outcome: 'ai_unavailable', checked_at: '2026-10-10T09:05:00+00:00' } },
        by_error_code: [{ key: 'ai_unavailable', count: 3 }, { key: 'ai_busy', count: 1 }],
      })

      const panel = mountPage().find('[data-testid="analytics-health-ai"]')

      expect(panel.classes().join(' ')).toContain('border-rose-200')
      expect(panel.text()).toContain('admin.backoffice.analytics.health_ai_provider_down_since')
      // The test translator echoes keys, so enum labels fall back to the token.
      expect(panel.text()).toContain('Ai unavailable')
      expect(panel.text()).toContain('Ai busy')
      expect(panel.text()).toContain('admin.backoffice.analytics.health_ai_provider_down_note')
    })

    it('lists the days with their failure reasons, and nothing when there were no requests', () => {
      queryState.data.value = withAi({
        provider: { unavailable: false, unavailable_since: null, probe: { outcome: 'ok', checked_at: '2026-10-10T09:05:00+00:00' } },
        daily: [
          { date: '2026-10-09', total: 5, completed: 2, failed: 3, codes: { ai_unavailable: 3 } },
          { date: '2026-10-08', total: 4, completed: 4, failed: 0, codes: {} },
        ],
      })

      const page = mountPage()
      const outage = page.find('[data-testid="analytics-ai-day-2026-10-09"]')

      expect(page.find('[data-testid="analytics-health-ai"]').text()).toContain('admin.backoffice.analytics.health_ai_provider_ok')
      expect(outage.exists()).toBe(true)
      expect(outage.classes().join(' ')).toContain('bg-rose-50/60')
      expect(outage.text()).toContain('Ai unavailable · 3')
      expect(page.find('[data-testid="analytics-ai-day-2026-10-08"]').text()).toContain('—')

      queryState.data.value = withAi({ daily: [] })
      expect(mountPage().find('[data-testid="analytics-ai-daily"]').exists()).toBe(false)
    })
  })

  it('shows the raw stage counts next to the strictly nested funnel', () => {
    queryState.data.value = populatedPayload()

    const funnel = mountPage().find('[data-testid="funnel"]')

    expect(funnel.attributes('data-values')).toBe('9,7,5,3,1')
    // The form, response and subscription-status raw counts differ.
    expect(funnel.attributes('data-hints')).toBe('3')
  })
})

describe('financial evidence consumers', () => {
  it('shows the list-price run rate and names the unmeasured outcomes instead of carding them', () => {
    queryState.data.value = populatedPayload()
    const page = mountPage()
    const card = (key: string) => page.find(`[data-testid="analytics-financial-${key}"]`)

    expect(card('contracted_mrr').text()).toContain('327')
    expect(card('contracted_mrr').text()).toContain('₪')
    expect(card('contracted_mrr').text()).toContain('contracted_mrr_hint')
    expect(card('contracted_mrr').text()).toContain('contracted_mrr_seats')
    expect(card('contracted_mrr').text()).toContain('contracted_mrr_unpriced')
    expect(card('contracted_arr').text()).toContain('3,924')
    expect(card('contracted_arpa').text()).toContain('109')
    expect(card('paying_accounts').text()).toContain('3')
    for (const key of ['captured_payment_accounts', 'settled_customer_accounts', 'net_retained_revenue', 'net_mrr']) {
      expect(card(key).exists()).toBe(false)
      expect(page.find('[data-testid="analytics-financial-coverage"]').text()).toContain(`admin.backoffice.analytics.${key}`)
    }
    expect(page.find('[data-testid="analytics-run-rate-note"]').text()).toContain('run_rate_note')
    expect(card('historical_positive_records').text()).toContain('1')
    expect(card('active_paddle_accounts').text()).toContain('3')
    expect(page.find('[data-testid="funnel"]').attributes('data-labels')).toContain('funnel_subscription_status')
    expect(page.find('[data-testid="funnel"]').attributes('data-labels')).not.toContain('funnel_paid')
    const statusMetric = page.findAll('[data-testid="overview-metric"]')
      .find((metric) => metric.attributes('data-label').endsWith('.subscription_status_rate'))
    expect(statusMetric?.attributes('data-value')).toBe('22%')
    expect(statusMetric?.text()).toContain('subscription_status_note')
  })

  it('omits seat and custom-price caveats when there are none', () => {
    const payload = populatedPayload()
    queryState.data.value = {
      ...payload,
      revenue: {
        ...payload.revenue,
        contracted_run_rate: { ...payload.revenue.contracted_run_rate, extra_seats: 0, unpriced_subscriptions: 0 },
      },
    }
    const mrr = mountPage().find('[data-testid="analytics-financial-contracted_mrr"]').text()
    expect(mrr).toContain('contracted_mrr_hint')
    expect(mrr).not.toContain('contracted_mrr_seats')
    expect(mrr).not.toContain('contracted_mrr_unpriced')
  })

  it('does not reinterpret a legacy or missing financial contract as measured zero', () => {
    queryState.data.value = { ...populatedPayload(), revenue: { mrr: 999, arr: 11988, paying_customers: 3 } }
    const page = mountPage()
    for (const key of ['contracted_mrr', 'contracted_arr', 'contracted_arpa', 'paying_accounts', 'historical_positive_records']) {
      expect(page.find(`[data-testid="analytics-financial-${key}"]`).text()).toContain('not_available')
    }
    expect(page.text()).not.toContain('999')
    expect(page.text()).not.toContain('11988')
  })

  it('reads the run rate only under its stated basis', () => {
    const payload = populatedPayload()
    queryState.data.value = {
      ...payload,
      revenue: { ...payload.revenue, contracted_run_rate: { ...payload.revenue.contracted_run_rate, basis: 'something_else' } },
    }
    const page = mountPage()
    expect(page.find('[data-testid="analytics-financial-contracted_mrr"]').text()).toContain('not_available')
    expect(page.find('[data-testid="analytics-financial-contracted_mrr"]').text()).not.toContain('327')
  })

  it('exports exact currency strings, unavailable reasons, maturity, source and exclusion scope', async () => {
    const payload = populatedPayload()
    const money = [
      { currency: 'ILS', unit: 'minor', total_including_tax: '9007199254740993', tax: '0', status: 'original_records_only' },
      { currency: 'JPY', unit: 'minor', total_including_tax: '100', tax: '0', status: 'original_records_only' },
    ]
    queryState.data.value = {
      ...payload,
      revenue: { ...payload.revenue, transactions: { ...payload.revenue.transactions, original_amounts_by_currency: money } },
    }
    await mountPage().find('[data-testid="analytics-export"]').trigger('click')
    const csv = downloadCsv.mock.calls[0][0] as string
    expect(csv).toContain('revenue.contract_version,local-financial-evidence-v1')
    expect(csv).toContain('revenue.source,local_cashier_records')
    expect(csv).toContain('revenue.exclusion_policy,seo-eligible-users-v1')
    expect(csv).toContain('revenue.financial_outcomes.net_mrr.value,\r\n')
    expect(csv).toContain('revenue.financial_outcomes.net_mrr.status,unavailable')
    expect(csv).toContain('revenue.financial_outcomes.net_mrr.reason,captures_and_adjustments_not_reconciled')
    expect(csv).toContain('revenue.signup_cohort.d30.mature_accounts,0')
    expect(csv).toContain('revenue.contracted_run_rate.basis,active_paid_paddle_subscriptions_at_list_price')
    expect(csv).toContain('revenue.contracted_run_rate.mrr,32700')
    expect(csv).toContain('revenue.contracted_run_rate.unit,minor')
    expect(csv).toContain('revenue.contracted_run_rate.by_tier.0.tier,pro')
    expect(csv).toContain('revenue.transactions.original_amounts_by_currency.0.total_including_tax,9007199254740993')
    expect(csv).toContain('revenue.transactions.original_amounts_by_currency.1.currency,JPY')
    expect(csv).toContain('funnel.totals.subscription_status,2')
    expect(csv).not.toContain('revenue.mrr,')
    expect(csv).not.toContain('revenue.paying_customers,')
  })
})

/**
 * The page is ten sections and roughly seven thousand pixels tall. The panel
 * operators are most often sent to — AI health — sits about eighty per cent of
 * the way down, and was reported as missing while shipping and rendering
 * correctly. The index is the way in; these tests are what stop it rotting
 * into a row of links that scroll nowhere.
 */
describe('the section index', () => {
  it('offers a jump link for every section, including the buried AI health panel', () => {
    queryState.data.value = populatedPayload()

    const links = mountPage()
      .find('[data-testid="analytics-section-index"]')
      .findAll('a')

    expect(links.length).toBeGreaterThan(0)

    const targets = links.map((link) => link.attributes('href'))

    // Named outright rather than counted: this is the one the index exists for.
    expect(targets).toContain('#analytics-health-title')
  })

  // The failure this guards is silent and total — an anchor pointing at an id
  // no element carries scrolls nowhere at all, with no error in the console and
  // nothing to see in a diff. Renaming a heading's id, or letting one fall back
  // to an auto-generated `useId()`, breaks the link and only this test notices.
  it('points every link at a heading that exists on the page', () => {
    queryState.data.value = populatedPayload()

    const page = mountPage()
    const targets = page
      .find('[data-testid="analytics-section-index"]')
      .findAll('a')
      .map((link) => (link.attributes('href') ?? '').replace(/^#/, ''))

    expect(targets.length).toBeGreaterThan(0)

    const unresolved = targets.filter((id) => !id || !page.find(`#${id}`).exists())
    expect(unresolved).toEqual([])
  })
})
