// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

enableAutoUnmount(afterEach)

/**
 * The users tab holds the console's only write: marking someone else's email
 * verified without them ever clicking the link. Every regression here is
 * expensive — a silent success on a failed request tells an operator the
 * account is fixed when it is not, and a double-click fires the mutation twice.
 *
 * These assert the observable contract of that flow (confirm first, one request
 * per click, cache patched immutably, failure leaves the row untouched and
 * surfaces the server's own message) plus the row context links, which are the
 * only way out of this list into the rest of the console.
 */
const {
  listState,
  refetch,
  routeQuery,
  routerReplace,
  verifyUserEmail,
  confirmCalls,
  alerts,
  queryCache,
  setQueriesData,
  setQueryData,
  listParams,
  formsParams,
  formsState,
  emailsParams,
  emailsState,
  emailsRefetch,
  clipboard,
  summaryState,
  summaryRefetch,
  userState,
  userParams,
  listOptions,
  cancelQueries,
  userRefetch,
} = vi.hoisted(() => {
  const makeRef = <T>(value: T) => ({ __v_isRef: true, value })
  return {
    listState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
      isPlaceholderData: makeRef(false),
      dataUpdatedAt: makeRef(0),
    },
    refetch: vi.fn(() => Promise.resolve({})),
    routeQuery: {} as Record<string, string>,
    routerReplace: vi.fn(() => Promise.resolve()),
    verifyUserEmail: vi.fn(),
    confirmCalls: [] as Array<{ message: string; onSuccess: () => void; options: Record<string, unknown> }>,
    alerts: [] as Array<{ level: string; message: string }>,
    queryCache: { current: null as unknown },
    setQueriesData: vi.fn(),
    setQueryData: vi.fn(),
    listParams: { current: null as unknown },
    formsParams: { current: null as unknown },
    formsState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    emailsParams: { current: null as unknown },
    emailsState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    emailsRefetch: vi.fn(() => Promise.resolve({})),
    clipboard: { writes: [] as string[] },
    summaryState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    summaryRefetch: vi.fn(() => Promise.resolve({})),
    userState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    userParams: { current: null as unknown },
    listOptions: { current: null as unknown },
    cancelQueries: vi.fn(() => Promise.resolve()),
    userRefetch: vi.fn(() => Promise.resolve({})),
  }
})

vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeUsers: (params: unknown, options: unknown) => {
    listParams.current = params
    listOptions.current = options
    return { ...listState, refetch }
  },
  useBackofficeUsersSummary: () => ({ ...summaryState, refetch: summaryRefetch }),
  useBackofficeUser: (params: unknown) => {
    userParams.current = params
    return { ...userState, refetch: userRefetch }
  },
  // The detail panel's forms tab fetches on demand; the params it builds are
  // asserted below, so the call is captured rather than stubbed away.
  useBackofficeForms: (params: unknown) => {
    formsParams.current = params
    return { ...formsState, refetch: vi.fn() }
  },
  useBackofficeEmails: (params: unknown) => {
    emailsParams.current = params
    return { ...emailsState, refetch: emailsRefetch }
  },
  // The send-email dialog only fetches once it is opened, which none of these
  // tests do. Stubbed rather than captured: the page still calls it on setup,
  // and leaving it out fails every test on this page with a mount error that
  // says nothing about the behaviour being tested.
  useBackofficeUserEmailMutations: () => ({
    preview: { mutateAsync: vi.fn() },
    send: { mutateAsync: vi.fn() },
    setRecoveryPaused: { mutateAsync: vi.fn() },
  }),
  useBackofficeUserEmailOptions: () => ({
    data: ref(null),
    isLoading: ref(false),
    error: ref(null),
    refetch: vi.fn(),
  }),
  // The account tab's recent pages; covered by backoffice-page-activity.component.spec.ts.
  useBackofficeUserPages: () => ({
    data: ref({ current: null, pages: [], retention_days: 30 }),
    isLoading: ref(false),
    isFetching: ref(false),
    error: ref(null),
    refetch: vi.fn(),
  }),
}))

vi.mock('~/api/backoffice', () => ({
  // The page polls the activity pulse whenever auto-refresh is on, which it is
  // by default. Resolving an empty window keeps that out of the way of the
  // flows under test here (the alerts have their own spec).
  backofficeApi: {
    verifyUserEmail,
    activityPulse: () => Promise.resolve({ generated_at: '2026-01-01T00:00:00+00:00', events: [] }),
  },
}))

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({
    setQueriesData: (filters: unknown, updater: (cached: unknown) => unknown) => {
      setQueriesData(filters, updater)
      queryCache.current = updater(queryCache.current)
    },
    setQueryData,
    cancelQueries,
  }),
}))

mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
mockNuxtImport('useRouter', () => () => ({ replace: routerReplace }))
mockNuxtImport('useAlert', () => () => ({
  confirm: (
    message: string,
    onSuccess: () => void,
    _onFailure: unknown,
    _autoClose: unknown,
    options: Record<string, unknown> = {},
  ) => {
    confirmCalls.push({ message, onSuccess, options })
  },
  success: (message: string) => alerts.push({ level: 'success', message }),
  warning: (message: string) => alerts.push({ level: 'warning', message }),
  error: (message: string) => alerts.push({ level: 'error', message }),
}))

/**
 * vue-i18n picks a form from a `|`-separated message using the plural count,
 * and several of these strings read badly in Hebrew if the page forgets to
 * pass it. The stub reproduces the selection so a missing plural argument
 * fails here rather than in production.
 */
function pluralize(message: string, count?: number) {
  const forms = message.split('|').map((form) => form.trim())
  if (forms.length < 2 || count === undefined) return forms[0]
  if (forms.length === 2) return count === 1 ? forms[0] : forms[1]
  return forms[Math.min(count, 2)]
}

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string, params?: Record<string, unknown>, plural?: number) => {
      const message = (() => {
        switch (key) {
          case 'admin.backoffice.users.verify_email_confirm':
            return `לסמן את ${params?.email} כמאומת?`
          case 'admin.backoffice.users.verify_email_pending':
            return `מסמנים את ${params?.email}…`
          case 'admin.backoffice.users.verify_email_success_for':
            return `האימייל של ${params?.email} סומן כמאומת.`
          case 'admin.backoffice.users.verify_email_already':
            return `האימייל של ${params?.email} כבר היה מאומת.`
          case 'admin.backoffice.users.verify_email_error':
            return 'האימות נכשל'
          case 'admin.backoffice.users.no_name':
            return 'ללא שם'
          case 'admin.backoffice.users.no_workspaces':
            return 'ללא סביבת עבודה'
          case 'admin.backoffice.users.not_verified':
            return 'טרם אומת'
          case 'admin.backoffice.users.workspaces_more':
            return `ועוד ${params?.count}`
          case 'admin.backoffice.users.row_actions':
            return `פעולות נוספות עבור ${params?.name}`
          case 'admin.backoffice.lookup.confirm_impersonate':
            return `להזדהות כ־${params?.name}? תעברו לחשבון שלו עד ליציאה.`
          case 'admin.backoffice.users.never_seen':
            return 'טרם נצפה'
          case 'admin.backoffice.users.online':
            return 'מחובר עכשיו'
          case 'admin.backoffice.users.offline':
            return 'לא מחובר'
          case 'admin.backoffice.users.selected_count':
            return `לא נבחרו משתמשים | נבחר משתמש אחד | נבחרו ${params?.count} משתמשים`
          case 'admin.backoffice.users.selected_off_page':
            return `${params?.count} מחוץ לעמוד`
          case 'admin.backoffice.users.inspector_position':
            return `${params?.position}/${params?.count}`
          case 'admin.backoffice.users.bulk_copy_done':
            return `כתובת אימייל אחת הועתקה ללוח | ${params?.count} כתובות אימייל הועתקו ללוח`
          case 'admin.backoffice.users.bulk_verify':
            return `אימות כתובת אחת | אימות ${params?.count} כתובות`
          case 'admin.backoffice.users.bulk_verify_confirm':
            return `לסמן כתובת אחת כמאומתת? | לסמן ${params?.count} כתובות כמאומתות?`
          case 'admin.backoffice.users.bulk_verify_done':
            return `כתובת אחת סומנה. | ${params?.count} כתובות אימייל סומנו כמאומתות.`
          case 'admin.backoffice.users.bulk_verify_partial':
            return `${params?.done} סומנו, ${params?.failed} נכשלו.`
          case 'admin.backoffice.users.attribution_filter_hint':
            return `סינון הרשימה לפי ${params?.value}`
          case 'admin.backoffice.users.attribution_untracked':
            return 'ללא ייחוס'
          case 'admin.backoffice.channels.paid':
            return 'פרסום בתשלום'
          case 'admin.backoffice.channels.organic':
            return 'אורגני'
          case 'admin.backoffice.billing.source_app_trial':
            return 'Trial · no card'
          case 'admin.backoffice.billing.source_paddle_trial':
            return 'Trial · card on file'
          case 'admin.backoffice.billing.source_staff_grant':
            return 'Staff grant'
          case 'admin.backoffice.billing.trial_days_left':
            return `${params?.count} day left | ${params?.count} days left`
          case 'admin.backoffice.billing.trial_ends_today':
            return 'Ends today'
          case 'admin.backoffice.billing.outcome_active':
            return 'Running'
          case 'admin.backoffice.billing.outcome_lapsed':
            return 'Lapsed to Free'
          case 'admin.backoffice.billing.trial_not_sent':
            return 'Not sent'
          default:
            return key
        }
      })()

      return pluralize(message, plural)
    },
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// jsdom ships no clipboard; the bulk copy has to be observable.
Object.defineProperty(navigator, 'clipboard', {
  configurable: true,
  value: {
    writeText: (text: string) => {
      clipboard.writes.push(text)
      return Promise.resolve()
    },
  },
})

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import UsersPage from '../../pages/admin/users.vue'

type Row = Record<string, unknown>

const globalStubs = {
  // `UTable` builds a TanStack instance that renders nothing under jsdom, so
  // the repo convention is to stub it and forward the cell slots under test.
  UTable: {
    props: ['data', 'columns', 'columnVisibility'],
    template: `
      <table>
        <thead><tr><th class="head-select"><slot name="select-header" /></th></tr></thead>
        <tbody>
        <tr v-for="row in data" :key="row.id" class="user-row">
          <td class="cell-select"><slot name="select-cell" :row="{ original: row }" /></td>
          <td class="cell-name"><slot name="name-cell" :row="{ original: row }" /></td>
          <td class="cell-account"><slot name="account-cell" :row="{ original: row }" /></td>
          <td class="cell-forms"><slot name="forms_count-cell" :row="{ original: row }" /></td>
          <td class="cell-emails"><slot name="email_engagement-cell" :row="{ original: row }" /></td>
          <td class="cell-verified"><slot name="email_verified_at-cell" :row="{ original: row }" /></td>
          <td class="cell-workspaces"><slot name="workspaces_count-cell" :row="{ original: row }" /></td>
          <td class="cell-last-seen"><slot name="last_seen_at-cell" :row="{ original: row }" /></td>
          <td class="cell-attribution"><slot name="channel-cell" :row="{ original: row }" /></td>
          <td class="cell-actions"><slot name="actions-cell" :row="{ original: row }" /></td>
        </tr>
      </tbody></table>
    `,
  },
  // Attribution links are route *objects* (`{ path, query }`), so the stub
  // serialises them the way the router would — a bare `:href="to"` would
  // render `[object Object]` and quietly pass any assertion about the target.
  NuxtLink: {
    props: ['to'],
    computed: {
      href(): string {
        const to = this.to
        if (!to) return ''
        if (typeof to === 'string') return to
        const query = new URLSearchParams(
          Object.entries(to.query || {}).map(([key, value]) => [key, String(value)]),
        ).toString()

        return query ? `${to.path}?${query}` : to.path
      },
    },
    template: '<a :href="href"><slot /></a>',
  },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  // `$attrs` already carries the page's own `@click`; re-emitting it here would
  // fire every handler twice and hide a real double-submit.
  UButton: {
    props: ['disabled', 'loading'],
    template: '<button type="button" :disabled="disabled" v-bind="$attrs"><slot /></button>',
  },
  UTooltip: { template: '<div><slot /></div>' },
  UDropdownMenu: {
    props: ['items'],
    computed: {
      flatItems(): Array<Record<string, unknown>> {
        return (this.items || []).flat().filter((item: unknown) => item)
      },
    },
    template: `
      <div class="dropdown">
        <slot />
        <template v-for="item in flatItems" :key="item.label">
          <a v-if="item.to" class="menu-item" :href="item.to">{{ item.label }}</a>
          <button v-else type="button" class="menu-item" :disabled="item.disabled"
            :data-testid="item['data-testid']" @click="item.onSelect?.()">{{ item.label }}</button>
        </template>
      </div>
    `,
  },
  USkeleton: { template: '<div class="skeleton" />' },
  UInput: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<input :value="modelValue" v-bind="$attrs" @input="$emit(\'update:modelValue\', $event.target.value)">',
  },
  USelect: {
    props: ['modelValue', 'items'],
    emits: ['update:modelValue'],
    template: '<select :value="modelValue" v-bind="$attrs" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in items" :key="item.value ?? item" :value="item.value ?? item">{{ item.label ?? item }}</option></select>',
  },
  UModal: {
    props: ['open'],
    template: '<div v-if="open" class="modal"><slot name="title" /><slot name="description" /><slot name="body" /><slot name="footer" /></div>',
  },
  UPopover: { template: '<div><slot /><slot name="content" /></div>' },
  USlideover: {
    props: ['open', 'title', 'modal'],
    template: '<section v-if="open" class="modal" role="dialog" :aria-label="title"><slot name="title" /><slot name="description" /><slot name="body" /><slot name="footer" /></section>',
  },
  ImpersonateUser: {
    props: ['user', 'compact', 'confirm', 'confirmMessage'],
    template: '<button type="button" class="impersonate" v-bind="$attrs" :data-user-id="user.id" :data-confirm="String(confirm)" :data-confirm-message="confirmMessage" />',
  },
  UCheckbox: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: `
      <input
        type="checkbox"
        v-bind="$attrs"
        :checked="modelValue === true"
        :data-state="String(modelValue)"
        @change="$emit('update:modelValue', !modelValue)"
      >
    `,
  },
  UIcon: { template: '<span class="icon" />' },
  Icon: { template: '<span class="icon" />' },
  USeparator: { template: '<hr>' },
  UAlert: { template: '<div><slot /></div>' },
  USelectMenu: { template: '<div />' },
  UFormField: { template: '<div><slot /></div>' },
  UPagination: { template: '<div />' },
}

function row(overrides: Row = {}): Row {
  return {
    id: 42,
    name: 'דנה כהן',
    email: 'dana@example.test',
    email_verified_at: null,
    is_blocked: false,
    admin: false,
    moderator: false,
    two_factor_enabled: false,
    plan_tier: 'free',
    workspaces: [],
    workspaces_count: 0,
    forms_count: 0,
    submissions_count: 0,
    acquisition: {},
    created_at: '2026-06-01T09:00:00+03:00',
    ...overrides,
  }
}

function listPayload(rows: Row[]) {
  return {
    data: rows,
    fetchedAt: Date.parse('2026-09-11T09:00:00Z'),
    meta: { current_page: 1, last_page: 1, per_page: 25, total: rows.length },
  }
}

function emailMessage(overrides: Row = {}): Row {
  return {
    uuid: '11111111-1111-4111-8111-111111111111',
    subject: 'Welcome to your account',
    template_key: 'system.welcome',
    status: 'sent',
    created_at: '2026-06-01T09:00:00+03:00',
    first_opened_at: null,
    open_count: 0,
    ...overrides,
  }
}

async function mountPage(rows: Row[]) {
  listState.data.value = listPayload(rows)
  queryCache.current = listPayload(rows.map((entry) => ({ ...entry })))
  const wrapper = mount(UsersPage, { global: { stubs: globalStubs } })
  await flushPromises()
  return wrapper
}

const verifyButton = (wrapper: ReturnType<typeof mount>) =>
  wrapper.find('[data-testid="users-verify-email"]')

const announcement = (wrapper: ReturnType<typeof mount>) =>
  wrapper.find('[data-testid="users-verify-status"]').text()

beforeEach(() => {
  Object.assign(listState, {
    data: ref(null), error: ref(null), isFetching: ref(false), isLoading: ref(false),
    isPlaceholderData: ref(false), dataUpdatedAt: ref(0),
  })
  Object.assign(formsState, {
    data: ref(null), error: ref(null), isFetching: ref(false), isLoading: ref(false),
  })
  Object.assign(emailsState, {
    data: ref(null), error: ref(null), isFetching: ref(false), isLoading: ref(false),
  })
  Object.assign(summaryState, {
    data: ref(null), error: ref(null), isFetching: ref(false), isLoading: ref(false),
  })
  Object.assign(userState, {
    data: ref(null), error: ref(null), isFetching: ref(false), isLoading: ref(false),
  })
  window.localStorage.removeItem('formy:backoffice:table:users')
  confirmCalls.length = 0
  alerts.length = 0
  queryCache.current = null
  listParams.current = null
  verifyUserEmail.mockReset()
  setQueriesData.mockClear()
  setQueryData.mockClear()
  refetch.mockClear()
  formsParams.current = null
  formsState.data.value = null
  formsState.error.value = null
  emailsParams.current = null
  emailsRefetch.mockClear()
  clipboard.writes.length = 0
  summaryState.data.value = {
    total: 200, new_7d: 15, unverified: 21, without_forms: 87, trials: 3, paying: 4,
    available_feature_flags: ['morning_integration'], generated_at: '2026-09-11T10:00:00Z',
  }
  summaryState.error.value = null
  summaryState.isLoading.value = false
  summaryRefetch.mockClear()
  userState.data.value = null
  userState.error.value = null
  userState.isLoading.value = false
  userState.isFetching.value = false
  cancelQueries.mockClear()
  userRefetch.mockClear()
  for (const key of Object.keys(routeQuery)) delete routeQuery[key]
})

describe('users tab email verification', () => {
  it('asks for confirmation naming the user before firing the mutation', async () => {
    const wrapper = await mountPage([row()])

    await verifyButton(wrapper).trigger('click')

    expect(verifyUserEmail).not.toHaveBeenCalled()
    expect(confirmCalls).toHaveLength(1)
    expect(confirmCalls[0].message).toContain('dana@example.test')
    expect(confirmCalls[0].options.successLabel).toBeTruthy()
  })

  it('never offers the action for an already verified account', async () => {
    const wrapper = await mountPage([row({ email_verified_at: '2026-06-02T10:00:00+03:00' })])

    expect(verifyButton(wrapper).exists()).toBe(false)
    expect(wrapper.find('.cell-verified').text()).not.toBe('טרם אומת')
  })

  it('does not offer manual verification on a blocked account', async () => {
    const wrapper = await mountPage([row({ is_blocked: true })])
    expect(verifyButton(wrapper).exists()).toBe(false)
    await wrapper.find('[data-testid="users-open-detail"]').trigger('click')
    expect(wrapper.find('[data-testid="user-detail-verify"]').exists()).toBe(false)
  })

  it('does not announce success for a malformed verification acknowledgement', async () => {
    verifyUserEmail.mockResolvedValue({ changed: true })
    const wrapper = await mountPage([row()])
    await verifyButton(wrapper).trigger('click')
    confirmCalls[0].onSuccess()
    await flushPromises()
    expect(setQueriesData).not.toHaveBeenCalled()
    expect(alerts).toEqual([{ level: 'error', message: 'האימות נכשל' }])
  })

  it('sends exactly one request when the confirmed action is triggered twice', async () => {
    let settle: (value: unknown) => void = () => {}
    verifyUserEmail.mockImplementation(() => new Promise((resolve) => { settle = resolve }))

    const wrapper = await mountPage([row()])
    await verifyButton(wrapper).trigger('click')

    confirmCalls[0].onSuccess()
    confirmCalls[0].onSuccess()
    await flushPromises()

    expect(verifyUserEmail).toHaveBeenCalledTimes(1)
    expect(verifyButton(wrapper).attributes('disabled')).toBeDefined()

    settle({ changed: true, user: { ...row(), email_verified_at: '2026-06-02T10:00:00+03:00' } })
    await flushPromises()
  })

  it('patches the cached row immutably and announces the result', async () => {
    verifyUserEmail.mockResolvedValue({
      changed: true,
      user: { ...row(), email_verified_at: '2026-06-02T10:00:00+03:00' },
    })

    const wrapper = await mountPage([row()])
    const before = queryCache.current as { data: Row[] }
    const beforeRow = before.data[0]

    await verifyButton(wrapper).trigger('click')
    confirmCalls[0].onSuccess()
    await flushPromises()

    const after = queryCache.current as { data: Row[] }
    expect(after).not.toBe(before)
    expect(after.data[0]).not.toBe(beforeRow)
    expect(beforeRow.email_verified_at).toBeNull()
    expect(after.data[0].email_verified_at).toBe('2026-06-02T10:00:00+03:00')

    expect(alerts).toEqual([{ level: 'success', message: 'האימייל של dana@example.test סומן כמאומת.' }])
    expect(announcement(wrapper)).toBe('האימייל של dana@example.test סומן כמאומת.')
    // Totals and segment membership still have to settle against the server.
    expect(refetch).toHaveBeenCalled()
  })

  it('keeps the open panel\'s WhatsApp standing when the verify answer leaves it out', async () => {
    verifyUserEmail.mockResolvedValue({
      changed: true,
      user: { ...row(), email_verified_at: '2026-06-02T10:00:00+03:00', whatsapp: null },
    })

    const wrapper = await mountPage([row()])
    await verifyButton(wrapper).trigger('click')
    confirmCalls[0].onSuccess()
    await flushPromises()

    const call = setQueryData.mock.calls.find(([key]) => Array.isArray(key) && key[1] === 'user')
    expect(call).toBeDefined()
    const standing = { consent: null, opted_out: true, opted_out_at: null, welcome: null }
    const merged = call![1]({ ...row(), whatsapp: standing, fetchedAt: 1 })
    expect(merged.whatsapp).toBe(standing)
    expect(merged.email_verified_at).toBe('2026-06-02T10:00:00+03:00')
  })

  it('reports a no-op verification as a warning rather than a success', async () => {
    verifyUserEmail.mockResolvedValue({
      changed: false,
      user: { ...row(), email_verified_at: '2026-01-01T10:00:00+03:00' },
    })

    const wrapper = await mountPage([row()])
    await verifyButton(wrapper).trigger('click')
    confirmCalls[0].onSuccess()
    await flushPromises()

    expect(alerts).toEqual([{ level: 'warning', message: 'האימייל של dana@example.test כבר היה מאומת.' }])
    expect(announcement(wrapper)).toContain('כבר היה מאומת')
  })

  it('leaves the row unverified and surfaces the server message when the write fails', async () => {
    verifyUserEmail.mockRejectedValue({ data: { message: 'המשתמש חסום' } })

    const wrapper = await mountPage([row()])
    await verifyButton(wrapper).trigger('click')
    confirmCalls[0].onSuccess()
    await flushPromises()

    const after = queryCache.current as { data: Row[] }
    expect(after.data[0].email_verified_at).toBeNull()
    expect(setQueriesData).not.toHaveBeenCalled()
    expect(alerts).toEqual([{ level: 'error', message: 'המשתמש חסום' }])
    expect(announcement(wrapper)).toBe('המשתמש חסום')
    // The operator has to be able to retry after fixing whatever went wrong.
    expect(verifyButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it('sends the address it showed and shows the new one when the email changed first', async () => {
    verifyUserEmail.mockRejectedValue({
      status: 409,
      data: {
        message: 'כתובת המייל של החשבון השתנתה',
        reason: 'email_changed',
        user: { ...row(), email: 'new@example.test', email_verified_at: null },
      },
    })

    const wrapper = await mountPage([row()])
    await verifyButton(wrapper).trigger('click')
    confirmCalls[0].onSuccess()
    await flushPromises()

    expect(verifyUserEmail).toHaveBeenCalledWith(row().id, row().email)
    const after = queryCache.current as { data: Row[] }
    expect(after.data[0].email).toBe('new@example.test')
    expect(after.data[0].email_verified_at).toBeNull()
    expect(alerts).toEqual([{ level: 'error', message: 'כתובת המייל של החשבון השתנתה' }])
  })
})

describe('users tab rows', () => {
  it('keeps a nameless user identifiable instead of rendering an empty cell', async () => {
    const wrapper = await mountPage([row({ id: 7, name: '' })])

    const cell = wrapper.find('.cell-name')
    expect(cell.text()).toContain('ללא שם')
    expect(cell.text()).toContain('#7')
    expect(cell.text()).not.toContain('undefined')
  })

  /**
   * Workspace names used to be stacked links inside the row, which made every
   * row as tall as the user's workspace count. The column is now a counter
   * that opens the panel where the names have room to be a real list.
   */
  it('reduces workspaces to a counter that opens the detail panel', async () => {
    const wrapper = await mountPage([row({
      workspaces: [{ id: 1, name: 'צוות שיווק' }, { id: 2, name: 'R&D' }],
      workspaces_count: 5,
    })])

    const counter = wrapper.find('[data-testid="users-workspaces-count"]')
    expect(counter.text()).toBe('5')
    expect(wrapper.find('.cell-workspaces a').exists()).toBe(false)

    await counter.trigger('click')
    expect(wrapper.find('[data-testid="user-detail-workspaces"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="user-detail-workspaces"]').text()).toContain('צוות שיווק')
  })

  it('says so explicitly when a user belongs to no workspace', async () => {
    const wrapper = await mountPage([row({ workspaces: [], workspaces_count: 0 })])

    expect(wrapper.find('.cell-workspaces').text()).toBe('ללא סביבת עבודה')
    expect(wrapper.find('[data-testid="users-workspaces-count"]').exists()).toBe(false)
  })

  /**
   * The exact timestamp is never dropped, only demoted: an operator
   * correlating a row against a log still reads it off the hover title and
   * off the accessible name.
   */
  it('renders dates as a distance and keeps the exact moment on hover', async () => {
    const wrapper = await mountPage([row({
      last_seen_at: new Date(Date.now() - (5 * 60 + 1) * 60 * 1000).toISOString(),
    })])

    const cell = wrapper.find('.cell-last-seen time')
    expect(cell.text()).toBe('לפני 5 שעות')
    expect(cell.attributes('title')).toBeTruthy()
    expect(cell.attributes('title')).not.toBe(cell.text())
    expect(cell.attributes('aria-label')).toContain('לפני 5 שעות')
  })

  it('names the reason a timestamp is missing instead of rendering a bare dash', async () => {
    const wrapper = await mountPage([row({ last_seen_at: null })])

    expect(wrapper.find('.cell-last-seen').text()).toBe('טרם נצפה')
  })

  /**
   * "When were they last here" and "are they here now" are different questions,
   * and the column used to answer only the first. The dot is the second, and it
   * is read off whichever of the two activity signals is freshest — so a
   * blocked presence heartbeat must not paint an obviously busy account grey.
   */
  describe('online indicator', () => {
    const dot = (wrapper: ReturnType<typeof mount>) =>
      wrapper.find('.cell-last-seen [data-testid="users-presence-dot"]')

    it('marks somebody online off a recent presence ping', async () => {
      const wrapper = await mountPage([row({
        last_present_at: new Date(Date.now() - 30 * 1000).toISOString(),
        last_seen_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
      })])

      expect(dot(wrapper).attributes('data-online')).toBe('true')
    })

    it('marks somebody online off a recent request when presence never arrived', async () => {
      const wrapper = await mountPage([row({
        last_present_at: null,
        last_seen_at: new Date(Date.now() - 60 * 1000).toISOString(),
      })])

      expect(dot(wrapper).attributes('data-online')).toBe('true')
    })

    it('marks somebody offline once both signals have gone quiet', async () => {
      const wrapper = await mountPage([row({
        last_present_at: new Date(Date.now() - 40 * 60 * 1000).toISOString(),
        last_seen_at: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
      })])

      expect(dot(wrapper).attributes('data-online')).toBe('false')
    })

    it('shows the page a signed-in account has open right now', async () => {
      const wrapper = await mountPage([row({
        last_present_at: new Date(Date.now() - 30 * 1000).toISOString(),
        current_page: {
          path: '/forms/[slug]/edit',
          route: 'forms-slug-edit',
          started_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
          last_seen_at: new Date(Date.now() - 20 * 1000).toISOString(),
        },
      })])

      expect(wrapper.find('.cell-last-seen [data-testid="users-current-page"]').text()).toContain('/forms/[slug]/edit')
    })

    it('drops the current page once its heartbeat is stale', async () => {
      const wrapper = await mountPage([row({
        current_page: {
          path: '/home',
          route: 'home',
          started_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
          last_seen_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
        },
      })])

      expect(wrapper.find('.cell-last-seen [data-testid="users-current-page"]').exists()).toBe(false)
    })

    it('marks an account that has never reported anything offline', async () => {
      const wrapper = await mountPage([row({ last_present_at: null, last_seen_at: null })])

      expect(dot(wrapper).attributes('data-online')).toBe('false')
    })

    /**
     * Colour is never the only carrier: a bare circle says nothing to a screen
     * reader and little to anyone with a red-green deficiency.
     */
    it('says the state in words as well as in colour', async () => {
      const online = await mountPage([row({
        last_present_at: new Date(Date.now() - 30 * 1000).toISOString(),
      })])
      expect(dot(online).attributes('aria-label')).toBe('מחובר עכשיו')
      expect(dot(online).attributes('title')).toBe('מחובר עכשיו')
      listState.data.value = listPayload([row({ last_present_at: null, last_seen_at: null })])
      await flushPromises()
      expect(dot(online).attributes('aria-label')).toBe('לא מחובר')
    })

    /**
     * The cell used to turn its text emerald off `is_active`, which means
     * *seen in the last 30 days*. Two greens on one cell standing for two
     * different facts is the ambiguity the dot exists to remove.
     */
    it('does not colour the timestamp a second shade of green for 30-day activity', async () => {
      const wrapper = await mountPage([row({
        is_active: true,
        last_present_at: null,
        last_seen_at: new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString(),
      })])

      const timestamp = wrapper.find('.cell-last-seen time')

      expect(timestamp.classes().join(' ')).not.toContain('emerald')
      expect(dot(wrapper).attributes('data-online')).toBe('false')
    })

    /**
     * The detail panel repeats "last seen" as a timeline row, and an operator
     * who opened it from a support ticket is asking the same live question the
     * table answers. A dot in one place and not the other reads as a
     * contradiction rather than as two views of one fact.
     */
    it('repeats the state in the detail panel it opens', async () => {
      const wrapper = await mountPage([row({
        workspaces_count: 3,
        last_present_at: new Date(Date.now() - 30 * 1000).toISOString(),
      })])

      await wrapper.find('[data-testid="users-workspaces-count"]').trigger('click')

      const panelDot = wrapper.find('[data-testid="user-detail-presence-dot"]')

      expect(panelDot.exists()).toBe(true)
      expect(panelDot.attributes('data-online')).toBe('true')
      expect(panelDot.attributes('aria-label')).toBe('מחובר עכשיו')
    })
  })

  it('offers pre-filtered routes into the rest of the console', async () => {
    const wrapper = await mountPage([row()])
    const routes = wrapper.findAll('.dropdown .menu-item')
      .map((link) => link.attributes('href'))
      .filter(Boolean)

    expect(routes).toEqual([
      '/admin/lookup?identifier=dana%40example.test',
      '/admin/workspaces?q=dana%40example.test',
      '/admin/forms?q=dana%40example.test',
      '/admin/subscriptions?q=dana%40example.test',
      '/admin/audit?target_type=User&target_id=42',
      '/admin/emails?user_id=42&view=journey',
    ])
  })

  it('restores confirmed impersonation for ordinary users without offering it for staff', async () => {
    const wrapper = await mountPage([
      row(),
      row({ id: 43, email: 'moderator@example.test', moderator: true }),
      row({ id: 44, email: 'admin@example.test', admin: true }),
    ])

    const impersonationActions = wrapper.findAll('[data-testid="users-impersonate"]')
    expect(impersonationActions).toHaveLength(1)
    expect(impersonationActions[0].attributes('data-user-id')).toBe('42')
    expect(impersonationActions[0].attributes()).toHaveProperty('data-confirm')
    expect(impersonationActions[0].attributes('data-confirm-message')).toContain('דנה כהן')
  })

  /**
   * Every other row link searches by email; the audit log resolves its target
   * against the numeric id instead, so passing the email there would land on a
   * log that quietly matches nothing.
   */
  it('scopes the audit link by numeric id rather than by email', async () => {
    const wrapper = await mountPage([row({ id: 1042, email: 'dana+support@example.test' })])

    const audit = wrapper.findAll('.dropdown .menu-item')
      .map((link) => link.attributes('href'))
      .find((href) => href?.startsWith('/admin/audit'))

    expect(audit).toBe('/admin/audit?target_type=User&target_id=1042')
    expect(audit).not.toContain('example.test')
  })
})

describe('users tab forms drill-down', () => {
  /**
   * The whole point of the counter: the number an operator is looking at is
   * the thing they want to see behind, and they should not have to retype the
   * address into another tab to get there.
   */
  it('opens the detail panel on the forms tab and scopes the request to that user', async () => {
    formsState.data.value = {
      data: [{
        id: 9,
        slug: 'lead-form',
        title: 'טופס לידים',
        visibility: 'public',
        submissions_count: 12,
        views_count: 40,
        created_at: '2026-07-01T09:00:00+03:00',
        workspace: { id: 3, name: 'צוות שיווק' },
      }],
      meta: { total: 1 },
    }

    const wrapper = await mountPage([row({ id: 42, forms_count: 3 })])

    await wrapper.find('[data-testid="users-forms-count"]').trigger('click')
    await flushPromises()

    const panel = wrapper.find('[data-testid="user-forms-panel"]')
    expect(panel.exists()).toBe(true)
    expect(panel.text()).toContain('טופס לידים')

    const params = (formsParams.current as { value: Record<string, unknown> }).value
    expect(params.creator_id).toBe(42)
    // Trashed forms included: "where did my form go" is the common reason to
    // open this at all.
    expect(params.state).toBe('all')
  })

  it('never turns an empty counter into a dead control', async () => {
    const wrapper = await mountPage([row({ forms_count: 0 })])

    expect(wrapper.find('[data-testid="users-forms-count"]').exists()).toBe(false)
    expect(wrapper.find('.cell-forms').text()).toBe('0')
  })

  /**
   * A number that is a link has to look like one. Rendered as a bare ghost
   * button it is indistinguishable from the static counter beside it, and a
   * drill-down nobody can see is a drill-down nobody uses.
   */
  it('advertises the counters as interactive rather than as text', async () => {
    const wrapper = await mountPage([row({ forms_count: 3, workspaces_count: 2 })])

    for (const testid of ['users-forms-count', 'users-workspaces-count']) {
      const counter = wrapper.find(`[data-testid="${testid}"]`)
      expect(counter.classes().join(' ')).toContain('decoration-dotted')
      expect(counter.attributes('title')).toBeTruthy()
      expect(counter.attributes('aria-label')).toBeTruthy()
    }
  })
})

describe('users tab email drill-down', () => {
  it('labels email activity separately from the account email address', async () => {
    const wrapper = await mountPage([row()])
    await wrapper.get('[data-testid="users-open-detail"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="user-detail-tab-email"]').text())
      .toContain('admin.backoffice.users.detail_email_activity')
    expect(wrapper.get('#user-detail-panel-overview dl dt').text())
      .toBe('admin.backoffice.users.detail_email')
    expect(wrapper.get('#user-detail-panel-overview a[href^="mailto:"]').text())
      .toBe('dana@example.test')
  })

  it.each(['tab', 'counter'])('renders the counted email through the %s and scopes the query to the account', async (entry) => {
    emailsState.data.value = { data: [emailMessage()], meta: { total: 1 } }
    const wrapper = await mountPage([row({ email_engagement: { sent: 1, opened: 0 } })])
    expect(emailsParams.current).toBeNull()

    if (entry === 'tab') {
      await wrapper.get('[data-testid="users-open-detail"]').trigger('click')
      expect(emailsParams.current).toBeNull()
      await wrapper.get('[data-testid="user-detail-tab-email"]').trigger('click')
    } else {
      await wrapper.get('[data-testid="users-email-engagement"]').trigger('click')
    }
    await flushPromises()

    const panel = wrapper.get('[data-testid="user-email-panel"]')
    expect(wrapper.get('[data-testid="user-detail-tab-email"] .badge').text()).toBe('1')
    expect(panel.get('dl dd').text()).toBe('1')
    expect(panel.get('li').text()).toContain('Welcome to your account')
    expect(panel.get('li').text()).toContain('admin.backoffice.emails.status_sent')
    expect(panel.get('li a').attributes('href')).toBe('/admin/emails?user_id=42&message=11111111-1111-4111-8111-111111111111')
    expect((emailsParams.current as { value: Record<string, unknown> }).value).toEqual({
      user_id: 42, days: 365, sort: 'newest', per_page: 25,
    })
  })

  it('keeps the known count visible while loading instead of displaying an empty history', async () => {
    emailsState.isLoading.value = true
    const wrapper = await mountPage([row({ email_engagement: { sent: 1, opened: 0 } })])
    await wrapper.get('[data-testid="users-email-engagement"]').trigger('click')

    const panel = wrapper.get('[data-testid="user-email-panel"]')
    expect(panel.get('dl dd').text()).toBe('1')
    expect(panel.findAll('.skeleton')).toHaveLength(4)
    expect(panel.text()).not.toContain('admin.backoffice.users.email_empty')
  })

  it('explains a genuinely empty email history', async () => {
    emailsState.data.value = { data: [], meta: { total: 0 } }
    const wrapper = await mountPage([row()])
    await wrapper.get('[data-testid="users-open-detail"]').trigger('click')
    await wrapper.get('[data-testid="user-detail-tab-email"]').trigger('click')

    const panel = wrapper.get('[data-testid="user-email-panel"]')
    expect(panel.text()).toContain('admin.backoffice.users.email_empty')
    expect(panel.find('[role="alert"]').exists()).toBe(false)
    expect(panel.find('li').exists()).toBe(false)
  })

  it('shows an email-query failure and offers retry without erasing the known count', async () => {
    emailsState.error.value = new Error('Email history unavailable')
    const wrapper = await mountPage([row({ email_engagement: { sent: 1, opened: 0 } })])
    await wrapper.get('[data-testid="users-email-engagement"]').trigger('click')

    const panel = wrapper.get('[data-testid="user-email-panel"]')
    expect(panel.get('dl dd').text()).toBe('1')
    expect(panel.get('[role="alert"]').text()).toContain('admin.backoffice.list.error_description')
    expect(panel.text()).not.toContain('admin.backoffice.users.email_empty')
    await panel.get('[role="alert"] button').trigger('click')
    expect(emailsRefetch).toHaveBeenCalledOnce()
  })

  it('preserves the email tab while navigation scopes the history and links to the next user', async () => {
    emailsState.data.value = { data: [emailMessage()], meta: { total: 1 } }
    const wrapper = await mountPage([
      row({ id: 1, email_engagement: { sent: 1, opened: 0 } }),
      row({ id: 2, name: 'Next account', email: 'next@example.test', email_engagement: { sent: 1, opened: 0 } }),
    ])
    await wrapper.get('[data-testid="users-email-engagement"]').trigger('click')
    emailsState.data.value = {
      data: [emailMessage({ uuid: '22222222-2222-4222-8222-222222222222', subject: 'Next account message' })],
      meta: { total: 1 },
    }
    await wrapper.get('[data-testid="user-detail-next"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="user-detail-tab-email"]').attributes('aria-selected')).toBe('true')
    expect((emailsParams.current as { value: { user_id: number } }).value.user_id).toBe(2)
    const panel = wrapper.get('[data-testid="user-email-panel"]')
    expect(panel.text()).toContain('Next account message')
    expect(panel.text()).not.toContain('Welcome to your account')
    expect(panel.get('li a').attributes('href')).toBe('/admin/emails?user_id=2&message=22222222-2222-4222-8222-222222222222')
  })
})

describe('users tab bulk selection', () => {
  it('stays hidden until something is selected', async () => {
    const wrapper = await mountPage([row()])

    expect(wrapper.find('[data-testid="users-selection-bar"]').exists()).toBe(false)
  })

  it('selects by id so a selection survives paging to a different set of rows', async () => {
    const wrapper = await mountPage([row({ id: 1 }), row({ id: 2, email: 'b@example.test' })])

    await wrapper.findAll('[data-testid="users-select-row"]')[0].trigger('change')
    expect(wrapper.find('[data-testid="users-selection-bar"]').text()).toContain('נבחר משתמש אחד')

    // A new page arrives; the ticked row is gone from the table but not from
    // the selection, and the bulk actions still know its email.
    listState.data.value = listPayload([row({ id: 3, email: 'c@example.test' })])
    await flushPromises()

    expect(wrapper.find('[data-testid="users-selection-bar"]').text()).toContain('נבחר משתמש אחד')
    expect(wrapper.find('[data-testid="users-selection-off-page"]').text()).toContain('1 מחוץ לעמוד')
    expect(wrapper.find('[data-testid="users-select-row"]').attributes('data-state')).toBe('false')

    await wrapper.find('[data-testid="users-bulk-copy"]').trigger('click')
    await flushPromises()
    expect(clipboard.writes).toEqual(['dana@example.test'])
  })

  it('ticks and unticks the whole page from the header checkbox', async () => {
    const wrapper = await mountPage([row({ id: 1 }), row({ id: 2, email: 'b@example.test' })])
    const header = wrapper.find('[data-testid="users-select-all"]')

    await header.trigger('change')
    expect(wrapper.find('[data-testid="users-selection-bar"]').text()).toContain('נבחרו 2 משתמשים')

    await header.trigger('change')
    expect(wrapper.find('[data-testid="users-selection-bar"]').exists()).toBe(false)
  })

  it('reports a mixed page as indeterminate rather than as unselected', async () => {
    const wrapper = await mountPage([row({ id: 1 }), row({ id: 2, email: 'b@example.test' })])

    await wrapper.findAll('[data-testid="users-select-row"]')[0].trigger('change')

    expect(wrapper.find('[data-testid="users-select-all"]').attributes('data-state')).toBe('indeterminate')
  })

  /**
   * Sequential, and one failure must not abandon the rest of the run — a
   * half-applied bulk action with no report is worse than no bulk action.
   */
  it('verifies the selected accounts one at a time and reports partial failure', async () => {
    verifyUserEmail
      .mockResolvedValueOnce({ changed: true, user: { id: 1, email_verified_at: '2026-08-01T10:00:00+03:00' } })
      .mockRejectedValueOnce({ data: { message: 'nope' } })

    const wrapper = await mountPage([row({ id: 1 }), row({ id: 2, email: 'b@example.test' })])
    await wrapper.find('[data-testid="users-select-all"]').trigger('change')

    await wrapper.find('[data-testid="users-bulk-verify"]').trigger('click')
    expect(verifyUserEmail).not.toHaveBeenCalled()

    expect(wrapper.get('[data-testid="users-verification-review"]').text()).toContain('b@example.test')
    await wrapper.get('[data-testid="users-review-confirm"]').trigger('click')
    await flushPromises()

    expect(verifyUserEmail).toHaveBeenCalledTimes(2)
    expect(alerts).toEqual([{ level: 'warning', message: '1 סומנו, 1 נכשלו.' }])
  })

  it('leaves already-verified accounts out of the bulk verification', async () => {
    const wrapper = await mountPage([
      row({ id: 1, email_verified_at: '2026-01-01T00:00:00+03:00' }),
      row({ id: 2, email: 'b@example.test', email_verified_at: '2026-01-01T00:00:00+03:00' }),
    ])

    await wrapper.find('[data-testid="users-select-all"]').trigger('change')

    expect(wrapper.find('[data-testid="users-selection-bar"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="users-bulk-verify"]').exists()).toBe(false)
  })

  it('retains named failures and retries only those accounts after another confirmation', async () => {
    verifyUserEmail
      .mockResolvedValueOnce({ changed: true, user: { id: 1, email_verified_at: '2026-08-01T10:00:00Z' } })
      .mockRejectedValueOnce({ data: { message: 'Account is blocked.' } })
      .mockResolvedValueOnce({ changed: false, user: { id: 2, email_verified_at: '2026-08-01T10:00:00Z' } })
    const wrapper = await mountPage([row({ id: 1 }), row({ id: 2, email: 'failed@example.test' })])
    await wrapper.find('[data-testid="users-select-all"]').trigger('change')
    await wrapper.find('[data-testid="users-bulk-verify"]').trigger('click')
    await wrapper.get('[data-testid="users-review-confirm"]').trigger('click')
    await flushPromises()

    const report = wrapper.find('[data-testid="users-bulk-result"]')
    expect(report.text()).toContain('failed@example.test')
    expect(report.text()).toContain('Account is blocked.')
    await wrapper.find('[data-testid="users-bulk-retry"]').trigger('click')
    expect(verifyUserEmail.mock.calls.map(([id]) => id)).toEqual([1, 2])
    expect(wrapper.get('[data-testid="users-verification-review"]').text()).toContain('failed@example.test')
    expect(wrapper.find('[data-testid="users-review-target-1"]').exists()).toBe(false)
    await wrapper.get('[data-testid="users-review-confirm"]').trigger('click')
    await flushPromises()
    expect(verifyUserEmail.mock.calls.map(([id]) => id)).toEqual([1, 2, 2])
    expect(wrapper.find('[data-testid="users-bulk-retry"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="users-bulk-result"]').text()).toContain('admin.backoffice.users.bulk_already_verified')
    expect(wrapper.find('[data-testid="users-bulk-result"]').text()).toContain('כתובת אחת סומנה')
  })

  it('locks the captured selection and waits for each request before starting the next', async () => {
    let settle: (value: unknown) => void = () => {}
    verifyUserEmail
      .mockImplementationOnce(() => new Promise(resolve => { settle = resolve }))
      .mockResolvedValueOnce({ changed: true, user: { id: 2, email_verified_at: '2026-08-01T10:00:00Z' } })
    const wrapper = await mountPage([row({ id: 1 }), row({ id: 2 })])
    await wrapper.find('[data-testid="users-select-all"]').trigger('change')
    await wrapper.find('[data-testid="users-bulk-verify"]').trigger('click')
    const confirm = wrapper.get('[data-testid="users-review-confirm"]')
    await Promise.all([confirm.trigger('click'), confirm.trigger('click')])
    await flushPromises()
    expect(verifyUserEmail).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="users-selection-clear"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-testid="users-select-all"]').attributes('disabled')).toBeDefined()
    settle({ changed: true, user: { id: 1, email_verified_at: '2026-08-01T10:00:00Z' } })
    await flushPromises()
    expect(verifyUserEmail.mock.calls.map(([id]) => id)).toEqual([1, 2])
    expect(wrapper.find('[data-testid="users-selection-clear"]').attributes('disabled')).toBeUndefined()
  })

  it('never offers a blocked selected account for bulk verification', async () => {
    const wrapper = await mountPage([row({ is_blocked: true })])
    await wrapper.find('[data-testid="users-select-all"]').trigger('change')
    expect(wrapper.find('[data-testid="users-bulk-verify"]').exists()).toBe(false)
  })

  it('reviews named off-page targets, explains exclusions and removes them individually before any write', async () => {
    const wrapper = await mountPage([
      row({ id: 1 }),
      row({ id: 2, email: 'verified@example.test', email_verified_at: '2026-09-01T00:00:00Z' }),
      row({ id: 3, email: 'blocked@example.test', is_blocked: true }),
    ])
    await wrapper.get('[data-testid="users-select-all"]').trigger('change')
    listState.data.value = listPayload([row({ id: 4 })])
    await flushPromises()
    await wrapper.get('[data-testid="users-review-selection"]').trigger('click')
    const review = wrapper.get('[data-testid="users-verification-review"]')
    expect(review.text()).toContain('דנה כהן')
    expect(review.text()).toContain('dana@example.test')
    expect(review.text()).toContain('#1')
    expect(review.text()).toContain('admin.backoffice.users.inspector_outside_results')
    expect(review.text()).toContain('admin.backoffice.users.bulk_excluded_verified')
    expect(review.text()).toContain('admin.backoffice.users.bulk_excluded_blocked')
    await wrapper.get('[data-testid="users-review-remove-1"]').trigger('click')
    expect(wrapper.get('[data-testid="users-selection-bar"]').text()).toContain('נבחרו 2 משתמשים')
    expect(wrapper.get('[data-testid="users-review-confirm"]').attributes('disabled')).toBeDefined()
    expect(verifyUserEmail).not.toHaveBeenCalled()
  })

  it('keeps failed accounts omitted from a retry in the result instead of losing them', async () => {
    verifyUserEmail
      .mockRejectedValueOnce({ data: { message: 'First failed' } })
      .mockRejectedValueOnce({ data: { message: 'Second failed' } })
      .mockResolvedValueOnce({ changed: true, user: { id: 2, email_verified_at: '2026-09-11T10:00:00Z' } })
    const wrapper = await mountPage([row({ id: 1 }), row({ id: 2, email: 'second@example.test' })])
    await wrapper.get('[data-testid="users-select-all"]').trigger('change')
    await wrapper.get('[data-testid="users-bulk-verify"]').trigger('click')
    await wrapper.get('[data-testid="users-review-confirm"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="users-bulk-retry"]').trigger('click')
    await wrapper.get('[data-testid="users-review-remove-1"]').trigger('click')
    await wrapper.get('[data-testid="users-review-confirm"]').trigger('click')
    await flushPromises()
    expect(verifyUserEmail.mock.calls.map(([id]) => id)).toEqual([1, 2, 2])
    const report = wrapper.get('[data-testid="users-bulk-result"]')
    expect(report.text()).toContain('dana@example.test')
    expect(report.text()).toContain('First failed')
    expect(report.text()).not.toContain('Second failed')
  })
})

describe('users tab responsive columns', () => {
  it('has no breakpoint CSS that can contradict the column visibility state', () => {
    const source = readFileSync(resolve(__dirname, '../../pages/admin/users.vue'), 'utf8')
    expect(source).not.toMatch(/hidden (?:sm|md|lg|xl):table-cell/)
    expect(source).toContain('defaultHiddenBelow: 640')
  })

  it('pins selection and actions when explicitly shown columns require scrolling', async () => {
    const wrapper = await mountPage([row()])
    const columns = wrapper.findComponent(globalStubs.UTable).props('columns')
    expect(columns.find((column: { id: string }) => column.id === 'select').meta.class.td).toContain('sticky start-0')
    expect(columns.find((column: { id: string }) => column.id === 'actions').meta.class.td).toContain('sticky end-0')
  })
})

describe('users tab detail panel', () => {
  /**
   * `UModal`'s `#header` slot owns the close button and the `DialogTitle`.
   * Overriding it leaves the panel with no visible way out and no accessible
   * name, so the rich header goes through `#title`/`#description` instead.
   */
  it('leaves the modal chrome — and therefore the close button — in place', () => {
    const source = readFileSync(resolve(__dirname, '../../components/backoffice/UserDetailModal.vue'), 'utf8')

    expect(source).not.toMatch(/<template #header>/)
    expect(source).toMatch(/<template #title>/)
    expect(source).toMatch(/:title="headerName"/)
  })

  it('names the dialog after the account it is describing', async () => {
    const wrapper = await mountPage([row({ name: 'דנה כהן', email: 'dana@example.test' })])

    await wrapper.find('[data-testid="users-open-detail"]').trigger('click')

    const modal = wrapper.find('.modal')
    expect(modal.text()).toContain('דנה כהן')
    expect(modal.text()).toContain('dana@example.test')
  })

  it('uses fresh detail data for that identity and navigates without accepting a previous response', async () => {
    const wrapper = await mountPage([row({ id: 1 }), row({ id: 2, email: 'next@example.test', name: 'Next account' })])
    await wrapper.find('[data-testid="users-open-detail"]').trigger('click')
    expect((userParams.current as { value: number }).value).toBe(1)
    expect(wrapper.find('[data-testid="user-detail-previous"]').attributes('disabled')).toBeDefined()
    userState.data.value = row({ id: 1, name: 'Fresh name', two_factor_enabled: true })
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').attributes('aria-label')).toBe('Fresh name')
    expect(wrapper.find('[data-testid="user-detail-two-factor"]').text()).toContain('admin.backoffice.users.two_factor_enabled')
    await wrapper.find('[data-testid="user-detail-next"]').trigger('click')
    expect((userParams.current as { value: number }).value).toBe(2)
    expect(wrapper.find('[role="dialog"]').attributes('aria-label')).toBe('Next account')
    expect(wrapper.find('[data-testid="user-detail-position"]').text()).toBe('2/2')
    expect(wrapper.find('[data-testid="user-detail-next"]').attributes('disabled')).toBeDefined()
  })

  it('preserves the investigation section through navigation but honors explicit row shortcuts', async () => {
    const wrapper = await mountPage([row({ id: 1, forms_count: 2 }), row({ id: 2, forms_count: 1 })])
    await wrapper.get('[data-testid="users-open-detail"]').trigger('click')
    await wrapper.get('[data-testid="user-detail-tab-forms"]').trigger('click')
    await wrapper.get('[data-testid="user-detail-next"]').trigger('click')
    expect(wrapper.get('[data-testid="user-detail-tab-forms"]').attributes('aria-selected')).toBe('true')
    expect((formsParams.current as { value: { creator_id: number } }).value.creator_id).toBe(2)
    await wrapper.get('[data-testid="user-detail-tab-acquisition"]').trigger('click')
    await wrapper.get('[data-testid="user-detail-previous"]').trigger('click')
    expect(wrapper.get('[data-testid="user-detail-tab-acquisition"]').attributes('aria-selected')).toBe('true')
    await wrapper.get('[data-testid="users-open-detail"]').trigger('click')
    expect(wrapper.get('[data-testid="user-detail-tab-overview"]').attributes('aria-selected')).toBe('true')
    await wrapper.get('[data-testid="users-forms-count"]').trigger('click')
    expect(wrapper.get('[data-testid="user-detail-tab-forms"]').attributes('aria-selected')).toBe('true')
  })

  it('exposes independent successful-read ages and refreshes only the requested scope', async () => {
    userState.data.value = row({ fetchedAt: Date.parse('2026-09-11T09:30:00Z') })
    const wrapper = await mountPage([row()])
    await wrapper.get('[data-testid="users-open-detail"]').trigger('click')
    expect(wrapper.get('[data-testid="users-table-freshness"] time').attributes('datetime')).toBe('2026-09-11T09:00:00.000Z')
    expect(wrapper.get('[data-testid="users-snapshot-freshness"] time').attributes('datetime')).toBe('2026-09-11T10:00:00.000Z')
    expect(wrapper.get('[data-testid="user-detail-freshness"] time').attributes('datetime')).toBe('2026-09-11T09:30:00.000Z')
    await wrapper.get('[data-testid="user-detail-refresh"]').trigger('click')
    expect(userRefetch).toHaveBeenCalledOnce()
    expect(refetch).not.toHaveBeenCalled()
    expect(summaryRefetch).not.toHaveBeenCalled()
    await wrapper.get('[data-testid="backoffice-refresh"]').trigger('click')
    expect(refetch).toHaveBeenCalledOnce()
    expect(summaryRefetch).toHaveBeenCalledOnce()
    expect(userRefetch).toHaveBeenCalledOnce()
    await wrapper.get('[data-testid="backoffice-auto-refresh"]').trigger('click')
    expect(wrapper.get('[data-testid="users-table-freshness"] time').attributes('datetime')).toBe('2026-09-11T09:00:00.000Z')
  })

  it.each(['loading', 'refreshing', 'error'])('gates account-changing actions while detail is %s', async (state) => {
    userState.isLoading.value = state === 'loading'
    userState.isFetching.value = state === 'refreshing'
    userState.error.value = state === 'error' ? new Error('Account missing') : null
    const wrapper = await mountPage([row()])
    await wrapper.find('[data-testid="users-open-detail"]').trigger('click')
    for (const id of ['user-detail-verify', 'user-detail-send-email']) {
      expect(wrapper.find(`[data-testid="${id}"]`).attributes('disabled')).toBeDefined()
    }
    if (state === 'error') expect(wrapper.find('[data-testid="user-detail-error"]').attributes('role')).toBe('alert')
    if (state === 'loading') expect(wrapper.find('[data-testid="user-detail-loading"]').exists()).toBe(true)
  })
})

describe('users tab query params', () => {
  it('trims the search term so padded input does not create a second cache key', async () => {
    routeQuery.q = '  cartwright  '
    await mountPage([row()])

    const params = (listParams.current as { value: Record<string, unknown> }).value
    expect(params.q).toBe('cartwright')
  })

  it('drops the search key entirely when the operator has typed only whitespace', async () => {
    routeQuery.q = '   '
    await mountPage([row()])

    const params = (listParams.current as { value: Record<string, unknown> }).value
    expect(params.q ?? '').toBe('')
  })
})

/**
 * Attribution is why this table gets opened as often as it does: "where are
 * our sign-ups coming from" is a question about the whole list, not about one
 * account. It has to survive in the default view — a column an operator must
 * know to switch on is not an answer — and every value in it has to be the
 * cohort behind it, or reading one row means retyping it into a filter.
 */
describe('users tab attribution', () => {
  it('shows where a user came from without opening anything', async () => {
    const wrapper = await mountPage([row({
      acquisition: { channel: 'paid', campaign: 'summer-sale', source: 'google' },
    })])

    const cell = wrapper.find('.cell-attribution')
    expect(cell.text()).toContain('פרסום בתשלום')
    expect(cell.text()).toContain('summer-sale')
  })

  it('turns the channel and the campaign into the cohort behind them', async () => {
    const wrapper = await mountPage([row({
      acquisition: { channel: 'paid', campaign: 'summer-sale' },
    })])

    expect(wrapper.find('[data-testid="users-attribution-channel"]').attributes('href'))
      .toBe('/admin/users?channel=paid')
    expect(wrapper.find('[data-testid="users-attribution-detail"]').attributes('href'))
      .toBe('/admin/users?campaign=summer-sale')
  })

  /**
   * A landing URL carries the very parameters that attributed it, so linking
   * the whole thing would build a cohort of exactly one person.
   */
  it('strips the query string when a landing page becomes a filter', async () => {
    const wrapper = await mountPage([row({
      acquisition: { channel: 'organic', landing_page: 'https://formy.co.il/pricing?utm_source=google&gclid=abc' },
    })])

    const link = wrapper.find('[data-testid="users-attribution-detail"]')
    expect(link.attributes('href'))
      .toBe(`/admin/users?landing=${encodeURIComponent('https://formy.co.il/pricing')}`)
    // Read as the page, not as the URL that happened to produce it.
    expect(link.text()).toContain('/pricing')
    expect(link.text()).not.toContain('gclid')
  })

  it('shows one identifying value rather than stacking every field', async () => {
    const wrapper = await mountPage([row({
      acquisition: {
        channel: 'paid',
        campaign: 'summer-sale',
        referrer_domain: 'google.com',
        search_term: 'טפסים',
        landing_page: 'https://formy.co.il/pricing',
      },
    })])

    // Four candidates, one line. Stacking them is what made the old table
    // unreadable; the rest is a click away in the detail panel.
    expect(wrapper.findAll('[data-testid="users-attribution-detail"]')).toHaveLength(1)
    expect(wrapper.find('[data-testid="users-attribution-detail"]').text()).toContain('summer-sale')
  })

  it('treats a user we know nothing about as a finding, not a blank', async () => {
    const wrapper = await mountPage([row({ acquisition: {}, signup_source: null })])

    const empty = wrapper.find('[data-testid="users-attribution-empty"]')
    expect(empty.exists()).toBe(true)
    expect(empty.attributes('href')).toBe('/admin/users?channel=none')
  })

  it('falls back to what the user told us when nothing was captured', async () => {
    const wrapper = await mountPage([row({ acquisition: {}, signup_source: 'חבר סיפר לי' })])

    expect(wrapper.find('[data-testid="users-attribution-empty"]').exists()).toBe(false)
    expect(wrapper.find('.cell-attribution').text()).toContain('חבר סיפר לי')
  })

  /**
   * These filters arrive by *click*, from a row or from an analytics
   * breakdown, so no control on the page shows their state. Without a chip the
   * list is silently narrowed by something the operator can neither see nor
   * undo short of clearing every filter they have.
   */
  it('makes an arrived-at attribution filter visible and reversible', async () => {
    routeQuery.campaign = 'summer-sale'
    const wrapper = await mountPage([row()])

    const chip = wrapper.find('[data-testid="users-attribution-chip-campaign"]')
    expect(chip.exists()).toBe(true)
    expect(chip.text()).toContain('summer-sale')

    await chip.trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="users-attribution-chip-campaign"]').exists()).toBe(false)
    const params = (listParams.current as { value: Record<string, unknown> }).value
    expect(params.campaign ?? '').toBe('')
  })

  it('names the blank bucket rather than showing an empty chip', async () => {
    routeQuery.source = '(none)'
    const wrapper = await mountPage([row()])

    const chip = wrapper.find('[data-testid="users-attribution-chip-source"]')
    expect(chip.exists()).toBe(true)
    expect(chip.text()).not.toContain('(none)')
  })

  it('shows no chips at all when nothing is narrowing the list', async () => {
    const wrapper = await mountPage([row()])

    expect(wrapper.find('[data-testid="users-active-filters"]').exists()).toBe(false)
  })

  it('sends every attribution filter to the API', async () => {
    routeQuery.source = 'google'
    routeQuery.medium = 'cpc'
    routeQuery.campaign = 'summer-sale'
    routeQuery.referrer = 'google.com'
    routeQuery.landing = 'https://formy.co.il/pricing'
    await mountPage([row()])

    const params = (listParams.current as { value: Record<string, unknown> }).value
    expect(params).toMatchObject({
      source: 'google',
      medium: 'cpc',
      campaign: 'summer-sale',
      referrer: 'google.com',
      landing: 'https://formy.co.il/pricing',
    })
  })
})

/**
 * The console is watched live, so it has to keep itself current without being
 * asked — and it has to keep polling the activity feed on the same schedule,
 * because the alerts are the whole point of leaving the tab open.
 */
describe('users tab live refresh', () => {
  it('starts with auto refresh already on', async () => {
    const wrapper = await mountPage([row()])

    const toggle = wrapper.find('[data-testid="backoffice-auto-refresh"]')
    expect(toggle.exists()).toBe(true)
    expect(toggle.attributes('aria-pressed')).toBe('true')
  })

  it('offers the sound controls next to the refresh toggle', async () => {
    const wrapper = await mountPage([row()])

    expect(wrapper.find('[data-testid="backoffice-alert-settings"]').exists()).toBe(true)
  })

  it('cancels in-flight refreshes and gates every automatic trigger while reviewing a selection', async () => {
    const wrapper = await mountPage([row()])
    const options = listOptions.current as Record<string, { value: unknown }>
    expect(options.refetchOnReconnect.value).toBe(true)
    await wrapper.find('[data-testid="users-select-row"]').trigger('change')
    expect(cancelQueries).toHaveBeenCalledWith({ queryKey: ['backoffice', 'users'] })
    for (const key of ['refetchInterval', 'refetchOnWindowFocus', 'refetchOnReconnect']) {
      expect(options[key].value).toBe(false)
    }
    expect(wrapper.find('[data-testid="users-refresh-status"]').text()).toContain('admin.backoffice.users.refresh_held')
    await wrapper.find('[data-testid="users-selection-clear"]').trigger('click')
    expect(options.refetchOnReconnect.value).toBe(true)
    expect(refetch).toHaveBeenCalledWith({ cancelRefetch: false })
  })

  it('does not resume after clearing selection when live mode is explicitly off', async () => {
    const wrapper = await mountPage([row()])
    await wrapper.find('[data-testid="users-select-row"]').trigger('change')
    await wrapper.find('[data-testid="backoffice-auto-refresh"]').trigger('click')
    await wrapper.find('[data-testid="users-selection-clear"]').trigger('click')
    expect(refetch).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="users-refresh-status"]').text()).toContain('admin.backoffice.users.refresh_off')
  })
})

describe('users console scope and controls', () => {
  it('shows independently queried global counts, not the number of visible rows', async () => {
    const wrapper = await mountPage([row()])
    expect(wrapper.find('[data-testid="users-view-all"]').text()).toContain('200')
    expect(wrapper.find('[data-testid="users-snapshot-new_7d"]').text()).toContain('15')
    expect(wrapper.find('[data-testid="users-snapshot-paying"]').text()).toContain('4')
  })

  it('replaces prior filters when applying a global snapshot cohort and preserves page size', async () => {
    Object.assign(routeQuery, { q: 'Dana', status: 'blocked', role: 'admin', page: '3', per_page: '50' })
    const wrapper = await mountPage([row()])
    await wrapper.find('[data-testid="users-snapshot-unverified"]').trigger('click')
    await flushPromises()
    expect((listParams.current as { value: unknown }).value).toMatchObject({
      q: '', status: 'unverified', role: 'all', page: 1, per_page: 50,
    })
    expect(wrapper.find('[data-testid="users-snapshot-unverified"]').attributes('aria-pressed')).toBe('true')
  })

  it('offers retry instead of presenting stale counts as current when the summary fails', async () => {
    summaryState.error.value = new Error('Unavailable')
    const wrapper = await mountPage([row()])
    expect(wrapper.find('[data-testid="users-snapshot-error"]').attributes('role')).toBe('alert')
    expect(wrapper.find('[data-testid="users-snapshot-new_7d"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="users-view-all"]').text()).not.toContain('200')
    await wrapper.find('[data-testid="users-snapshot-error"] button').trigger('click')
    expect(summaryRefetch).toHaveBeenCalledOnce()
  })

  it('keeps advanced controls folded while making every applied constraint reversible', async () => {
    Object.assign(routeQuery, { role: 'staff', two_factor: 'disabled', sort: 'name', page: '2' })
    const wrapper = await mountPage([row()])
    expect(wrapper.find('[data-testid="users-advanced-filters"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="users-filter-chip-role"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="users-filter-chip-sort"]').exists()).toBe(false)
    await wrapper.find('[data-testid="users-advanced-toggle"]').trigger('click')
    await wrapper.find('[data-testid="users-filter-feature_flag"]').setValue('morning_integration')
    expect((listParams.current as { value: unknown }).value).toMatchObject({
      role: 'staff', two_factor: 'disabled', feature_flag: 'morning_integration', page: 1,
    })
    await wrapper.find('[data-testid="users-filter-chip-role"]').trigger('click')
    expect((listParams.current as { value: unknown }).value).toMatchObject({ role: 'all', two_factor: 'disabled' })
  })

  it('applies security column visibility through table state and persists it separately from filters', async () => {
    const wrapper = await mountPage([row()])
    await wrapper.find('[data-testid="users-column-preset"]').setValue('security')
    const visibility = wrapper.findComponent(globalStubs.UTable).props('columnVisibility')
    expect(visibility).toMatchObject({ role: true, two_factor_enabled: true, email_verified_at: true, channel: false, forms_count: false })
    expect(JSON.parse(window.localStorage.getItem('formy:backoffice:table:users') || '{}').version).toBe(3)
    expect((listParams.current as { value: unknown }).value).toMatchObject({ role: 'all', two_factor: 'all' })
  })

  it('copies a reloadable URL including text that is still waiting for its debounce', async () => {
    routeQuery.role = 'staff'
    const wrapper = await mountPage([row()])
    await wrapper.find('[data-testid="users-search"]').setValue('  dana+support@example.test  ')
    await wrapper.find('[data-testid="users-copy-view"]').trigger('click')
    await flushPromises()
    const query = new URL(clipboard.writes[0]).searchParams
    expect(query.get('q')).toBe('dana+support@example.test')
    expect(query.get('role')).toBe('staff')
    expect(query.has('columnPreset')).toBe(false)
  })
})

describe('users plan source and trials', () => {
  const appTrial = (overrides: Row = {}): Row => ({
    kind: 'app_trial',
    tier: 'basic',
    started_at: '2026-09-01T10:00:00+03:00',
    ends_at: '2026-09-15T10:00:00+03:00',
    days_left: 5,
    reminder_sent_at: null,
    ended_email_sent_at: null,
    outcome: 'active',
    converted_at: null,
    form: null,
    ...overrides,
  })

  it('marks a cardless trial on the plan cell with the days it has left', async () => {
    const wrapper = await mountPage([row({ plan_tier: 'basic', billing_source: 'app_trial', trial: appTrial() })])

    const badge = wrapper.get('.cell-account [data-testid="users-trial-badge"]')
    expect(badge.text()).toBe('Trial · no card · 5 days left')
    expect(badge.attributes('data-source')).toBe('app_trial')
    expect(wrapper.find('.cell-account [data-testid="users-grant-badge"]').exists()).toBe(false)
  })

  it('tells a card-on-file trial apart and says when it ends today', async () => {
    const wrapper = await mountPage([row({
      plan_tier: 'pro',
      billing_source: 'paddle_trial',
      trial: appTrial({ kind: 'paddle_trial', tier: 'pro', days_left: 0 }),
    })])

    const badge = wrapper.get('.cell-account [data-testid="users-trial-badge"]')
    expect(badge.text()).toBe('Trial · card on file · Ends today')
    expect(badge.attributes('data-source')).toBe('paddle_trial')
  })

  it('leaves past trials off the row and marks a staff grant as one', async () => {
    const wrapper = await mountPage([
      row({ id: 1, plan_tier: 'free', billing_source: null, trial: appTrial({ outcome: 'lapsed', days_left: null }) }),
      row({ id: 2, plan_tier: 'pro', billing_source: 'staff_grant', trial: appTrial({ outcome: 'extended', days_left: null }) }),
      row({ id: 3, plan_tier: 'basic', billing_source: 'paid', trial: appTrial({ outcome: 'converted', days_left: null }) }),
    ])

    const cells = wrapper.findAll('.cell-account')
    expect(cells[0].find('[data-testid="users-trial-badge"]').exists()).toBe(false)
    expect(cells[0].find('[data-testid="users-grant-badge"]').exists()).toBe(false)
    expect(cells[1].find('[data-testid="users-trial-badge"]').exists()).toBe(false)
    expect(cells[1].get('[data-testid="users-grant-badge"]').text()).toBe('Staff grant')
    expect(cells[2].find('[data-testid="users-trial-badge"]').exists()).toBe(false)
    expect(cells[2].find('[data-testid="users-grant-badge"]').exists()).toBe(false)
  })

  it('counts trials apart from paying accounts and opens each cohort', async () => {
    const wrapper = await mountPage([row()])

    expect(wrapper.get('[data-testid="users-snapshot-trials"]').text()).toContain('3')
    expect(wrapper.get('[data-testid="users-snapshot-paying"]').text()).toContain('4')

    await wrapper.get('[data-testid="users-snapshot-trials"]').trigger('click')
    await flushPromises()
    expect((listParams.current as { value: unknown }).value).toMatchObject({ plan: 'trial', page: 1 })
    expect(wrapper.get('[data-testid="users-snapshot-trials"]').attributes('aria-pressed')).toBe('true')

    await wrapper.get('[data-testid="users-snapshot-paying"]').trigger('click')
    await flushPromises()
    expect((listParams.current as { value: unknown }).value).toMatchObject({ plan: 'subscribed' })
  })

  it('offers trial and staff-grant cohorts in the plan filter', async () => {
    const wrapper = await mountPage([row()])

    const values = wrapper.get('[data-testid="users-plan-filter"]').findAll('option').map((option) => option.attributes('value'))
    expect(values).toEqual(expect.arrayContaining(['subscribed', 'trial', 'staff_grant']))

    await wrapper.get('[data-testid="users-plan-filter"]').setValue('staff_grant')
    await flushPromises()
    expect((listParams.current as { value: unknown }).value).toMatchObject({ plan: 'staff_grant', page: 1 })
  })

  it('shows the trial history in the inspector, with the form that started it', async () => {
    const wrapper = await mountPage([row({ id: 1, plan_tier: 'basic', billing_source: 'app_trial', trial: appTrial() })])
    await wrapper.get('[data-testid="users-open-detail"]').trigger('click')

    userState.data.value = row({
      id: 1,
      plan_tier: 'basic',
      billing_source: 'app_trial',
      trial: appTrial({
        reminder_sent_at: '2026-09-12T09:00:00+03:00',
        form: { id: 77, slug: 'consent-form', title: 'טופס הסכמה', deleted: false },
      }),
    })
    await flushPromises()

    const trial = wrapper.get('[data-testid="user-detail-trial"]')
    expect(trial.attributes('data-kind')).toBe('app_trial')
    expect(trial.get('[data-testid="user-detail-trial-outcome"]').text()).toBe('Running · 5 days left')
    expect(trial.get('[data-testid="user-detail-trial-form-link"]').attributes('href')).toBe('/admin/forms/consent-form')
    expect(trial.get('[data-testid="user-detail-trial-form"]').text()).toContain('טופס הסכמה')
    expect(trial.get('[data-testid="user-detail-trial-reminder"] time').attributes('datetime')).toBe('2026-09-12T06:00:00.000Z')
    expect(trial.get('[data-testid="user-detail-trial-ended-email"]').text()).toContain('Not sent')
    expect(wrapper.get('[data-testid="user-detail-billing-source"]').text()).toContain('Trial · no card')
  })

  it('names a deleted starting form without linking to it, and states a lapse', async () => {
    const wrapper = await mountPage([row({ id: 1 })])
    await wrapper.get('[data-testid="users-open-detail"]').trigger('click')

    userState.data.value = row({
      id: 1,
      billing_source: null,
      trial: appTrial({
        outcome: 'lapsed',
        days_left: null,
        ended_email_sent_at: '2026-09-15T11:00:00+03:00',
        form: { id: 77, slug: 'consent-form', title: 'טופס הסכמה', deleted: true },
      }),
    })
    await flushPromises()

    const trial = wrapper.get('[data-testid="user-detail-trial"]')
    expect(trial.get('[data-testid="user-detail-trial-outcome"]').text()).toBe('Lapsed to Free')
    expect(trial.find('[data-testid="user-detail-trial-form-link"]').exists()).toBe(false)
    expect(trial.get('[data-testid="user-detail-trial-form"]').text()).toContain('admin.backoffice.billing.trial_form_deleted')
    expect(trial.get('[data-testid="user-detail-trial-ended-email"] time').exists()).toBe(true)
    expect(wrapper.find('[data-testid="user-detail-billing-source"]').exists()).toBe(false)
  })

  it('has no trial section for an account that never had one', async () => {
    const wrapper = await mountPage([row({ id: 1, billing_source: 'paid', trial: null })])
    await wrapper.get('[data-testid="users-open-detail"]').trigger('click')

    expect(wrapper.find('[data-testid="user-detail-trial"]').exists()).toBe(false)
  })
})
