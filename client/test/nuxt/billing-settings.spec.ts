// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, ref } from 'vue'

const {
  getOverview,
  getTransactionInvoice,
  changePlan,
  cancelSubscription,
  resumeSubscription,
  openSubscriptionModal,
  alertError,
  alertSuccess,
  contactSales,
  invalidateUser,
  invalidateAllWorkspaces,
  useAuthMock,
  useRouteMock,
  routerReplace,
  toastAdd,
  toastUpdate,
} = vi.hoisted(() => ({
  getOverview: vi.fn(),
  getTransactionInvoice: vi.fn(),
  changePlan: vi.fn(),
  cancelSubscription: vi.fn(),
  resumeSubscription: vi.fn(),
  openSubscriptionModal: vi.fn(),
  alertError: vi.fn(),
  alertSuccess: vi.fn(),
  contactSales: vi.fn(),
  invalidateUser: vi.fn(),
  invalidateAllWorkspaces: vi.fn(),
  useAuthMock: vi.fn(),
  useRouteMock: vi.fn(),
  routerReplace: vi.fn(),
  toastAdd: vi.fn(),
  toastUpdate: vi.fn(),
}))

const userRef = ref({ active_license: null as unknown })
const toasts = ref<Array<Record<string, any>>>([])
const workspaceRef = ref({ id: 42, name: 'Main workspace' })

vi.mock('~/api/billing', () => ({
  billingApi: {
    getOverview,
    getTransactionInvoice,
    changePlan,
    cancelSubscription,
    resumeSubscription,
  },
}))

mockNuxtImport('useAuth', () => useAuthMock)
mockNuxtImport('useRoute', () => useRouteMock)
mockNuxtImport('useRouter', () => () => ({ replace: routerReplace }))

// `usePlanMatrix` reads the plan ladder through the feature flag; falling back
// to the caller's default keeps the real limits and prices in play.
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (_flag: string, defaultValue: unknown = null) => computed(() => defaultValue),
}))

vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal }),
}))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ error: alertError, success: alertSuccess }),
}))

vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ contactSales }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspaceRef, currentId: ref(42) }),
}))

vi.mock('~/composables/query/useWorkspaces', () => ({
  useWorkspaces: () => ({ invalidateAll: invalidateAllWorkspaces }),
}))

vi.mock('~/components/vendor/appsumo/AppSumoBilling.vue', () => ({
  default: { template: '<div data-testid="appsumo-billing" />' },
}))

const globals = globalThis as unknown as Record<string, unknown>
globals.useAppModals = () => ({ openSubscriptionModal })
globals.useAlert = () => ({ error: alertError, success: alertSuccess })
globals.useCrisp = () => ({ contactSales })
globals.useCurrentWorkspace = () => ({ current: workspaceRef, currentId: ref(42) })
globals.useWorkspaces = () => ({ invalidateAll: invalidateAllWorkspaces })
globals.useToast = () => ({ toasts, add: toastAdd, update: toastUpdate })

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import BillingSettings from '../../components/users/settings/Billing.vue'

const paidOverview = {
  customer: {
    has_customer: true,
    name: 'Billing Name',
    email: 'billing@example.test',
  },
  subscription: {
    tier: 'pro',
    status: 'active',
    source: 'paddle',
    plan_action: 'self_serve',
    family: 'pro',
    interval: 'monthly',
    price: {
      currency: 'ILS',
      amount: 9900,
      monthly_amount: 9900,
      interval: 'monthly',
      quantity: 1,
      tier: 'pro',
      extra_seats: 0,
    },
    started_at: '2026-01-01T00:00:00+00:00',
    trial_ends_at: null,
    paused_at: null,
    ends_at: null,
    can_manage_billing: true,
    can_change_plan: true,
    can_cancel: true,
    can_resume: false,
  },
  usage: {
    account: {
      signed_submissions: { used: 120, limit: 500, window: 'period', window_start: '2026-07-01T00:00:00+00:00' },
      ai_generations: { used: 12, limit: 500, window: 'month' },
      // Seats are counted and billed account-wide, not per workspace.
      members: { used: 12, included: 10, billed_extra: 2 },
    },
    totals: {
      workspaces: 1,
      active_forms: 7,
      storage_used_bytes: 12_500_000,
    },
    workspaces: [
      {
        id: 42,
        name: 'Main workspace',
        plan_tier: 'pro',
        metrics: {
          active_forms: { used: 7, limit: null },
          storage: { used: 12_500_000, limit: 20_000_000_000 },
        },
      },
    ],
  },
  transactions: [
    {
      id: `txn_${'a'.repeat(26)}`,
      invoice_number: 'INV-2026-001',
      status: 'completed',
      total: 4900,
      tax: 747,
      currency: 'ILS',
      billed_at: '2026-07-28T12:00:00+00:00',
      can_download_invoice: true,
    },
    {
      id: `txn_${'b'.repeat(26)}`,
      invoice_number: 'INV-2026-002',
      status: 'ready',
      total: 4900,
      tax: 0,
      currency: 'ILS',
      billed_at: '2026-07-27T12:00:00+00:00',
      can_download_invoice: true,
    },
  ],
}

const freeOverview = {
  customer: { has_customer: false, name: null, email: null },
  subscription: {
    tier: 'free',
    status: 'free',
    source: 'free',
    plan_action: 'checkout',
    family: null,
    interval: null,
    price: null,
    started_at: null,
    trial_ends_at: null,
    paused_at: null,
    ends_at: null,
    can_manage_billing: false,
    can_change_plan: false,
    can_cancel: false,
    can_resume: false,
  },
  usage: {
    account: {
      signed_submissions: null,
      ai_generations: { used: 0, limit: 3, window: 'month' },
      members: { used: 1, included: 1, billed_extra: 0 },
    },
    totals: {
      workspaces: 0,
      active_forms: 0,
      storage_used_bytes: 0,
    },
    workspaces: [],
  },
  transactions: [],
}

const returningFreeOverview = {
  ...freeOverview,
  customer: {
    has_customer: true,
    name: 'Returning Customer',
    email: 'returning@example.test',
  },
  subscription: {
    ...freeOverview.subscription,
    status: 'ended',
    source: 'paddle',
    plan_action: 'checkout',
    can_manage_billing: true,
  },
}

const cancelingOverview = {
  ...paidOverview,
  subscription: {
    ...paidOverview.subscription,
    status: 'canceling',
    plan_action: 'none',
    ends_at: '2026-08-31T12:00:00+00:00',
    // A winding-down subscription cannot be swapped: the API refuses it because
    // the new price would be charged now and still lapse at ends_at.
    can_change_plan: false,
    can_cancel: false,
    can_resume: true,
  },
}

const licenseOverview = {
  ...freeOverview,
  subscription: {
    ...freeOverview.subscription,
    tier: 'pro',
    status: 'active',
    source: 'license',
    plan_action: 'support',
  },
}

const grantOverview = {
  ...paidOverview,
  subscription: {
    ...paidOverview.subscription,
    source: 'grant',
    plan_action: 'support',
    family: null,
    interval: null,
    price: null,
    can_manage_billing: false,
    can_change_plan: false,
    can_cancel: false,
    can_resume: false,
  },
}

// A pre-tiering Paddle subscriber: still paying us, but the product behind the
// subscription maps to no catalog family, so there is nothing to swap to.
const legacyPaidOverview = {
  ...paidOverview,
  subscription: {
    ...paidOverview.subscription,
    tier: 'enterprise',
    plan_action: 'support',
    family: null,
    price: null,
    can_change_plan: false,
    can_cancel: true,
  },
}

function mountBillingSettings() {
  return mount(BillingSettings, {
    global: {
      stubs: {
        AppSumoBilling: { template: '<div data-testid="appsumo-billing" />' },
        USkeleton: { template: '<span class="skeleton-stub" />' },
        UIcon: {
          props: ['name'],
          template: '<span class="icon-stub" :data-icon="name" />',
        },
        UBadge: { template: '<span class="badge-stub"><slot /></span>' },
        // The real UModal teleports and only renders its body when open; the
        // stub keeps that contract so a closed dialog stays out of the DOM.
        UModal: {
          props: ['open', 'title'],
          template: '<div v-if="open" class="modal-stub"><slot name="body" /></div>',
        },
        UButton: {
          props: ['label', 'loading', 'disabled', 'to'],
          emits: ['click'],
          template: `<button
            :data-testid="$attrs['data-testid']"
            :disabled="disabled"
            @click="$emit('click', $event)"
          >{{ label }}<slot /></button>`,
        },
      },
    },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  userRef.value = { active_license: null }
  workspaceRef.value = { id: 42, name: 'Main workspace' }
  useAuthMock.mockReturnValue({
    user: () => ({ data: userRef }),
    invalidateUser,
  })
  useRouteMock.mockReturnValue({ query: {} })
  routerReplace.mockResolvedValue(undefined)
  toasts.value = []
  toastAdd.mockImplementation((toast) => { toasts.value.push(toast) })
  getOverview.mockResolvedValue(paidOverview)
  changePlan.mockResolvedValue({})
  cancelSubscription.mockResolvedValue({ ends_at: '2026-08-31T12:00:00+00:00' })
  resumeSubscription.mockResolvedValue({})
  getTransactionInvoice.mockResolvedValue({
    invoice_url: 'https://invoice-service.paddle.com/invoice.pdf',
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('subscription management settings', () => {
  it('renders the plan in Hebrew with its price, renewal and usage', async () => {
    const wrapper = mountBillingSettings()
    await flushPromises()

    expect(getOverview).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain('פרו')
    expect(wrapper.get('[data-testid="billing-price-line"]').text()).toContain('99')
    expect(wrapper.get('[data-testid="billing-renewal-line"]').text()).toContain('מתחדש אוטומטית מדי חודש')
    expect(wrapper.text()).toContain('billing@example.test')
    expect(wrapper.text()).toContain('120 מתוך 500')
    expect(wrapper.text()).toContain('INV-2026-001')
    expect(wrapper.text()).toContain('מוכן לחיוב')
    expect(
      wrapper.get('[role="progressbar"][aria-label="מסמכים חתומים"]').attributes('aria-valuetext'),
    ).toBe('120 מתוך 500')
  })

  it('answers "how many responses are left, and until when" on the signed meter', async () => {
    // A Basic customer asked how many "תגובות" they had left. Only signed
    // responses are metered, so the meter has to say what remains, the day it
    // renews, and that unsigned responses are unlimited.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-08T08:00:00Z'))
    onTestFinished(() => { vi.useRealTimers() })
    getOverview.mockResolvedValue({
      ...paidOverview,
      usage: {
        ...paidOverview.usage,
        account: {
          ...paidOverview.usage.account,
          signed_submissions: {
            used: 22,
            limit: 1500,
            window: 'period',
            window_start: '2026-10-02T09:00:00+00:00',
            window_end: '2026-11-02T09:00:00+00:00',
          },
        },
      },
    })
    const wrapper = mountBillingSettings()
    await flushPromises()

    const remaining = wrapper.get('[data-testid="billing-signed_submissions-remaining"]')
    expect(remaining.text()).toBe('נותרו 1,478 מתוך 1,500')
    // Numbers are bidi-isolated so a thousands separator never reorders them.
    expect(remaining.findAll('bdi').map(node => node.text())).toEqual(['1,478', '1,500'])

    const account = wrapper.get('[data-testid="billing-account-usage"]')
    expect(account.text()).toContain('מתחדש ב־2 בנובמבר')
    expect(account.text()).not.toContain('מתחדש בתחילת תקופת החיוב')
    expect(wrapper.get('[data-testid="billing-signed_submissions-explanation"]').text())
      .toBe('כל תגובה עם חתימה דיגיטלית נספרת כמסמך חתום אחד. תגובות ללא חתימה — ללא הגבלה.')
  })

  it('says when the trial ends and what Free allows after, rather than a renewal, during the trial', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-03T08:00:00Z'))
    onTestFinished(() => { vi.useRealTimers() })
    getOverview.mockResolvedValue({
      ...paidOverview,
      usage: {
        ...paidOverview.usage,
        account: {
          ...paidOverview.usage.account,
          signed_submissions: {
            used: 0,
            limit: 150,
            window: 'period',
            window_start: '2026-12-03T08:00:00+00:00',
            window_end: '2026-12-17T08:00:00+00:00',
            trial: { ends_at: '2026-12-17T08:00:00+00:00', free_limit: 5 },
          },
        },
      },
    })
    const wrapper = mountBillingSettings()
    await flushPromises()

    const account = wrapper.get('[data-testid="billing-account-usage"]')
    expect(account.text()).toContain('תקופת הניסיון מסתיימת ב־17 בדצמבר, ומאותו יום 5 בחודש במסלול החינמי')
    expect(account.text()).not.toMatch(/מתחדש ב־|תקופת החיוב/)
  })

  it('uses the singular and the exhausted wording on the signed meter', async () => {
    const withSigned = signed => ({
      ...paidOverview,
      usage: { ...paidOverview.usage, account: { ...paidOverview.usage.account, signed_submissions: signed } },
    })

    getOverview.mockResolvedValue(withSigned({ used: 149, limit: 150, window: 'period' }))
    let wrapper = mountBillingSettings()
    await flushPromises()
    expect(wrapper.get('[data-testid="billing-signed_submissions-remaining"]').text()).toBe('נותר אחד מתוך 150')
    wrapper.unmount()

    getOverview.mockResolvedValue(withSigned({ used: 170, limit: 150, window: 'period' }))
    wrapper = mountBillingSettings()
    await flushPromises()
    expect(wrapper.get('[data-testid="billing-signed_submissions-remaining"]').text()).toBe('המכסה לתקופה הנוכחית נוצלה')
  })

  it('shows the pooled meters once for the account and keeps per-workspace ones per workspace', async () => {
    const wrapper = mountBillingSettings()
    await flushPromises()

    // Signed documents and AI generations pool across every workspace, so they
    // belong to the account block. Listing them under a workspace heading would
    // read as a per-workspace allowance and misstate what the customer has left.
    const account = wrapper.get('[data-testid="billing-account-usage"]')
    expect(account.text()).toContain('מסמכים חתומים')
    expect(account.text()).toContain('120 מתוך 500')
    expect(account.text()).toContain('בקשות AI')
    expect(account.text()).toContain('12 מתוך 500')
    expect(account.text()).toContain('מתחדש בתחילת תקופת החיוב')
    // Seats are counted and billed across the whole account too, and they are
    // billed rather than blocked, so the hint has to name the cost. Showing
    // this per workspace let a customer read "within your bundle" on each one
    // while being billed for extras on the account.
    expect(account.text()).toContain('חברי צוות')
    expect(account.text()).toContain('10 כלולים · 2 מושבים נוספים בחיוב')
    // It is not a cap, so it must not claim to be unlimited either.
    expect(wrapper.get('[data-testid="billing-account-metric-members"]').text()).not.toContain('ללא הגבלה')

    const workspace = wrapper.get('[data-testid="billing-workspace-42"]')
    expect(workspace.text()).not.toContain('מסמכים חתומים')
    expect(workspace.text()).toContain('טפסים מפורסמים')
    expect(workspace.text()).toContain('אחסון')
    expect(workspace.text()).not.toContain('חברי צוות')
  })

  it('lets a paying customer downgrade without leaving the settings screen', async () => {
    const wrapper = mountBillingSettings()
    await flushPromises()

    // The picker stays collapsed for subscribers until they ask for it.
    expect(wrapper.find('[data-testid="billing-plan-picker"]').exists()).toBe(false)
    await wrapper.get('[data-testid="billing-plan-action"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="billing-plan-picker"]').exists()).toBe(true)
    await wrapper.get('[data-testid="billing-plan-select-lite"]').trigger('click')
    await flushPromises()

    // The downgrade must state the consequence before it is confirmed. Under
    // the 2026-08 ladder forms are unlimited on every paid plan, so what a
    // Pro customer actually gives up is signing volume and bundled seats.
    const impact = wrapper.get('[data-testid="billing-downgrade-impact"]').text()
    expect(impact).toContain('120 מסמכים חתומים')
    // Seats are pooled account-wide, so the warning must be stated once for
    // the account rather than repeated per workspace.
    expect(impact).toContain('12 חברים בחשבון')
    expect(impact).toContain('לייט')

    await wrapper.get('[data-testid="billing-plan-change-confirm"]').trigger('click')
    await flushPromises()

    expect(changePlan).toHaveBeenCalledWith({
      workspace_id: 42,
      plan: 'lite',
      interval: 'monthly',
    })
    expect(invalidateUser).toHaveBeenCalled()
    expect(invalidateAllWorkspaces).toHaveBeenCalled()
    expect(alertSuccess).toHaveBeenCalledWith('המסלול עודכן ללייט.')
    expect(getOverview).toHaveBeenCalledTimes(2)
  })

  it('bills the swap against a workspace the customer administers, not the one they are viewing', async () => {
    // Invited into a colleague's workspace and currently viewing it. The overview
    // lists only workspaces they administer, and the swap is authorized against
    // that — sending workspace 99 would be rejected as "ask your admin".
    workspaceRef.value = { id: 99, name: "Colleague's workspace" }

    const wrapper = mountBillingSettings()
    await flushPromises()
    await wrapper.get('[data-testid="billing-plan-action"]').trigger('click')
    await wrapper.get('[data-testid="billing-plan-select-lite"]').trigger('click')
    await wrapper.get('[data-testid="billing-plan-change-confirm"]').trigger('click')
    await flushPromises()

    expect(changePlan).toHaveBeenCalledWith({
      workspace_id: 42,
      plan: 'lite',
      interval: 'monthly',
    })
  })

  it('states that an upgrade is charged now and a downgrade is credited', async () => {
    const wrapper = mountBillingSettings()
    await flushPromises()
    await wrapper.get('[data-testid="billing-plan-action"]').trigger('click')
    await wrapper.get('[data-testid="billing-plan-select-lite"]').trigger('click')
    await flushPromises()

    // The swap uses Paddle's prorated_immediately, so promising a deferred
    // offset to someone heading for an immediate charge is a surprise charge.
    expect(wrapper.get('[data-testid="billing-plan-change-dialog"]').text()).toContain('זיכוי יחסי')
  })

  it('names the metered seats so the headline price matches the invoices below it', async () => {
    getOverview.mockResolvedValue({
      ...paidOverview,
      subscription: {
        ...paidOverview.subscription,
        price: { ...paidOverview.subscription.price, extra_seats: 3 },
      },
    })

    const wrapper = mountBillingSettings()
    await flushPromises()

    expect(wrapper.get('[data-testid="billing-price-line"]').text()).toContain('3 מושבים נוספים')
  })

  it('keeps the plan dialog open and reports why a swap failed', async () => {
    changePlan.mockRejectedValueOnce({ data: { message: 'התשלום נדחה.' } })

    const wrapper = mountBillingSettings()
    await flushPromises()
    await wrapper.get('[data-testid="billing-plan-action"]').trigger('click')
    await wrapper.get('[data-testid="billing-plan-select-lite"]').trigger('click')
    await wrapper.get('[data-testid="billing-plan-change-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="billing-plan-change-error"]').text()).toContain('התשלום נדחה.')
    expect(wrapper.find('[data-testid="billing-plan-change-dialog"]').exists()).toBe(true)
    expect(alertSuccess).not.toHaveBeenCalled()
  })

  // A re-seal's entitlement write freeze (api/app/Service/Plans/EntitlementWritesFrozen.php).
  const billingUpdatingError = () => ({
    statusCode: 503,
    data: { code: 'billing_updating', retry_after: 120, message: 'Billing is being updated.' },
  })

  it('says billing is being updated, not that the swap failed, and retries it', async () => {
    changePlan.mockRejectedValueOnce(billingUpdatingError())

    const wrapper = mountBillingSettings()
    await flushPromises()
    await wrapper.get('[data-testid="billing-plan-action"]').trigger('click')
    await wrapper.get('[data-testid="billing-plan-select-lite"]').trigger('click')
    await wrapper.get('[data-testid="billing-plan-change-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="billing-plan-change-error"]').exists()).toBe(false)
    expect(alertError).not.toHaveBeenCalled()
    expect(toastAdd).toHaveBeenCalledOnce()
    const toast = toastAdd.mock.calls[0][0]
    expect(toast).toMatchObject({ id: 'billing-updating', color: 'info' })
    // The Nuxt project echoes i18n keys (test/nuxt/setup.ts); billing-updating.test.ts checks the copy.
    expect(toast.title).toBe('billing_updating.title')
    expect(toast.description).toBe('billing_updating.description')
    expect(toast.actions[0].label).toBe('billing_updating.retry')

    toast.actions[0].onClick()
    await flushPromises()

    expect(changePlan).toHaveBeenCalledTimes(2)
    expect(changePlan.mock.calls[1][0]).toEqual(changePlan.mock.calls[0][0])
    expect(alertSuccess).toHaveBeenCalled()
  })

  it('keeps one billing-updating toast however often it is met', async () => {
    changePlan.mockRejectedValue(billingUpdatingError())

    const wrapper = mountBillingSettings()
    await flushPromises()
    await wrapper.get('[data-testid="billing-plan-action"]').trigger('click')
    await wrapper.get('[data-testid="billing-plan-select-lite"]').trigger('click')
    await wrapper.get('[data-testid="billing-plan-change-confirm"]').trigger('click')
    await flushPromises()
    toastAdd.mock.calls[0][0].actions[0].onClick()
    await flushPromises()

    expect(toastAdd).toHaveBeenCalledOnce()
    expect(toastUpdate).toHaveBeenCalledWith('billing-updating', expect.objectContaining({ color: 'info' }))
  })

  it('says billing is being updated when cancelling meets the freeze', async () => {
    cancelSubscription.mockRejectedValueOnce(billingUpdatingError())

    const wrapper = mountBillingSettings()
    await flushPromises()
    await wrapper.get('[data-testid="billing-cancel-action"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="billing-cancel-dialog"]').findAll('input[type="radio"]')[0].setValue()
    await wrapper.get('[data-testid="billing-cancel-confirm"]').trigger('click')
    await flushPromises()

    expect(alertError).not.toHaveBeenCalled()
    expect(toastAdd).toHaveBeenCalledWith(expect.objectContaining({ id: 'billing-updating' }))

    toastAdd.mock.calls[0][0].actions[0].onClick()
    await flushPromises()
    expect(cancelSubscription).toHaveBeenLastCalledWith({ reason: 'המחיר גבוה מדי' })
  })

  it('cancels at the end of the period and passes the reason along', async () => {
    const wrapper = mountBillingSettings()
    await flushPromises()

    await wrapper.get('[data-testid="billing-cancel-action"]').trigger('click')
    await flushPromises()

    const dialog = wrapper.get('[data-testid="billing-cancel-dialog"]')
    expect(dialog.text()).toContain('הגישה נשמרת עד סוף התקופה')
    // A cheaper plan is offered before the customer leaves entirely.
    expect(wrapper.get('[data-testid="billing-cancel-retention"]').text()).toContain('לייט')

    await dialog.findAll('input[type="radio"]')[0].setValue()
    await wrapper.get('[data-testid="billing-cancel-confirm"]').trigger('click')
    await flushPromises()

    expect(cancelSubscription).toHaveBeenCalledWith({ reason: 'המחיר גבוה מדי' })
    expect(alertSuccess).toHaveBeenCalledWith('המנוי בוטל. הגישה נשמרת עד 31 באוג׳ 2026.')
  })

  it('offers the cheaper plan instead of cancelling', async () => {
    const wrapper = mountBillingSettings()
    await flushPromises()

    await wrapper.get('[data-testid="billing-cancel-action"]').trigger('click')
    await wrapper.get('[data-testid="billing-cancel-retention-action"]').trigger('click')
    await flushPromises()

    expect(cancelSubscription).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="billing-cancel-dialog"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="billing-plan-change-dialog"]').text()).toContain('לייט')
  })

  it('keeps a past-due customer on their plan and offers the payment-method fix in place', async () => {
    getOverview.mockResolvedValue({
      ...paidOverview,
      subscription: {
        ...paidOverview.subscription,
        status: 'past_due',
        plan_action: 'support',
        can_change_plan: false,
        can_cancel: false,
      },
    })

    const wrapper = mountBillingSettings()
    await flushPromises()

    const notice = wrapper.get('[data-testid="billing-status-notice"]')
    expect(notice.attributes('role')).toBe('alert')
    expect(notice.text()).toContain('המסלול ממשיך לפעול בינתיים')
    expect(notice.get('[data-testid="billing-past-due-update"]').text()).toContain('עדכון אמצעי תשלום')
    expect(wrapper.get('[data-testid="billing-renewal-line"]').text()).toContain('וננסה לחייב שוב')
  })

  it('lets a cancelling customer resume the subscription', async () => {
    getOverview.mockResolvedValue(cancelingOverview)

    const wrapper = mountBillingSettings()
    await flushPromises()

    expect(wrapper.get('[data-testid="billing-status-notice"]').text()).toContain('המנוי מסתיים')
    expect(wrapper.get('[data-testid="billing-status-notice"]').text()).toContain('31 באוג׳ 2026')
    expect(wrapper.find('[data-testid="billing-cancel-action"]').exists()).toBe(false)
    // Resume is the only plan action offered, so nobody pays for a swap onto a
    // plan that is about to end.
    expect(wrapper.find('[data-testid="billing-plan-action"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="billing-plan-picker"]').exists()).toBe(false)

    await wrapper.get('[data-testid="billing-resume-action"]').trigger('click')
    await flushPromises()

    expect(resumeSubscription).toHaveBeenCalledOnce()
    expect(alertSuccess).toHaveBeenCalledWith('המנוי חודש והחיוב יימשך כרגיל.')
  })

  it('nudges a monthly subscriber toward the annual price', async () => {
    const wrapper = mountBillingSettings()
    await flushPromises()

    const nudge = wrapper.get('[data-testid="billing-yearly-nudge"]')
    expect(nudge.text()).toMatch(/יחסוך לכם \d+% מהמחיר החודשי/)

    await nudge.trigger('click')
    await flushPromises()
    await wrapper.get('[data-testid="billing-plan-change-confirm"]').trigger('click')
    await flushPromises()

    expect(changePlan).toHaveBeenCalledWith({
      workspace_id: 42,
      plan: 'pro',
      interval: 'yearly',
    })
  })

  it('sends free customers through checkout with the plan they picked', async () => {
    getOverview.mockResolvedValue(freeOverview)

    const wrapper = mountBillingSettings()
    await flushPromises()

    // With no plan to manage, the picker is the screen.
    expect(wrapper.find('[data-testid="billing-plan-picker"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('חינמי')
    expect(wrapper.find('[data-testid="billing-usage-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="billing-transactions-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="billing-cancel-action"]').exists()).toBe(false)

    await wrapper.get('[data-testid="billing-plan-select-basic"]').trigger('click')

    expect(changePlan).not.toHaveBeenCalled()
    expect(openSubscriptionModal).toHaveBeenCalledWith({
      modal_title: 'בחירת מסלול',
      plan: 'basic',
      yearly: true,
      sourceSurface: 'billing_settings',
      gate: 'billing_settings',
    })
  })

  it('keeps billing history reachable for returning free customers', async () => {
    getOverview.mockResolvedValue(returningFreeOverview)

    const wrapper = mountBillingSettings()
    await flushPromises()

    expect(wrapper.find('[data-testid="billing-manage-action"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="billing-plan-action"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="billing-status-notice"]').text()).toContain('המנוי הסתיים')
  })

  it('routes granted plans to support instead of a swap the API would reject', async () => {
    getOverview.mockResolvedValue(grantOverview)

    const wrapper = mountBillingSettings()
    await flushPromises()

    expect(wrapper.get('[data-testid="billing-price-line"]').text()).toContain('מסלול הטבה')
    expect(wrapper.find('[data-testid="billing-cancel-action"]').exists()).toBe(false)

    // Support is the *only* route offered: a picker here would either dead-end
    // or sell a granted customer the plan they already have.
    expect(wrapper.find('[data-testid="billing-plan-action"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="billing-plan-picker"]').exists()).toBe(false)

    await wrapper.get('[data-testid="billing-support-action"]').trigger('click')
    expect(contactSales).toHaveBeenCalledOnce()
  })

  it('lands a pricing deep link on the plan and cadence that was clicked', async () => {
    // The exact shape of the CTA link: /home?ref=pricing_lite&plan=lite&yearly=true&user-settings=billing
    useRouteMock.mockReturnValue({ query: { plan: 'lite', yearly: 'true' } })

    const wrapper = mountBillingSettings()
    await flushPromises()

    const picker = wrapper.get('[data-testid="billing-plan-picker"]')
    expect(picker.get('[data-testid="billing-interval-yearly"]').attributes('aria-pressed')).toBe('true')
    expect(picker.get('[data-testid="billing-plan-card-lite"]').text()).toContain('המסלול שבחרתם')

    // Highlighting is all a URL may do: the swap still needs a real click.
    expect(changePlan).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="billing-plan-change-dialog"]').exists()).toBe(false)

    // The intent is consumed so a later refresh cannot re-open the picker.
    expect(routerReplace).toHaveBeenCalledWith({ query: {} })
  })

  it('ignores a deep link that names a plan we do not sell', async () => {
    useRouteMock.mockReturnValue({ query: { plan: 'enterprise', yearly: 'true' } })

    const wrapper = mountBillingSettings()
    await flushPromises()

    expect(wrapper.find('[data-testid="billing-plan-picker"]').exists()).toBe(false)
  })

  it('sends a legacy Paddle subscriber to support rather than to a second checkout', async () => {
    getOverview.mockResolvedValue(legacyPaidOverview)

    const wrapper = mountBillingSettings()
    await flushPromises()

    // Buying again would leave them paying for two subscriptions at once.
    expect(wrapper.find('[data-testid="billing-plan-action"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="billing-plan-picker"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="billing-support-action"]').exists()).toBe(true)
    // Leaving is still self-serve for them.
    expect(wrapper.find('[data-testid="billing-cancel-action"]').exists()).toBe(true)
  })

  it('never opens the plan picker for a lifetime license', async () => {
    getOverview.mockResolvedValue(licenseOverview)

    const wrapper = mountBillingSettings()
    await flushPromises()

    expect(wrapper.get('[data-testid="billing-price-line"]').text()).toContain('רישיון לכל החיים')
    expect(wrapper.find('[data-testid="billing-plan-picker"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="billing-plan-action"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="billing-support-action"]').exists()).toBe(true)
  })

  it('downloads an invoice through a pre-opened tab', async () => {
    const invoiceWindow = {
      opener: {} as unknown,
      document: { title: '' },
      location: { replace: vi.fn() },
      close: vi.fn(),
    }
    vi.spyOn(window, 'open').mockReturnValue(invoiceWindow as unknown as Window)

    const wrapper = mountBillingSettings()
    await flushPromises()

    await wrapper.get(`[data-testid="billing-invoice-${paidOverview.transactions[0].id}"]`).trigger('click')
    await flushPromises()

    expect(getTransactionInvoice).toHaveBeenCalledWith(paidOverview.transactions[0].id)
    expect(invoiceWindow.location.replace).toHaveBeenCalledWith(
      'https://invoice-service.paddle.com/invoice.pdf',
    )
  })

  it('closes the pending tab and reports an invoice download failure', async () => {
    const invoiceWindow = {
      opener: {} as unknown,
      document: { title: '' },
      location: { replace: vi.fn() },
      close: vi.fn(),
    }
    vi.spyOn(window, 'open').mockReturnValue(invoiceWindow as unknown as Window)
    getTransactionInvoice.mockRejectedValueOnce({
      data: { message: 'החשבונית אינה זמינה כרגע.' },
    })

    const wrapper = mountBillingSettings()
    await flushPromises()
    await wrapper.get(`[data-testid="billing-invoice-${paidOverview.transactions[0].id}"]`).trigger('click')
    await flushPromises()

    expect(invoiceWindow.close).toHaveBeenCalledOnce()
    expect(invoiceWindow.location.replace).not.toHaveBeenCalled()
    expect(alertError).toHaveBeenCalledWith('החשבונית אינה זמינה כרגע.')
  })

  it('refuses an unsafe invoice URL even if the API response is malformed', async () => {
    const invoiceWindow = {
      opener: {} as unknown,
      document: { title: '' },
      location: { replace: vi.fn() },
      close: vi.fn(),
    }
    vi.spyOn(window, 'open').mockReturnValue(invoiceWindow as unknown as Window)
    getTransactionInvoice.mockResolvedValueOnce({
      invoice_url: 'javascript:alert(document.cookie)',
    })

    const wrapper = mountBillingSettings()
    await flushPromises()
    await wrapper.get(`[data-testid="billing-invoice-${paidOverview.transactions[0].id}"]`).trigger('click')
    await flushPromises()

    expect(invoiceWindow.close).toHaveBeenCalledOnce()
    expect(invoiceWindow.location.replace).not.toHaveBeenCalled()
    expect(alertError).toHaveBeenCalledWith('לא הצלחנו להוריד את החשבונית. נסו שוב בעוד רגע.')
  })

  it('shows a contextual error and retries the overview request', async () => {
    getOverview.mockRejectedValueOnce({
      data: { message: 'החיוב אינו זמין כרגע.' },
    })

    const wrapper = mountBillingSettings()
    await flushPromises()

    expect(wrapper.get('[data-testid="billing-error"]').text()).toContain('החיוב אינו זמין כרגע.')

    getOverview.mockResolvedValueOnce(freeOverview)
    await wrapper.get('[data-testid="billing-retry"]').trigger('click')
    await flushPromises()

    expect(getOverview).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="billing-error"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('המסלול הנוכחי')
  })

  it('keeps lifetime-license management visible when the overview request fails', async () => {
    userRef.value = {
      active_license: {
        meta: { tier: 1 },
      },
    }
    getOverview.mockRejectedValueOnce({
      data: { message: 'החיוב אינו זמין כרגע.' },
    })

    const wrapper = mountBillingSettings()
    await flushPromises()

    expect(wrapper.find('[data-testid="billing-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="appsumo-billing"]').exists()).toBe(true)
  })
})
