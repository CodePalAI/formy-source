import { describe, expect, it } from 'vitest'
import {
  formatCountryDisplayName,
  formatCurrencyDisplayName,
  formatDeviceDisplayName,
  formatTimeZoneDisplayName,
  localizeCountryOptions,
} from '../../lib/i18n/display-names.js'

describe('Hebrew display names', () => {
  it('uses Hebrew currency names while retaining ISO codes', () => {
    expect(formatCurrencyDisplayName('ILS')).toMatch(/^ILS - .*[\u0590-\u05ff]/)
    expect(formatCurrencyDisplayName('USD')).toMatch(/^USD - .*[\u0590-\u05ff]/)
    expect(formatCurrencyDisplayName('')).toBe('')
  })

  it('uses Hebrew timezone names while retaining IANA identifiers', () => {
    const displayName = formatTimeZoneDisplayName('Asia/Jerusalem')

    expect(displayName).toMatch(/[\u0590-\u05ff]/)
    expect(displayName).toContain('Asia/Jerusalem')
    expect(formatTimeZoneDisplayName('Not/AZone')).toBe('Not/AZone')
  })

  it('uses Hebrew analytics labels for device and country values', () => {
    const countryCodes = [
      { name: 'United States', code: 'US' },
      { name: 'Canada', code: 'CA' },
    ]

    expect(formatDeviceDisplayName('Desktop')).toBe('מחשב')
    expect(formatDeviceDisplayName('mediaplayer')).toBe('נגן מדיה')
    expect(formatCountryDisplayName('US', countryCodes)).toMatch(/[\u0590-\u05ff]/)
    expect(formatCountryDisplayName('United States', countryCodes)).toMatch(/[\u0590-\u05ff]/)
    expect(formatCountryDisplayName('Unknown place', countryCodes)).toBe('Unknown place')

    const localized = localizeCountryOptions(countryCodes)
    expect(localized[0].name).toMatch(/[\u0590-\u05ff]/)
    expect(localized[0].search_name).toContain('United States')
    expect(localized[0].code).toBe('US')
  })
})