import { describe, expect, it } from 'vitest'
import {
  accountPhoneNotice,
  canRemoveAccountPhone,
  showsAccountPhone,
} from '../../lib/account-phone.js'

/**
 * The settings page's mobile field: when it shows, when the number can be
 * removed, and which notice (and so which recorded permission) goes with a
 * save. The notice decides whether a WhatsApp welcome may ever be sent.
 */
describe('accountPhoneNotice', () => {
  const preview = { first_name: 'דנה', topic: 'בונים טופס', poster_url: null }

  it('promises the welcome only while it is live and this account would get it', () => {
    expect(accountPhoneNotice({ phone: null, whatsapp_welcome_preview: preview }, true)).toBe('welcome_v1')
  })

  it('names SMS only while a number without WhatsApp would get one', () => {
    expect(accountPhoneNotice({ phone: null, whatsapp_welcome_preview: preview }, true, true)).toBe('welcome_v2')
    expect(accountPhoneNotice({ phone: null, whatsapp_welcome_preview: preview }, true, false)).toBe('welcome_v1')
    expect(accountPhoneNotice({ phone: '+972521234567', whatsapp_welcome_preview: preview }, true, true)).toBe('contact_v1')
    expect(accountPhoneNotice({ phone: null, whatsapp_welcome_preview: null }, true, true)).toBe('contact_v1')
  })

  it.each([
    ['the welcome is off', { phone: null, whatsapp_welcome_preview: preview }, false],
    ['the flag is truthy but not true', { phone: null, whatsapp_welcome_preview: preview }, 'true'],
    ['the server previews no welcome', { phone: null, whatsapp_welcome_preview: null }, true],
    ['the account is changing a number it already gave', { phone: '+972521234567', whatsapp_welcome_preview: preview }, true],
    ['there is no user yet', null, true],
  ])('falls back to the contact notice when %s', (_case, user, live) => {
    expect(accountPhoneNotice(user, live)).toBe('contact_v1')
  })
})

describe('showsAccountPhone', () => {
  it.each([
    ['optional', { phone: null }, true],
    ['required', { phone: null }, true],
    ['off', { phone: null }, false],
    ['off', { phone: '+972521234567' }, true],
    [undefined, { phone: null }, false],
    ['required', null, false],
  ])('mode %s with %o shows the field: %s', (mode, user, shown) => {
    expect(showsAccountPhone(user, mode)).toBe(shown)
  })
})

describe('canRemoveAccountPhone', () => {
  it.each([
    ['optional', { phone: '+972521234567' }, true],
    ['off', { phone: '+972521234567' }, true],
    ['required', { phone: '+972521234567' }, false],
    ['optional', { phone: null }, false],
  ])('mode %s with %o can remove: %s', (mode, user, removable) => {
    expect(canRemoveAccountPhone(user, mode)).toBe(removable)
  })
})
