import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeMarketingEvent } from '../../lib/marketing/conversions.js'
import {
  __resetMarketingConversionsForTests,
  useMarketingConversions,
} from '../../composables/useMarketingConversions.js'

const fbq = vi.fn()
const dataLayer = [] as Record<string, unknown>[]
const marketingAllowed = { value: true }

vi.stubGlobal('window', { fbq, dataLayer })
vi.stubGlobal('useCookieConsent', () => ({ marketingAllowed }))

describe('marketing conversion browser contract', () => {
  beforeEach(() => {
    fbq.mockReset()
    dataLayer.splice(0)
    marketingAllowed.value = true
    __resetMarketingConversionsForTests()
  })

  it('keeps only allowlisted non-PII fields', () => {
    const normalized = normalizeMarketingEvent({
      name: 'Lead',
      id: 'lead:123',
      data: {
        content_name: 'Unlimited sales inquiry',
        content_category: 'sales',
        status: 'submitted_inquiry',
        value: 99,
        currency: 'ils',
        email: 'private@example.com',
        phone: '0501234567',
        name: 'Private Person',
        message: 'Sensitive sales details',
      },
    })

    expect(normalized).toEqual({
      name: 'Lead',
      id: 'lead:123',
      data: {
        content_name: 'Unlimited sales inquiry',
        content_category: 'sales',
        status: 'submitted_inquiry',
        value: 99,
        currency: 'ILS',
      },
    })
    expect(JSON.stringify(normalized)).not.toContain('private@example.com')
    expect(JSON.stringify(normalized)).not.toContain('0501234567')
    expect(JSON.stringify(normalized)).not.toContain('Sensitive sales details')
  })

  it('sends the same event id to Pixel and GTM once', () => {
    const event = {
      name: 'InitiateCheckout',
      id: 'checkout:abc',
      data: {
        content_name: 'Basic subscription',
        content_ids: ['basic'],
        currency: 'ILS',
        value: 468,
        billing_interval: 'yearly',
      },
    }
    const { track } = useMarketingConversions()

    expect(track(event)).toBe(true)
    expect(track(event)).toBe(false)
    expect(fbq).toHaveBeenCalledOnce()
    expect(fbq).toHaveBeenCalledWith(
      'track',
      'InitiateCheckout',
      event.data,
      { eventID: 'checkout:abc' },
    )
    expect(dataLayer).toEqual([expect.objectContaining({
      event: 'marketing_conversion',
      marketing_event_name: 'InitiateCheckout',
      marketing_event_id: 'checkout:abc',
      value: 468,
      currency: 'ILS',
    })])
  })

  it('uses a custom Pixel event for product activation', () => {
    const { track } = useMarketingConversions()
    track({
      name: 'ActivatedAccount',
      id: 'activation:42',
      data: { content_name: 'First form created', status: 'activated' },
    })

    expect(fbq).toHaveBeenCalledWith(
      'trackCustom',
      'ActivatedAccount',
      { content_name: 'First form created', status: 'activated' },
      { eventID: 'activation:42' },
    )
  })

  it('rejects unknown event names and missing ids', () => {
    expect(normalizeMarketingEvent({ name: 'PageView', id: 'page:1' })).toBeNull()
    expect(normalizeMarketingEvent({ name: 'Lead', id: '' })).toBeNull()
  })

  it('does not dispatch before marketing consent', () => {
    marketingAllowed.value = false

    expect(useMarketingConversions().track({
      name: 'Lead',
      id: 'lead:no-consent',
      data: { content_name: 'Unlimited sales inquiry' },
    })).toBe(false)
    expect(fbq).not.toHaveBeenCalled()
    expect(dataLayer).toEqual([])
  })
})