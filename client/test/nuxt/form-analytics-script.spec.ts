import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { writeTrackingConsent } from '~/lib/privacy/form-tracking-consent.js'

// Where the page may run the owner's scripts (custom domain, or self-hosted
// with custom code on) is decided by lib/utils.js; each test sets it.
const ownerScripts = vi.hoisted(() => ({ allowed: false }))
vi.mock('~/lib/utils.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ownerScriptsAllowed: () => ownerScripts.allowed,
}))

const headScriptsText = () => Array.from(document.head.querySelectorAll('script'))
  .map(script => `${script.getAttribute('src') || ''}\n${script.textContent || ''}`)
  .join('\n')

const settle = async () => {
  await flushPromises()
  await new Promise(resolve => setTimeout(resolve, 50))
  await flushPromises()
}

let formCounter = 0

const mountScript = async (analytics: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
  const { default: FormAnalyticsScript } = await import('~/components/open/forms/FormAnalyticsScript.vue')
  formCounter += 1
  const form = { id: 9000 + formCounter, slug: `form-${formCounter}`, analytics, ...extra }
  writeTrackingConsent(window.localStorage, form.id, true)
  const wrapper = mount(FormAnalyticsScript, {
    props: { form },
    global: {
      stubs: {
        FormTrackingConsent: {
          name: 'FormTrackingConsent',
          props: ['provider', 'consent', 'embedded'],
          template: '<div data-testid="consent" :data-provider="provider ?? \'\'" />',
        },
      },
    },
  })
  await settle()
  return { wrapper, form }
}

describe('FormAnalyticsScript', () => {
  const mounted: Array<{ unmount: () => void }> = []

  beforeEach(() => {
    ownerScripts.allowed = false
  })

  afterEach(async () => {
    mounted.splice(0).forEach(wrapper => wrapper.unmount())
    await settle()
    window.localStorage.clear()
  })

  it('does not load Google Tag Manager on Formy\'s own address', async () => {
    const { wrapper } = await mountScript({ provider: 'gtm', tracking_id: 'GTM-ABC1234' })
    mounted.push(wrapper)

    expect(headScriptsText()).not.toContain('GTM-ABC1234')
    expect(headScriptsText()).not.toContain('gtm.js')
    expect(wrapper.get('[data-testid="consent"]').attributes('data-provider')).toBe('')
  })

  it('does not load it on Formy\'s address even for a form that has a custom domain', async () => {
    const { wrapper } = await mountScript({ provider: 'gtm', tracking_id: 'GTM-ABC1234' }, { custom_domain: 'forms.example.com' })
    mounted.push(wrapper)

    expect(headScriptsText()).not.toContain('GTM-ABC1234')
  })

  it('does not load a container id saved under Google Analytics on Formy\'s address', async () => {
    const { wrapper } = await mountScript({ provider: 'google_analytics', tracking_id: 'GTM-ABC1234' })
    mounted.push(wrapper)

    expect(headScriptsText()).not.toContain('GTM-ABC1234')
    expect(wrapper.get('[data-testid="consent"]').attributes('data-provider')).toBe('')
  })

  it('loads a container id saved under Google Analytics as Tag Manager on the custom domain', async () => {
    ownerScripts.allowed = true
    const { wrapper } = await mountScript({ provider: 'google_analytics', tracking_id: 'GTM-ABC1234' })
    mounted.push(wrapper)

    expect(headScriptsText()).toContain("'dataLayer','GTM-ABC1234'")
    expect(headScriptsText()).not.toContain('gtag/js?id=GTM-ABC1234')
    expect(wrapper.get('[data-testid="consent"]').attributes('data-provider')).toBe('gtm')
  })

  it('loads Google Tag Manager on the form\'s custom domain', async () => {
    ownerScripts.allowed = true
    const { wrapper } = await mountScript({ provider: 'gtm', tracking_id: 'GTM-ABC1234' })
    mounted.push(wrapper)

    expect(headScriptsText()).toContain('GTM-ABC1234')
    expect(wrapper.get('[data-testid="consent"]').attributes('data-provider')).toBe('gtm')
  })

  it('loads Google Analytics and the Meta Pixel on Formy\'s own address', async () => {
    const ga = await mountScript({ provider: 'google_analytics', tracking_id: 'G-ABC123XYZ9' })
    mounted.push(ga.wrapper)
    expect(headScriptsText()).toContain('gtag/js?id=G-ABC123XYZ9')

    const pixel = await mountScript({ provider: 'meta_pixel', tracking_id: '1234567890123456' })
    mounted.push(pixel.wrapper)
    expect(headScriptsText()).toContain("fbq('init', '1234567890123456')")
  })

  it.each([
    ['google_analytics', 'UA-12345-1'],
    ['google_analytics', 'G-ABC_123.XYZ'],
    ['meta_pixel', 'abc123'],
    ['meta_pixel', '12345.6'],
    ['meta_pixel', '123456789'],
    ['google_analytics', 'G-ABC'],
    ['gtm', 'GTM-ABCDEFGHIJKLM'],
    ['gtm', 'GTM_ABC1234'],
    ['gtm', 'G-ABC1234'],
    ['unknown', '12345'],
  ])('loads nothing for %s id %s', async (provider, trackingId) => {
    ownerScripts.allowed = true
    const { wrapper } = await mountScript({ provider, tracking_id: trackingId })
    mounted.push(wrapper)

    expect(headScriptsText()).not.toContain(trackingId)
    expect(wrapper.get('[data-testid="consent"]').attributes('data-provider')).toBe('')
  })
})
