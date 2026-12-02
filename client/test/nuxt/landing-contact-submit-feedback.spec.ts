import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { nextTick } from 'vue'
import LandingContact from '../../components/landing/LandingContact.vue'
import { COOKIE_CONSENT_NAME } from '../../lib/privacy/cookie-consent.js'

const { fetchMock, trackMock, acquisitionMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  trackMock: vi.fn(),
  acquisitionMock: vi.fn<() => Record<string, string>>(() => ({ landing_page: '/pricing' })),
}))
mockNuxtImport('opnFetch', () => fetchMock)
mockNuxtImport('useMarketingConversions', () => () => ({ track: trackMock }))
mockNuxtImport('useAttribution', () => () => ({ getPayload: acquisitionMock }))
enableAutoUnmount(afterEach)
afterEach(() => {
  vi.restoreAllMocks()
  document.cookie = `${COOKIE_CONSENT_NAME}=; Max-Age=0; path=/`
})
beforeEach(() => {
  fetchMock.mockReset()
  trackMock.mockReset()
  acquisitionMock.mockReset().mockReturnValue({ landing_page: '/pricing' })
})

const options = {
  props: {
    primaryCta: { label: 'התחילו', to: '/register' },
    ctaWithRef: (cta: unknown) => cta,
  },
  global: {
    stubs: {
      LandingSceneCta: true, Icon: true,
      NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
    },
  },
}
const createWrapper = () => mount(LandingContact, options)
async function fillContact(wrapper: ReturnType<typeof createWrapper>) {
  await wrapper.get('#lpc-name').setValue('Synthetic Prospect')
  await wrapper.get('#lpc-email').setValue('prospect@example.test')
  await wrapper.get('#lpc-phone').setValue('0501234567')
  await wrapper.get('#lpc-message').setValue('Synthetic inquiry for our team.')
}
function sentBody(call: number): FormData {
  return fetchMock.mock.calls[call][1].body
}

/**
 * onSubmit() cleared `submitError` and then returned early when client-side
 * validation failed, so the role="alert" banner rendered nothing. Focus stays
 * on the submit button, which means the per-field messages — reachable only via
 * aria-describedby once focus enters the field — were never announced. Pressing
 * "send" was completely silent for screen reader users (WCAG 3.3.1).
 *
 * The 422 branch of the same function already showed this exact banner.
 */
describe('LandingContact failed submit feedback', () => {
  it('announces the failure instead of failing silently', async () => {
    const wrapper = createWrapper()

    await wrapper.get('form').trigger('submit')
    await nextTick()

    const alert = wrapper.find('[role="alert"]')
    expect(alert.exists()).toBe(true)
    expect(alert.text().trim().length).toBeGreaterThan(0)
  })

  describe('LandingContact bounded retry and readiness', () => {
    it('natively disables cold SSR controls and prevents a default GET with contact data', async () => {
      const html = await renderToString(LandingContact, options)
      const container = document.createElement('div')
      container.innerHTML = html
      const form = container.querySelector('form')!
      expect(form.getAttribute('method')).toBe('POST')
      expect(form.getAttribute('aria-busy')).toBe('true')
      expect([...form.querySelectorAll('input, textarea, button')].every(control => control.matches(':disabled'))).toBe(true)
      expect(form.querySelector('a[href="/privacy-policy"]')?.matches(':disabled')).toBe(false)
    })

    it('enables mounted controls and links to the privacy notice', async () => {
      const wrapper = createWrapper()
      await nextTick()
      expect(wrapper.get('form').attributes('aria-busy')).toBe('false')
      expect(wrapper.find('fieldset[disabled]').exists()).toBe(false)
      expect(wrapper.get('a[href="/privacy-policy"]').text()).toContain('מדיניות הפרטיות')
    })

    it('sends only once while a submission is in flight', async () => {
      let resolve!: (value: object) => void
      fetchMock.mockImplementation(() => new Promise(done => { resolve = done }))
      const wrapper = createWrapper()
      await fillContact(wrapper)
      await wrapper.get('form').trigger('submit')
      await wrapper.get('form').trigger('submit')
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(wrapper.get('#lpc-email').element.matches(':disabled')).toBe(true)
      expect(sentBody(0).get('request_id')).toMatch(/^[0-9a-f-]{36}$/)
      resolve({ message: 'Accepted' })
      await flushPromises()
    })

    it('retains the same request ID and acquisition on transport retry and resets after success', async () => {
      fetchMock.mockRejectedValueOnce(new Error('Synthetic lost response'))
        .mockResolvedValue({ marketing_event: { id: 'lead:synthetic' } })
      const wrapper = createWrapper()
      await fillContact(wrapper)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(wrapper.get('#lpc-email').element.matches(':disabled')).toBe(true)
      acquisitionMock.mockReturnValue({ landing_page: '/' })
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(sentBody(1).get('request_id')).toBe(sentBody(0).get('request_id'))
      expect(sentBody(1).get('acquisition[landing_page]')).toBe('/pricing')
      expect(trackMock).toHaveBeenCalledTimes(1)
      await wrapper.get('.lpc-success button').trigger('click')
      await fillContact(wrapper)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(sentBody(2).get('request_id')).not.toBe(sentBody(0).get('request_id'))
    })

    it.each(['sales_retry_pending', 'sales_retry_conflict', 'sales_retry_uncertain'])('shows %s as uncertain rather than success', async (code) => {
      fetchMock.mockRejectedValue({ response: { status: code === 'sales_retry_uncertain' ? 503 : 409, _data: { code } } })
      const wrapper = createWrapper()
      await fillContact(wrapper)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(wrapper.find('.lpc-success').exists()).toBe(false)
      expect(wrapper.get('[role="alert"]').text()).toContain('לא ניתן לאשר')
      expect(trackMock).not.toHaveBeenCalled()
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(sentBody(1).get('request_id')).toBe(sentBody(0).get('request_id'))
    })

    it('unlocks a draft rejected by initial validation without silently resending it', async () => {
      fetchMock.mockRejectedValueOnce({ response: { status: 422, _data: { errors: { phone: ['Invalid phone'] } } } })
        .mockResolvedValue({ message: 'Accepted' })
      const wrapper = createWrapper()
      await fillContact(wrapper)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(wrapper.get('#lpc-phone').element.matches(':disabled')).toBe(false)
      await wrapper.get('#lpc-phone').setValue('0507654321')
      expect(fetchMock).toHaveBeenCalledTimes(1)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(sentBody(1).get('request_id')).not.toBe(sentBody(0).get('request_id'))
      expect(sentBody(1).get('phone')).toBe('0507654321')
    })

    it('does not unlock an ambiguous earlier attempt when a later retry returns validation errors', async () => {
      fetchMock.mockRejectedValueOnce(new Error('Synthetic lost response'))
        .mockRejectedValue({ response: { status: 422, _data: { errors: { phone: ['Invalid phone'] } } } })
      const wrapper = createWrapper()
      await fillContact(wrapper)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(wrapper.get('#lpc-phone').element.matches(':disabled')).toBe(true)
      expect(sentBody(1).get('request_id')).toBe(sentBody(0).get('request_id'))
      expect(wrapper.get('[role="alert"]').text()).toContain('לא ניתן לאשר')
    })

    it('does not retransmit frozen advertising identifiers after consent changes', async () => {
      function setConsent(marketing: boolean) {
        document.cookie = `${COOKIE_CONSENT_NAME}=${encodeURIComponent(JSON.stringify({ version: 1, analytics: false, marketing }))}; path=/`
      }
      setConsent(true)
      acquisitionMock.mockReturnValue({ landing_page: '/pricing', fbp: 'synthetic-ad-id' })
      fetchMock.mockRejectedValue(new Error('Synthetic lost response'))
      const wrapper = createWrapper()
      await fillContact(wrapper)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(sentBody(0).get('acquisition[fbp]')).toBe('synthetic-ad-id')
      setConsent(false)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(wrapper.get('[role="alert"]').text()).toContain('העדפות הפרסום השתנו')
      expect(trackMock).not.toHaveBeenCalled()
    })

    it('does not automatically submit again once the original retry window expires', async () => {
      const start = Date.now()
      vi.spyOn(Date, 'now').mockReturnValue(start)
      fetchMock.mockRejectedValue(new Error('Synthetic lost response'))
      const wrapper = createWrapper()
      await fillContact(wrapper)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      vi.mocked(Date.now).mockReturnValue(start + 900_000)
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(wrapper.get('[role="alert"]').text()).toContain('חלון הניסיון החוזר הסתיים')
    })
  })

  it('marks the empty required fields as invalid', async () => {
    const wrapper = createWrapper()

    await wrapper.get('form').trigger('submit')
    await nextTick()

    expect(wrapper.findAll('[aria-invalid="true"]').length).toBeGreaterThan(0)
  })

  it('prefills the subject a page passes, sends it, and keeps it after a reset', async () => {
    fetchMock.mockResolvedValue({ message: 'Accepted' })
    const subject = 'סטודיו מסמכים – בקשה להדגמה'
    const wrapper = mount(LandingContact, { ...options, props: { ...options.props, subject } })
    await nextTick()
    expect((wrapper.get('#lpc-subject').element as HTMLInputElement).value).toBe(subject)

    await fillContact(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(sentBody(0).get('subject')).toBe(subject)

    await wrapper.get('.lpc-success button').trigger('click')
    await nextTick()
    expect((wrapper.get('#lpc-subject').element as HTMLInputElement).value).toBe(subject)
  })

  it('leaves the subject empty when no page sets one', async () => {
    const wrapper = createWrapper()
    await nextTick()
    expect((wrapper.get('#lpc-subject').element as HTMLInputElement).value).toBe('')
  })

  it('moves focus to the first invalid field', async () => {
    const wrapper = createWrapper()
    // focus() is only observable against a real document.
    document.body.appendChild(wrapper.element as HTMLElement)

    await wrapper.get('form').trigger('submit')
    await nextTick()
    await nextTick()

    const first = wrapper.element.querySelector('[aria-invalid="true"]')
    expect(first).not.toBeNull()
    expect(document.activeElement).toBe(first)
  })
})
