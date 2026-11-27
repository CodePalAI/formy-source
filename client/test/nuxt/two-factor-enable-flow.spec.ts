import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import TwoFactorEnableFlow from '~/components/users/settings/two-factor-auth/TwoFactorEnableFlow.vue'

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const URI = 'otpauth://totp/Formy%3Aowner%40example.test?issuer=Formy&label=Formy%3Aowner%40example.test&secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&algorithm=SHA1&digits=6'

const createWrapper = (props = {}) => mount(TwoFactorEnableFlow, {
  props: {
    secret: SECRET,
    qrCode: '<svg data-testid="qr-svg"></svg>',
    uri: URI,
    confirming: false,
    error: null,
    ...props,
  },
  attachTo: document.body,
  global: {
    stubs: {
      UButton: {
        template: '<button :type="type || \'button\'" :disabled="disabled" :aria-label="ariaLabel" :data-loading="loading ? \'\' : undefined" @click="$emit(\'click\')"><slot /></button>',
        props: ['color', 'variant', 'loading', 'disabled', 'icon', 'type', 'to', 'external', 'ariaLabel'],
        emits: ['click'],
      },
      UIcon: true,
    },
  },
})

describe('TwoFactorEnableFlow', () => {
  it('shows the QR, the grouped setup key and the account the app will list', () => {
    const wrapper = createWrapper()

    expect(wrapper.find('[data-testid="two-factor-qr"] svg').exists()).toBe(true)
    expect(wrapper.get('[data-testid="two-factor-setup-key"]').text()).toBe('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP')
    expect(wrapper.get('[data-testid="two-factor-setup-key"]').attributes('dir')).toBe('ltr')
    expect(wrapper.text()).toContain('Formy')
    expect(wrapper.text()).toContain('owner@example.test')
    expect(wrapper.text()).not.toContain('העתקת הסיסמה')
    expect(wrapper.find('[aria-label="העתקת מפתח ההגדרה"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('submits a code typed in reading order unchanged', async () => {
    const wrapper = createWrapper()
    await wrapper.get('[data-testid="otp-code-input"]').setValue('569184')

    expect(wrapper.emitted('confirm')).toEqual([['569184']])
    wrapper.unmount()
  })

  it('keeps the confirm button disabled until six digits are in', async () => {
    const wrapper = createWrapper()
    const confirm = wrapper.get('[data-testid="two-factor-confirm"]')
    expect(confirm.attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="otp-code-input"]').setValue('5691')
    expect(confirm.attributes('disabled')).toBeDefined()
    expect(wrapper.emitted('confirm')).toBeUndefined()
    wrapper.unmount()
  })

  it('does not submit again while a confirmation is in flight', async () => {
    const wrapper = createWrapper({ confirming: true })
    await wrapper.get('[data-testid="otp-code-input"]').setValue('569184')
    await wrapper.get('form').trigger('submit')

    expect(wrapper.emitted('confirm')).toBeUndefined()
    wrapper.unmount()
  })

  it('shows a rejected code inline, clears the field and asks the parent to drop the error on the next digit', async () => {
    const wrapper = createWrapper()
    const input = wrapper.get('[data-testid="otp-code-input"]')
    await input.setValue('569184')

    await wrapper.setProps({ error: 'הקוד לא התאים.' })
    const alert = wrapper.get('[data-testid="two-factor-setup-error"]')
    expect(alert.attributes('role')).toBe('alert')
    expect(alert.text()).toContain('הקוד לא התאים.')
    expect((input.element as HTMLInputElement).value).toBe('')
    expect(input.attributes('aria-invalid')).toBe('true')

    await input.setValue('1')
    expect(wrapper.emitted('edit')).toBeTruthy()
    wrapper.unmount()
  })

  it('lets the user back out of the setup', async () => {
    const wrapper = createWrapper()
    await wrapper.get('[data-testid="two-factor-cancel-setup"]').trigger('click')

    expect(wrapper.emitted('cancel')).toHaveLength(1)
    wrapper.unmount()
  })

  it('fills in a code copied from the authenticator app where reading is allowed', async () => {
    const status = { state: 'granted', addEventListener: vi.fn(), removeEventListener: vi.fn() }
    Object.defineProperty(window.navigator, 'clipboard', { value: { readText: () => Promise.resolve('569 184') }, configurable: true, writable: true })
    Object.defineProperty(window.navigator, 'permissions', { value: { query: () => Promise.resolve(status) }, configurable: true, writable: true })

    const wrapper = createWrapper()
    await flushPromises()

    expect(wrapper.emitted('confirm')).toEqual([['569184']])
    wrapper.unmount()
    delete (window.navigator as any).clipboard
    delete (window.navigator as any).permissions
  })
})
