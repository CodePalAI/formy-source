import { describe, expect, it } from 'vitest'
import { ga4GtmResources } from '../../lib/analytics/ga4-gtm.js'
import { GA4_CONTRACT, GA4_MEASUREMENT_ID } from '../../lib/analytics/ga4.js'

describe('versioned GA4 GTM configuration', () => {
  it('queues destination configuration before the same explicitly allowed event, without deferring its snapshot', () => {
    const { googleTag, trigger, eventTag } = ga4GtmResources()
    const config = googleTag('100')
    const event = eventTag('100')
    expect(config.type).toBe('googtag')
    expect(config.parameter).toContainEqual({ type: 'template', key: 'tagId', value: GA4_MEASUREMENT_ID })
    expect(config.firingTriggerId).toEqual(['100'])
    expect(config.priority).toEqual({ type: 'integer', value: '10' })
    expect(event.type).toBe('gaawe')
    expect(event).not.toHaveProperty('setupTag')
    expect(event.firingTriggerId).toEqual(['100'])
    expect(trigger.type).toBe('customEvent')
    expect(JSON.stringify(trigger)).toContain('formy_analytics_event')
    expect(JSON.stringify(trigger)).toContain(GA4_CONTRACT)
    expect(JSON.stringify(trigger)).toContain('live_allowed')
    expect(JSON.stringify(trigger)).toContain('current epoch')
    // GTM compiles a condition's right operand as a literal, not a variable.
    expect(trigger.filter.every(filter => !filter.parameter[1].value.includes('{{'))).toBe(true)
  })

  it('requires analytics consent on both native tags, not just Google cookieless Consent Mode', () => {
    const { googleTag, eventTag } = ga4GtmResources()
    for (const tag of [googleTag('100'), eventTag('100')]) {
      expect(tag.consentSettings).toEqual({
        consentStatus: 'needed',
        consentType: { type: 'list', list: [{ type: 'template', value: 'analytics_storage' }] },
      })
    }
  })

  it('disables automatic views and personalization and overrides automatic URL/title collection', () => {
    const { googleTag, variables } = ga4GtmResources()
    const table = googleTag('100').parameter.find(parameter => parameter.key === 'configSettingsTable')
    const values = Object.fromEntries(table.list.map(row => row.map.map(parameter => parameter.value)))
    expect(values).toMatchObject({
      send_page_view: 'false',
      allow_google_signals: 'false',
      allow_ad_personalization_signals: 'false',
      page_location: '{{Formy GA4 - page_location}}',
      page_title: '{{Formy GA4 - page_title}}',
      page_referrer: '{{Formy GA4 - page_referrer}}',
    })
    expect(variables.every(variable => ['v', 'j', 'jsm', 'gtes'].includes(variable.type))).toBe(true)
    expect(variables.find(variable => variable.type === 'jsm')?.parameter).toEqual([{
      type: 'template', key: 'javascript',
      value: 'function() { return {{Formy GA4 - epoch}} === {{Formy GA4 - live_epoch}}; }',
    }])
    expect(JSON.stringify(variables)).not.toMatch(/form_id|form_slug|email|user_id|click_text|search_term|gtm\.historyChange/)
  })
})
