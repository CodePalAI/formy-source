// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

/**
 * The audit tab is no longer an admin-actions trail: it is the only place the
 * platform's own events — a guest's page views, a failed sign-in, a form being
 * edited — can be read together. That changes what can go wrong with it.
 *
 * The expensive regressions are all about *attribution and scope*: a guest row
 * rendered as though it had an owner, a deleted account presented as current,
 * a filter that quietly sends a sentinel to the API and narrows the log without
 * saying so, or a category toggle that leaves the page-view exclusion in place
 * and shows an empty table. These assert that observable contract rather than
 * the markup around it.
 */
const {
  listState,
  refetch,
  routeQuery,
  routerReplace,
  listParams,
  sessionParams,
  sessionState,
} = vi.hoisted(() => {
  const makeRef = <T>(value: T) => ({ __v_isRef: true, value })
  return {
    listState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    sessionState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    refetch: vi.fn(() => Promise.resolve({})),
    routeQuery: {} as Record<string, string>,
    routerReplace: vi.fn(() => Promise.resolve()),
    listParams: { current: null as unknown },
    sessionParams: { current: null as unknown },
  }
})

vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeAuditLogs: (params: unknown) => {
    listParams.current = params
    return { ...listState, refetch }
  },
  useBackofficeAuditSession: (sessionId: unknown) => {
    sessionParams.current = sessionId
    return { ...sessionState, refetch: vi.fn() }
  },
}))

vi.mock('~/api/backoffice', () => ({
  backofficeApi: { auditLogs: vi.fn(() => Promise.resolve({ data: [], meta: {} })) },
}))

mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
mockNuxtImport('useRouter', () => () => ({ replace: routerReplace }))
mockNuxtImport('useAlert', () => () => ({
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  confirm: vi.fn(),
}))

/**
 * Resolves against the real Hebrew locale file, exactly like the page does in
 * production, so a label the translations are missing shows up here as a raw
 * key rather than passing on a stub that echoes whatever it is given.
 */
import he from '../../i18n/lang/he.json'

function translate(key: string, params?: Record<string, unknown>) {
  const resolved = key.split('.').reduce<unknown>((node, segment) => {
    if (node && typeof node === 'object' && segment in (node as Record<string, unknown>)) {
      return (node as Record<string, unknown>)[segment]
    }
    return undefined
  }, he as unknown)

  if (typeof resolved !== 'string') return key

  return resolved.replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name] ?? ''))
}

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: translate,
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import AuditPage from '../../pages/admin/audit.vue'

type Row = Record<string, unknown>

const globalStubs = {
  // `UTable` builds a TanStack instance that renders nothing under jsdom, so
  // the repo convention is to stub it and forward the cell slots under test.
  UTable: {
    props: ['data', 'columns', 'columnVisibility'],
    template: `
      <table>
        <tbody>
        <tr v-for="row in data" :key="row.id" class="audit-row">
          <td class="cell-when"><slot name="created_at-cell" :row="{ original: row }" /></td>
          <td class="cell-category"><slot name="category-cell" :row="{ original: row }" /></td>
          <td class="cell-actor"><slot name="actor-cell" :row="{ original: row }" /></td>
          <td class="cell-action"><slot name="action-cell" :row="{ original: row }" /></td>
          <td class="cell-url"><slot name="url-cell" :row="{ original: row }" /></td>
          <td class="cell-target"><slot name="target-cell" :row="{ original: row }" /></td>
          <td class="cell-session"><slot name="session-cell" :row="{ original: row }" /></td>
          <td class="cell-status"><slot name="status-cell" :row="{ original: row }" /></td>
          <td class="cell-ip"><slot name="ip-cell" :row="{ original: row }" /></td>
          <td class="cell-details"><slot name="details-cell" :row="{ original: row }" /></td>
        </tr>
      </tbody></table>
    `,
  },
  NuxtLink: {
    props: ['to'],
    template: '<a :href="typeof to === \'string\' ? to : (to?.path || \'\')"><slot /></a>',
  },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  // `$attrs` already carries the page's own `@click`; re-emitting it here would
  // fire every handler twice and hide a real double-submit.
  UButton: {
    props: ['disabled', 'loading'],
    template: '<button type="button" :disabled="disabled" v-bind="$attrs"><slot /></button>',
  },
  UTooltip: { template: '<div><slot /></div>' },
  USkeleton: { template: '<div class="skeleton" />' },
  UInput: { props: ['modelValue'], template: '<input v-bind="$attrs">' },
  USelect: { props: ['modelValue', 'items'], template: '<select v-bind="$attrs" />' },
  USwitch: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<input type="checkbox" v-bind="$attrs" :checked="modelValue === true" @change="$emit(\'update:modelValue\', !modelValue)">',
  },
  UModal: {
    props: ['open'],
    template: '<div v-if="open" class="modal"><slot name="title" /><slot name="body" /></div>',
  },
  USlideover: {
    props: ['open'],
    template: '<div v-if="open" class="slideover"><slot name="title" /><slot name="body" /><slot name="footer" /></div>',
  },
  UIcon: { template: '<span class="icon" />' },
  UDropdownMenu: { props: ['items'], template: '<div><slot /></div>' },
}

function row(overrides: Row = {}): Row {
  return {
    id: 1,
    created_at: '2026-06-01T09:00:00+03:00',
    category: 'admin',
    action: 'user.block',
    actor_id: 7,
    actor_type: 'admin',
    actor_role: 'admin',
    actor: { id: 7, name: 'דנה כהן', email: 'dana@example.test', deleted: false },
    target: null,
    status: 'success',
    ip: '203.0.113.9',
    ...overrides,
  }
}

function listPayload(rows: Row[]) {
  return {
    data: rows,
    meta: { current_page: 1, last_page: 1, per_page: 25, total: rows.length },
  }
}

async function mountPage(rows: Row[] = [row()]) {
  listState.data.value = listPayload(rows)
  const wrapper = mount(AuditPage, { global: { stubs: globalStubs } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  listState.data.value = null
  listState.error.value = null
  listState.isLoading.value = false
  listState.isFetching.value = false
  sessionState.data.value = null
  sessionState.error.value = null
  sessionState.isLoading.value = false
  listParams.current = null
  sessionParams.current = null
  for (const key of Object.keys(routeQuery)) delete routeQuery[key]
  routerReplace.mockClear()
})

/**
 * Free-text filters are debounced so a keystroke does not become a query
 * against the largest table in the database. Tests that set one have to let
 * that timer run or they assert against the state before the filter applied.
 */
async function settleDebounce() {
  await new Promise((resolve) => setTimeout(resolve, 350))
  await flushPromises()
}

/** The params the page most recently asked the API for. */
function requestedParams(): Record<string, unknown> {
  const params = listParams.current as { value?: Record<string, unknown> }
  return (params?.value || {}) as Record<string, unknown>
}

describe('audit page rendering', () => {
  it('mounts and paints a row', async () => {
    const wrapper = await mountPage()

    expect(wrapper.findAll('.audit-row')).toHaveLength(1)
    expect(wrapper.find('.cell-actor').text()).toContain('דנה כהן')
  })

  /**
   * A signed-out visitor is the whole reason this log was expanded. An empty
   * actor cell would read as missing data on precisely the rows that are not
   * missing anything.
   */
  it('names a guest instead of leaving the actor blank', async () => {
    const wrapper = await mountPage([row({
      id: 2,
      category: 'navigation',
      action: 'navigation.page_view',
      actor_id: null,
      actor: null,
      actor_role: null,
      actor_type: 'guest',
    })])

    const actor = wrapper.find('.cell-actor').text()
    expect(actor).toContain(translate('admin.backoffice.audit.actor_guest'))
    expect(actor).not.toContain('admin.backoffice')
  })

  /**
   * Audit rows outlive their subjects, so the name beside a deleted account
   * comes from a snapshot rather than the users table. Presenting that as
   * current identity is how an operator ends up chasing a user who is gone.
   */
  it('marks an actor whose account no longer exists', async () => {
    const wrapper = await mountPage([row({
      actor: { id: 7, name: 'דנה כהן', email: 'dana@example.test', deleted: true },
    })])

    expect(wrapper.find('.cell-actor').text())
      .toContain(translate('admin.backoffice.audit.actor_deleted'))
  })

  it('shows the path of a page view without the origin every row shares', async () => {
    const wrapper = await mountPage([row({
      category: 'navigation',
      action: 'navigation.page_view',
      url: 'https://formy.co.il/pricing?plan=pro',
    })])

    const url = wrapper.find('.cell-url').text()
    expect(url).toContain('/pricing?plan=pro')
    expect(url).not.toContain('formy.co.il')
  })

  it('translates every category it renders', async () => {
    const categories = [
      'admin', 'auth', 'form', 'submission', 'integration',
      'billing', 'workspace', 'navigation', 'security', 'system',
    ]
    const wrapper = await mountPage(
      categories.map((category, index) => row({ id: index + 1, category })),
    )

    expect(wrapper.find('table').text()).not.toContain('admin.backoffice.audit.category_')
  })
})

describe('audit page filtering', () => {
  /**
   * The log is now dominated by page views, so the page hides them by default.
   * That is only defensible if it is visible and reversible — a silent
   * exclusion is a filter the operator cannot see and will not think to undo.
   */
  it('excludes page views by default and stops excluding them on request', async () => {
    const wrapper = await mountPage()

    expect(requestedParams().exclude_category).toBe('navigation')

    await wrapper.find('[data-testid="audit-hide-page-views"]').setValue(false)
    await flushPromises()

    expect(requestedParams().exclude_category).toBeUndefined()
  })

  /**
   * Choosing "page views" while the exclusion is still applied would ask the
   * API for rows in a category it is simultaneously told to drop, and return
   * an empty table for a filter that looks correct.
   */
  it('lifts the page-view exclusion when the category filter selects them', async () => {
    const wrapper = await mountPage()
    const vm = wrapper.vm as unknown as { filters: Record<string, unknown> }

    vm.filters.category = 'navigation'
    await flushPromises()

    expect(requestedParams().category).toBe('navigation')
    expect(requestedParams().exclude_category).toBeUndefined()
  })

  /**
   * `all` is the page's own "no opinion" sentinel. Sending it would be read by
   * the API as a literal category and silently return nothing.
   */
  it('never sends an "all" sentinel to the API', async () => {
    const wrapper = await mountPage()
    const vm = wrapper.vm as unknown as { filters: Record<string, unknown> }

    vm.filters.category = 'all'
    vm.filters.actor_type = 'all'
    vm.filters.device = 'all'
    vm.filters.status = 'all'
    await flushPromises()

    const params = requestedParams()
    for (const value of Object.values(params)) {
      expect(value).not.toBe('all')
    }
  })

  it('scopes the list to an IP when one is clicked in a row', async () => {
    const wrapper = await mountPage()

    await wrapper.find('[data-testid="audit-filter-ip"]').trigger('click')
    await settleDebounce()

    expect(requestedParams().ip).toBe('203.0.113.9')
  })
})

describe('visitor journey', () => {
  /**
   * The drilldown must not fetch until it is asked to. A query keyed on an
   * empty id would either request every session or fire a request per row
   * render.
   */
  it('requests nothing until a session is opened', async () => {
    await mountPage([row({ session_id: 'visitor000000000001' })])

    const params = sessionParams.current as { value?: string }
    expect(params?.value || '').toBe('')
  })

  it('loads the journey for the session that was opened', async () => {
    const wrapper = await mountPage([row({ session_id: 'visitor000000000001' })])

    await wrapper.find('[data-testid="audit-open-session"]').trigger('click')
    await flushPromises()

    const params = sessionParams.current as { value?: string }
    expect(params?.value).toBe('visitor000000000001')
    expect(wrapper.find('.slideover').exists()).toBe(true)
  })

  /**
   * Handing the session to the filter bar is what turns "what did this visitor
   * do" into a query an operator can then cross with a date range or export.
   * It has to lift the page-view exclusion too, or the journey it just showed
   * would come back mostly empty.
   */
  it('hands the open session to the filter bar without the page-view exclusion', async () => {
    const wrapper = await mountPage([row({ session_id: 'visitor000000000001' })])

    await wrapper.find('[data-testid="audit-open-session"]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="audit-session-filter"]').trigger('click')
    await settleDebounce()

    const params = requestedParams()
    expect(params.session_id).toBe('visitor000000000001')
    expect(params.exclude_category).toBeUndefined()
    expect(wrapper.find('.slideover').exists()).toBe(false)
  })
})
