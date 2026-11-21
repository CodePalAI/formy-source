// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { ref, computed, nextTick } from 'vue'
import { translateWith, type Locale } from '../support/i18n'

enableAutoUnmount(afterEach)

/**
 * `InviteUser.vue` — the seat-charge notice.
 *
 * This notice previously hardcoded "₪19/month (₪15 yearly)", two ladders out
 * of date, and told every inviter they would be billed even though seats are
 * charged per account and only beyond the plan's bundle. It now interpolates
 * the live plan matrix, so the failure mode moved: a renamed or missing
 * placeholder would render a literal `{monthly}` at the exact moment someone
 * commits to a seat.
 *
 * The suite's usual `t: (key) => key` stub cannot catch that, so this spec
 * drives the real Hebrew and English catalogues through the shared interpolator.
 */

const localeRef = ref<Locale>('he')
const translate = (key: string, named?: Record<string, unknown>) =>
  translateWith(localeRef.value, key, named)

const includedSeatsRef = ref<number | null>(3)
const seatPriceRef = ref({ monthly: 29, yearly: 25 })
const canInviteRef = ref(true)
const minimumPlanFamilyRef = ref('basic')
const billingEnabledRef = ref(true)
const userRef = ref<{ active_license: unknown }>({ active_license: null })
const accountSeatUsageRef = ref<{ used: number, included: number | null } | null | undefined>()
const seatMembersRef = ref<unknown[] | undefined>([])
const seatInvitesRef = ref<unknown[] | undefined>([])

type InviteGateOptions = {
  scenario: string
  modalTitle: () => string
  modalDescription: () => string
}

const requestUpgrade = vi.fn()
const planFeatureGate = vi.fn((_feature: string, _options: InviteGateOptions) => ({
  isAllowed: canInviteRef,
  minimumPlanLabel: computed(() => translate(`plan_limits.plan_labels.${minimumPlanFamilyRef.value}`)),
  requestUpgrade,
}))

beforeEach(() => {
  localeRef.value = 'he'
  minimumPlanFamilyRef.value = 'basic'
  requestUpgrade.mockClear()
  planFeatureGate.mockClear()
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: localeRef }))
})

afterEach(() => vi.unstubAllGlobals())

// These are real modules, so Nuxt auto-import resolves them rather than
// falling through to globals — they have to be mocked by path.
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: userRef }) }),
}))
vi.mock('~/composables/query/useWorkspaceUsers', () => ({
  useWorkspaceUsers: () => ({
    addUser: () => ({ isPending: ref(false), mutate: vi.fn() }),
    users: () => ({ data: seatMembersRef }),
    invites: () => ({ data: seatInvitesRef }),
  }),
}))
vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ isEnabled: false, openHelpdeskArticle: vi.fn() }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({
    currentId: ref('ws-1'),
    current: computed(() => ({
      id: 'ws-1',
      is_admin: true,
      account_seat_usage: accountSeatUsageRef.value,
    })),
  }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn() }),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openUserSettings: vi.fn() }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: () => billingEnabledRef.value,
  useFeatureFlagRef: () => billingEnabledRef,
}))
vi.mock('~/composables/usePlanFeatureGate', () => ({
  usePlanFeatureGate: (feature: string, options: InviteGateOptions) => planFeatureGate(feature, options),
}))
vi.mock('~/composables/useWorkspaceAbilities', () => ({
  useWorkspaceAbilities: () => ({
    limit: (key: string) => (key === 'included_seats' ? includedSeatsRef.value : null),
  }),
}))
vi.mock('~/composables/usePlanMatrix', () => ({
  usePlanMatrix: () => ({
    extraSeatPrice: computed(() => seatPriceRef.value),
    currencySymbol: computed(() => '₪'),
  }),
}))
vi.mock('~/composables/useForm', () => ({
  useForm: (fields: Record<string, unknown>) => ({ ...fields, errors: {}, busy: false, reset: vi.fn() }),
}))

const stubs = {
  ProTag: true,
  UModal: { template: '<div><slot name="header" /><slot name="body" /></div>' },
  UAlert: {
    props: ['title', 'description', 'actions'],
    template: '<div class="alert"><span class="alert-title">{{ title }}</span>'
      + '<span class="alert-desc">{{ description }}</span><slot name="description" />'
      + '<button v-for="action in actions" :key="action.label" type="button" class="alert-action"'
      + ' @click="action.onClick">{{ action.label }}</button></div>',
  },
  UButton: { template: '<button><slot /></button>' },
  NuxtLink: { template: '<a><slot /></a>' },
  VForm: { template: '<form><slot /></form>' },
  TextInput: { template: '<input />' },
  FlatSelectInput: { props: ['options'], template: '<select />' },
}

async function renderModal() {
  const InviteUser = (await import('../../components/workspaces/settings/InviteUser.vue')).default
  return mount(InviteUser, { props: { modelValue: true }, global: { stubs } })
}

describe('InviteUser seat-charge notice', () => {
  beforeEach(() => {
    includedSeatsRef.value = 3
    seatPriceRef.value = { monthly: 29, yearly: 25 }
    canInviteRef.value = true
    billingEnabledRef.value = true
    userRef.value = { active_license: null }
    accountSeatUsageRef.value = { used: 3, included: 3 }
    // Default to a workspace that has already used its bundle, so the existing
    // cases keep exercising the charge headline they were written against.
    seatMembersRef.value = [{ id: 1 }, { id: 2 }, { id: 3 }]
    seatInvitesRef.value = []
  })

  it('quotes the live seat price rather than a literal placeholder', async () => {
    const wrapper = await renderModal()
    const text = wrapper.text()

    expect(text).toContain('₪29')
    expect(text).toContain('₪25')
    expect(text).toContain('3')
    // The regression this file exists for: an unresolved token reaching a user.
    expect(text).not.toMatch(/\{(included|monthly|yearly)\}/)
  })

  it('follows the matrix when the ladder moves', async () => {
    seatPriceRef.value = { monthly: 44, yearly: 39 }
    includedSeatsRef.value = 10
    accountSeatUsageRef.value = { used: 3, included: 10 }
    const text = (await renderModal()).text()

    expect(text).toContain('₪44')
    expect(text).toContain('₪39')
    expect(text).not.toContain('₪29')
  })

  it('stays silent about charges on unlimited-seat plans', async () => {
    includedSeatsRef.value = null
    accountSeatUsageRef.value = { used: 3, included: null }
    const text = (await renderModal()).text()

    expect(text).not.toContain('₪')
    // ...without falling through to the "upgrade to invite" alert.
    expect(text).not.toContain(translate('workspaces.invite_user.plan_required_title', { plan: 'בייסיק' }))
  })

  it.each([
    {
      locale: 'he',
      title: 'נדרש מנוי בייסיק',
      cta: 'שדרגו לבייסיק',
      upgradeDescription: 'שדרגו לבייסיק כדי להזמין חברי צוות לסביבת העבודה.',
    },
    {
      locale: 'en',
      title: 'Basic plan required',
      cta: 'Upgrade to Basic',
      upgradeDescription: 'Upgrade to Basic to invite teammates to your workspace.',
    },
  ] satisfies { locale: Locale, title: string, cta: string, upgradeDescription: string }[])(
    'keeps Lite invitations visible and inert and offers Basic in $locale',
    async ({ locale, title, cta, upgradeDescription }) => {
      localeRef.value = locale
      canInviteRef.value = false
      includedSeatsRef.value = 1
      seatMembersRef.value = [{ id: 1 }]
      const wrapper = await renderModal()

      expect(wrapper.get('.alert-title').text()).toBe(title)
      expect(wrapper.get('.alert-action').text()).toBe(cta)
      expect(wrapper.text()).not.toMatch(/Pro|פרו|\{plan\}/)
      expect(wrapper.text()).not.toContain('₪29')
      expect(wrapper.get('[inert]').find('input').exists()).toBe(true)
      expect(wrapper.get('[inert]').find('select').exists()).toBe(true)
      expect(wrapper.get('input').attributes('disabled')).toBeUndefined()
      expect(wrapper.get('select').attributes('disabled')).toBeUndefined()
      expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined()

      await wrapper.get('.alert-action').trigger('click')

      expect(requestUpgrade).toHaveBeenCalledOnce()
      expect(planFeatureGate).toHaveBeenCalledWith('team_invites', expect.objectContaining({
        scenario: 'team_seats',
      }))
      expect(planFeatureGate.mock.calls[0][1].modalDescription()).toBe(upgradeDescription)
    },
  )

  it('keeps the invitation and upgrade copy reactive to the gate minimum plan', async () => {
    canInviteRef.value = false
    const wrapper = await renderModal()
    expect(wrapper.get('.alert-title').text()).toBe('נדרש מנוי בייסיק')

    minimumPlanFamilyRef.value = 'pro'
    await nextTick()

    expect(wrapper.get('.alert-title').text()).toBe('נדרש מנוי פרו')
    expect(wrapper.get('.alert-action').text()).toBe('שדרגו לפרו')
    expect(planFeatureGate.mock.calls[0][1].modalDescription())
      .toBe('שדרגו לפרו כדי להזמין חברי צוות לסביבת העבודה.')
  })

  it('hides the charge notice for licensed self-hosted installs', async () => {
    userRef.value = { active_license: { id: 'lic-1' } }
    accountSeatUsageRef.value = null
    const text = (await renderModal()).text()

    expect(text).not.toContain('₪29')
  })

  it('still discloses actual subscription seat billing alongside a lifetime license', async () => {
    userRef.value = { active_license: { id: 'lic-1' } }
    const wrapper = await renderModal()

    expect(wrapper.get('.alert-title').text()).toBe(translate('workspaces.invite_user.billing_notice_title'))
    expect(wrapper.text()).toContain('₪29')
  })
})

/**
 * The headline, as distinct from the price. The body always stated the bundle
 * correctly; the title asserted a charge for every invitation, so a customer
 * inviting their second user on a three-seat plan was told they were about to
 * pay for a seat their subscription already covers.
 */
describe('InviteUser seat-charge headline', () => {
  const chargeTitle = translateWith('he', 'workspaces.invite_user.billing_notice_title')

  beforeEach(() => {
    includedSeatsRef.value = 3
    seatPriceRef.value = { monthly: 29, yearly: 25 }
    canInviteRef.value = true
    billingEnabledRef.value = true
    userRef.value = { active_license: null }
    seatMembersRef.value = []
    seatInvitesRef.value = []
    accountSeatUsageRef.value = { used: 1, included: 3 }
  })

  it('enables Basic invitations with two included seats left after the owner', async () => {
    seatMembersRef.value = [{ id: 1 }]
    const wrapper = await renderModal()
    const text = wrapper.text()

    expect(wrapper.get('.alert-title').text()).toBe('נותרו כרגע 2 מקומות כלולים בחשבון')
    expect(text).not.toContain(chargeTitle)
    expect(wrapper.find('.alert-action').exists()).toBe(false)
    expect(wrapper.get('input').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('select').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined()
    // Two of three seats remain, and the price stays visible for the seat
    // after them — the customer should still know what the ceiling costs.
    expect(text).toContain('₪29')
  })

  it('announces the charge on the seat that leaves the bundle', async () => {
    seatMembersRef.value = [{ id: 1 }, { id: 2 }, { id: 3 }]
    accountSeatUsageRef.value = { used: 3, included: 3 }
    const text = (await renderModal()).text()

    expect(text).toContain(chargeTitle)
  })

  it('does not reserve or bill seats for pending invitations', async () => {
    seatMembersRef.value = [{ id: 1 }, { id: 2 }]
    seatInvitesRef.value = [{ id: 'inv-1' }]
    accountSeatUsageRef.value = { used: 2, included: 3 }
    const wrapper = await renderModal()

    expect(wrapper.get('.alert-title').text()).toBe('נותרו כרגע 1 מקומות כלולים בחשבון')
    expect(wrapper.text()).toContain(translate('workspaces.invite_user.pending_seats_notice'))
    expect(wrapper.text()).not.toContain(chargeTitle)
  })

  it('does not invent a charge or remaining seats when account usage is unavailable', async () => {
    seatMembersRef.value = undefined
    seatInvitesRef.value = undefined
    accountSeatUsageRef.value = undefined
    const wrapper = await renderModal()

    expect(wrapper.get('.alert-title').text()).toBe(translate('workspaces.invite_user.billing_notice_title_unknown'))
    expect(wrapper.text()).not.toContain(chargeTitle)
  })

  it('uses the whole Pro billing account instead of promising nine seats in an empty workspace', async () => {
    includedSeatsRef.value = 10
    seatMembersRef.value = [{ id: 1 }]
    accountSeatUsageRef.value = { used: 10, included: 10 }
    const wrapper = await renderModal()

    expect(wrapper.get('.alert-title').text()).toBe(chargeTitle)
    expect(wrapper.text()).not.toContain('נותרו כרגע 9')
  })

  it('uses the billed bundle rather than a higher workspace entitlement or legacy Unlimited grant', async () => {
    includedSeatsRef.value = null
    accountSeatUsageRef.value = { used: 1, included: 1 }
    const wrapper = await renderModal()

    expect(wrapper.get('.alert-title').text()).toBe(chargeTitle)
    expect(wrapper.text()).toContain('₪29')
  })

  it('does not quote recurring seat charges without a billing subscription', async () => {
    accountSeatUsageRef.value = null
    expect((await renderModal()).find('.alert').exists()).toBe(false)
  })

  it('updates the remaining account seats after a membership change', async () => {
    const wrapper = await renderModal()
    accountSeatUsageRef.value = { used: 3, included: 3 }
    await nextTick()

    expect(wrapper.get('.alert-title').text()).toBe(chargeTitle)
  })

  it('shows the current account allowance in English without guaranteeing a future invitation price', async () => {
    localeRef.value = 'en'
    const wrapper = await renderModal()

    expect(wrapper.get('.alert-title').text()).toBe('2 included account seats available now')
    expect(wrapper.text()).toContain('Pending invitations do not reserve seats.')
    expect(wrapper.text()).not.toContain('This invitation is included')
  })

  it('leaves no unresolved placeholder in the included headline', async () => {
    seatMembersRef.value = [{ id: 1 }]
    const text = (await renderModal()).text()

    expect(text).not.toMatch(/\{remaining\}/)
  })
})
