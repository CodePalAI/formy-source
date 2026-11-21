import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import DisableTwoFactorModal from '~/components/users/settings/two-factor-auth/DisableTwoFactorModal.vue'
import RegenerateRecoveryCodesModal from '~/components/users/settings/two-factor-auth/RegenerateRecoveryCodesModal.vue'

// Turning 2FA off and replacing the recovery codes must never happen because a
// valid code was on the clipboard when the modal opened.
const stubGrantedClipboard = (text: string) => {
  const clipboard = { readText: vi.fn(() => Promise.resolve(text)) }
  const status = { state: 'granted', addEventListener: vi.fn(), removeEventListener: vi.fn() }
  Object.defineProperty(window.navigator, 'clipboard', { value: clipboard, configurable: true, writable: true })
  Object.defineProperty(window.navigator, 'permissions', {
    value: { query: vi.fn(() => Promise.resolve(status)) },
    configurable: true,
    writable: true,
  })
  return clipboard
}

const mountModal = (component: any) => mount(component, {
  props: { show: true },
  attachTo: document.body,
  global: {
    stubs: {
      UModal: { template: '<div><slot name="header" /><slot name="body" /><slot name="footer" /></div>', props: ['open', 'ui'] },
      UButton: {
        template: '<button type="button" :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
        props: ['color', 'variant', 'loading', 'disabled'],
        emits: ['click'],
      },
      UIcon: true,
      TextInput: true,
    },
  },
})

describe.each([
  ['DisableTwoFactorModal', DisableTwoFactorModal, 'disable', '482913'],
  ['RegenerateRecoveryCodesModal', RegenerateRecoveryCodesModal, 'regenerate', { code: '482913' }],
])('%s and a copied code', (_name, component, event, payload) => {
  let wrapper: ReturnType<typeof mountModal> | null = null

  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
    delete (window.navigator as any).clipboard
    delete (window.navigator as any).permissions
  })

  it('does not read the clipboard on opening or on returning to the tab', async () => {
    const clipboard = stubGrantedClipboard('482913')

    wrapper = mountModal(component)
    await flushPromises()
    window.dispatchEvent(new Event('focus'))
    await flushPromises()

    expect(clipboard.readText).not.toHaveBeenCalled()
    expect(wrapper.emitted(event)).toBeUndefined()
  })

  it('uses the copied code only after a click on the paste button', async () => {
    const clipboard = stubGrantedClipboard('482 913')

    wrapper = mountModal(component)
    await flushPromises()
    await wrapper.get('[data-testid="otp-paste-button"]').trigger('click')
    await flushPromises()

    expect(clipboard.readText).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted(event)).toEqual([[payload]])
  })
})
