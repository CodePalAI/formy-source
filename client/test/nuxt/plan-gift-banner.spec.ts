// @vitest-environment nuxt
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'


/**
 * The in-product half of an admin-gifted plan.
 *
 * The offer email and the accept page both live outside the app, so this
 * banner is the only place a user who accepted a gift last week can find out
 * what they are on and when it lapses. Dashboard visits must not replay the
 * acceptance celebration, and the banner must stay dismissed for the same gift.
 */
const { confettiPlay, cookieStore, openSubscriptionModal } = vi.hoisted(() => ({
  confettiPlay: vi.fn(),
  cookieStore: new Map<string, { value: unknown }>(),
  openSubscriptionModal: vi.fn(),
}))

/**
 * Resolves every key except the deliberately missing ones, so the component's
 * "unknown tier" fallback is exercised by the test that wants it rather than
 * by every test that does not.
 */
const MISSING_KEYS = new Set<string>()

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string, params?: Record<string, unknown>) => {
      if (MISSING_KEYS.has(key)) return key
      return params ? `[${key}]:${JSON.stringify(params)}` : `[${key}]`
    },
  }
}

vi.mock('~/composables/useConfetti', () => ({
  useConfetti: () => ({ play: confettiPlay }),
}))

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

vi.stubGlobal('useI18n', i18nStub)

let routeQuery: Record<string, unknown> = {}
let authUser: Record<string, unknown> | null = null

// `useAuthStore` is a Pinia store, not a Nuxt auto-import, so it has to be
// stubbed globally the way the other auth specs do it.
vi.stubGlobal('useAuthStore', () => ({ get user() { return authUser } }))
vi.stubGlobal('useConfetti', () => ({ play: confettiPlay }))
mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
mockNuxtImport('useAppModals', () => () => ({ openSubscriptionModal }))
mockNuxtImport('useCookie', () => (name: string, options?: { default?: () => unknown }) => {
  if (!cookieStore.has(name)) cookieStore.set(name, { value: options?.default?.() ?? null })
  return cookieStore.get(name)
})

// Imported after the mocks above so the SFC picks them up.
// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import PlanGiftBanner from '../../components/dashboard/PlanGiftBanner.vue'

const stubs = {
  UIcon: { props: ['name'], template: '<span class="icon" />' },
  UButton: { template: '<button v-bind="$attrs" @click="$emit(\'click\')"><slot /></button>' },
}

function grant(overrides = {}) {
  return {
    tier: 'basic',
    ends_at: '2026-09-25T00:00:00+00:00',
    days_left: 27,
    accepted_at: '2026-08-25T00:00:00+00:00',
    ...overrides,
  }
}

async function mountBanner() {
  const wrapper = mount(PlanGiftBanner, { global: { stubs } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  cookieStore.clear()
  MISSING_KEYS.clear()
  routeQuery = {}
  authUser = { active_plan_grant: grant() }
})

describe('plan gift banner', () => {
  it('stays out of the way for the overwhelming majority who hold no gift', async () => {
    authUser = { active_plan_grant: null }

    const wrapper = await mountBanner()

    expect(wrapper.find('[data-testid="plan-gift-banner"]').exists()).toBe(false)
    expect(confettiPlay).not.toHaveBeenCalled()
  })

  it('names the gifted plan and when it ends', async () => {
    const wrapper = await mountBanner()

    expect(wrapper.find('[data-testid="plan-gift-banner"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="plan-gift-banner-title"]').text())
      .toContain('[pricing.plans.tiers.basic.name]')
    expect(wrapper.find('[data-testid="plan-gift-banner-description"]').text())
      .toContain('27')
  })

  it('shows the raw tier rather than a translation key when the plan is unknown', async () => {
    // A tier added on the server before the client catalogue caught up.
    MISSING_KEYS.add('pricing.plans.tiers.platinum.name')
    authUser = { active_plan_grant: grant({ tier: 'platinum' }) }

    const wrapper = await mountBanner()

    const title = wrapper.find('[data-testid="plan-gift-banner-title"]').text()
    expect(title).toContain('platinum')
    expect(title).not.toContain('pricing.plans.tiers')
  })

  it('shows the gift without confetti on first and repeat dashboard visits', async () => {
    const first = await mountBanner()
    expect(first.find('[data-testid="plan-gift-banner"]').exists()).toBe(true)
    first.unmount()

    const second = await mountBanner()
    expect(second.find('[data-testid="plan-gift-banner"]').exists()).toBe(true)
    expect(confettiPlay).not.toHaveBeenCalled()
  })

  it('ignores the celebration flag in old gift links, including repeat visits', async () => {
    routeQuery = { plan_gift: '1' }
    const first = await mountBanner()
    expect(first.find('[data-testid="plan-gift-banner"]').exists()).toBe(true)
    first.unmount()

    const second = await mountBanner()
    expect(second.find('[data-testid="plan-gift-banner"]').exists()).toBe(true)
    expect(confettiPlay).not.toHaveBeenCalled()
  })

  it('shows a new gift without confetti after the previous one was seen', async () => {
    const first = await mountBanner()
    first.unmount()

    authUser = { active_plan_grant: grant({ tier: 'pro', ends_at: '2026-12-25T00:00:00+00:00' }) }
    const second = await mountBanner()

    expect(second.find('[data-testid="plan-gift-banner-title"]').text())
      .toContain('[pricing.plans.tiers.pro.name]')
    expect(confettiPlay).not.toHaveBeenCalled()
  })

  it('stays dismissed across visits for the same gift', async () => {
    const wrapper = await mountBanner()

    await wrapper.find('[data-testid="plan-gift-banner-dismiss"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="plan-gift-banner"]').exists()).toBe(false)
    wrapper.unmount()

    routeQuery = { plan_gift: '1' }
    const second = await mountBanner()
    expect(second.find('[data-testid="plan-gift-banner"]').exists()).toBe(false)
    expect(confettiPlay).not.toHaveBeenCalled()
  })

  it('comes back for a different gift after an earlier one was dismissed', async () => {
    const wrapper = await mountBanner()
    await wrapper.find('[data-testid="plan-gift-banner-dismiss"]').trigger('click')
    await flushPromises()

    authUser = { active_plan_grant: grant({ tier: 'pro', ends_at: '2027-01-01T00:00:00+00:00' }) }
    const second = await mountBanner()

    expect(second.find('[data-testid="plan-gift-banner"]').exists()).toBe(true)
    expect(confettiPlay).not.toHaveBeenCalled()
  })

  it('offers no purchase on a staff gift', async () => {
    const wrapper = await mountBanner()

    expect(wrapper.find('[data-testid="plan-trial-banner-cta"]').exists()).toBe(false)
  })

  describe('signature-form trial', () => {
    beforeEach(() => {
      authUser = { active_plan_grant: grant({ source: 'trial', days_left: 9 }) }
    })

    it('says it is a trial, with the days left and the end date', async () => {
      const wrapper = await mountBanner()

      const title = wrapper.find('[data-testid="plan-gift-banner-title"]').text()
      expect(title).toContain('[dashboard.plan_trial.title]')
      expect(title).toContain('"count":9')
      expect(title).toContain('[pricing.plans.tiers.basic.name]')
      expect(wrapper.find('[data-testid="plan-gift-banner-description"]').text())
        .toContain('[dashboard.plan_trial.description]')
    })

    it('names Free\'s signing allowance as what the account returns to', async () => {
      authUser = { active_plan_grant: grant({ source: 'trial', days_left: 9, free_signed: 7 }) }
      const wrapper = await mountBanner()

      expect(wrapper.find('[data-testid="plan-gift-banner-description"]').text()).toContain('"free":7')
    })

    it('leaves the signing allowance out for an account without signature forms', async () => {
      authUser = { active_plan_grant: grant({ source: 'trial', days_left: 9, collects_signatures: false }) }
      const wrapper = await mountBanner()

      expect(wrapper.find('[data-testid="plan-gift-banner-description"]').text())
        .toContain('[dashboard.plan_trial.description_plain]')
    })

    it('hands its last days to the ending notice, even after the banner was dismissed', async () => {
      const wrapper = await mountBanner()
      await wrapper.find('[data-testid="plan-gift-banner-dismiss"]').trigger('click')
      await flushPromises()
      wrapper.unmount()

      authUser = { active_plan_grant: grant({ source: 'trial', days_left: 2, ending_soon: true }) }
      const ending = await mountBanner()

      // Not this banner: PlanTrialNotice owns the phase, with its own dismissal.
      expect(ending.find('[data-testid="plan-gift-banner"]').exists()).toBe(false)
    })

    it('offers to keep the plan being tried, on annual billing', async () => {
      const wrapper = await mountBanner()

      await wrapper.find('[data-testid="plan-trial-banner-cta"]').trigger('click')

      expect(openSubscriptionModal).toHaveBeenCalledWith(expect.objectContaining({ plan: 'basic', yearly: true }))
    })
  })
})
