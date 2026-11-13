import { describe, expect, it } from 'vitest'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

describe('phone number guidance', () => {
  it('labels contacts and signing recipients as phones rather than mobiles', () => {
    expect(en.contacts.phone).toBe('Phone number')
    expect(en.editor.signing.recipient_phone).toBe('Phone number')
    expect(he.contacts.phone).toBe('\u05d8\u05dc\u05e4\u05d5\u05df')
    expect(he.editor.signing.recipient_phone).toBe('\u05de\u05e1\u05e4\u05e8 \u05d8\u05dc\u05e4\u05d5\u05df')
  })

  it('does not present saving a contact as activating message delivery', () => {
    expect(en.contacts.phone_help).toContain('Saving a number does not enable')
    expect(he.contacts.phone_help).toContain('\u05e9\u05de\u05d9\u05e8\u05ea \u05d4\u05de\u05e1\u05e4\u05e8 \u05d0\u05d9\u05e0\u05d4 \u05de\u05e4\u05e2\u05d9\u05dc\u05d4')
  })

  it('requires a WhatsApp account rather than promising delivery to every landline', () => {
    expect(en.editor.signing.recipient_phone_help).toContain('active WhatsApp account')
    expect(he.editor.signing.recipient_phone_help).toContain('\u05d7\u05e9\u05d1\u05d5\u05df \u05d5\u05d5\u05d0\u05d8\u05e1\u05d0\u05e4 \u05e4\u05e2\u05d9\u05dc')
  })
})
