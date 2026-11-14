// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, h, nextTick } from 'vue'

import BackofficeTabs from '~/components/backoffice/BackofficeTabs.vue'
import BackofficeListShell from '~/components/backoffice/BackofficeListShell.vue'
import { useBackofficeFilters } from '~/composables/useBackofficeFilters.js'

/**
 * Contract for the admin console shell.
 *
 * The bug this suite exists for: switching tabs left the console blank until a
 * hard refresh. The structural half of that is guarded by
 * `page-single-root.test.ts`; this file covers the navigation chrome around it
 * — which tab reports itself as current, that filter state survives a reload
 * through the URL, and that a failed list renders a retry instead of an
 * "empty" table.
 */

const { routePath, routeQuery, routerReplace } = vi.hoisted(() => ({
  routePath: { value: '/admin' },
  routeQuery: {} as Record<string, string>,
  routerReplace: vi.fn(() => Promise.resolve()),
}))

mockNuxtImport('useRoute', () => () => ({
  get path() {
    return routePath.value
  },
  query: routeQuery,
}))
mockNuxtImport('useRouter', () => () => ({ replace: routerReplace, push: vi.fn() }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

function i18nStub() {
  return { locale: { __v_isRef: true, value: 'he' }, t: (key: string) => key }
}

// `useI18n` is auto-imported in the app but the i18n module is disabled under
// VITEST (see nuxt.config.ts), so components resolve it off the global scope.
vi.stubGlobal('useI18n', i18nStub)

const stubs = {
  NuxtLink: {
    props: ['to'],
    template: '<a :href="typeof to === \'string\' ? to : \'#\'"><slot /></a>',
  },
  UIcon: { props: ['name'], template: '<i />' },
  UBadge: { template: '<span><slot /></span>' },
  UButton: { template: '<button><slot /></button>' },
  UTooltip: { template: '<div><slot /></div>' },
  USkeleton: { template: '<div class="skeleton" />' },
  USelect: { props: ['modelValue', 'items'], template: '<select :data-value="modelValue" />' },
  UPagination: {
    props: ['page', 'total', 'itemsPerPage'],
    template: '<nav class="pagination" :data-page="page" />',
  },
}

const tabs = [
  { to: '/admin', label: 'Overview', icon: 'i-x', exact: true },
  { to: '/admin/users', label: 'Users', icon: 'i-x' },
  { to: '/admin/forms', label: 'Forms', icon: 'i-x' },
]

function mountTabs() {
  return mount(BackofficeTabs, { props: { tabs, label: 'Admin' }, global: { stubs } })
}

beforeEach(() => {
  routePath.value = '/admin'
  Object.keys(routeQuery).forEach((key) => delete routeQuery[key])
  routerReplace.mockClear()
})

describe('BackofficeTabs', () => {
  it('marks only the index tab current on /admin', () => {
    const wrapper = mountTabs()
    const current = wrapper.findAll('a').filter((link) => link.attributes('aria-current') === 'page')

    expect(current).toHaveLength(1)
    expect(current[0].text()).toContain('Overview')
  })

  it('stops highlighting the index tab once a child route is open', async () => {
    routePath.value = '/admin/users'
    const wrapper = mountTabs()
    await nextTick()

    const current = wrapper.findAll('a').filter((link) => link.attributes('aria-current') === 'page')
    expect(current).toHaveLength(1)
    expect(current[0].text()).toContain('Users')
  })

  it('keeps a nested route inside its section', async () => {
    routePath.value = '/admin/forms/abc-123'
    const wrapper = mountTabs()
    await nextTick()

    const current = wrapper.findAll('a').filter((link) => link.attributes('aria-current') === 'page')
    expect(current).toHaveLength(1)
    expect(current[0].text()).toContain('Forms')
  })

  it('exposes a roving tabindex so the strip is a single tab stop', () => {
    const wrapper = mountTabs()
    const tabindexes = wrapper.findAll('a').map((link) => link.attributes('tabindex'))

    expect(tabindexes.filter((value) => value === '0')).toHaveLength(1)
    expect(tabindexes.filter((value) => value === '-1')).toHaveLength(tabs.length - 1)
  })

  it('matches a tab that carries a query by its path', async () => {
    routePath.value = '/admin/enterprise/btl/ai'
    const wrapper = mount(BackofficeTabs, {
      props: {
        tabs: [
          { to: '/admin/enterprise/btl', label: 'Overview', icon: 'i-x', exact: true },
          { to: '/admin/enterprise/btl/ai?contract=7', label: 'AI', icon: 'i-x' },
          { to: '/admin/enterprise/btl/hours?contract=7', label: 'Hours', icon: 'i-x' },
        ],
        label: 'Customer',
      },
      global: { stubs },
    })
    await nextTick()

    const current = wrapper.findAll('a').filter((link) => link.attributes('aria-current') === 'page')
    expect(current).toHaveLength(1)
    expect(current[0].text()).toContain('AI')
    expect(current[0].attributes('href')).toBe('/admin/enterprise/btl/ai?contract=7')
  })

  it('caps a long label only on the tab that asks, keeping the full text', () => {
    const name = 'המוסד לביטוח לאומי — מחוז ירושלים, אגף הגבייה והפיקוח'
    const wrapper = mount(BackofficeTabs, {
      props: {
        tabs: [
          { to: '/admin/enterprise', label: 'All', icon: 'i-x', exact: true },
          { to: '/admin/enterprise/btl', label: name, labelClass: 'max-w-64 truncate', title: name, icon: 'i-x' },
        ],
        label: 'Customers',
      },
      global: { stubs },
    })

    const [plain, customer] = wrapper.findAll('a')
    expect(plain.attributes('title')).toBeUndefined()
    expect(plain.find('span').classes()).toEqual([])
    expect(customer.attributes('title')).toBe(name)
    expect(customer.find('span').classes()).toEqual(['max-w-64', 'truncate'])
    expect(customer.text()).toBe(name)
  })
})

describe('useBackofficeFilters', () => {
  const host = (defaults: Record<string, unknown>, options?: Record<string, unknown>) =>
    defineComponent({
      setup(_props, { expose }) {
        expose(useBackofficeFilters(defaults, options))
        return () => h('div')
      },
    })

  it('seeds state from the URL so a refresh keeps the operator in place', () => {
    routeQuery.q = 'acme'
    routeQuery.page = '3'

    const wrapper = mount(host({ q: '', status: 'all', page: 1, per_page: 25 }))

    expect(wrapper.vm.filters.q).toBe('acme')
    expect(wrapper.vm.filters.page).toBe(3)
    expect(wrapper.vm.filters.status).toBe('all')
  })

  it('applies non-text filters immediately and mirrors them to the URL', async () => {
    const wrapper = mount(host({ q: '', status: 'all', page: 1 }))
    routerReplace.mockClear()

    wrapper.vm.filters.status = 'blocked'
    await nextTick()

    expect(wrapper.vm.params.status).toBe('blocked')
    expect(routerReplace).toHaveBeenCalledWith({ query: { status: 'blocked' } })
  })

  it('debounces free-text input instead of firing a request per keystroke', async () => {
    vi.useFakeTimers()
    const wrapper = mount(host({ q: '', page: 1 }, { debounceMs: 300 }))

    wrapper.vm.filters.q = 'a'
    await nextTick()
    wrapper.vm.filters.q = 'ac'
    await nextTick()
    expect(wrapper.vm.params.q).toBe('')

    vi.advanceTimersByTime(300)
    await nextTick()
    expect(wrapper.vm.params.q).toBe('ac')
    vi.useRealTimers()
  })

  it('returns to page 1 when a filter narrows the list', async () => {
    routeQuery.page = '4'
    const wrapper = mount(host({ q: '', status: 'all', page: 1 }))

    wrapper.vm.filters.status = 'blocked'
    await nextTick()
    await nextTick()

    expect(wrapper.vm.filters.page).toBe(1)
    expect(wrapper.vm.params.page).toBe(1)
  })

  // The page reset re-enters the watcher with `changed === ['page']`, which is
  // not a debounced key. Without carrying the original keys across, the first
  // keystroke after paging would fire a request immediately.
  it('still debounces the first keystroke typed while off page 1', async () => {
    vi.useFakeTimers()
    routeQuery.page = '3'
    const wrapper = mount(host({ q: '', page: 1 }, { debounceMs: 300 }))

    wrapper.vm.filters.q = 'a'
    await nextTick()
    await nextTick()
    expect(wrapper.vm.params.q).toBe('')

    wrapper.vm.filters.q = 'ac'
    await nextTick()
    expect(wrapper.vm.params.q).toBe('')

    vi.advanceTimersByTime(300)
    await nextTick()
    expect(wrapper.vm.params.q).toBe('ac')
    expect(wrapper.vm.params.page).toBe(1)
    vi.useRealTimers()
  })

  it('reports and clears active filters', async () => {
    const wrapper = mount(host({ q: '', status: 'all', page: 1 }))
    expect(wrapper.vm.isFiltered).toBe(false)

    wrapper.vm.filters.status = 'blocked'
    await nextTick()
    expect(wrapper.vm.isFiltered).toBe(true)

    wrapper.vm.reset()
    await nextTick()
    expect(wrapper.vm.isFiltered).toBe(false)
    expect(wrapper.vm.filters.status).toBe('all')
  })
})

describe('BackofficeListShell', () => {
  const mountShell = (props: Record<string, unknown> = {}) =>
    mount(BackofficeListShell, {
      props: { title: 'Users', ...props },
      slots: { table: '<table class="rows" />' },
      global: { stubs },
    })

  it('renders a retryable error instead of pretending the list is empty', async () => {
    const wrapper = mountShell({ error: { data: { message: 'boom' } } })
    await flushPromises()

    expect(wrapper.find('[data-testid="backoffice-error"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('boom')
    expect(wrapper.find('[data-testid="backoffice-empty"]').exists()).toBe(false)
  })

  it('keeps rows on screen while refetching rather than flashing skeletons', async () => {
    const wrapper = mountShell({
      data: { data: [{ id: 1 }], meta: { current_page: 1, last_page: 1, per_page: 25, total: 1, from: 1, to: 1 } },
      isFetching: true,
    })
    await flushPromises()

    expect(wrapper.find('table.rows').exists()).toBe(true)
    expect(wrapper.find('[data-testid="backoffice-loading"]').exists()).toBe(false)
    expect(wrapper.attributes('aria-busy')).toBe('true')
  })

  it('distinguishes a filtered empty result from an empty dataset', async () => {
    const empty = { data: [], meta: { current_page: 1, last_page: 1, per_page: 25, total: 0, from: 0, to: 0 } }

    const unfiltered = mountShell({ data: empty })
    await flushPromises()
    expect(unfiltered.find('[data-testid="backoffice-clear-filters"]').exists()).toBe(false)

    const filtered = mountShell({ data: empty, isFiltered: true })
    await flushPromises()
    expect(filtered.find('[data-testid="backoffice-empty"]').exists()).toBe(true)
    expect(filtered.find('[data-testid="backoffice-clear-filters"]').exists()).toBe(true)
  })

  // A bookmarked `?page=7` whose result set has since shrunk comes back empty
  // with `last_page > 1`. Hiding the pager there strands the operator.
  it('keeps the pager reachable on an out-of-range empty page', async () => {
    const wrapper = mountShell({
      data: { data: [], meta: { current_page: 7, last_page: 3, per_page: 25, total: 60, from: 0, to: 0 } },
    })
    await flushPromises()

    expect(wrapper.find('nav.pagination').exists()).toBe(true)
    expect(wrapper.find('nav.pagination').attributes('data-page')).toBe('7')
  })

  // The list queries use `keepPreviousData`, so `meta` still describes the
  // previous response while the new one is in flight. Reading the size from
  // there would snap the operator's choice back for the whole refetch.
  it('shows the requested page size, not the in-flight response echo', async () => {
    const wrapper = mountShell({
      data: { data: [{ id: 1 }], meta: { current_page: 1, last_page: 4, per_page: 25, total: 90, from: 1, to: 25 } },
      perPage: 100,
      isFetching: true,
    })
    await flushPromises()

    expect(wrapper.find('select').attributes('data-value')).toBe('100')
  })
})
