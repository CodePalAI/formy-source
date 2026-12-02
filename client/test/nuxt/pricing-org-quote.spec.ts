import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { enableAutoUnmount, flushPromises, mount, renderToString } from '@vue/test-utils'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useState } from '#imports'
import Tiers from '../../components/pricing/Tiers.vue'
import PricingOrgBand from '../../components/pricing/PricingOrgBand.vue'
import LandingProofPricing from '../../components/landing/LandingProofPricing.vue'
import { COOKIE_CONSENT_NAME } from '../../lib/privacy/cookie-consent.js'

const { fetchMock, trackMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  trackMock: vi.fn(),
}))
mockComponent('NuxtLink', async () => {
  const { defineComponent, h } = await import('vue')
  const { createMemoryHistory, createRouter } = await import('vue-router')
  const router = createRouter({
    history: createMemoryHistory(),
    routes: ['register', 'login', 'templates', 'pricing', 'home', 'features'].map(name => ({ path: `/${name}`, name, component: {} }))
      .concat([
        { path: '/', name: 'index', component: {} },
        { path: '/forms/create', name: 'forms-create', component: {} },
        { path: '/:pathMatch(.*)*', name: 'all', component: {} },
      ]),
  })
  return defineComponent({
    props: { to: { type: [String, Object], required: true }, custom: Boolean },
    setup(props, { slots }) {
      return () => {
        const to = props.to as string | { name?: string }
        if (typeof to === 'object' && to.name && !router.hasRoute(to.name)) router.addRoute({ path: `/${to.name}`, name: to.name, component: {} })
        const href = router.resolve(to).href
        return props.custom ? slots.default?.({ href, navigate: () => {} }) : h('a', { href }, slots.default?.())
      }
    },
  })
})
mockNuxtImport('opnFetch', () => fetchMock)
mockNuxtImport('useMarketingConversions', () => () => ({ track: trackMock }))
mockNuxtImport('useAttribution', () => () => ({ getPayload: () => ({ landing_page: '/pricing', fbp: 'fb.1.synthetic' }) }))

enableAutoUnmount(afterEach)
afterEach(() => {
  document.cookie = `${COOKIE_CONSENT_NAME}=; Max-Age=0; path=/`
})
beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ message: 'תודה, נחזור אליכם.' })
  trackMock.mockReset()
  useState('org-quote-source').value = null
  useState('featureFlags').value = {}
})

// The pricing page's real pairing: the cards above, the band below.
const Page = defineComponent({
  props: { orgQuoteRef: { type: String, default: null }, source: { type: String, default: 'pricing_org_callback' } },
  setup: props => () => h('div', [
    h(Tiers, { modelValue: false, showBillingToggle: false, orgQuoteRef: props.orgQuoteRef }),
    h(PricingOrgBand, { source: props.source }),
  ]),
})

const sent = (call = 0) => fetchMock.mock.calls[call][1].body as FormData
const input = (wrapper: ReturnType<typeof mount>, autocomplete: string) => wrapper.get(`[data-testid="org-quote-form"] input[autocomplete="${autocomplete}"]`)

describe('organisation quote path', () => {
  it('shows the contact-priced strip as a quote jump only where a quote can be taken', async () => {
    const withBand = new DOMParser().parseFromString(await renderToString(Tiers, {
      props: { modelValue: false, showBillingToggle: false, orgQuoteRef: 'home_org_quote' },
    }), 'text/html')
    const quote = withBand.querySelector<HTMLAnchorElement>('[data-testid="pricing-org-quote"]')!
    expect(quote.getAttribute('href')).toBe('#org-quote')
    expect(quote.dataset.ref).toBe('home_org_quote')
    expect(quote.closest('[id^="tier-"]')!.id).toBe('tier-enterprise')
    expect(withBand.querySelectorAll('[data-testid="pricing-org-quote"]')).toHaveLength(1)

    const without = new DOMParser().parseFromString(await renderToString(Tiers, {
      props: { modelValue: false, showBillingToggle: false },
    }), 'text/html')
    expect(without.querySelector('[data-testid="pricing-org-quote"]')).toBeNull()
    expect(without.querySelector('#tier-enterprise')).toBeNull()
  })

  it('leaves the callback band off a self-hosted install, where no sales team answers it', async () => {
    const render = async (selfHosted: boolean) => new DOMParser().parseFromString(await renderToString(LandingProofPricing, {
      props: {
        capabilities: [],
        primaryCta: { to: '/register', label: 'התחילו' },
        ctaWithRef: () => '/register',
        selfHosted,
      },
      global: { stubs: { UIcon: true } },
    }), 'text/html')

    const cloud = await render(false)
    expect(cloud.querySelector('#org-quote')).not.toBeNull()
    expect(cloud.querySelector('[data-testid="pricing-org-quote"]')!.getAttribute('href')).toBe('#org-quote')

    const selfHosted = await render(true)
    expect(selfHosted.querySelector('#org-quote')).toBeNull()
    expect(selfHosted.querySelector('[data-testid="pricing-org-quote"]')).toBeNull()
    expect(selfHosted.querySelector('#tier-enterprise')).toBeNull()
  })

  it('states only what the contact-priced tier really has and keeps the long brief secondary', async () => {
    const wrapper = mount(PricingOrgBand, { props: { source: 'home_org_callback', briefTo: '#contact' } })
    const band = wrapper.get('#org-quote')
    expect(band.attributes('tabindex')).toBe('-1')
    expect(band.get('h2').text()).toBe('ארגון גדול? צריכים התאמה?')
    expect(band.text()).toContain('מחיר לפי היקף השימוש')
    // Custom domains are unconfirmed until the instance says it serves them.
    expect(band.text()).toContain('מסמכים חתומים ומשתמשים ללא הגבלה')
    expect(band.text()).not.toContain('דומיינים')
    expect(band.text()).toContain('תמיכה מועדפת')
    expect(band.text()).not.toMatch(/SSO|SAML|תת-דומיין|ERP|SLA|מנהל לקוח ייעודי|כרטיס אשראי/)
    expect(wrapper.get('[data-testid="org-quote-brief"]').attributes('href')).toBe('/#contact')

    const fields = wrapper.findAll('[data-testid="org-quote-form"] input:not([name="website"])')
    expect(fields.map(field => field.attributes('required') !== undefined)).toEqual([true, true, false, false])

    useState('featureFlags').value = { custom_domains: true }
    await nextTick()
    expect(band.text()).toContain('מסמכים חתומים, משתמשים ודומיינים ללא הגבלה')
  })

  it('asks for a name and a reachable phone before sending anything', async () => {
    const wrapper = mount(PricingOrgBand, { props: { source: 'pricing_org_callback' }, attachTo: document.body })
    await nextTick()
    await wrapper.get('[data-testid="org-quote-form"]').trigger('submit')
    await nextTick()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(wrapper.get('[role="alert"]').text()).toBe('יש לתקן את השדות המסומנים.')
    expect(input(wrapper, 'name').attributes('aria-invalid')).toBe('true')
    expect(input(wrapper, 'tel').attributes('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(input(wrapper, 'name').element)

    await input(wrapper, 'name').setValue('לקוח לדוגמה')
    await input(wrapper, 'tel').setValue('050-12')
    await input(wrapper, 'email').setValue('not-an-email')
    await wrapper.get('[data-testid="org-quote-form"]').trigger('submit')
    await nextTick()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('מספר הטלפון נראה קצר מדי.')
    expect(wrapper.text()).toContain('כתובת האימייל לא נראית תקינה.')
  })

  it('sends a tagged callback from the card the visitor came through, without the long-form fields', async () => {
    const wrapper = mount(Page, { props: { orgQuoteRef: 'pricing_org_quote' } })
    await nextTick()
    await wrapper.get('[data-testid="pricing-org-quote"]').trigger('click')
    await input(wrapper, 'name').setValue('  לקוח לדוגמה ')
    await input(wrapper, 'tel').setValue('050-1234567')
    await wrapper.get('[data-testid="org-quote-form"]').trigger('submit')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls[0][0]).toBe('/sales/contact')
    const body = sent()
    expect(body.get('request_type')).toBe('callback')
    expect(body.get('source')).toBe('pricing_org_callback')
    expect(body.get('source_cta')).toBe('pricing_org_quote')
    expect(body.get('name')).toBe('לקוח לדוגמה')
    expect(body.get('phone')).toBe('050-1234567')
    expect(body.get('website')).toBe('')
    expect(body.get('request_id')).toMatch(/^[0-9a-f-]{36}$/)
    expect(body.get('acquisition[landing_page]')).toBe('/pricing')
    // No ad-click id without marketing consent.
    expect(body.has('acquisition[fbp]')).toBe(false)
    for (const absent of ['email', 'company', 'message', 'attachments[]', 'plan']) expect(body.has(absent), absent).toBe(false)

    expect(wrapper.get('[data-testid="org-quote-success"]').text()).toContain('תודה, נחזור אליכם.')
    expect(wrapper.find('[data-testid="org-quote-form"]').exists()).toBe(false)
  })

  it('leaves source_cta off a band reached without the card, and keeps optional details when given', async () => {
    const wrapper = mount(PricingOrgBand, { props: { source: 'home_org_callback' } })
    await nextTick()
    await input(wrapper, 'name').setValue('לקוח לדוגמה')
    await input(wrapper, 'tel').setValue('0501234567')
    await input(wrapper, 'organization').setValue('ארגון לדוגמה')
    await input(wrapper, 'email').setValue('buyer@example.test')
    await wrapper.get('[data-testid="org-quote-form"]').trigger('submit')
    await flushPromises()

    const body = sent()
    expect(body.get('source')).toBe('home_org_callback')
    expect(body.has('source_cta')).toBe(false)
    expect(body.get('company')).toBe('ארגון לדוגמה')
    expect(body.get('email')).toBe('buyer@example.test')
  })

  it('carries the partner application under its own anchor, words, points and subject', async () => {
    const wrapper = mount(PricingOrgBand, {
      props: {
        source: 'partners_apply',
        anchorId: 'partner-apply',
        heading: 'רוצים להצטרף?',
        companyLabel: 'משרד או עסק (לא חובה)',
        subject: 'בקשה להצטרף לתוכנית השותפים',
        fixedPoints: ['קישור אישי שמזהה אתכם'],
        briefTo: null,
      },
    })
    await nextTick()
    const band = wrapper.get('#partner-apply')
    expect(wrapper.find('#org-quote').exists()).toBe(false)
    expect(band.get('h2').text()).toBe('רוצים להצטרף?')
    expect(band.findAll('ul li').map(item => item.text())).toEqual(['קישור אישי שמזהה אתכם'])
    expect(band.text()).not.toContain('תמיכה מועדפת')
    expect(band.text()).toContain('משרד או עסק (לא חובה)')
    expect(wrapper.find('[data-testid="org-quote-brief"]').exists()).toBe(false)

    await input(wrapper, 'name').setValue('שותף לדוגמה')
    await input(wrapper, 'tel').setValue('0501234567')
    await wrapper.get('[data-testid="org-quote-form"]').trigger('submit')
    await flushPromises()
    const body = sent()
    expect(body.get('source')).toBe('partners_apply')
    expect(body.get('subject')).toBe('בקשה להצטרף לתוכנית השותפים')
    expect(body.get('request_type')).toBe('callback')
  })

  it('retries the identical request after an uncertain failure instead of creating a second one', async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('offline'), { statusCode: 0 }))
    const wrapper = mount(PricingOrgBand, { props: { source: 'home_org_callback' } })
    await nextTick()
    await input(wrapper, 'name').setValue('לקוח לדוגמה')
    await input(wrapper, 'tel').setValue('0501234567')
    await wrapper.get('[data-testid="org-quote-form"]').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('לא ניתן לאשר אם הבקשה התקבלה')
    expect(wrapper.get('[data-testid="org-quote-form"] fieldset fieldset').attributes('disabled')).toBeDefined()

    await wrapper.get('[data-testid="org-quote-form"]').trigger('submit')
    await flushPromises()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sent(1)).toBe(sent(0))
    expect(wrapper.find('[data-testid="org-quote-success"]').exists()).toBe(true)
  })
})
