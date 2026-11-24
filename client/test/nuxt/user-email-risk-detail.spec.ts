// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

/**
 * The new-account email limit on an account's record in the admin console: it
 * shows while the three-day window is open or an exemption is set, lifting it
 * asks for a reason, and restoring it takes one click. Every write goes to the
 * audited admin endpoint and is never replayed.
 */
const { calls, setUserEmailRiskExemption, invalidateQueries } = vi.hoisted(() => ({
  calls: { success: vi.fn(), error: vi.fn() },
  setUserEmailRiskExemption: vi.fn(),
  invalidateQueries: vi.fn(),
}))
mockNuxtImport('useAlert', () => () => calls)
vi.mock('~/api/backoffice', () => ({ backofficeApi: { setUserEmailRiskExemption } }))
vi.mock('@tanstack/vue-query', async importOriginal => ({
  ...await importOriginal<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => ({ invalidateQueries }),
}))

const UserEmailRiskDetail = (await import('~/components/backoffice/UserEmailRiskDetail.vue')).default

const global = {
  stubs: {
    BackofficeTimeAgo: { props: ['value'], template: '<time>{{ value }}</time>' },
    UBadge: { template: '<span class="badge"><slot /></span>' },
    UButton: {
      props: ['disabled', 'type', 'form'],
      emits: ['click'],
      template: '<button v-bind="$attrs" :type="type || \'button\'" :form="form" :disabled="disabled" @click="$emit(\'click\', $event)"><slot /></button>',
    },
    UModal: { props: ['open'], template: '<div v-if="open" class="modal"><slot name="body" /><slot name="footer" /></div>' },
    UFormField: { template: '<label><slot /></label>' },
    UTextarea: {
      props: ['modelValue'],
      emits: ['update:modelValue'],
      template: '<textarea v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
    },
  },
}

const account = (overrides: Record<string, unknown> = {}) => ({
  id: 501,
  email_risk_window_ends_at: '2026-11-05T10:34:06+00:00',
  email_risk_exempt: null,
  ...overrides,
})

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  calls.success.mockReset()
  calls.error.mockReset()
  setUserEmailRiskExemption.mockReset()
  invalidateQueries.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

describe('user email risk detail', () => {
  it('stays out of the way once the window has closed and nothing is set', () => {
    const wrapper = mount(UserEmailRiskDetail, { props: { user: account({ email_risk_window_ends_at: null }) }, global })
    expect(wrapper.find('[data-testid="user-detail-email-risk"]').exists()).toBe(false)
  })

  it('lifts the limit only with a reason, and shows who lifted it', async () => {
    setUserEmailRiskExemption.mockResolvedValue({ data: {
      email_risk_exempt: { by: 1, at: '2026-11-02T18:00:00+00:00', reason: 'סקר של בית ספר' },
      email_risk_window_ends_at: '2026-11-05T10:34:06+00:00',
    } })
    const wrapper = mount(UserEmailRiskDetail, { props: { user: account() }, global })

    expect(wrapper.get('[data-testid="user-detail-email-risk-state"]').text()).toBe(translate('admin.backoffice.users.email_risk.limited'))

    await wrapper.get('[data-testid="user-detail-email-risk-toggle"]').trigger('click')
    expect(wrapper.get('[data-testid="user-detail-email-risk-confirm"]').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="user-detail-email-risk-reason"]').setValue('סקר של בית ספר')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(setUserEmailRiskExemption).toHaveBeenCalledWith(501, { exempt: true, reason: 'סקר של בית ספר' })
    expect(calls.success).toHaveBeenCalled()
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['backoffice', 'user', 501] })
    expect(wrapper.get('[data-testid="user-detail-email-risk-state"]').text()).toBe(translate('admin.backoffice.users.email_risk.exempt'))
    expect(wrapper.text()).toContain('סקר של בית ספר')
  })

  it('restores the limit in one click', async () => {
    setUserEmailRiskExemption.mockResolvedValue({ data: { email_risk_exempt: null, email_risk_window_ends_at: '2026-11-05T10:34:06+00:00' } })
    const wrapper = mount(UserEmailRiskDetail, {
      props: { user: account({ email_risk_exempt: { by: 1, at: '2026-11-02T18:00:00+00:00', reason: 'ok' } }) },
      global,
    })

    await wrapper.get('[data-testid="user-detail-email-risk-toggle"]').trigger('click')
    await flushPromises()

    expect(setUserEmailRiskExemption).toHaveBeenCalledWith(501, { exempt: false, reason: null })
    expect(wrapper.get('[data-testid="user-detail-email-risk-state"]').text()).toBe(translate('admin.backoffice.users.email_risk.limited'))
  })

  it('says so when the change was not saved', async () => {
    setUserEmailRiskExemption.mockRejectedValue(new Error('boom'))
    const wrapper = mount(UserEmailRiskDetail, {
      props: { user: account({ email_risk_exempt: { by: 1, at: '2026-11-02T18:00:00+00:00', reason: 'ok' } }) },
      global,
    })

    await wrapper.get('[data-testid="user-detail-email-risk-toggle"]').trigger('click')
    await flushPromises()

    expect(calls.error).toHaveBeenCalled()
    expect(wrapper.get('[data-testid="user-detail-email-risk-state"]').text()).toBe(translate('admin.backoffice.users.email_risk.exempt'))
  })
})
