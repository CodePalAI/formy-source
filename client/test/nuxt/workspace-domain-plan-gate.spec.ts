// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { translateWith, type Locale } from '../support/i18n'

enableAutoUnmount(afterEach)

const locale = ref<Locale>('he')
const matrix = ref(structuredClone(FALLBACK_PLAN_MATRIX))
const domainService = ref<boolean | null>(true)
const workspace = ref({ id: 1, limits: { custom_domains: 0 }, custom_domains: [] })
const openUpgrade = vi.fn()

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/query/useWorkspaces', () => ({
  useWorkspaces: () => ({ updateCustomDomains: () => ({ mutateAsync: vi.fn() }) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: () => true,
  useFeatureFlagRef: (key: string, fallback: unknown) => (
    key === 'plans' ? matrix : key === 'custom_domains' ? domainService : ref(fallback)
  ),
}))
vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ isEnabled: false }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (payload: unknown) => openUpgrade(payload),
  isPlanLimitError: () => false,
  handlePlanLimitError: vi.fn(),
}))

const Domains = (await import('~/components/workspaces/settings/Domains.vue')).default

function mountDomains() {
  return mount(Domains, {
    global: {
      stubs: {
        ProTag: true,
        UAlert: {
          props: ['title', 'description', 'actions'],
          template: `<aside role="alert"><h4>{{ title }}</h4><p>{{ description }}</p>
            <button v-for="action in actions" :key="action.label" @click="action.onClick">{{ action.label }}</button>
          </aside>`,
        },
        UInput: { template: '<input />' },
        UButton: { template: '<button><slot /></button>' },
      },
    },
  })
}

beforeEach(() => {
  locale.value = 'he'
  matrix.value = structuredClone(FALLBACK_PLAN_MATRIX)
  domainService.value = true
  workspace.value = { id: 1, limits: { custom_domains: 0 }, custom_domains: [] }
  openUpgrade.mockReset()
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params),
  }))
})

afterEach(() => vi.unstubAllGlobals())

describe('workspace custom-domain plan gate', () => {
  it.each([
    { language: 'he', title: 'דומיין מותאם דורש מסלול בייסיק', cta: 'שדרגו לבייסיק' },
    { language: 'en', title: 'Custom domains require Basic', cta: 'Upgrade to Basic' },
  ] satisfies { language: Locale, title: string, cta: string }[])(
    'offers Basic instead of Unlimited in $language',
    async ({ language, title, cta }) => {
      locale.value = language
      const wrapper = mountDomains()

      expect(wrapper.get('[role="alert"] h4').text()).toBe(title)
      expect(wrapper.get('[role="alert"] button').text()).toBe(cta)
      expect(wrapper.get('[role="alert"]').text()).not.toMatch(/Unlimited|Pro|ללא הגבלה|\{plan\}/)
      expect(wrapper.get('input').attributes('disabled')).toBeUndefined()
      expect(wrapper.get('[inert]').find('input').exists()).toBe(true)

      await wrapper.get('[role="alert"] button').trigger('click')
      expect(openUpgrade).toHaveBeenCalledWith({
        type: 'plan_limit',
        code: 'custom_domain',
        feature: 'custom_domains',
        target_plan: 'basic',
      })
    },
  )

  it('does not block a Basic workspace with a domain entitlement', () => {
    workspace.value.limits.custom_domains = 1
    const wrapper = mountDomains()

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('input').attributes('disabled')).toBeUndefined()
  })

  it('keeps the displayed plan and upgrade target aligned with the live matrix', async () => {
    const wrapper = mountDomains()
    matrix.value.tiers.basic.limits.custom_domains = 0
    await nextTick()

    expect(wrapper.get('[role="alert"] h4').text()).toBe('דומיין מותאם דורש מסלול פרו')
    expect(wrapper.get('[role="alert"] button').text()).toBe('שדרגו לפרו')
    await wrapper.get('[role="alert"] button').trigger('click')
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: 'pro' }))
  })

  it('does not sell a domain upgrade when no configured tier includes domains', () => {
    Object.values(matrix.value.tiers).forEach((tier) => {
      tier.limits.custom_domains = 0
    })
    const wrapper = mountDomains()

    expect(wrapper.get('[role="alert"] h4').text()).toBe(translateWith('he', 'plan_limits.unavailable.title'))
    expect(wrapper.find('[role="alert"] button').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('plan_labels.null')
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it.each([false, null])('does not sell a domain upgrade when service availability is %s', (availability) => {
    domainService.value = availability
    const wrapper = mountDomains()

    expect(wrapper.find('[role="alert"] button').exists()).toBe(false)
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[inert]').exists()).toBe(false)
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})
