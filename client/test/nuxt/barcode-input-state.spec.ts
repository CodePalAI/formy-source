// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, nextTick, reactive, ref } from 'vue'
import Errors from '~/composables/lib/vForm/Errors'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

const cameraClosed = vi.fn()
const CameraStub = defineComponent({
  emits: ['barcodeDetected', 'stopWebcam'],
  beforeUnmount: cameraClosed,
  template: '<div data-testid="scanner-surface" />',
})
const BarcodeInput = (await import('~/components/forms/heavy/BarcodeInput.vue')).default

function mountInput(
  value: unknown = null,
  props: Record<string, unknown> = {},
  binding: 'form' | 'model' | 'injected' = 'form',
) {
  const form = reactive({ code: value, errors: new Errors() })
  const formRef = ref(form)
  const wrapper = mount(BarcodeInput, {
    props: {
      name: 'code',
      label: 'Order code',
      ...(binding === 'form' ? { form } : binding === 'model' ? { modelValue: value } : {}),
      ...props,
    },
    global: {
      mocks: { $t: translate },
      provide: binding === 'injected' ? { form: formRef } : {},
      stubs: {
        CameraUpload: CameraStub,
        ClientOnly: { template: '<slot />' },
        Icon: true,
      },
    },
  })
  return { wrapper, form, formRef }
}

function press(element: Element, key: 'Enter' | ' ') {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  element.dispatchEvent(event)
  return event
}

async function scan(wrapper: ReturnType<typeof mountInput>['wrapper'], value = 'new-code') {
  await wrapper.get('#code').trigger('click')
  wrapper.getComponent(CameraStub).vm.$emit('barcodeDetected', value)
  await nextTick()
}

beforeEach(() => {
  cameraClosed.mockClear()
  vi.stubGlobal('navigator', {
    userAgent: 'Controlled barcode field fixture',
    mediaDevices: {
      getUserMedia: () => Promise.reject(new DOMException('No hardware in field fixtures', 'NotAllowedError')),
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('barcode value ownership', () => {
  it.each(['form', 'model', 'injected'] as const)('preserves an existing %s-bound code without writing on mount', binding => {
    const { wrapper, form } = mountInput('saved-code', {}, binding)

    expect(wrapper.text()).toContain('saved-code')
    expect(form.code).toBe('saved-code')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('follows an updated model prop without emitting a replacement', async () => {
    const { wrapper } = mountInput(null, {}, 'model')
    await wrapper.setProps({ modelValue: 'external-code' })

    expect(wrapper.text()).toContain('external-code')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('follows an external form value update', async () => {
    const { wrapper, form } = mountInput()
    form.code = 'external-code'
    await nextTick()

    expect(wrapper.text()).toContain('external-code')
    expect(form.code).toBe('external-code')
  })

  it('switches to a replacement response without changing either stored answer', async () => {
    const { wrapper, form } = mountInput('first-code')
    const nextForm = reactive({ code: 'second-code', errors: new Errors() })
    await wrapper.setProps({ form: nextForm })

    expect(wrapper.text()).toContain('second-code')
    expect(wrapper.text()).not.toContain('first-code')
    expect(form.code).toBe('first-code')
    expect(nextForm.code).toBe('second-code')
  })

  it.each(['0', '00001234'])('preserves the exact code %s', value => {
    const { wrapper, form } = mountInput(value)

    expect(wrapper.text()).toContain(value)
    expect(form.code).toBe(value)
  })

  it('does not clear an existing validation error merely by mounting', () => {
    const form = reactive({ code: 'saved-code', errors: new Errors() })
    form.errors.set('code', 'Controlled invalid code')
    const { wrapper } = mountInput(null, { form })

    expect(form.errors.get('code')).toBe('Controlled invalid code')
    expect(wrapper.get('#code').attributes('aria-invalid')).toBe('true')
  })

  it('still stores a current scan and closes the scanner', async () => {
    const { wrapper, form } = mountInput()
    await scan(wrapper)

    expect(form.code).toBe('new-code')
    expect(wrapper.text()).toContain('new-code')
    expect(wrapper.find('[data-testid="scanner-surface"]').exists()).toBe(false)
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['new-code'])
  })

  it('still clears a scanned code through the visible control', async () => {
    const { wrapper, form } = mountInput()
    await scan(wrapper)
    await wrapper.get('button').trigger('click')

    expect(form.code).toBeNull()
    expect(wrapper.get('#code').attributes('role')).toBe('button')
  })
})

describe('barcode interaction semantics', () => {
  it.each(['Enter', ' '] as const)('opens the scanner with %s', async key => {
    const { wrapper } = mountInput()
    const event = press(wrapper.get('#code').element, key)
    await nextTick()

    expect(event.defaultPrevented).toBe(true)
    expect(wrapper.find('[data-testid="scanner-surface"]').exists()).toBe(true)
  })

  it('preserves explicit Enter passthrough', async () => {
    const { wrapper } = mountInput(null, { preventEnter: false })
    const event = press(wrapper.get('#code').element, 'Enter')
    await nextTick()

    expect(event.defaultPrevented).toBe(false)
    expect(wrapper.find('[data-testid="scanner-surface"]').exists()).toBe(false)
  })

  it('gives the clear control an accessible name tied to the question', async () => {
    const { wrapper } = mountInput()
    await scan(wrapper)
    const clear = wrapper.get('button')

    expect(clear.attributes('aria-label')).toBe(`Order code, ${translate('forms.barcodeInput.clearValue')}`)
  })

  it('does not advertise a camera action or tab stop for an empty read-only field', () => {
    const { wrapper } = mountInput(null, { disabled: true })

    expect(wrapper.find('[role="button"]').exists()).toBe(false)
    expect(wrapper.get('#code').attributes('role')).toBe('group')
    expect(wrapper.get('#code').attributes('tabindex')).not.toBe('0')
    expect(wrapper.text()).not.toContain(translate('forms.barcodeInput.clickToOpenCamera'))
  })

  it('shows an existing read-only code without offering to remove it', () => {
    const { wrapper, form } = mountInput('saved-code', { disabled: true })

    expect(wrapper.text()).toContain('saved-code')
    expect(form.code).toBe('saved-code')
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.find('[role="button"]').exists()).toBe(false)
  })

  it('closes capture when the field becomes read-only without reopening it on restoration', async () => {
    const { wrapper } = mountInput()
    await wrapper.get('#code').trigger('click')
    expect(wrapper.find('[data-testid="scanner-surface"]').exists()).toBe(true)
    await wrapper.setProps({ disabled: true })

    expect(wrapper.find('[data-testid="scanner-surface"]').exists()).toBe(false)
    expect(cameraClosed).toHaveBeenCalledOnce()
    await wrapper.setProps({ disabled: false })
    expect(wrapper.find('[data-testid="scanner-surface"]').exists()).toBe(false)
    await wrapper.get('#code').trigger('click')
    expect(wrapper.find('[data-testid="scanner-surface"]').exists()).toBe(true)
  })

  it('does not accept a queued scan after becoming read-only', async () => {
    const { wrapper, form } = mountInput()
    await wrapper.get('#code').trigger('click')
    await wrapper.setProps({ disabled: true })
    wrapper.vm.handleBarcodeDetected('late-code')
    await nextTick()

    expect(form.code).toBeNull()
  })

  it('does not accept a queued scan after the user closes capture', async () => {
    const { wrapper, form } = mountInput()
    await wrapper.get('#code').trigger('click')
    wrapper.vm.stopScanning()
    wrapper.vm.handleBarcodeDetected('late-code')
    await nextTick()

    expect(form.code).toBeNull()
  })

  it('does not let a stale clear action remove a read-only answer', async () => {
    const { wrapper, form } = mountInput()
    await scan(wrapper)
    await wrapper.setProps({ disabled: true })
    wrapper.vm.clearValue()
    await nextTick()

    expect(form.code).toBe('new-code')
  })
})
