import { describe, expect, it } from 'vitest'
import { joinIdentity, phoneTelHref, phoneWhatsappHref, userPhone, userPhoneDisplay } from '../../lib/backoffice/phone.js'
import { escapeCsvCell } from '../../composables/useBackofficeExport.js'

/**
 * The account mobile across the admin console. The API sends E.164 plus a
 * display form; these helpers must never print "null" for an account without
 * a number, and must always copy and dial the canonical value.
 */
describe('backoffice phone helpers', () => {
  it('reads the stored number and its display form', () => {
    const user = { phone: '+972522345678', phone_display: '052-234-5678' }
    expect(userPhone(user)).toBe('+972522345678')
    expect(userPhoneDisplay(user)).toBe('052-234-5678')
  })

  it('falls back to the raw number when no display form came with it', () => {
    expect(userPhoneDisplay({ phone: '+14155552671' })).toBe('+14155552671')
    expect(userPhoneDisplay({ phone: '+14155552671', phone_display: '  ' })).toBe('+14155552671')
  })

  it('treats a missing number as empty, never as the string "null"', () => {
    for (const user of [null, undefined, {}, { phone: null, phone_display: null }, { phone: '' }, { phone: '   ' }]) {
      expect(userPhone(user)).toBe('')
      expect(userPhoneDisplay(user)).toBe('')
    }
    // A stray display without a number is not a number.
    expect(userPhoneDisplay({ phone: null, phone_display: '052-234-5678' })).toBe('')
  })

  it('builds tel: and WhatsApp links from the E.164 value', () => {
    expect(phoneTelHref('+972522345678')).toBe('tel:+972522345678')
    expect(phoneWhatsappHref('+972522345678')).toBe('https://wa.me/972522345678')
    expect(phoneTelHref('')).toBeNull()
    expect(phoneTelHref(null)).toBeNull()
    expect(phoneWhatsappHref(null)).toBeNull()
  })

  it('joins identity parts without blanks', () => {
    expect(joinIdentity('dana@example.test', '052-234-5678')).toBe('dana@example.test · 052-234-5678')
    expect(joinIdentity('dana@example.test', '')).toBe('dana@example.test')
    expect(joinIdentity('dana@example.test', null, undefined)).toBe('dana@example.test')
  })

  it('exports an empty cell for an account without a number', () => {
    expect(escapeCsvCell(userPhone({ phone: null }))).toBe('')
  })
})
