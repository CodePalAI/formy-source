// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import he from '../../i18n/lang/he.json'
import UserWebsiteJourneyDetail from '~/components/backoffice/UserWebsiteJourneyDetail.vue'
import UserDetailModal from '~/components/backoffice/UserDetailModal.vue'
import { WEBSITE_REPLAY_CSP } from '~/lib/backoffice/website-journey.js'

enableAutoUnmount(afterEach)
const mocks = vi.hoisted(() => ({
  state: {} as Record<string, any>,
  replayState: {} as Record<string, any>,
  list: vi.fn(),
  replay: vi.fn(),
  refetch: vi.fn(),
  replayRefetch: vi.fn(),
  imports: vi.fn(),
  construct: vi.fn(),
  destroy: vi.fn(),
  play: vi.fn(),
  pause: vi.fn(),
}))
vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeWebsiteJourney: () => ({
    list: (...args) => { mocks.list(...args); return { ...mocks.state, refetch: mocks.refetch } },
    replay: (...args) => { mocks.replay(...args); return { ...mocks.replayState, refetch: mocks.replayRefetch } },
  }),
}))
vi.mock('@rrweb/replay', () => {
  mocks.imports()
  return {
    Replayer: function (events, config) {
      mocks.construct(events, config)
      const iframe = document.createElement('iframe')
      iframe.setAttribute('sandbox', 'allow-same-origin')
      config.root.appendChild(iframe)
      Object.defineProperty(iframe, 'contentDocument', {
        value: {
          querySelector: () => ({ getAttribute: () => WEBSITE_REPLAY_CSP }),
        },
      })
      const handlers = {}
      return {
        iframe, destroy: mocks.destroy, play: mocks.play,
        pause: (offset) => { mocks.pause(offset); handlers['fullsnapshot-rebuilded']?.() },
        on: (name, handler) => { handlers[name] = handler },
        disableInteract: vi.fn(), setConfig: vi.fn(),
        getMetaData: () => ({ totalTime: 2000 }),
        getCurrentTime: () => 500,
      }
    },
  }
})

function translate(key: string, params: Record<string, unknown> = {}) {
  const value = key.split('.').reduce((node, segment) => node?.[segment], he as any)
  return typeof value === 'string'
    ? value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
    : key
}
function i18n() { return { t: translate, locale: ref('he') } }
vi.stubGlobal('useI18n', i18n)
vi.mock('vue-i18n', async (original) => ({
  ...await original<typeof import('vue-i18n')>(), useI18n: () => i18n(),
}))

const stubs = {
  UButton: { props: ['disabled', 'loading'], template: '<button :disabled="disabled || loading" v-bind="$attrs"><slot /></button>' },
  UBadge: { template: '<span><slot /></span>' },
  USkeleton: { template: '<span />' },
  Icon: { template: '<span />' },
  UIcon: { template: '<span />' },
  USelect: { template: '<select />' },
  USlider: { template: '<input type="range" />' },
  BackofficeTimeAgo: { props: ['value'], template: '<time>{{ value }}</time>' },
  UserOverviewDetail: { template: '<div>account</div>' },
  UserFormsDetail: { template: '<div>forms</div>' },
  UserEmailDetail: { template: '<div>email</div>' },
  UserAcquisitionDetail: { template: '<div>source</div>' },
  USlideover: {
    props: ['open'],
    template: '<section v-if="open"><slot name="body" /><slot name="footer" /></section>',
  },
}

const visitId = '00000000-0000-4000-8000-000000000001'
function journey(userId = 10) {
  return {
    userId, days: 30,
    data: [{
      id: '00000000-0000-4000-8000-000000000010',
      started_at: '2026-09-15T09:00:00Z', last_observed_at: '2026-09-15T09:10:00Z',
      active_ms: 65_000, page_count: 3, device: 'Desktop', browser: 'Firefox', referrer: 'example.test',
      has_more: true,
      visits: [{
        id: visitId, path: '/forms/feedback?secret=private', route: 'Form',
        form_label: 'טופס משוב לקוחות', started_at: '2026-09-15T09:00:00Z',
        observed_at: '2026-09-15T09:05:00Z', active_ms: 65_000, ended: false,
        provenance: 'before_login', click_count: 3,
        clicks: [{ id: 'click-1', at: '2026-09-15T09:01:00Z', action: 'button' }],
        replay_status: 'ready', replay_segments: [{ id: 1, sequence: 0 }],
        replay_segments_has_more: true,
      }],
    }],
    meta: {
      current_page: 1, last_page: 2, total: 8, summary: { sessions: 8, page_views: 24, active_ms: 120_000 },
      generated_at: '2026-09-15T09:20:00Z', retention_days: 90, collection_enabled: true, replay_enabled: true,
    },
  }
}
function render() {
  return mount(UserWebsiteJourneyDetail, { props: { userId: 10 }, global: { stubs } })
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(mocks.state, { data: ref(journey()), error: ref(null), isLoading: ref(false), isFetching: ref(false) })
  Object.assign(mocks.replayState, {
    data: ref(null), error: ref(null), isLoading: ref(true), isFetching: ref(false),
  })
  mocks.refetch.mockResolvedValue({})
  mocks.replayRefetch.mockResolvedValue({})
})

describe('website journey inspector', () => {
  it('renders Hebrew summaries, safe page labels and gaps without loading playback', async () => {
    const wrapper = render()
    expect(wrapper.text()).toContain('טופס משוב לקוחות')
    expect(wrapper.text()).toContain('24')
    expect(wrapper.text()).toContain('לפני ההתחברות')
    expect(wrapper.text()).toContain('מוצגים 1 מתוך 3')
    expect(wrapper.text()).not.toContain('secret')
    expect(wrapper.text()).not.toContain('admin.backoffice.website_journey')
    await wrapper.get(`[data-testid="website-visit-${visitId}"]`).trigger('click')
    expect(wrapper.text()).toContain('מוצגות 1 מתוך 3')
    expect(wrapper.text()).toContain('חלק ממקטעי ההקלטה אינם מוצגים')
    expect(mocks.replay).not.toHaveBeenCalled()
    expect(mocks.imports).not.toHaveBeenCalled()
    expect(mocks.construct).not.toHaveBeenCalled()
  })

  it('keeps the website tab selected across user navigation and clears the old account immediately', async () => {
    const wrapper = mount(UserDetailModal, {
      props: { open: true, user: { id: 10, name: 'First', email: 'first@test.invalid' } },
      global: { stubs },
    })
    expect(mocks.list).not.toHaveBeenCalled()
    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map((tab) => tab.attributes('data-testid')).slice(0, 3)).toEqual([
      'user-detail-tab-overview', 'user-detail-tab-journey', 'user-detail-tab-forms',
    ])
    await wrapper.get('[data-testid="user-detail-tab-journey"]').trigger('click')
    expect(wrapper.text()).toContain('טופס משוב לקוחות')
    await wrapper.setProps({ user: { id: 11, name: 'Second', email: 'second@test.invalid' } })
    expect(wrapper.get('[data-testid="user-detail-tab-journey"]').attributes('aria-selected')).toBe('true')
    expect(wrapper.text()).not.toContain('טופס משוב לקוחות')
    expect(wrapper.find('[data-testid="website-journey-loading"]').exists()).toBe(true)
    mocks.state.error.value = new Error('offline')
    await nextTick()
    expect(wrapper.find('[data-testid="website-journey-error"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('טופס משוב לקוחות')
  })

  it('shows loading, invalid/error retry, disabled and empty as distinct states', async () => {
    mocks.state.data.value = null
    mocks.state.isLoading.value = true
    const wrapper = render()
    expect(wrapper.find('[data-testid="website-journey-loading"]').exists()).toBe(true)
    mocks.state.isLoading.value = false
    mocks.state.error.value = { code: 'invalid_website_journey' }
    await nextTick()
    expect(wrapper.text()).toContain('נתוני מסע חלקיים או לא תקינים')
    await wrapper.get('[data-testid="website-journey-error"] button').trigger('click')
    expect(mocks.refetch).toHaveBeenCalledOnce()
    mocks.state.error.value = null
    mocks.state.data.value = { ...journey(), data: [], meta: { ...journey().meta, collection_enabled: false } }
    await nextTick()
    expect(wrapper.find('[data-testid="website-journey-disabled"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="website-journey-empty"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('לא נשמרו תצפיות')
  })

  it('supports direction-aware keyboard tab navigation and narrow-screen tab scrolling', async () => {
    const wrapper = mount(UserDetailModal, {
      props: { open: true, user: { id: 10, name: 'First', email: 'first@test.invalid' } },
      global: { stubs },
    })
    const account = wrapper.get('[data-testid="user-detail-tab-overview"]')
    ;(account.element as HTMLElement).style.direction = 'rtl'
    await account.trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.get('[data-testid="user-detail-tab-journey"]').attributes('aria-selected')).toBe('true')
    expect(wrapper.get('[role="tablist"]').classes()).toContain('overflow-x-auto')
    const website = wrapper.get('[data-testid="user-detail-tab-journey"]')
    expect(website.attributes('tabindex')).toBe('0')
    await website.trigger('keydown', { key: 'End' })
    expect(wrapper.get('[data-testid="user-detail-tab-acquisition"]').attributes('aria-selected')).toBe('true')
    await wrapper.get('[data-testid="user-detail-tab-acquisition"]').trigger('keydown', { key: 'Home' })
    expect(account.attributes('aria-selected')).toBe('true')
  })

  it('resets page and playback selection on date changes and refresh', async () => {
    const wrapper = render()
    await wrapper.get(`[data-testid="website-visit-${visitId}"]`).trigger('click')
    await wrapper.get('[data-testid="website-journey-days-7"]').trigger('click')
    const params = mocks.list.mock.calls[0][1]
    expect(params.value).toEqual({ days: 7, page: 1 })
    expect(wrapper.find('[data-testid="website-journey-watch"]').exists()).toBe(false)
    await wrapper.get('[data-testid="website-journey-refresh"]').trigger('click')
    expect(mocks.refetch).toHaveBeenCalledOnce()
  })

  it('fetches and imports replay only after Watch, stays paused, and destroys it on user switch', async () => {
    const wrapper = render()
    await wrapper.get(`[data-testid="website-visit-${visitId}"]`).trigger('click')
    await wrapper.get('[data-testid="website-journey-watch"]').trigger('click')
    await vi.waitFor(() => expect(mocks.replay).toHaveBeenCalledOnce())
    expect(mocks.construct).not.toHaveBeenCalled()
    mocks.replayState.isLoading.value = false
    mocks.replayState.data.value = { events: [
      { type: 4, timestamp: 1000, data: { width: 1000, height: 700 } },
      { type: 2, timestamp: 1001, data: {} },
    ] }
    await flushPromises()
    await vi.waitFor(() => expect(mocks.construct).toHaveBeenCalledOnce())
    expect(mocks.play).not.toHaveBeenCalled()
    expect(mocks.pause).toHaveBeenCalledWith(0)
    expect(mocks.construct.mock.calls[0][1]).toMatchObject({ triggerFocus: false, UNSAFE_replayCanvas: false, mouseTail: false })
    await wrapper.get('[data-testid="website-replay-play"]').trigger('click')
    expect(mocks.play).toHaveBeenCalledOnce()
    await wrapper.setProps({ userId: 11 })
    expect(mocks.destroy).toHaveBeenCalledOnce()
    expect(wrapper.find('iframe').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('טופס משוב לקוחות')
  })

  it('shows replay failures without an empty or autoplay success state', async () => {
    const wrapper = render()
    await wrapper.get(`[data-testid="website-visit-${visitId}"]`).trigger('click')
    await wrapper.get('[data-testid="website-journey-watch"]').trigger('click')
    await vi.waitFor(() => expect(mocks.replay).toHaveBeenCalledOnce())
    mocks.replayState.isLoading.value = false
    mocks.replayState.error.value = { code: 'unsafe_website_replay' }
    await nextTick()
    expect(wrapper.get('[data-testid="website-replay-error"]').text()).toContain('לא ניתן להציג את ההקלטה בבטחה')
    expect(mocks.play).not.toHaveBeenCalled()
    expect(mocks.construct).not.toHaveBeenCalled()
  })
})
