// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { translateWith } from '../support/i18n'

/**
 * The no-card trial at a plan wall: a quiet row under the paid plans in the
 * upgrade dialog, only when starting it would open the wall that was hit, and
 * only for a Free account that has built a form.
 */
enableAutoUnmount(afterEach)

const state = vi.hoisted(() => ({
  start: vi.fn(),
  getUser: vi.fn(),
  logEvent: vi.fn(),
  setQueryData: vi.fn(),
  invalidateQueries: vi.fn(),
}))

vi.mock('~/api/auth', () => ({
  authApi: {
    user: { get: state.getUser },
    planTrial: { start: state.start, dismissOffer: vi.fn(), dismissEnded: vi.fn() },
  },
}))
vi.mock('@tanstack/vue-query', async original => ({
  ...await original<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => ({ setQueryData: state.setQueryData, invalidateQueries: state.invalidateQueries }),
}))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: state.logEvent }))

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
import PlanTrialGateOffer from '../../components/pages/pricing/PlanTrialGateOffer.vue'
import { trialCoversWall } from '../../composables/usePlanTrialOffer'

const stubs = {
  UIcon: true,
  UButton: {
    props: ['label', 'loading', 'disabled'],
    emits: ['click'],
    template: '<button :data-testid="$attrs[\'data-testid\']" :disabled="disabled || loading" @click="$emit(\'click\')">{{ label }}</button>',
  },
}

const ENDS_AT = '2026-10-17T09:00:00+00:00'
const freeAdmin = { id: 7, is_admin: true, plan_tier: 'free' }

function offer(overrides = {}) {
  return {
    eligible: true,
    tier: 'basic',
    days: 14,
    reasons: [],
    withheld: ['bulk_send', 'phone_delivery', 'team_invites'],
    has_signature_form: false,
    has_form: true,
    dismissed_at: null,
    ends_at_if_started: ENDS_AT,
    ...overrides,
  }
}

const trialUser = {
  id: 1,
  plan_tier: 'basic',
  plan_trial_offer: null,
  active_plan_grant: { source: 'trial', tier: 'basic', days_left: 14, ends_at: ENDS_AT, free_signed: 5 },
}

function mountGate(props: Record<string, unknown> = {}) {
  return mount(PlanTrialGateOffer, {
    props: { scenario: 'remove_branding', workspace: freeAdmin, ...props },
    global: { stubs },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  store.user = { id: 1, plan_tier: 'free', plan_trial_offer: offer(), active_plan_grant: null }
})

describe('which walls the trial opens', () => {
  it.each([
    ['remove_branding', null],
    ['file_upload', null],
    ['signed_submissions', null],
    ['fields_per_form', null],
    ['analytics', null],
    ['custom_domain', null],
    [null, null],
    [null, 'basic'],
  ])('offers it for %s (plan %s), which Basic lifts', (scenario, plan) => {
    expect(trialCoversWall({ tier: 'basic', scenario, plan })).toBe(true)
  })

  it.each([
    ['bulk_send', 'held back until someone pays'],
    ['phone_delivery', 'held back until someone pays'],
    ['messaging_credits', 'held back until someone pays'],
    ['team_seats', 'held back until someone pays'],
    ['team_invites', 'held back until someone pays'],
    ['included_seats', 'held back until someone pays'],
    ['workspaces', 'an account limit, not a workspace plan'],
    ['sso', 'above every self-serve plan'],
    ['custom_code', 'above the trial\'s plan'],
    ['signing_steps', 'above the trial\'s plan'],
    ['ai_generation', 'not a plan wall'],
  ])('keeps quiet for %s: %s', (scenario) => {
    expect(trialCoversWall({ tier: 'basic', scenario })).toBe(false)
  })

  it('keeps quiet for a plan above the trial, and without a trial at all', () => {
    expect(trialCoversWall({ tier: 'basic', plan: 'pro' })).toBe(false)
    expect(trialCoversWall({ tier: null, scenario: 'remove_branding' })).toBe(false)
  })
})

describe('the trial row in the upgrade dialog', () => {
  it('says plainly what it is: the plan, how long, no card, and when it ends', () => {
    const wrapper = mountGate()
    const row = wrapper.get('[data-testid="plan-trial-gate-offer"]')

    expect(row.find('h2').text()).toBe('רוצים לנסות קודם? בייסיק בחינם ל-14 ימים, בלי כרטיס אשראי')
    expect(row.text()).toContain('החשבון חוזר לחינמי מעצמו, ואין מה לבטל.')
    expect(wrapper.get('[data-testid="plan-trial-gate-start"]').text()).toBe('הפעלת הניסיון בחינם')
    expect(state.logEvent).toHaveBeenCalledWith('plan_trial_offer_shown', {
      tier: 'basic',
      scenario: 'remove_branding',
      surface: 'plan_gate',
    })
  })

  it('still shows after "not now": the person asked for this plan just now', () => {
    store.user!.plan_trial_offer = offer({ dismissed_at: '2026-10-03' })
    expect(mountGate().find('[data-testid="plan-trial-gate-offer"]').exists()).toBe(true)
  })

  it('starts the trial in place and tells the dialog', async () => {
    state.start.mockResolvedValue({ started: true, user: trialUser })
    const wrapper = mountGate()

    await wrapper.get('[data-testid="plan-trial-gate-start"]').trigger('click')
    await flushPromises()

    expect(state.start).toHaveBeenCalledWith({ surface: 'plan_gate', form_id: null })
    expect(wrapper.emitted('accepted')).toHaveLength(1)
    expect(state.logEvent).toHaveBeenCalledWith('plan_trial_offer_accepted', expect.objectContaining({
      surface: 'plan_gate',
      scenario: 'remove_branding',
    }))
  })

  it('says why, where it was clicked, when the trial cannot start', async () => {
    state.start.mockRejectedValue({
      data: {
        message: 'תקופת הניסיון מיועדת לחשבון במסלול החינמי שכבר יצר טופס, פעם אחת לכל חשבון.',
        user: { ...store.user, plan_trial_offer: null },
      },
    })
    const wrapper = mountGate()

    await wrapper.get('[data-testid="plan-trial-gate-start"]').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('accepted')).toBeUndefined()
    expect(wrapper.get('[data-testid="plan-trial-gate-offer"] h2').text()).toContain('בייסיק בחינם ל-14 ימים')
    expect(wrapper.get('[data-testid="plan-trial-gate-error"]').text()).toContain('שכבר יצר טופס')
    // Nothing left to start.
    expect(wrapper.find('[data-testid="plan-trial-gate-start"]').exists()).toBe(false)
  })

  it.each([
    ['a wall the trial leaves standing', { scenario: 'bulk_send' }],
    ['a workspace this person does not run', { workspace: { ...freeAdmin, is_admin: false } }],
    ['a workspace that already pays', { workspace: { ...freeAdmin, plan_tier: 'lite' } }],
    ['no workspace in context', { workspace: null }],
  ])('stays out of the way for %s', (_, props) => {
    expect(mountGate(props).find('[data-testid="plan-trial-gate-offer"]').exists()).toBe(false)
    expect(state.logEvent).not.toHaveBeenCalledWith('plan_trial_offer_shown', expect.anything())
  })

  it('stays out of the way once the trial was had, or for an account that pays', () => {
    store.user = { id: 1, plan_tier: 'free', plan_trial_offer: null, active_plan_grant: null }
    expect(mountGate().find('[data-testid="plan-trial-gate-offer"]').exists()).toBe(false)
  })

  it('asks once more for a first form built since the page loaded, then offers', async () => {
    store.user!.plan_trial_offer = offer({ has_form: false })
    state.getUser.mockResolvedValue({ ...store.user, plan_trial_offer: offer({ has_form: true }) })
    const wrapper = mountGate({ scenario: 'file_upload' })

    expect(wrapper.find('[data-testid="plan-trial-gate-offer"]').exists()).toBe(false)
    await flushPromises()

    expect(state.getUser).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-testid="plan-trial-gate-offer"]').exists()).toBe(true)
    // A quiet refresh: no workspace refetch for it.
    expect(state.invalidateQueries).not.toHaveBeenCalled()
  })
})
