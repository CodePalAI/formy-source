import { describe, expect, it } from 'vitest'
import { whatsappContactUrl } from '../../lib/support/whatsapp.js'

describe('WhatsApp contact link', () => {
  it('opens a chat with our number and the first line already written', () => {
    const url = whatsappContactUrl('היי, יש לי שאלה על המסלולים של Formy')

    expect(url).toMatch(/^https:\/\/wa\.me\/\d+\?text=/)
    expect(decodeURIComponent(url!.split('?text=')[1])).toBe('היי, יש לי שאלה על המסלולים של Formy')
  })

  it('opens a plain chat without a message', () => {
    expect(whatsappContactUrl('  ')).toMatch(/^https:\/\/wa\.me\/\d+$/)
  })
})
