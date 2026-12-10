import { describe, expect, it } from 'vitest'
import { isValidTrackingId, loadableAnalytics } from '~/lib/forms/form-analytics.js'

// Mirrors api/tests/Feature/Forms/FormAnalyticsTest.php: the public page loads
// every id gtag.js loads, the way the server stores it.
describe('form analytics on the public page', () => {
  it.each([
    ['G-ABC123XYZ9', 'G-ABC123XYZ9'],
    ['GT-ABCD1234', 'GT-ABCD1234'],
    ['AW-123456789', 'AW-123456789'],
    [' aw-123456789 ', 'AW-123456789'],
    ['g-abc123xyz9', 'G-ABC123XYZ9'],
  ])('loads the Google id %j as %j', (saved, loaded) => {
    expect(loadableAnalytics({ provider: 'google_analytics', trackingId: saved }))
      .toEqual({ provider: 'google_analytics', trackingId: loaded })
  })

  it.each(['UA-12345-1', 'GX-ABC1234', 'AW-', 'GT-ABC.1234', 'not-an-id'])('loads nothing for %j', (saved) => {
    expect(loadableAnalytics({ provider: 'google_analytics', trackingId: saved })).toBeNull()
  })

  it('loads a container saved under Google Analytics only where owner scripts run', () => {
    expect(loadableAnalytics({ provider: 'google_analytics', trackingId: 'GTM-ABC1234' })).toBeNull()
    expect(loadableAnalytics({ provider: 'google_analytics', trackingId: 'GTM-ABC1234', ownerScriptsAllowed: true }))
      .toEqual({ provider: 'gtm', trackingId: 'GTM-ABC1234' })
  })

  it('judges an id as stored, before it is normalised', () => {
    expect(isValidTrackingId('google_analytics', 'GT-ABCD1234')).toBe(true)
    expect(isValidTrackingId('google_analytics', 'gt-abcd1234')).toBe(false)
  })
})
