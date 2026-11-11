// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useState } from '#app'
import { translateWith } from '../support/i18n'

/**
 * The end of the signature-form trial, in the app.
 *
 * In its last days the trial says what the author used, what Free allows and
 * that signers are turned away once that is used up; after it lapses, it says
 * once that the account is on Free. Its checkout opens on the plan that fits
 * the trial's pace, like the reminder email, not on the plan that was tried.
 */
enableAutoUnmount(afterEach)

const state = vi.hoisted(() => ({
  dismissEnded: vi.fn(),
  logEvent: vi.fn(),
  openSubscriptionModal: vi.fn(),
  cookies: new Map<string, { value: unknown }>(),
}))

vi.mock('~/api/auth', () => ({
  authApi: {
    user: { get: vi.fn() },
    planTrial: { start: vi.fn(), dismissOffer: vi.fn(), dismissEnded: state.dismissEnded },
  },
}))
vi.mock('@tanstack/vue-query', async original => ({
  ...await original<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => ({ setQueryData: vi.fn(), invalidateQueries: vi.fn() }),
}))

const workspace = ref<Record<string, unknown> | null>(null)
const billingEnabled = ref(true)
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (key: string, fallback: unknown) => (key === 'billing.enabled' ? billingEnabled : ref(fallback)),
}))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: state.logEvent }))
mockNuxtImport('useAppModals', () => () => ({ openSubscriptionModal: state.openSubscriptionModal }))
mockNuxtImport('useCookie', () => (name: string, options?: { default?: () => unknown }) => {
  if (!state.cookies.has(name)) state.cookies.set(name, ref(options?.default?.() ?? null))
  return state.cookies.get(name)
})

const store = reactive({
  user: null as Record<string, unknown> | null,
  updateUser(user: Record<string, unknown>) {
    store.user = user
  },
})

const he = (key: string, params?: Record<string, unknown> | number, plural?: number) => translateWith(
  'he',
  key,
  plural !== undefined && typeof params === 'object' ? { count: plural, ...params } : params,
)

vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: he, locale: ref('he') }),
}))
vi.stubGlobal('useI18n', () => ({ t: he, locale: ref('he') }))
vi.stubGlobal('useAuthStore', () => store)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import PlanTrialNotice from '../../components/dashboard/PlanTrialNotice.vue'

const stubs = {
  UIcon: true,
  UButton: {
    props: ['label', 'ariaLabel'],
    emits: ['click'],
    template: '<button :data-testid="$attrs[\'data-testid\']" :aria-label="$attrs[\'aria-label\']" @click="$emit(\'click\')">{{ label }}</button>',
  },
}

const ENDS_AT = '2026-10-17T09:00:00+00:00'

function endingGrant(overrides = {}) {
  return {
    source: 'trial',
    tier: 'basic',
    days_left: 3,
    ends_at: ENDS_AT,
    ending_soon: true,
    free_signed: 5,
    usage: { signed: 4, responses: 6, free_signed: 5, checkout_tier: 'lite', checkout_signed: 25 },
    ...overrides,
  }
}

function endedNotice(overrides = {}) {
  return {
    offer_id: 42,
    tier: 'basic',
    ended_at: ENDS_AT,
    free_signed: 5,
    usage: { signed: 4, responses: 6, free_signed: 5, checkout_tier: 'lite', checkout_signed: 25 },
    ...overrides,
  }
}

function mountNotice() {
  return mount(PlanTrialNotice, { global: { stubs } })
}

beforeEach(() => {
  vi.clearAllMocks()
  state.cookies.clear()
  billingEnabled.value = true
  store.user = { id: 1, plan_tier: 'basic', active_plan_grant: endingGrant(), plan_trial_ended: null }
  workspace.value = { id: 7, is_admin: true, plan_tier: 'basic' }
})

describe('PlanTrialNotice, while the trial is ending', () => {
  it('says what was used, what Free allows and that signing stops at the cap', () => {
    const wrapper = mountNotice()
    const notice = wrapper.get('[data-testid="plan-trial-notice-ending"]')

    expect(wrapper.get('[data-testid="plan-trial-notice-title"]').text()).toBe('ניסיון בייסיק מסתיים בעוד 3 ימים')
    const consequence = wrapper.get('[data-testid="plan-trial-notice-consequence"]').text()
    // Two sentences, with the space between them.
    expect(consequence).toMatch(/^בתקופת הניסיון נאספו 4 מסמכים חתומים\. ב-\d+ באוקטובר 2026 החשבון חוזר לחינמי, שבו כלולים 5 מסמכים חתומים בחודש\./)
    expect(consequence).toContain('אי אפשר לחתום על הטפסים שלכם עד החודש הבא')
    expect(notice.text()).toContain('שאלות העלאת קבצים יפסיקו לקבל קבצים')
    expect(wrapper.get('[data-testid="plan-trial-notice-fit"]').text()).toBe('לקצב הזה מתאים לייט, עם 25 מסמכים חתומים בחודש.')
  })

  it('says "tomorrow" on the last day', () => {
    store.user!.active_plan_grant = endingGrant({ days_left: 1 })
    expect(mountNotice().get('[data-testid="plan-trial-notice-title"]').text()).toBe('ניסיון בייסיק מסתיים מחר')
  })

  it('opens checkout on the plan that fits the trial, not the plan tried', async () => {
    const wrapper = mountNotice()
    const cta = wrapper.get('[data-testid="plan-trial-notice-cta"]')
    expect(cta.text()).toBe('מעבר למנוי לייט')

    await cta.trigger('click')

    expect(state.openSubscriptionModal).toHaveBeenCalledWith({ plan: 'lite', yearly: true, modal_title: 'מעבר למנוי לייט' })
    expect(state.logEvent).toHaveBeenCalledWith('plan_trial_notice_cta_click', { phase: 'ending', plan: 'lite' })
  })

  it('without activity, skips the used line and offers the plan tried', async () => {
    store.user!.active_plan_grant = endingGrant({ usage: null })
    const wrapper = mountNotice()

    const consequence = wrapper.get('[data-testid="plan-trial-notice-consequence"]').text()
    expect(consequence).not.toContain('בתקופת הניסיון')
    expect(consequence).toMatch(/^ב-\d+ באוקטובר 2026 החשבון חוזר לחינמי/)
    expect(wrapper.find('[data-testid="plan-trial-notice-fit"]').exists()).toBe(false)

    await wrapper.get('[data-testid="plan-trial-notice-cta"]').trigger('click')
    expect(state.openSubscriptionModal).toHaveBeenCalledWith({ plan: 'basic', yearly: true, modal_title: 'מעבר למנוי בייסיק' })
  })

  it('stays closed for this trial once dismissed, and comes back for another', async () => {
    const wrapper = mountNotice()
    await wrapper.get('[data-testid="plan-trial-notice-dismiss"]').trigger('click')

    expect(wrapper.find('[data-testid="plan-trial-notice-ending"]').exists()).toBe(false)
    expect(state.cookies.get('plan_trial_notice_dismissed')!.value).toBe(`ending:${ENDS_AT}`)
    wrapper.unmount()

    expect(mountNotice().find('[data-testid="plan-trial-notice-ending"]').exists()).toBe(false)

    store.user!.active_plan_grant = endingGrant({ ends_at: '2027-02-01T09:00:00+00:00' })
    expect(mountNotice().find('[data-testid="plan-trial-notice-ending"]').exists()).toBe(true)
  })

  it('tells the sidebar it is on screen, so its card does not repeat it', async () => {
    const inline = useState('plan_trial_inline', () => 0)
    const wrapper = mountNotice()
    expect(inline.value).toBe(1)

    await wrapper.get('[data-testid="plan-trial-notice-dismiss"]').trigger('click')
    expect(inline.value).toBe(0)
  })

  it('is not hidden by dismissing the "trial started" banner', () => {
    state.cookies.set('plan_gift_banner_dismissed', ref(ENDS_AT))
    expect(mountNotice().find('[data-testid="plan-trial-notice-ending"]').exists()).toBe(true)
  })

  it.each([
    ['earlier in the trial', () => { store.user!.active_plan_grant = endingGrant({ ending_soon: false, days_left: 9, usage: null }) }],
    ['a staff gift', () => { store.user!.active_plan_grant = endingGrant({ source: 'admin' }) }],
    ['a teammate', () => { workspace.value = { id: 7, is_admin: false, plan_tier: 'basic' } }],
    ['a co-admin whose workspace runs on its owner\'s plan', () => { workspace.value = { id: 7, is_admin: true, is_quota_owner: false, plan_tier: 'basic' } }],
    ['a workspace on another plan', () => { workspace.value = { id: 8, is_admin: true, plan_tier: 'pro' } }],
  ])('stays out of the way for %s', (_label, arrange) => {
    arrange()
    expect(mountNotice().find('section').exists()).toBe(false)
  })

  it('leaves out the checkout button when billing is off', () => {
    billingEnabled.value = false
    const wrapper = mountNotice()
    expect(wrapper.find('[data-testid="plan-trial-notice-ending"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="plan-trial-notice-cta"]').exists()).toBe(false)
  })

  it('spares an account without signature forms the signing cap, and names its long forms', () => {
    store.user!.active_plan_grant = endingGrant({
      collects_signatures: false,
      long_forms: 2,
      free_fields: 30,
      usage: { signed: 0, responses: 12, free_signed: 5, checkout_tier: 'lite', checkout_signed: 25 },
    })
    const wrapper = mountNotice()
    const consequence = wrapper.get('[data-testid="plan-trial-notice-consequence"]').text()

    expect(consequence).toMatch(/^ב-\d+ באוקטובר 2026 החשבון חוזר לחינמי, ומה שנפתח בניסיון נסגר\./)
    expect(consequence).not.toContain('מסמכים חתומים')
    expect(consequence).toContain('2 טפסים שלכם כוללים יותר מ-30 שאלות. הם יישארו מפורסמים וימשיכו לקבל תגובות')
    // No signing pace to fit a plan to; the button still names the plan.
    expect(wrapper.find('[data-testid="plan-trial-notice-fit"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="plan-trial-notice-cta"]').text()).toBe('מעבר למנוי לייט')
  })

  it('names a single long form in the singular', () => {
    store.user!.active_plan_grant = endingGrant({ long_forms: 1, free_fields: 30 })
    const consequence = mountNotice().get('[data-testid="plan-trial-notice-consequence"]').text()

    expect(consequence).toContain('מסמכים חתומים בחודש')
    expect(consequence).toContain('טופס אחד שלכם כולל יותר מ-30 שאלות. הוא יישאר מפורסם')
  })
})

describe('PlanTrialNotice, after the trial ended', () => {
  beforeEach(() => {
    store.user = { id: 1, plan_tier: 'free', active_plan_grant: null, plan_trial_ended: endedNotice() }
    workspace.value = { id: 7, is_admin: true, plan_tier: 'free' }
  })

  it('says the account is on Free and what that means for signing', () => {
    const wrapper = mountNotice()

    expect(wrapper.find('[data-testid="plan-trial-notice-ended"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="plan-trial-notice-title"]').text()).toBe('ניסיון בייסיק הסתיים, והחשבון חזר לחינמי')
    const consequence = wrapper.get('[data-testid="plan-trial-notice-consequence"]').text()
    expect(consequence).toContain('בתקופת הניסיון נאספו 4 מסמכים חתומים.')
    expect(consequence).toContain('במסלול החינמי כלולים 5 מסמכים חתומים בחודש')
    expect(consequence).toContain('אי אפשר לחתום על הטפסים שלכם עד החודש הבא')
    expect(wrapper.text()).toContain('כל הטפסים והתגובות נשמרו.')
    expect(wrapper.get('[data-testid="plan-trial-notice-cta"]').text()).toBe('מעבר למנוי לייט')
  })

  it('says what closed, without the signing cap, to an account without signature forms', () => {
    store.user!.plan_trial_ended = endedNotice({ collects_signatures: false, long_forms: 1, free_fields: 30, usage: null })
    const consequence = mountNotice().get('[data-testid="plan-trial-notice-consequence"]').text()

    expect(consequence).toContain('מה שנפתח בניסיון נסגר, וכל השאר נשאר כמו שהיה.')
    expect(consequence).not.toContain('מסמכים חתומים')
    expect(consequence).toContain('טופס אחד שלכם כולל יותר מ-30 שאלות. הוא נשאר מפורסם וממשיך לקבל תגובות')
  })

  it('compares plans when the trial saw no use', async () => {
    store.user!.plan_trial_ended = endedNotice({ usage: null })
    const wrapper = mountNotice()

    expect(wrapper.get('[data-testid="plan-trial-notice-consequence"]').text()).not.toContain('בתקופת הניסיון')
    const cta = wrapper.get('[data-testid="plan-trial-notice-cta"]')
    expect(cta.text()).toBe('השוואת מסלולים')
    await cta.trigger('click')
    expect(state.openSubscriptionModal).toHaveBeenCalledWith({})
  })

  it('is dismissed on the account, once', async () => {
    const withoutNotice = { ...store.user, plan_trial_ended: null }
    state.dismissEnded.mockResolvedValue({ user: withoutNotice })
    const wrapper = mountNotice()

    await wrapper.get('[data-testid="plan-trial-notice-dismiss"]').trigger('click')
    expect(wrapper.find('section').exists()).toBe(false)
    await flushPromises()

    expect(state.dismissEnded).toHaveBeenCalledTimes(1)
    expect(store.user!.plan_trial_ended).toBeNull()
  })

  it('stays hidden locally when the dismissal fails', async () => {
    state.dismissEnded.mockRejectedValue(new Error('offline'))
    const wrapper = mountNotice()

    await wrapper.get('[data-testid="plan-trial-notice-dismiss"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('section').exists()).toBe(false)
  })

  it('is for the workspaces the account runs on Free', () => {
    workspace.value = { id: 9, is_admin: false, plan_tier: 'free' }
    expect(mountNotice().find('section').exists()).toBe(false)

    workspace.value = { id: 10, is_admin: true, plan_tier: 'pro' }
    expect(mountNotice().find('section').exists()).toBe(false)
  })
})
