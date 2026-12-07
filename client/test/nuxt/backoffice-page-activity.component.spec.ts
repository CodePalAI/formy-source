// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { ref } from 'vue'
import he from '../../i18n/lang/he.json'
import UserPageActivityDetail from '~/components/backoffice/UserPageActivityDetail.vue'
import BackofficeCurrentPage from '~/components/backoffice/BackofficeCurrentPage.vue'

/**
 * The users console's live "current page" and the inspector's recent pages,
 * both fed by the signed-in page heartbeat.
 */
enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({ state: {} as Record<string, any>, args: [] as unknown[], refetch: vi.fn() }))
vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeUserPages: (...args: unknown[]) => {
    mocks.args = args
    return { ...mocks.state, refetch: mocks.refetch }
  },
}))

function translate(key: string, params: Record<string, unknown> = {}) {
  const value = key.split('.').reduce((node: any, segment) => node?.[segment], he as any)
  return typeof value === 'string'
    ? value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
    : key
}
vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))

const stubs = {
  UButton: { template: '<button v-bind="$attrs"><slot /></button>' },
  USkeleton: { template: '<span />' },
  Icon: { template: '<span />' },
  BackofficeTimeAgo: { props: ['value'], template: '<time>{{ value }}</time>' },
}

const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

beforeEach(() => {
  mocks.refetch.mockReset()
  mocks.state = {
    data: ref({
      user_id: 10,
      current: { path: '/forms/[slug]/edit', route: 'forms-slug-edit', started_at: ago(120_000), last_seen_at: ago(20_000) },
      pages: [
        { path: '/forms/[slug]/edit', route: 'forms-slug-edit', started_at: ago(120_000), last_seen_at: ago(20_000) },
        { path: '/home', route: 'home', started_at: ago(3_600_000), last_seen_at: ago(3_420_000) },
      ],
      retention_days: 30,
    }),
    isLoading: ref(false),
    isFetching: ref(false),
    error: ref(null),
  }
})

describe('UserPageActivityDetail', () => {
  it('shows where the account is now and the pages before it', () => {
    const wrapper = mount(UserPageActivityDetail, { props: { userId: 10 }, global: { stubs } })

    expect(wrapper.get('[data-testid="user-pages-current"]').text()).toContain('/forms/[slug]/edit')
    const rows = wrapper.findAll('[data-testid="user-pages-history"] li')
    expect(rows.map(row => row.find('bdi').text())).toEqual(['/forms/[slug]/edit', '/home'])
    // The second visit lasted three minutes.
    expect(rows[1].text()).toContain('3:00')
    expect(wrapper.text()).toContain(translate('admin.backoffice.users.pages_help', { days: 30 }))
  })

  it('stops calling a page current once the tab has gone quiet', () => {
    mocks.state.data.value.current.last_seen_at = ago(6 * 60_000)
    const wrapper = mount(UserPageActivityDetail, { props: { userId: 10 }, global: { stubs } })

    expect(wrapper.find('[data-testid="user-pages-current"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="user-pages-not-current"]').exists()).toBe(true)
  })

  it('says so when nothing was recorded', () => {
    mocks.state.data.value = { user_id: 10, current: null, pages: [], retention_days: 30 }
    const wrapper = mount(UserPageActivityDetail, { props: { userId: 10 }, global: { stubs } })

    expect(wrapper.find('[data-testid="user-pages-empty"]').exists()).toBe(true)
  })

  it('offers a retry when the read fails', async () => {
    mocks.state.error = ref(new Error('offline'))
    const wrapper = mount(UserPageActivityDetail, { props: { userId: 10 }, global: { stubs } })

    await wrapper.get('[data-testid="user-pages-error"] button').trigger('click')
    expect(mocks.refetch).toHaveBeenCalled()
  })
})

describe('BackofficeCurrentPage', () => {
  it('renders the pattern a signed-in account has open now', () => {
    const wrapper = mount(BackofficeCurrentPage, {
      props: { user: { current_page: { path: '/settings/account', last_seen_at: ago(30_000) } }, testId: 'users-current-page' },
      global: { stubs },
    })

    expect(wrapper.get('[data-testid="users-current-page"]').text()).toContain('/settings/account')
  })

  it('renders nothing for a stale or missing page', () => {
    const stale = mount(BackofficeCurrentPage, {
      props: { user: { current_page: { path: '/home', last_seen_at: ago(10 * 60_000) } } },
      global: { stubs },
    })
    const none = mount(BackofficeCurrentPage, { props: { user: { current_page: null } }, global: { stubs } })

    expect(stale.find('[data-testid="current-page"]').exists()).toBe(false)
    expect(none.find('[data-testid="current-page"]').exists()).toBe(false)
  })
})
