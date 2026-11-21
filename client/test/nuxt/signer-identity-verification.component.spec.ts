// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import SignerIdentityVerification from '../../components/forms/heavy/SignerIdentityVerification.vue'
import { SIGNATURE_CEREMONY_KEY } from '../../lib/forms/composables/useSignatureCeremony.js'

const api = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('~/composables/useOpnApi', () => ({ opnFetch: api.fetch }))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' } }),
}))

const wrappers: ReturnType<typeof mount>[] = []
const slug = ref('first-form')
const setIdentity = vi.fn()

function render() {
  const wrapper = mount(SignerIdentityVerification, {
    global: {
      provide: { [SIGNATURE_CEREMONY_KEY]: { formSlug: slug, record: vi.fn(), setIdentity } },
      mocks: { $t: (key: string) => key },
      stubs: {
        UInput: {
          props: ['modelValue', 'ui', 'size'],
          emits: ['update:modelValue'],
          template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
        },
        UPinInput: {
          props: ['modelValue', 'length', 'highlight', 'otp', 'type', 'size'],
          emits: ['update:modelValue', 'complete'],
          template: '<input data-code :value="modelValue.join(\'\')" @input="$emit(\'update:modelValue\', $event.target.value.split(\'\'))">',
        },
        UButton: { props: ['loading', 'block'], template: '<button><slot /></button>' },
        UAlert: { props: ['description'], template: '<div role="alert">{{ description }}</div>' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

function button(wrapper: ReturnType<typeof mount>, label: string) {
  return wrapper.findAll('button').find(item => item.text() === `forms.signerIdentity.${label}`)!
}

async function enterCode(wrapper: ReturnType<typeof mount>) {
  api.fetch.mockResolvedValueOnce({})
  await wrapper.get('input[type="email"]').setValue('signer@example.test')
  await button(wrapper, 'sendCode').trigger('click')
  await flushPromises()
  await wrapper.get('[data-code]').setValue('123456')
}

beforeEach(() => {
  api.fetch.mockReset()
  setIdentity.mockReset()
  slug.value = 'first-form'
})
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

describe('optional signer email verification', () => {
  it('labels the email and keeps code order left-to-right', async () => {
    const wrapper = render()
    expect(wrapper.get('label').attributes('for')).toBe(wrapper.get('input').attributes('id'))
    await enterCode(wrapper)
    expect(wrapper.get('[role="group"]').attributes('dir')).toBe('ltr')
    // The pin input takes its direction from its own prop, not the wrapper.
    expect(wrapper.get('[data-code]').attributes('dir')).toBe('ltr')
    expect(wrapper.get('[role="group"]').attributes('aria-label')).toBe('forms.signerIdentity.codeLabel')
  })

  it('serializes confirmation, resend and email changes', async () => {
    const wrapper = render()
    await enterCode(wrapper)
    let finish!: (result: object) => void
    api.fetch.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    await button(wrapper, 'verify').trigger('click')
    expect(button(wrapper, 'resend').attributes('disabled')).toBeDefined()
    expect(button(wrapper, 'changeEmail').attributes('disabled')).toBeDefined()
    await button(wrapper, 'resend').trigger('click')
    await button(wrapper, 'changeEmail').trigger('click')
    expect(api.fetch).toHaveBeenCalledTimes(2)
    finish({ identity_token: 'server-issued-token', email: 'signer@example.test' })
    await flushPromises()
    expect(setIdentity).toHaveBeenCalledExactlyOnceWith({ email: 'signer@example.test', token: 'server-issued-token' })
  })

  it.each([{}, { identity_token: '' }, { identity_token: 123 }])('rejects a malformed successful confirmation: %j', async response => {
    const wrapper = render()
    await enterCode(wrapper)
    api.fetch.mockResolvedValueOnce(response)
    await button(wrapper, 'verify').trigger('click')
    await flushPromises()
    expect(setIdentity).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alert"]').text()).toBe('forms.signerIdentity.genericError')
  })

  it.each(['form-change', 'unmount'])('ignores stale confirmations after %s', async reason => {
    const wrapper = render()
    await enterCode(wrapper)
    let finish!: (result: object) => void
    api.fetch.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    await button(wrapper, 'verify').trigger('click')
    if (reason === 'form-change') {
      slug.value = 'second-form'
      await wrapper.vm.$nextTick()
      expect(wrapper.find('input[type="email"]').exists()).toBe(true)
    } else {
      wrapper.unmount()
    }
    finish({ identity_token: 'old-form-token' })
    await flushPromises()
    expect(setIdentity).not.toHaveBeenCalled()
  })

  it('shows a recoverable error when form context is missing', async () => {
    slug.value = ''
    const wrapper = render()
    await wrapper.get('input[type="email"]').setValue('signer@example.test')
    await button(wrapper, 'sendCode').trigger('click')
    expect(api.fetch).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alert"]').text()).toBe('forms.signerIdentity.genericError')
  })
})
