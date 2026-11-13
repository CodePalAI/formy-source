// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const { queryState, refresh, costsSummary } = vi.hoisted(() => {
  const makeRef = <T>(value: T) => ({ __v_isRef: true, value })
  return {
    // The /admin/costs summary behind the critical-vendor banner.
    costsSummary: makeRef<unknown>(null),
    queryState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isError: makeRef(false),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    // Every refresh affordance on this page goes through `refresh()` rather
    // than `refetch()`: the payload is cached server-side for a minute, so a
    // plain refetch could answer a retry with the same cached failure.
    refresh: vi.fn(() => Promise.resolve({})),
  }
})

vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeOverview: () => ({ ...queryState, refresh }),
  useBackofficeCostsSummary: () => ({ data: costsSummary }),
}))

// The overview's live ticker polls on a timer; the page tests are about the
// aggregates, so the feed is stubbed out rather than left to fire intervals.
vi.mock('~/composables/useBackofficeActivityFeed.js', () => ({
  useBackofficeActivityFeed: () => ({
    cursor: { __v_isRef: true, value: null },
    isPolling: { __v_isRef: true, value: false },
    lastPolledAt: { __v_isRef: true, value: null },
    poll: vi.fn(() => Promise.resolve([])),
    start: vi.fn(),
    stop: vi.fn(),
  }),
}))

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    // Keys are echoed back so assertions can target them, except where the
    // interpolated values are the thing under test.
    t: (key: string, params?: Record<string, unknown>) => {
      if (params && Object.keys(params).length) {
        return `${key}(${Object.entries(params).map(([name, value]) => `${name}=${value}`).join(',')})`
      }
      return key
    },
  }
}

vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import OverviewPage from '../../pages/admin/index.vue'

function emptyInstancePayload() {
  return {
    generated_at: '2026-07-20T10:00:00+03:00',
    timezone: 'Asia/Jerusalem',
    users: {
      total: 0,
      verified: 0,
      unverified: 0,
      blocked: 0,
      new_24h: 0,
      new_7d: 0,
      previous_7d: 0,
      new_30d: 0,
      previous_30d: 0,
      timeseries: [
        { date: '2026-07-18T00:00:00+03:00', count: 0 },
        { date: '2026-07-19T00:00:00+03:00', count: 0 },
        { date: '2026-07-20T00:00:00+03:00', count: 0 },
      ],
    },
    workspaces: { total: 0 },
    forms: { total: 0, active: 0, trashed: 0, new_7d: 0, previous_7d: 0 },
    submissions: { total: 0, last_7d: 0, previous_7d: 0 },
    subscriptions: { total: 0, active: 0, paying: 0, trialing: 0, past_due: 0, attention: 0, by_state: {} },
    audit: { last_24h: 0, last_7d: 0, failures_24h: 0, failures_7d: 0 },
    acquisition: { by_channel: [], tracked: 0, untracked: 0, total: 0 },
    unavailable: [],
  }
}

function populatedPayload() {
  return {
    ...emptyInstancePayload(),
    users: {
      total: 140,
      verified: 101,
      unverified: 39,
      blocked: 2,
      new_24h: 12,
      new_7d: 60,
      previous_7d: 20,
      new_30d: 71,
      previous_30d: 8,
      timeseries: [
        { date: '2026-07-18T00:00:00+03:00', count: 5 },
        { date: '2026-07-19T00:00:00+03:00', count: 0 },
        { date: '2026-07-20T00:00:00+03:00', count: 4 },
      ],
    },
    workspaces: { total: 92 },
    forms: { total: 60, active: 57, trashed: 3, new_7d: 4, previous_7d: 2 },
    submissions: { total: 392, last_7d: 40, previous_7d: 50 },
    subscriptions: {
      total: 8,
      active: 2,
      // One of the two active rows is a staff grant: live, but not revenue.
      paying: 1,
      trialing: 2,
      past_due: 2,
      attention: 4,
      by_state: { active: 2, trialing: 2, past_due: 2, ended: 2 },
    },
    audit: { last_24h: 120, last_7d: 200, failures_24h: 22, failures_7d: 30 },
    acquisition: {
      by_channel: [{ key: 'organic', count: 6 }, { key: 'paid', count: 3 }],
      tracked: 9,
      untracked: 3,
      total: 12,
    },
  }
}

function mountPage() {
  return mount(OverviewPage, {
    global: {
      stubs: {
        UButton: {
          // No explicit `$emit('click')`: attribute fallthrough already binds
          // the parent's handler to the native event, and emitting as well
          // would fire every handler twice.
          props: ['loading', 'to'],
          template: '<button type="button" :data-to="to"><slot /></button>',
        },
        UTooltip: { template: '<div><slot /></div>' },
        UIcon: { template: '<span />' },
        UBadge: { template: '<span><slot /></span>' },
        USkeleton: { template: '<div data-testid="skeleton" />' },
        UCard: { template: '<div><slot name="header" /><slot /></div>' },
        ClientOnly: { template: '<div><slot /></div>' },
        NuxtLink: {
          props: ['to'],
          template: '<a :href="typeof to === \'string\' ? to : to?.path"><slot /></a>',
        },
        BackofficeLineChart: {
          props: ['labels', 'series'],
          template: '<div data-testid="line-chart" :data-labels="labels.join(\',\')" :data-partial="series?.[0]?.partialFromIndex" />',
        },
        BackofficeDonutChart: {
          props: ['items'],
          template: '<div data-testid="donut" :data-items="items.length" />',
        },
      },
    },
  })
}

function setState({ data = null, error = null, isLoading = false, isFetching = false }: {
  data?: unknown
  error?: unknown
  isLoading?: boolean
  isFetching?: boolean
}) {
  queryState.data.value = data
  queryState.error.value = error
  queryState.isError.value = Boolean(error)
  queryState.isLoading.value = isLoading
  queryState.isFetching.value = isFetching
}

describe('admin overview page', () => {
  beforeEach(() => {
    refresh.mockClear()
    setState({})
  })

  it.each(['2026-07-18T00:00:00+03:00', '2026-07-17T21:00:00Z', '2026-07-18'])(
    'keeps signup buckets on their reporting day: %s', async date => {
      const payload = populatedPayload()
      payload.users.timeseries[0].date = date
      setState({ data: payload })
      const wrapper = mountPage()
      await flushPromises()
      expect(wrapper.get('[data-testid="line-chart"]').attributes('data-labels').split(',')[0]).toBe('18.07')
      expect(wrapper.get('[data-testid="overview-generated-at"]').text()).toContain('10:00')
      wrapper.unmount()
    },
  )

  it('renders the final layout as skeletons rather than a spinner over a blank page', async () => {
    setState({ isLoading: true, isFetching: true })
    const wrapper = mountPage()
    await flushPromises()

    // The eight stat cards, the attention rows and both charts are all in
    // place; only their contents are pending.
    expect(wrapper.findAll('[data-testid="skeleton"]').length).toBeGreaterThan(8)
    expect(wrapper.find('[data-testid="overview-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="overview-attention"]').exists()).toBe(true)
  })

  it('shows a retry that actually refreshes when there is nothing to show', async () => {
    setState({ error: { data: { message: 'boom' } } })
    const wrapper = mountPage()
    await flushPromises()

    const error = wrapper.find('[data-testid="overview-error"]')
    expect(error.exists()).toBe(true)
    expect(error.text()).toContain('boom')

    await wrapper.find('[data-testid="overview-error-retry"]').trigger('click')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('keeps the last good numbers on screen when a background refresh fails', async () => {
    setState({ data: populatedPayload(), error: new Error('refresh failed') })
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('[data-testid="overview-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="overview-stale"]').exists()).toBe(true)
    // The numbers are still there, and the notice says how old they are.
    expect(wrapper.text()).toContain('140')
    expect(wrapper.find('[data-testid="overview-stale"]').text()).toContain('refresh_failed')

    await wrapper.find('[data-testid="overview-stale-retry"]').trigger('click')
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('raises an AI outage at the top, with the way to fix it, only while it lasts', async () => {
    setState({
      data: {
        ...populatedPayload(),
        ai_provider: { unavailable: true, unavailable_since: '2026-10-10T09:00:00+00:00', probe: null },
      },
    })
    const wrapper = mountPage()
    await flushPromises()

    const banner = wrapper.find('[data-testid="overview-ai-down"]')
    expect(banner.exists()).toBe(true)
    expect(banner.attributes('role')).toBe('alert')
    expect(banner.text()).toContain('ai_down_since')
    expect(banner.find('[data-testid="overview-ai-down-billing"]').attributes('data-to'))
      .toBe('https://platform.openai.com/settings/organization/billing')
    wrapper.unmount()

    setState({ data: { ...populatedPayload(), ai_provider: { unavailable: false, unavailable_since: null, probe: null } } })
    const healthy = mountPage()
    await flushPromises()
    expect(healthy.find('[data-testid="overview-ai-down"]').exists()).toBe(false)
    healthy.unmount()
  })

  it('names the vendors that need a top-up now, and only the critical ones', async () => {
    setState({ data: populatedPayload() })
    costsSummary.value = {
      attention: 2,
      critical: 1,
      providers: [
        { id: 'micropay', name: 'Micropay SMS', status: 'critical' },
        { id: 'ipinfo', name: 'IPinfo', status: 'low' },
      ],
    }
    const wrapper = mountPage()
    await flushPromises()

    const banner = wrapper.find('[data-testid="overview-costs-critical"]')
    expect(banner.exists()).toBe(true)
    expect(banner.attributes('role')).toBe('alert')
    expect(banner.text()).toContain('names=Micropay SMS')
    expect(banner.text()).not.toContain('IPinfo')
    wrapper.unmount()

    costsSummary.value = { attention: 1, critical: 0, providers: [{ id: 'ipinfo', name: 'IPinfo', status: 'low' }] }
    const calm = mountPage()
    await flushPromises()
    expect(calm.find('[data-testid="overview-costs-critical"]').exists()).toBe(false)
    calm.unmount()
    costsSummary.value = null
  })

  it('keeps every working widget when one section fails server-side', async () => {
    setState({
      data: {
        ...populatedPayload(),
        subscriptions: null,
        acquisition: null,
        unavailable: ['subscriptions', 'acquisition'],
      },
    })
    const wrapper = mountPage()
    await flushPromises()

    const notice = wrapper.find('[data-testid="overview-partial"]')
    expect(notice.exists()).toBe(true)
    expect(notice.text()).toContain('section_subscriptions')
    expect(notice.text()).toContain('section_acquisition')

    // The failed sections say so instead of claiming a confident zero...
    expect(wrapper.findAll('[data-testid="overview-breakdown-unavailable"]')).toHaveLength(1)
    expect(wrapper.findAll('[data-testid="overview-chart-unavailable"]')).toHaveLength(1)
    expect(wrapper.text()).toContain('—')
    // ...and everything else is untouched.
    expect(wrapper.text()).toContain('140')
    expect(wrapper.find('[data-testid="line-chart"]').exists()).toBe(true)
  })

  it('renders a genuinely empty instance without a NaN or an empty donut', async () => {
    setState({ data: emptyInstancePayload() })
    const wrapper = mountPage()
    await flushPromises()

    const text = wrapper.text()
    expect(text).not.toContain('NaN')
    expect(text).not.toContain('Infinity')
    expect(text).not.toContain('%')
    expect(wrapper.find('[data-testid="donut"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="line-chart"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="overview-chart-empty"]')).toHaveLength(2)
    // No invented urgency on an instance with nothing in it.
    expect(wrapper.find('[data-testid="overview-attention-clear"]').exists()).toBe(true)
  })

  it('lands every card and signal on the tab and filter behind the number', async () => {
    setState({ data: populatedPayload() })
    const wrapper = mountPage()
    await flushPromises()

    const hrefs = wrapper.findAll('a').map((link) => link.attributes('href'))

    expect(hrefs).toEqual(expect.arrayContaining([
      '/admin/users',
      '/admin/users?sort=newest',
      '/admin/users?status=unverified',
      '/admin/workspaces',
      '/admin/forms',
      '/admin/forms?sort=submissions',
      '/admin/subscriptions?status=active&source=paid',
      '/admin/audit?status=failure',
      // Attention rows.
      '/admin/subscriptions?status=past_due',
      '/admin/subscriptions?status=attention',
      '/admin/users?status=blocked',
      // Every subscription state row filters the tab by that same state.
      '/admin/subscriptions?status=ended',
    ]))
  })

  it('counts only paying subscriptions on the revenue card', async () => {
    setState({ data: populatedPayload() })
    const wrapper = mountPage()
    await flushPromises()

    const card = wrapper.findAll('a').find((link) => link.attributes('href') === '/admin/subscriptions?status=active&source=paid')
    expect(card).toBeDefined()
    expect(card!.text()).toContain('subscriptions_paying_card')
    expect(card!.text()).toContain('1')
    expect(card!.text()).not.toContain('subscriptions_active_card')
    // Trials are named next to it, not folded into it.
    expect(card!.text()).toContain('hint_trialing_short(count=2)')
  })

  it('states the movement behind each windowed number', async () => {
    setState({ data: populatedPayload() })
    const wrapper = mountPage()
    await flushPromises()

    const text = wrapper.text()
    // Sign-ups: 60 against 20 the week before.
    expect(text).toContain('comparison_previous(value=+200%)')
    // Responses: 40 against 50 — stated as plainly as the good news.
    expect(text).toContain('comparison_previous(value=-20%)')
  })

  it('offers the chart data as text rather than colour alone', async () => {
    setState({ data: populatedPayload() })
    const wrapper = mountPage()
    await flushPromises()

    const tables = wrapper.findAll('table.sr-only')
    expect(tables).toHaveLength(2)
    // Sign-ups: one row per day in the series.
    expect(tables[0].findAll('tbody tr')).toHaveLength(3)
    // Channels: one row per attributed channel.
    expect(tables[1].findAll('tbody tr')).toHaveLength(2)
    expect(wrapper.find('[data-testid="line-chart"]').attributes('data-partial')).toBe('2')
  })

  it('says attribution is missing instead of drawing one giant unknown wedge', async () => {
    setState({
      data: {
        ...populatedPayload(),
        acquisition: { by_channel: [], tracked: 0, untracked: 71, total: 71 },
      },
    })
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('[data-testid="donut"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('acquisition_none')
  })
})
