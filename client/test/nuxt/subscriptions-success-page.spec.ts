// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { translateWith, type Locale } from '../support/i18n'

const { routeQuery } = vi.hoisted(() => ({ routeQuery: {} as Record<string, string> }))
mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))

const userRef = ref<{ is_subscribed: boolean; is_pro: boolean; plan_tier?: string }>({
  is_subscribed: false,
  is_pro: false,
})
const refetchUser = vi.fn(() => Promise.resolve({ data: userRef.value }))
const broadcastPost = vi.fn()
const broadcastClose = vi.fn()
const confettiPlay = vi.fn()
const invalidateWorkspaces = vi.fn()

vi.mock('@vueuse/core', async (originalImport) => {
  const actual = await originalImport<typeof import('@vueuse/core')>()
  return {
    ...actual,
    useBroadcastChannel: () => ({
      post: broadcastPost,
      close: broadcastClose,
    }),
  }
})

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({
    user: () => ({ data: userRef, refetch: refetchUser }),
  }),
}))

vi.mock('~/composables/query/useWorkspaces', () => ({
  useWorkspaces: () => ({ invalidateAll: invalidateWorkspaces }),
}))

vi.mock('~/composables/useConfetti', () => ({
  useConfetti: () => ({ play: confettiPlay }),
}))

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
})
;(globalThis as unknown as Record<string, unknown>).definePageMeta = () => {}
;(globalThis as unknown as Record<string, unknown>).useOpnSeoMeta = () => {}
;(globalThis as unknown as Record<string, unknown>).useAuth = () => ({
  user: () => ({ data: userRef, refetch: refetchUser }),
})
;(globalThis as unknown as Record<string, unknown>).useWorkspaces = () => ({
  invalidateAll: invalidateWorkspaces,
})
;(globalThis as unknown as Record<string, unknown>).useConfetti = () => ({
  play: confettiPlay,
})

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import SubscriptionSuccessPage from '../../pages/subscriptions/success.vue'
import { forgetPlanLimitedForm, rememberPlanLimitedForm } from '~/lib/forms/plan-limited-form.js'
import { useWorkingFormStore } from '~/stores/working_form.js'

function mountSuccessPage() {
  return mount(SubscriptionSuccessPage, {
    global: {
      stubs: {
        Loader: { template: '<span data-testid="loader" />' },
        Icon: { props: ['name'], template: '<span data-testid="icon" :data-name="name" />' },
        UBadge: { template: '<span class="u-badge-stub"><slot /></span>' },
        UButton: {
          props: ['label', 'loading', 'to', 'target', 'color', 'variant', 'icon'],
          emits: ['click'],
          template: `<button
            class="u-button-stub"
            :data-label="label"
            :data-loading="String(!!loading)"
            :data-to="to ? JSON.stringify(to) : undefined"
            :data-color="color"
            @click="$emit('click')"
          >{{ label }}<slot /></button>`,
        },
        SiteFooter: { template: '<footer data-testid="footer" />' },
      },
    },
  })
}

beforeEach(() => {
  vi.useRealTimers()
  setActivePinia(createPinia())
  userRef.value = { is_subscribed: false, is_pro: false }
  refetchUser.mockReset()
  refetchUser.mockImplementation(() => Promise.resolve({ data: userRef.value }))
  broadcastPost.mockReset()
  broadcastClose.mockReset()
  confettiPlay.mockReset()
  invalidateWorkspaces.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  forgetPlanLimitedForm()
  useWorkingFormStore().reset()
})

describe('/subscriptions/success after a free-trial checkout', () => {
  afterEach(() => { delete routeQuery.trial })

  it('celebrates the trial that started, not a payment that did not happen', async () => {
    vi.stubGlobal('useI18n', () => ({
      t: (key: string, params?: Record<string, unknown>) => translateWith('he', key, params),
    }))
    routeQuery.trial = '14'
    userRef.value = { is_subscribed: true, is_pro: true, plan_tier: 'lite' }
    const wrapper = mountSuccessPage()
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('תקופת הניסיון במסלול לייט התחילה')
    expect(wrapper.text()).toContain('14 ימים בלי חיוב')
    wrapper.unmount()
  })
})

describe('/subscriptions/success page', () => {
  it.each([
    { locale: 'he', tier: 'lite', label: 'לייט' },
    { locale: 'he', tier: 'basic', label: 'בייסיק' },
    { locale: 'he', tier: 'pro', label: 'פרו' },
    { locale: 'en', tier: 'lite', label: 'Lite' },
    { locale: 'en', tier: 'basic', label: 'Basic' },
    { locale: 'en', tier: 'pro', label: 'Pro' },
  ] satisfies { locale: Locale, tier: string, label: string }[])(
    'names the activated $tier plan in $locale',
    async ({ locale, tier, label }) => {
      vi.stubGlobal('useI18n', () => ({
        t: (key: string, params?: Record<string, unknown>) => translateWith(locale, key, params),
      }))
      userRef.value = { is_subscribed: true, is_pro: true, plan_tier: tier }
      const wrapper = mountSuccessPage()
      await flushPromises()

      expect(wrapper.get('h1').text()).toBe(
        translateWith(locale, 'subscriptions.success.active_plan_title', { plan: label }),
      )
      expect(wrapper.get('.u-badge-stub').text()).toBe(
        translateWith(locale, 'subscriptions.success.plan_badge', { plan: label }),
      )
      expect(wrapper.text()).not.toMatch(/\{plan\}/)
      if (tier !== 'pro') expect(wrapper.text()).not.toMatch(/\bPro\b|פרו/)

      wrapper.unmount()
    },
  )

  it('does not assume a plan while activation is pending', async () => {
    vi.stubGlobal('useI18n', () => ({
      t: (key: string, params?: Record<string, unknown>) => translateWith('en', key, params),
    }))
    const wrapper = mountSuccessPage()
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('Activating your subscription')
    expect(wrapper.text()).not.toMatch(/\bPro\b|Basic|Lite/)
    expect(wrapper.find('.u-badge-stub').exists()).toBe(false)

    wrapper.unmount()
  })

  it('shows the confirmation page and does not close the browser tab for active subscriptions', async () => {
    userRef.value = { is_subscribed: true, is_pro: true }
    const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {})

    const wrapper = mountSuccessPage()
    await flushPromises()

    expect(wrapper.text()).toContain('subscriptions.success.active_title')
    expect(wrapper.text()).toContain('subscriptions.success.active_description')
    expect(broadcastPost).toHaveBeenCalledWith({ type: 'success' })
    expect(confettiPlay).toHaveBeenCalled()
    expect(invalidateWorkspaces).toHaveBeenCalled()
    expect(closeSpy).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  it('shows a delayed confirmation state after polling times out and recovers on manual refresh', async () => {
    vi.useFakeTimers()
    const wrapper = mountSuccessPage()
    await flushPromises()

    expect(wrapper.text()).toContain('subscriptions.success.pending_title')

    await vi.advanceTimersByTimeAsync(60000)
    await nextTick()

    expect(wrapper.text()).toContain('subscriptions.success.delayed_title')
    expect(broadcastPost).not.toHaveBeenCalled()

    userRef.value = { is_subscribed: true, is_pro: true }
    await wrapper.find('[data-label="subscriptions.success.retry_cta"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('subscriptions.success.active_title')
    expect(broadcastPost).toHaveBeenCalledWith({ type: 'success' })
    expect(invalidateWorkspaces).toHaveBeenCalled()

    wrapper.unmount()
  })

  describe('after paying for a form the plan refused to save', () => {
    const questions = Array.from({ length: 45 }, (_, index) => ({ id: `q${index}`, type: 'text', name: `Question ${index}` }))
    const refusedForm = (overrides: Record<string, unknown> = {}) => {
      const base = { id: null, slug: null, workspace_id: 7, definition_revision: null, properties: questions, ...overrides }
      return { ...base, data: () => ({ ...base }) }
    }
    const backToForm = (wrapper: ReturnType<typeof mountSuccessPage>) => wrapper.find('[data-testid="subscription-back-to-form"]')

    it('leads straight back to a new form, ahead of the dashboard', async () => {
      userRef.value = { is_subscribed: true, is_pro: true }
      rememberPlanLimitedForm({ form: refusedForm(), code: 'fields_per_form' })

      const wrapper = mountSuccessPage()
      await flushPromises()

      const link = backToForm(wrapper)
      expect(link.exists()).toBe(true)
      expect(JSON.parse(link.attributes('data-to')!)).toEqual({ name: 'forms-create', query: { resume: 'plan-limit' } })
      expect(link.attributes('data-color')).toBe('primary')
      expect(wrapper.find('[data-label="subscriptions.success.dashboard_cta"]').attributes('data-color')).toBe('neutral')

      wrapper.unmount()
    })

    it('leads back to the editor of a form that was saved before', async () => {
      userRef.value = { is_subscribed: true, is_pro: true }
      rememberPlanLimitedForm({ form: refusedForm({ id: 41, slug: 'visa', definition_revision: 9 }), code: 'fields_per_form' })

      const wrapper = mountSuccessPage()
      await flushPromises()

      expect(JSON.parse(backToForm(wrapper).attributes('data-to')!)).toEqual({
        name: 'forms-slug-edit',
        params: { slug: 'visa' },
        query: { resume: 'plan-limit' },
      })

      wrapper.unmount()
    })

    it('finds the form in memory when this tab could not store it', async () => {
      userRef.value = { is_subscribed: true, is_pro: true }
      const store = useWorkingFormStore()
      store.content = refusedForm({ id: 41, slug: 'visa', definition_revision: 9 }) as never
      store.markSaveFailed('plan_limit', { planLimitCode: 'fields_per_form' })

      const wrapper = mountSuccessPage()
      await flushPromises()

      expect(JSON.parse(backToForm(wrapper).attributes('data-to')!)).toMatchObject({ name: 'forms-slug-edit', params: { slug: 'visa' } })

      wrapper.unmount()
    })

    it('offers nothing extra after an ordinary upgrade, or before the plan is active', async () => {
      const ordinary = mountSuccessPage()
      await flushPromises()
      expect(backToForm(ordinary).exists()).toBe(false)
      ordinary.unmount()

      rememberPlanLimitedForm({ form: refusedForm(), code: 'fields_per_form' })
      const pending = mountSuccessPage()
      await flushPromises()
      expect(backToForm(pending).exists(), 'still Free until the subscription lands').toBe(false)
      pending.unmount()

      userRef.value = { is_subscribed: true, is_pro: true }
      forgetPlanLimitedForm()
      const active = mountSuccessPage()
      await flushPromises()
      expect(backToForm(active).exists()).toBe(false)
      expect(active.find('[data-label="subscriptions.success.dashboard_cta"]').attributes('data-color')).toBe('primary')
      active.unmount()
    })
  })
})
