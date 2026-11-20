// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { mount } from '@vue/test-utils'
import RecaptchaV2 from '../../components/forms/heavy/components/RecaptchaV2.vue'
import CaptchaInput from '../../components/forms/heavy/components/CaptchaInput.vue'

/**
 * Google calls reCAPTCHA's error-callback when the widget cannot continue and
 * leaves recovery to the page. RecaptchaV2 reset the widget on every error,
 * so a lasting one (a site key Google rejects, a filter that blocks the frame)
 * reloaded it about four times in three seconds, without end, on customers'
 * public forms (a11y audit, 2026-10-24). Resets now back off and stop after
 * three; the form's load-error message and retry button stay up.
 *
 * The widget is Google's, so its script is faked: the script tag the
 * component appends "loads" by installing a stand-in `grecaptcha` that
 * records the options it was rendered with.
 */

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ locale: { __v_isRef: true, value: 'he' }, t: (key: string) => key }),
}))
vi.stubGlobal('useI18n', () => ({ locale: { __v_isRef: true, value: 'he' }, t: (key: string) => key }))

type Options = {
  sitekey: string
  theme: string
  hl: string
  callback: (token: string) => void
  'expired-callback': () => void
  'error-callback': () => void
}

let google: { render: ReturnType<typeof vi.fn>, reset: ReturnType<typeof vi.fn>, options: Options | null }
const mounted: Array<{ unmount: () => void }> = []

beforeEach(() => {
  let widgets = 0
  google = {
    render: vi.fn((_element: Element, options: Options) => {
      google.options = options
      return ++widgets
    }),
    reset: vi.fn(),
    options: null,
  }
  const append = document.head.appendChild.bind(document.head)
  vi.spyOn(document.head, 'appendChild').mockImplementation(<T extends Node>(node: T): T => {
    const appended = append(node)
    if (node instanceof HTMLScriptElement && node.id === 'recaptcha-script') {
      Reflect.set(window, 'grecaptcha', google)
      queueMicrotask(() => node.onload?.(new Event('load')))
    }
    return appended
  })
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
  Reflect.deleteProperty(window, 'grecaptcha')
})

const widget = async () => {
  const wrapper = mount(RecaptchaV2, { props: { sitekey: 'site-key', language: 'he' }, attachTo: document.body })
  mounted.push(wrapper)
  await vi.waitFor(() => expect(google.render).toHaveBeenCalledTimes(1))
  vi.useFakeTimers()
  return wrapper
}

const providerError = () => google.options!['error-callback']()

describe('a working widget behaves as it always did', () => {
  it('renders with the key, theme and Google\'s code for Hebrew', async () => {
    await widget()
    expect(google.options).toMatchObject({ sitekey: 'site-key', theme: 'light', hl: 'iw' })
  })

  it('passes a token and an expiry on', async () => {
    const wrapper = await widget()
    google.options!.callback('token-1')
    google.options!['expired-callback']()
    expect(wrapper.emitted('verify')).toEqual([['token-1']])
    expect(wrapper.emitted('expired')).toHaveLength(1)
    expect(google.reset).not.toHaveBeenCalled()
  })

  it('resets at once on a single error, and says so', async () => {
    const wrapper = await widget()
    providerError()
    expect(wrapper.emitted('load-error')).toHaveLength(1)
    expect(google.reset).toHaveBeenCalledTimes(1)
    expect(google.reset).toHaveBeenLastCalledWith(1)
  })
})

describe('a lasting error', () => {
  it('backs off to 2 s and 4 s, then leaves the widget alone', async () => {
    const wrapper = await widget()

    providerError()
    expect(google.reset).toHaveBeenCalledTimes(1)

    providerError()
    vi.advanceTimersByTime(1999)
    expect(google.reset).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(google.reset).toHaveBeenCalledTimes(2)

    providerError()
    vi.advanceTimersByTime(3999)
    expect(google.reset).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(1)
    expect(google.reset).toHaveBeenCalledTimes(3)

    providerError()
    providerError()
    vi.advanceTimersByTime(60_000)
    expect(google.reset).toHaveBeenCalledTimes(3)
    // Every error is still reported, so the retry message never goes away.
    expect(wrapper.emitted('load-error')).toHaveLength(5)
  })

  it('does not stack resets while one is waiting', async () => {
    await widget()
    providerError()
    providerError()
    providerError()
    vi.advanceTimersByTime(2000)
    expect(google.reset).toHaveBeenCalledTimes(2)
  })

  it('starts the count again once a token comes through', async () => {
    await widget()
    providerError()
    providerError()
    vi.advanceTimersByTime(2000)
    google.options!.callback('token-2')
    providerError()
    expect(google.reset).toHaveBeenCalledTimes(3)
  })

  it('starts the count again when the form resets the widget', async () => {
    const wrapper = await widget()
    for (let i = 0; i < 4; i++) {
      providerError()
      vi.advanceTimersByTime(4000)
    }
    expect(google.reset).toHaveBeenCalledTimes(3)
    await (wrapper.vm as unknown as { reset: () => Promise<unknown> }).reset()
    expect(google.reset).toHaveBeenCalledTimes(4)
    providerError()
    expect(google.reset).toHaveBeenCalledTimes(5)
  })

  it('cancels a waiting reset when the widget goes away', async () => {
    const wrapper = await widget()
    providerError()
    providerError()
    mounted.splice(mounted.indexOf(wrapper), 1)
    wrapper.unmount()
    const afterUnmount = google.reset.mock.calls.length
    vi.advanceTimersByTime(10_000)
    expect(google.reset).toHaveBeenCalledTimes(afterUnmount)
  })
})

describe('on the form', () => {
  it('keeps the retry message and button up after the resets stop, and the button starts over', async () => {
    const form = reactive<Record<string, unknown>>({ 'g-recaptcha-response': null, errors: { clear: vi.fn() } })
    const wrapper = mount(CaptchaInput, {
      props: { provider: 'recaptcha', form, siteKey: 'site-key', language: 'he' },
      attachTo: document.body,
      global: {
        mocks: { $t: (key: string) => key },
        stubs: { HasError: true, 'has-error': true },
      },
    })
    mounted.push(wrapper)
    await vi.waitFor(() => expect(google.render).toHaveBeenCalledTimes(1))
    vi.useFakeTimers()

    for (let i = 0; i < 6; i++) {
      providerError()
      vi.advanceTimersByTime(4000)
    }
    await wrapper.vm.$nextTick()

    expect(google.reset).toHaveBeenCalledTimes(3)
    const status = wrapper.get('[role="status"]')
    expect(status.text()).toContain('forms.captcha.load_error')
    const retry = status.get('button')
    expect(retry.text()).toBe('forms.captcha.retry')
    expect(form['g-recaptcha-response']).toBeNull()

    await retry.trigger('click')
    await vi.waitFor(() => expect(google.render).toHaveBeenCalledTimes(2))
    const resets = google.reset.mock.calls.length
    providerError()
    expect(google.reset).toHaveBeenCalledTimes(resets + 1)
  })
})
