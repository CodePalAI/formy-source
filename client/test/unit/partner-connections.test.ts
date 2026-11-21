import { describe, expect, it } from 'vitest'
import { funnelProgressLabel, partnerBadgeColor, partnerLabel, partnerStatusLabel } from '~/lib/backoffice/partner-connections.js'

describe('partner connection helpers', () => {
  it('formats partner labels and statuses', () => {
    expect(partnerLabel('fireberry')).toBe('Fireberry')
    expect(partnerStatusLabel('token_connected')).toBe('מחובר')
  })

  it('maps badge colors by state', () => {
    expect(partnerBadgeColor('verified')).toBe('success')
    expect(partnerBadgeColor('provisional')).toBe('neutral')
  })

  it('formats funnel progress', () => {
    expect(funnelProgressLabel({ completed: 3, total: 7 })).toBe('3/7')
  })
})
