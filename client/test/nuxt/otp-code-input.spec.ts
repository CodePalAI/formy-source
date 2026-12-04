import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import OtpCodeInput from '~/components/global/OtpCodeInput.vue'

const mountInput = (props = {}) => mount(OtpCodeInput, {
  props: { modelValue: '', ...props },
  attachTo: document.body,
})

const slotTexts = wrapper => wrapper.findAll('[aria-hidden="true"] > span').map(slot => slot.text())

describe('OtpCodeInput', () => {
  it('is one left-to-right numeric field, also inside a right-to-left page', () => {
    document.documentElement.setAttribute('dir', 'rtl')
    const wrapper = mountInput()
    const input = wrapper.get('[data-testid="otp-code-input"]')

    expect(wrapper.findAll('input')).toHaveLength(1)
    expect(wrapper.get('.otp-code-input > div').attributes('dir')).toBe('ltr')
    expect(input.attributes('dir')).toBe('ltr')
    expect(input.attributes('inputmode')).toBe('numeric')
    expect(input.attributes('autocomplete')).toBe('one-time-code')
    expect(input.attributes('maxlength')).toBeUndefined()

    wrapper.unmount()
    document.documentElement.removeAttribute('dir')
  })

  it('emits the digits in the order they were typed and draws them left to right', async () => {
    const wrapper = mountInput()
    await wrapper.get('input').setValue('569184')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['569184'])
    expect(wrapper.emitted('complete')).toEqual([['569184']])

    await wrapper.setProps({ modelValue: '569184' })
    expect(slotTexts(wrapper)).toEqual(['5', '6', '9', '1', '8', '4'])
    wrapper.unmount()
  })

  it('accepts a pasted grouped code and Arabic-Indic digits', async () => {
    const wrapper = mountInput()
    await wrapper.get('input').setValue('482 913')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['482913'])

    await wrapper.get('input').setValue('٤٨٢٩١٣')
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['482913'])
    wrapper.unmount()
  })

  it('drops non-digits and anything past six digits', async () => {
    const wrapper = mountInput()
    const input = wrapper.get('input')
    await input.setValue('12a34567')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['123456'])
    expect((input.element as HTMLInputElement).value).toBe('123456')
    wrapper.unmount()
  })

  it('emits complete once per finished code', async () => {
    const wrapper = mountInput()
    const input = wrapper.get('input')

    await input.setValue('12345')
    expect(wrapper.emitted('complete')).toBeUndefined()

    await wrapper.setProps({ modelValue: '12345' })
    await input.setValue('123456')
    await wrapper.setProps({ modelValue: '123456' })
    await input.setValue('123456')

    expect(wrapper.emitted('complete')).toEqual([['123456']])
    wrapper.unmount()
  })

  it('marks the field invalid for assistive technology', () => {
    const wrapper = mountInput({ invalid: true, describedby: 'code-error' })
    const input = wrapper.get('input')

    expect(input.attributes('aria-invalid')).toBe('true')
    expect(input.attributes('aria-describedby')).toBe('code-error')
    wrapper.unmount()
  })
})

const setNavigator = (name: string, value: unknown) => {
  Object.defineProperty(window.navigator, name, { value, configurable: true, writable: true })
}

const permissionStatus = (initial: string) => {
  const listeners = new Set<() => void>()
  return {
    state: initial,
    addEventListener: vi.fn((_type: string, listener: () => void) => listeners.add(listener)),
    removeEventListener: vi.fn((_type: string, listener: () => void) => listeners.delete(listener)),
    change(next: string) {
      this.state = next
      listeners.forEach(listener => listener())
    },
  }
}

const stubClipboard = ({ text = '', state = 'granted', queryThrows = false } = {}) => {
  const clipboard = { text, readText: vi.fn(() => Promise.resolve(clipboard.text)) }
  const status = permissionStatus(state)
  setNavigator('clipboard', clipboard)
  setNavigator('permissions', {
    query: vi.fn(() => (queryThrows ? Promise.reject(new TypeError('clipboard-read')) : Promise.resolve(status))),
  })
  return { clipboard, status }
}

const paste = (wrapper: ReturnType<typeof mountInput>, text: string) => {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } })
  wrapper.get('[data-testid="otp-code-input"]').element.dispatchEvent(event)
  return event
}

const lastValue = (wrapper: ReturnType<typeof mountInput>) => wrapper.emitted('update:modelValue')?.at(-1)?.[0]
const pasteButton = (wrapper: ReturnType<typeof mountInput>) => wrapper.find('[data-testid="otp-paste-button"]')

// Locale messages load lazily, so the test renderer shows message keys.
describe('OtpCodeInput clipboard', () => {
  const mounted: ReturnType<typeof mountInput>[] = []
  const mountTracked = (props = {}) => {
    const wrapper = mountInput({ clipboardAutofill: true, ...props })
    mounted.push(wrapper)
    return wrapper
  }

  afterEach(() => {
    mounted.splice(0).forEach(wrapper => wrapper.unmount())
    delete (window.navigator as any).clipboard
    delete (window.navigator as any).permissions
  })

  describe('pasting', () => {
    it('replaces a partly typed code with a full pasted one and submits it once', () => {
      const wrapper = mountTracked({ modelValue: '12' })

      const event = paste(wrapper, '482 913')

      expect(event.defaultPrevented).toBe(true)
      expect(wrapper.emitted('update:modelValue')).toEqual([['482913']])
      expect(wrapper.emitted('complete')).toEqual([['482913']])
      expect((wrapper.get('[data-testid="otp-code-input"]').element as HTMLInputElement).value).toBe('482913')
    })

    it('accepts a dashed code and Arabic-Indic digits', () => {
      const wrapper = mountTracked()

      paste(wrapper, '482-913')
      paste(wrapper, '٧٧١٢٠٤')

      expect(wrapper.emitted('complete')).toEqual([['482913'], ['771204']])
    })

    it('leaves a partial paste to the browser, as before', async () => {
      const wrapper = mountTracked({ modelValue: '12' })

      const event = paste(wrapper, '34')
      expect(event.defaultPrevented).toBe(false)
      expect(wrapper.emitted('update:modelValue')).toBeUndefined()

      await wrapper.get('[data-testid="otp-code-input"]').setValue('1234')
      expect(lastValue(wrapper)).toBe('1234')
      expect(wrapper.emitted('complete')).toBeUndefined()
    })

    it('ignores a paste while disabled', () => {
      const wrapper = mountTracked({ disabled: true })

      expect(paste(wrapper, '482913').defaultPrevented).toBe(false)
      expect(wrapper.emitted('complete')).toBeUndefined()
    })
  })

  describe('reading a copied code', () => {
    it('fills in and submits a copied code when clipboard reading is already allowed', async () => {
      const { clipboard } = stubClipboard({ text: ' 482 913 ', state: 'granted' })

      const wrapper = mountTracked()
      await flushPromises()

      expect(clipboard.readText).toHaveBeenCalledTimes(1)
      expect(lastValue(wrapper)).toBe('482913')
      expect(wrapper.emitted('complete')).toEqual([['482913']])
      expect(pasteButton(wrapper).exists()).toBe(false)
    })

    it('never reads the clipboard on its own without the permission', async () => {
      const { clipboard } = stubClipboard({ text: '482913', state: 'prompt' })

      const wrapper = mountTracked()
      await flushPromises()
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()

      expect(clipboard.readText).not.toHaveBeenCalled()
      expect(wrapper.emitted('complete')).toBeUndefined()
      expect(pasteButton(wrapper).exists()).toBe(true)
    })

    it('ignores clipboard text that is more than the code', async () => {
      stubClipboard({ text: 'Your code is 482913', state: 'granted' })

      const wrapper = mountTracked()
      await flushPromises()

      expect(wrapper.emitted('complete')).toBeUndefined()
    })

    it('does not submit the same copied code again on returning to the tab', async () => {
      const { clipboard } = stubClipboard({ text: '482913', state: 'granted' })

      const wrapper = mountTracked()
      await flushPromises()
      window.dispatchEvent(new Event('focus'))
      await flushPromises()
      document.dispatchEvent(new Event('visibilitychange'))
      await flushPromises()

      expect(clipboard.readText).toHaveBeenCalledTimes(3)
      expect(wrapper.emitted('complete')).toEqual([['482913']])

      clipboard.text = '771 204'
      window.dispatchEvent(new Event('focus'))
      await flushPromises()

      expect(wrapper.emitted('complete')).toEqual([['482913'], ['771204']])
    })

    it('does not submit a pasted code again once reading is allowed', async () => {
      const { status } = stubClipboard({ text: '482913', state: 'prompt' })
      const wrapper = mountTracked()
      await flushPromises()

      paste(wrapper, '482913')
      status.change('granted')
      window.dispatchEvent(new Event('focus'))
      await flushPromises()

      expect(wrapper.emitted('complete')).toEqual([['482913']])
      expect(pasteButton(wrapper).exists()).toBe(false)
    })

    it('is off unless the screen asks for it', async () => {
      const { clipboard } = stubClipboard({ text: '482913', state: 'granted' })

      const wrapper = mountTracked({ clipboardAutofill: false })
      await flushPromises()
      window.dispatchEvent(new Event('focus'))
      await flushPromises()
      const byDefault = mountInput()
      mounted.push(byDefault)
      await flushPromises()

      expect(clipboard.readText).not.toHaveBeenCalled()
      expect(wrapper.emitted('complete')).toBeUndefined()
      expect(byDefault.emitted('complete')).toBeUndefined()
      expect(pasteButton(wrapper).exists()).toBe(true)
      expect(pasteButton(byDefault).exists()).toBe(true)
    })

    it('ignores a copied date or amount', async () => {
      const { clipboard } = stubClipboard({ text: '20.11.26', state: 'granted' })

      const wrapper = mountTracked()
      await flushPromises()
      clipboard.text = '123.456'
      window.dispatchEvent(new Event('focus'))
      await flushPromises()

      expect(clipboard.readText).toHaveBeenCalledTimes(2)
      expect(wrapper.emitted('complete')).toBeUndefined()
    })

    it('does not keep listening for the permission after it is gone', async () => {
      const status = permissionStatus('granted')
      let answer: (value: unknown) => void = () => {}
      setNavigator('clipboard', { readText: vi.fn(() => Promise.resolve('482913')) })
      setNavigator('permissions', { query: vi.fn(() => new Promise((resolve) => { answer = resolve })) })

      const wrapper = mountInput({ clipboardAutofill: true })
      wrapper.unmount()
      answer(status)
      await flushPromises()

      expect(status.addEventListener).not.toHaveBeenCalled()
      expect(wrapper.emitted('complete')).toBeUndefined()
    })

    it('does not read while disabled', async () => {
      const { clipboard } = stubClipboard({ text: '482913', state: 'granted' })

      mountTracked({ disabled: true })
      await flushPromises()

      expect(clipboard.readText).not.toHaveBeenCalled()
    })
  })

  describe('paste code button', () => {
    it('pastes and submits the copied code on click', async () => {
      const { clipboard } = stubClipboard({ text: '482-913', state: 'prompt' })
      const wrapper = mountTracked({ modelValue: '9' })
      await flushPromises()

      const button = pasteButton(wrapper)
      expect(button.attributes('type')).toBe('button')
      expect(button.text()).toBe('otp_input.paste_code')

      await button.trigger('click')
      await flushPromises()

      expect(clipboard.readText).toHaveBeenCalledTimes(1)
      expect(wrapper.emitted('update:modelValue')).toEqual([['482913']])
      expect(wrapper.emitted('complete')).toEqual([['482913']])
    })

    it('says so when the clipboard holds no code', async () => {
      stubClipboard({ text: 'hello', state: 'prompt' })
      const wrapper = mountTracked()
      await flushPromises()

      await pasteButton(wrapper).trigger('click')
      await flushPromises()

      expect(wrapper.emitted('complete')).toBeUndefined()
      expect(wrapper.get('[role="status"]').text()).toBe('otp_input.paste_no_code')
    })

    it('says so when the browser refuses to read the clipboard', async () => {
      const { clipboard } = stubClipboard({ state: 'prompt' })
      clipboard.readText.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
      const wrapper = mountTracked()
      await flushPromises()

      await pasteButton(wrapper).trigger('click')
      await flushPromises()

      expect(wrapper.emitted('complete')).toBeUndefined()
      expect(wrapper.get('[role="status"]').text()).toBe('otp_input.paste_failed')
    })

    it('is offered where the browser does not know the clipboard permission (Firefox)', async () => {
      const { clipboard } = stubClipboard({ text: '482913', queryThrows: true })
      const wrapper = mountTracked()
      await flushPromises()

      expect(clipboard.readText).not.toHaveBeenCalled()
      expect(pasteButton(wrapper).exists()).toBe(true)
    })

    it('is hidden where the clipboard cannot be read, or reading was denied', async () => {
      const unsupported = mountTracked()
      await flushPromises()
      expect(pasteButton(unsupported).exists()).toBe(false)

      stubClipboard({ state: 'denied' })
      const denied = mountTracked()
      await flushPromises()
      expect(pasteButton(denied).exists()).toBe(false)
    })
  })
})
