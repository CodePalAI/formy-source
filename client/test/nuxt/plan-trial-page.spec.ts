// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { translateWith } from '../support/i18n'

/**
 * Where every "try it free" link opens: the sidebar and the signing-quota
 * emails. It reads a fresh account first, so a link from an old email lands
 * on what is true now: the offer, the trial already running, or neither.
 */
enableAutoUnmount(afterEach)

const state = vi.hoisted(() => ({
  getUser: vi.fn(),
  route: { query: {} as Record<string, unknown> },
}))

vi.mock('~/api/auth', () => ({
  authApi: {
    user: { get: state.getUser },
    planTrial: { start: vi.fn(), dismissOffer: vi.fn(), dismissEnded: vi.fn() },
  },
}))
vi.mock('@tanstack/vue-query', async original => ({
  ...await original<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => ({ setQueryData: vi.fn(), invalidateQueries: vi.fn() }),
}))
vi.mock('~/components/dashboard/PlanTrialOfferCard.vue', () => ({
  default: {
    props: { surface: String, ignoreDismissal: Boolean },
    template: '<div data-testid="offer-card" :data-surface="surface" :data-ignore="String(ignoreDismissal)" />',
  },
}))
mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useOpnSeoMeta', () => () => {})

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
import PlanTrialPage from '../../pages/plan-trial.vue'

const stubs = {
  ClientOnly: { template: '<div><slot /></div>' },
  UIcon: true,
  UButton: { props: ['label'], template: '<a>{{ label }}</a>' },
  AppBreadcrumbs: {
    props: ['items'],
    template: '<nav data-testid="crumbs">{{ items.map(item => item.label).join(" › ") }}</nav>',
  },
}

const offer = (overrides = {}) => ({
  eligible: true,
  tier: 'basic',
  days: 14,
  reasons: [],
  withheld: [],
  has_signature_form: true,
  dismissed_at: '2026-10-03T10:00:00+00:00',
  ends_at_if_started: '2026-10-17T09:00:00+00:00',
  ...overrides,
})

async function mountPage(fresh: Record<string, unknown>) {
  state.getUser.mockResolvedValue(fresh)
  const wrapper = mount(PlanTrialPage, { global: { stubs } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  state.route.query = { surface: 'signer_blocked_email' }
  store.user = { id: 1, plan_tier: 'free', plan_trial_offer: null, active_plan_grant: null }
})

describe('the /plan-trial page', () => {
  it('offers the trial from a fresh account, even after "not now", and keeps the surface', async () => {
    const wrapper = await mountPage({ id: 1, plan_tier: 'free', plan_trial_offer: offer(), active_plan_grant: null })

    expect(state.getUser).toHaveBeenCalledTimes(1)
    const card = wrapper.get('[data-testid="offer-card"]')
    expect(card.attributes('data-surface')).toBe('signer_blocked_email')
    expect(card.attributes('data-ignore')).toBe('true')
    // A page an email opens still says where in the dashboard it sits.
    expect(wrapper.get('[data-testid="crumbs"]').text()).toBe('הטפסים שלי › ניסיון חינם')
  })

  it('records an unknown surface as the page itself', async () => {
    state.route.query = { surface: 'somewhere' }
    const wrapper = await mountPage({ id: 1, plan_tier: 'free', plan_trial_offer: offer(), active_plan_grant: null })
    expect(wrapper.get('[data-testid="offer-card"]').attributes('data-surface')).toBe('landing')
  })

  it('says the trial is already running', async () => {
    const wrapper = await mountPage({
      id: 1,
      plan_tier: 'basic',
      plan_trial_offer: null,
      active_plan_grant: { source: 'trial', tier: 'basic', days_left: 9, ends_at: '2026-10-17T09:00:00+00:00' },
    })
    const section = wrapper.get('[data-testid="plan-trial-page-active"]')
    expect(section.text()).toContain('בייסיק')
    expect(wrapper.find('[data-testid="offer-card"]').exists()).toBe(false)
  })

  it('offers the trial for any form the account has built, not only a signature form', async () => {
    const wrapper = await mountPage({
      id: 1,
      plan_tier: 'free',
      plan_trial_offer: offer({ has_signature_form: false, has_form: true }),
      active_plan_grant: null,
    })
    expect(wrapper.find('[data-testid="offer-card"]').exists()).toBe(true)
  })

  it('points to a first form when there is none yet', async () => {
    const wrapper = await mountPage({
      id: 1,
      plan_tier: 'free',
      plan_trial_offer: offer({ has_signature_form: false, has_form: false }),
      active_plan_grant: null,
    })
    const section = wrapper.get('[data-testid="plan-trial-page-no_form"]')
    expect(section.text()).toContain('צרו טופס ראשון, ותקופת הניסיון תחכה לכם כאן.')
    expect(section.text()).toContain('יצירת טופס')
  })

  it('says plainly when the trial is not available', async () => {
    const wrapper = await mountPage({ id: 1, plan_tier: 'lite', plan_trial_offer: null, active_plan_grant: null })
    expect(wrapper.find('[data-testid="plan-trial-page-unavailable"]').exists()).toBe(true)
  })
})
