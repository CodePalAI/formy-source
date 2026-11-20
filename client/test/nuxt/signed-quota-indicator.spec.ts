// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { computed, ref } from 'vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import SignedQuotaIndicator from '~/components/open/forms/components/SignedQuotaIndicator.vue'

const openUserSettings = vi.fn()
const billingEnabled = ref(true)

vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (flag: string, defaultValue: unknown = null) =>
    computed(() => (flag === 'billing.enabled' ? billingEnabled.value : defaultValue)),
}))

vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openUserSettings }),
}))

const openUpgrade = vi.fn()
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (payload: unknown, options: unknown) => openUpgrade(payload, options),
}))

const logEvent = vi.fn()
vi.mock('~/composables/useAmplitude', () => ({
  useAmplitude: () => ({ logEvent }),
}))

const he = JSON.parse(readFileSync(resolve(__dirname, '../../i18n/lang/he.json'), 'utf8'))
const translate = (key: string, params: Record<string, string> = {}) => {
  const message = key.split('.').reduce((node: any, part) => node?.[part], he) as string
  return message.replace(/\{(\w+)\}/g, (_, name) => params[name] ?? '')
}
const stripIsolates = (value: string) => value.replace(/[\u2066-\u2069]/g, '')

const signatureForm = { id: 1, properties: [{ id: 'sig', type: 'signature' }] }
const plainForm = { id: 2, properties: [{ id: 'name', type: 'text' }] }
const basic = { id: 9, signed_submissions_used: 22, signed_submissions_limit: 150 }

const mountIndicator = (props: Record<string, unknown>) => mountSuspended(SignedQuotaIndicator, { props, global: { stubs: { UIcon: true } } })

describe('SignedQuotaIndicator', () => {
  beforeEach(() => {
    vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
    openUserSettings.mockClear()
    openUpgrade.mockClear()
    logEvent.mockClear()
    billingEnabled.value = true
  })

  it('shows what is left on a signature form and opens plan & usage', async () => {
    const wrapper = await mountIndicator({ form: signatureForm, workspace: basic })
    const pill = wrapper.get('[data-testid="signed-quota-indicator"]')

    expect(stripIsolates(pill.text())).toBe('נותרו 128 מתוך 150 מסמכים חתומים')
    expect(pill.text()).toContain('\u2066128\u2069')
    await pill.trigger('click')
    expect(openUserSettings).toHaveBeenCalledWith('billing')
  })

  it('counts manager signing flows as collecting signatures', async () => {
    const wrapper = await mountIndicator({ form: { ...plainForm, signing_flow_enabled: true }, workspace: basic })
    expect(wrapper.find('[data-testid="signed-quota-indicator"]').exists()).toBe(true)
  })

  it('uses the singular and the used-up wording', async () => {
    let wrapper = await mountIndicator({ form: signatureForm, workspace: { ...basic, signed_submissions_used: 149 } })
    expect(stripIsolates(wrapper.get('[data-testid="signed-quota-indicator"]').text())).toBe('נותר מסמך חתום אחד מתוך 150')

    wrapper = await mountIndicator({ form: signatureForm, workspace: { ...basic, signed_submissions_used: 400 } })
    expect(wrapper.get('[data-testid="signed-quota-indicator"]').text()).toBe('מכסת המסמכים החתומים נוצלה')
  })

  it('stays out of the way where nothing is metered', async () => {
    for (const props of [
      { form: plainForm, workspace: basic },
      { form: signatureForm, workspace: { ...basic, signed_submissions_limit: null } },
    ]) {
      const wrapper = await mountIndicator(props)
      expect(wrapper.find('[data-testid="signed-quota-indicator"]').exists()).toBe(false)
    }

    billingEnabled.value = false
    const wrapper = await mountIndicator({ form: signatureForm, workspace: basic })
    expect(wrapper.find('[data-testid="signed-quota-indicator"]').exists()).toBe(false)
  })

  it('turns amber at the first balance alert and opens the next plan for the quota owner', async () => {
    const wrapper = await mountIndicator({
      form: signatureForm,
      workspace: { ...basic, plan_tier: 'basic', signed_submissions_used: 120, is_quota_owner: true },
    })
    const pill = wrapper.get('[data-testid="signed-quota-indicator"]')

    expect(pill.attributes('data-tone')).toBe('low')
    expect(pill.classes()).toContain('text-amber-800')
    await pill.trigger('click')

    expect(openUserSettings).not.toHaveBeenCalled()
    expect(openUpgrade).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'signed_submissions', current: 120, limit: 150, target_plan: 'pro' }),
      { workspaceId: 9 },
    )
    expect(logEvent).toHaveBeenCalledWith('signed_allowance_upgrade_clicked', {
      surface: 'responses_indicator', state: 'low', target_plan: 'pro',
    })
  })

  it('keeps billing settings for everyone but the quota owner, and below the alert', async () => {
    let wrapper = await mountIndicator({
      form: signatureForm,
      workspace: { ...basic, plan_tier: 'basic', signed_submissions_used: 150, is_quota_owner: false },
    })
    let pill = wrapper.get('[data-testid="signed-quota-indicator"]')
    expect(pill.attributes('data-tone')).toBe('exhausted')
    expect(pill.attributes('title')).toBe(translate('signed_allowance.indicator.ask_owner_hint'))
    await pill.trigger('click')
    expect(openUserSettings).toHaveBeenCalledWith('billing')

    wrapper = await mountIndicator({ form: signatureForm, workspace: { ...basic, is_quota_owner: true } })
    pill = wrapper.get('[data-testid="signed-quota-indicator"]')
    expect(pill.attributes('data-tone')).toBe('ok')
    await pill.trigger('click')
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})

