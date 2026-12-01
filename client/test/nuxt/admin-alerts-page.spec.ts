// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

/**
 * The alerts tab is what replaced automatic blocking. Its whole job is to make
 * a proposed suspension reviewable before anyone acts on it, so these cover the
 * parts that would quietly defeat that: a reason that never reaches the screen,
 * a "block" button offered on an account that is already blocked (or deleted),
 * and a block that leaves the alert sitting open afterwards.
 */
const {
  listState,
  refetch,
  acknowledgeMutate,
  acknowledgeAllMutate,
  blockUser,
  routeQuery,
  routerReplace,
  alertSpy,
  confirmCounts,
  reviewSettings,
  updateReviewMutate,
} = vi.hoisted(() => {
  const makeRef = <T>(value: T) => ({ __v_isRef: true, value })
  return {
    listState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    refetch: vi.fn(() => Promise.resolve({})),
    acknowledgeMutate: vi.fn(() => Promise.resolve({})),
    acknowledgeAllMutate: vi.fn(() => Promise.resolve({ acknowledged: 3 })),
    blockUser: vi.fn(() => Promise.resolve({})),
    routeQuery: {} as Record<string, string>,
    routerReplace: vi.fn(() => Promise.resolve()),
    confirmCounts: [] as (number | undefined)[],
    reviewSettings: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
    },
    updateReviewMutate: vi.fn((enabled: boolean) => Promise.resolve({ data: { enabled } })),
    alertSpy: {
      success: vi.fn(),
      error: vi.fn(),
      confirm: vi.fn((_message: string, onSuccess: () => void) => onSuccess()),
    },
  }
})

vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeAlerts: () => ({ ...listState, refetch }),
  useAcknowledgeAlert: () => ({
    mutateAsync: acknowledgeMutate,
    isPending: { __v_isRef: true, value: false },
  }),
  useAcknowledgeAllAlerts: () => ({
    mutateAsync: acknowledgeAllMutate,
    isPending: { __v_isRef: true, value: false },
  }),
  useSpamReviewAlertSettings: () => reviewSettings,
  useUpdateSpamReviewAlertSettings: () => ({
    mutateAsync: updateReviewMutate,
    isPending: { __v_isRef: true, value: false },
  }),
}))

vi.mock('~/api/admin', () => ({
  adminApi: { blockUser },
}))

mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
mockNuxtImport('useRouter', () => () => ({ replace: routerReplace }))
mockNuxtImport('useAlert', () => () => alertSpy)

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string, _params?: Record<string, unknown>, count?: number) => {
      if (key === 'admin.backoffice.abuse_alerts.acknowledge_all_confirm') confirmCounts.push(count)
      return key
    },
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import AlertsPage from '../../pages/admin/alerts.vue'

type Row = Record<string, unknown>

const globalStubs = {
  // The real `UTable` builds a TanStack instance that does not render rows
  // under jsdom; the repo's convention is to stub it and forward the cell slots.
  UTable: {
    props: ['data', 'columns', 'meta'],
    template: `
      <table><tbody>
        <tr v-for="row in data" :key="row.id" class="alert-row">
          <td class="cell-severity"><slot name="severity-cell" :row="{ original: row }" /></td>
          <td class="cell-account"><slot name="account-cell" :row="{ original: row }" /></td>
          <td class="cell-alert"><slot name="alert-cell" :row="{ original: row }" /></td>
          <td class="cell-reason"><slot name="reason-cell" :row="{ original: row }" /></td>
          <td class="cell-status"><slot name="status-cell" :row="{ original: row }" /></td>
          <td class="cell-actions"><slot name="actions-cell" :row="{ original: row }" /></td>
        </tr>
      </tbody></table>
    `,
  },
  NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
  UBadge: { template: '<span class="badge"><slot /></span>' },
  UButton: { template: '<button type="button" v-bind="$attrs"><slot /></button>' },
  UTooltip: { template: '<div><slot /></div>' },
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  UPagination: { template: '<nav />' },
  USkeleton: { template: '<div class="skeleton" />' },
  UInput: { props: ['modelValue'], template: '<input v-bind="$attrs">' },
  USelect: { props: ['modelValue', 'items'], template: '<select v-bind="$attrs" />' },
  UTextarea: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<textarea v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  UFormField: { template: '<div><slot /></div>' },
  USwitch: {
    props: ['modelValue', 'disabled', 'loading'],
    emits: ['update:modelValue'],
    template: '<button type="button" role="switch" :aria-checked="String(modelValue)" :disabled="disabled" v-bind="$attrs" @click="$emit(\'update:modelValue\', !modelValue)" />',
  },
  BackofficeTimeAgo: { props: ['value'], template: '<time>{{ value }}</time>' },
  UModal: {
    props: ['open'],
    template: '<div v-if="open" class="modal"><slot name="body" /><slot name="footer" /></div>',
  },
}

function row(overrides: Row = {}): Row {
  return {
    id: 11,
    type: 'spam.form',
    severity: 'critical',
    title: 'טופס חשוד',
    reason: 'מבקש מהמשתמשים את סיסמת הבנק שלהם.',
    meta: { form_url: 'https://formy.co.il/forms/suspicious' },
    user_id: 4,
    user: { id: 4, name: 'דנה', email: 'dana@example.test', is_blocked: false, deleted: false },
    acknowledged_at: null,
    created_at: '2026-08-20T09:00:00+03:00',
    ...overrides,
  }
}

function listPayload(rows: Row[], stats: Record<string, number> = {}) {
  const open = rows.filter((entry) => !entry.acknowledged_at).length
  return {
    data: rows,
    meta: {
      current_page: 1,
      last_page: 1,
      per_page: 25,
      total: rows.length,
      stats: {
        total: rows.length,
        unacknowledged: open,
        // What "acknowledge all" would take under the filters on screen.
        matching_open: open,
        critical: rows.filter((entry) => entry.severity === 'critical' && !entry.acknowledged_at).length,
        last_24h: rows.length,
        ...stats,
      },
    },
  }
}

async function mountPage(rows: Row[]) {
  listState.data.value = listPayload(rows)
  const wrapper = mount(AlertsPage, { global: { stubs: globalStubs } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  listState.data.value = null
  listState.error.value = null
  listState.isFetching.value = false
  listState.isLoading.value = false
  acknowledgeMutate.mockClear()
  acknowledgeAllMutate.mockClear()
  blockUser.mockClear()
  alertSpy.success.mockClear()
  alertSpy.error.mockClear()
  alertSpy.confirm.mockClear()
  confirmCounts.length = 0
  reviewSettings.data.value = { enabled: false, set_by_id: null, set_by_name: null, set_at: null }
  reviewSettings.error.value = null
  updateReviewMutate.mockClear()
  for (const key of Object.keys(routeQuery)) delete routeQuery[key]
})

describe('alerts tab', () => {
  it('shows the "Review needed" alerts switch off by default and switches it on', async () => {
    const wrapper = await mountPage([])

    const toggle = wrapper.find('[data-testid="spam-review-alerts-toggle"]')
    expect(toggle.attributes('aria-checked')).toBe('false')
    expect(wrapper.find('[data-testid="spam-review-alerts-state"]').text())
      .toBe('admin.backoffice.abuse_alerts.review_alerts.state_off')
    expect(wrapper.find('[data-testid="spam-review-alerts-meta"]').text())
      .toBe('admin.backoffice.abuse_alerts.review_alerts.default_off')

    await toggle.trigger('click')
    await flushPromises()

    expect(updateReviewMutate).toHaveBeenCalledWith(true)
    expect(alertSpy.success).toHaveBeenCalledWith('admin.backoffice.abuse_alerts.review_alerts.saved_on')
  })

  it('says who switched review alerts on, and switches them off', async () => {
    reviewSettings.data.value = { enabled: true, set_by_id: 1, set_by_name: 'תומר', set_at: '2026-11-30T12:00:00+02:00' }
    const wrapper = await mountPage([])

    const toggle = wrapper.find('[data-testid="spam-review-alerts-toggle"]')
    expect(toggle.attributes('aria-checked')).toBe('true')
    expect(wrapper.find('[data-testid="spam-review-alerts-meta"]').text())
      .toContain('admin.backoffice.abuse_alerts.review_alerts.set_by')

    await toggle.trigger('click')
    await flushPromises()

    expect(updateReviewMutate).toHaveBeenCalledWith(false)
    expect(alertSpy.success).toHaveBeenCalledWith('admin.backoffice.abuse_alerts.review_alerts.saved_off')
  })

  it('reports a failed save without claiming the switch moved', async () => {
    updateReviewMutate.mockImplementationOnce(() => Promise.reject({ data: {} }))
    const wrapper = await mountPage([])

    await wrapper.find('[data-testid="spam-review-alerts-toggle"]').trigger('click')
    await flushPromises()

    expect(alertSpy.success).not.toHaveBeenCalled()
    expect(alertSpy.error).toHaveBeenCalledWith('admin.backoffice.abuse_alerts.review_alerts.save_error')
  })

  it('links a vendor-cost alert to its top-up page and to /admin/costs, and offers no block', async () => {
    const wrapper = await mountPage([row({
      type: 'costs.provider',
      title: 'Micropay SMS: top up now',
      meta: { provider: 'micropay', top_up_url: 'https://site.micropay.co.il/pricing.php' },
      user_id: null,
      user: null,
    })])

    const cell = wrapper.find('.cell-alert')
    expect(cell.find('a[href="https://site.micropay.co.il/pricing.php"]').exists()).toBe(true)
    expect(cell.find('a[href="/admin/costs"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="alerts-block-user"]').exists()).toBe(false)
  })

  it('renders the detector reason on the row rather than hiding it behind a click', async () => {
    const wrapper = await mountPage([row()])

    expect(wrapper.find('.cell-reason').text()).toContain('מבקש מהמשתמשים את סיסמת הבנק שלהם.')
  })

  it('acknowledges an open alert and reopens an acknowledged one', async () => {
    const wrapper = await mountPage([row()])

    await wrapper.find('[data-testid="alerts-acknowledge"]').trigger('click')
    expect(acknowledgeMutate).toHaveBeenCalledWith({ id: 11, acknowledged: true })

    acknowledgeMutate.mockClear()
    const reopened = await mountPage([row({ acknowledged_at: '2026-08-21T09:00:00+03:00' })])
    await reopened.find('[data-testid="alerts-acknowledge"]').trigger('click')
    expect(acknowledgeMutate).toHaveBeenCalledWith({ id: 11, acknowledged: false })
  })

  /**
   * Offering "block" on an account that is already blocked, or one that no
   * longer exists, is a button whose only outcome is a 404 or a no-op.
   */
  it.each([
    ['already blocked', { user: { id: 4, name: 'דנה', is_blocked: true, deleted: false } }],
    ['deleted', { user: { id: 4, name: 'דנה', is_blocked: null, deleted: true } }],
    ['never resolved', { user: null, user_id: null }],
  ])('hides the block action when the account is %s', async (_label, overrides) => {
    const wrapper = await mountPage([row(overrides as Row)])

    expect(wrapper.find('[data-testid="alerts-block-user"]').exists()).toBe(false)
  })

  it('pre-fills the block reason with the detector wording and settles the alert after blocking', async () => {
    const wrapper = await mountPage([row()])

    await wrapper.find('[data-testid="alerts-block-user"]').trigger('click')
    await flushPromises()

    const textarea = wrapper.find('[data-testid="alerts-block-reason"]')
    expect((textarea.element as HTMLTextAreaElement).value)
      .toBe('מבקש מהמשתמשים את סיסמת הבנק שלהם.')

    await wrapper.find('[data-testid="alerts-block-confirm"]').trigger('click')
    await flushPromises()

    // `notice: 'automated'` is what keeps the detector's verbatim wording out of
    // the customer's suspension email; the API substitutes its standard notice.
    expect(blockUser).toHaveBeenCalledWith({
      user_id: 4,
      reason: 'מבקש מהמשתמשים את סיסמת הבנק שלהם.',
      notice: 'automated',
    })
    // A blocked account is a decided case; leaving the alert open would put it
    // back on the queue for somebody to decide a second time.
    expect(acknowledgeMutate).toHaveBeenCalledWith({ id: 11, acknowledged: true })
  })

  it('passes the active filters to a bulk acknowledge so an unseen backlog is never cleared', async () => {
    const wrapper = await mountPage([row(), row({ id: 12 })])

    await wrapper.find('[data-testid="alerts-acknowledge-all"]').trigger('click')
    await flushPromises()

    expect(alertSpy.confirm).toHaveBeenCalled()
    // The search term goes with it: acknowledging only what the dropdowns match
    // would clear the rows the search is currently hiding.
    expect(acknowledgeAllMutate).toHaveBeenCalledWith({ q: '', type: 'all', severity: 'all' })
  })

  /**
   * The dialog has to describe what the button would actually take. Sizing it
   * from the global open count asks the operator to approve one number while
   * the action reports a different one back.
   */
  it('sizes the bulk confirmation from the filtered open count, not the global one', async () => {
    listState.data.value = listPayload([row()], { unacknowledged: 40, matching_open: 1 })
    const wrapper = mount(AlertsPage, { global: { stubs: globalStubs } })
    await flushPromises()

    await wrapper.find('[data-testid="alerts-acknowledge-all"]').trigger('click')
    await flushPromises()

    expect(alertSpy.confirm.mock.calls[0][0]).toBe('admin.backoffice.abuse_alerts.acknowledge_all_confirm')
    expect(confirmCounts).toEqual([1])
  })

  it('offers no bulk acknowledge when the filtered queue is already clear', async () => {
    const wrapper = await mountPage([row({ acknowledged_at: '2026-08-21T09:00:00+03:00' })])

    expect(wrapper.find('[data-testid="alerts-acknowledge-all"]').exists()).toBe(false)
  })
})
