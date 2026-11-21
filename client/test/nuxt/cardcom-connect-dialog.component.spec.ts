// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import CardcomConnectDialog from '~/components/payments/CardcomConnectDialog.vue'
import { translateWith } from '../support/i18n'

/**
 * Connecting a Cardcom terminal from the form editor, mounted for real down
 * to the two text inputs the owner types into. Only the dialog shell, the
 * request and the toast are replaced.
 */

const translate = (key: string, named?: Record<string, unknown>) => translateWith('he', key, named)

const flags = ref<Record<string, unknown>>({})
const createConnection = vi.fn()
const updateConnection = vi.fn()
const alertActions = { success: vi.fn(), error: vi.fn(), warning: vi.fn() }
const wrappers: ReturnType<typeof mount>[] = []

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string, fallback: unknown = false) => flags.value[key] ?? fallback,
  useFeatureFlagRef: (key: string, fallback: unknown = false) => computed(() => flags.value[key] ?? fallback),
}))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => alertActions }))
vi.mock('~/composables/useAuthFlow', () => ({
  useIsAuthenticated: () => ({ isAuthenticated: ref(true) }),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  handlePlanLimitError: () => false,
  openPlanLimitUpgrade: vi.fn(),
}))
vi.mock('~/lib/audit/track', () => ({ trackAuditEvent: vi.fn() }))
vi.mock('~/api/payments', () => ({
  paymentsApi: {
    connections: {
      list: vi.fn(),
      create: (...args: unknown[]) => createConnection(...args),
      update: (...args: unknown[]) => updateConnection(...args),
      check: vi.fn(),
      delete: vi.fn(),
    },
  },
}))

const stubs = {
  Icon: true,
  UIcon: true,
  UButton: {
    props: ['type', 'label', 'loading', 'disabled', 'to'],
    emits: ['click'],
    template: '<button :type="type || \'button\'" :disabled="disabled" @click="$emit(\'click\', $event)"><slot />{{ label }}</button>',
  },
  UModal: {
    props: ['open', 'title', 'description'],
    template: '<div v-if="open" role="dialog" :aria-label="title"><h2>{{ title }}</h2><p class="description">{{ description }}</p><slot name="body" /></div>',
  },
}

const STORED = {
  id: '0b5d7c3e-8a51-4c1f-9a39-6f1f0d1e2a77',
  provider: 'cardcom',
  label: 'Studio Dana',
  account_identifier: '123456',
  status: 'invalid',
  accepts_payments: false,
  is_test: false,
}

function mountDialog(props: Record<string, unknown> = {}) {
  const wrapper = mount(CardcomConnectDialog, {
    props: { open: true, workspaceId: 7, ...props },
    global: { mocks: { $t: translate }, stubs },
  })
  wrappers.push(wrapper)
  return wrapper
}

const buttonNamed = (wrapper: ReturnType<typeof mount>, text: string) => wrapper.findAll('button')
  .find(button => button.text().includes(text))

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  flags.value = {}
  createConnection.mockReset()
  updateConnection.mockReset()
  alertActions.success.mockReset()
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('Cardcom connect dialog', () => {
  it('renders nothing while closed', () => {
    const wrapper = mountDialog({ open: false })

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('mounts open with both fields, where to find them, and what is checked', () => {
    const wrapper = mountDialog()
    const dialog = wrapper.get('[role="dialog"]')

    expect(dialog.attributes('aria-label')).toBe('חיבור מסוף קארדקום')
    expect(dialog.find('.description').text()).toContain('נשמרים מוצפנים')
    expect(dialog.find('input[id$="-terminal"]').exists()).toBe(true)
    expect(dialog.find('input[id$="-api-name"]').exists()).toBe(true)
    expect(dialog.text()).toContain('איפה מוצאים את הפרטים?')
    // The API password is never asked for: two fields, neither a password.
    expect(dialog.findAll('input')).toHaveLength(2)
    expect(dialog.find('input[type="password"]').exists()).toBe(false)
  })

  it('refuses empty details without asking Cardcom', async () => {
    const wrapper = mountDialog()

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(createConnection).not.toHaveBeenCalled()
    expect(wrapper.get('input[id$="-terminal"]').attributes('aria-invalid')).toBe('true')
    expect(wrapper.text()).toContain('הזינו את מספר המסוף.')
  })

  it('checks the details, then closes and hands the new connection back', async () => {
    const connected = { ...STORED, status: 'verified', accepts_payments: true }
    createConnection.mockResolvedValue({ data: connected, message: 'קארדקום מחובר.' })
    const wrapper = mountDialog()

    await wrapper.get('input[id$="-terminal"]').setValue('123456')
    await wrapper.get('input[id$="-api-name"]').setValue('studio-dana')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(createConnection).toHaveBeenCalledWith(7, {
      provider: 'cardcom',
      terminal_number: '123456',
      api_name: 'studio-dana',
    })
    expect(wrapper.emitted('connected')?.[0]).toEqual([connected])
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false])
    expect(alertActions.success).toHaveBeenCalledWith('קארדקום מחובר.')
  })

  it('fills the shared test terminal for staff only', async () => {
    expect(buttonNamed(mountDialog(), 'מילוי מסוף הבדיקות')).toBeUndefined()

    const staff = mountDialog({ canUseTestTerminal: true })
    await buttonNamed(staff, 'מילוי מסוף הבדיקות')!.trigger('click')

    expect((staff.get('input[id$="-terminal"]').element as HTMLInputElement).value).toBe('1000')
  })

  it('updates only the API name of a stored connection', async () => {
    updateConnection.mockResolvedValue({ data: { ...STORED, status: 'verified', accepts_payments: true } })
    const wrapper = mountDialog({ connection: STORED })
    const dialog = wrapper.get('[role="dialog"]')

    expect(dialog.attributes('aria-label')).toContain('Studio Dana')
    expect(dialog.find('input[id$="-terminal"]').exists()).toBe(false)
    expect(dialog.text()).toContain('123456')

    await wrapper.get('input[id$="-api-name"]').setValue('studio-dana-2')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(updateConnection).toHaveBeenCalledWith(7, STORED.id, { api_name: 'studio-dana-2' })
    expect(wrapper.emitted('updated')).toHaveLength(1)
  })

  it('shows the partner link under a new connection once it is configured', () => {
    flags.value = { 'payments.cardcom_partner_url': 'https://www.cardcom.solutions/partners/formy' }

    expect(mountDialog({ showPartnerCta: true }).text()).toContain('אין לכם עדיין חשבון סליקה בקארדקום?')
    expect(mountDialog({ showPartnerCta: false }).text()).not.toContain('אין לכם עדיין חשבון סליקה בקארדקום?')
    expect(mountDialog({ showPartnerCta: true, connection: STORED }).text()).not.toContain('אין לכם עדיין חשבון סליקה בקארדקום?')
  })
})
