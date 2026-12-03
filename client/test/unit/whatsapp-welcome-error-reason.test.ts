import { describe, expect, it } from 'vitest'
import { whatsappWelcomeFailureReason } from '../../lib/messaging/whatsapp-welcome.js'

describe('WhatsApp welcome failure reason', () => {
  it('turns Meta 132001 into an actionable template-status reason', () => {
    expect(whatsappWelcomeFailureReason('132001', 'template_error')).toBe('template_unavailable')
  })

  it('preserves known application reasons for other provider codes', () => {
    expect(whatsappWelcomeFailureReason('131026', 'not_on_whatsapp')).toBe('not_on_whatsapp')
    expect(whatsappWelcomeFailureReason(null, 'channel_unavailable')).toBe('channel_unavailable')
  })

  it('falls back to a safe rejection label', () => {
    expect(whatsappWelcomeFailureReason(null, null)).toBe('rejected')
  })
})
