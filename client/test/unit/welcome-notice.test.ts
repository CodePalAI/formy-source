import { describe, expect, it } from 'vitest'
import { noticeTextKey, welcomeNotice } from '../../lib/auth/welcome-notice.js'

/**
 * The notice under the phone field is the permission the server records, so
 * it names SMS only while a number without WhatsApp would really get one.
 */
describe('welcomeNotice', () => {
  it.each([
    [true, true, 'welcome_v2'],
    [true, false, 'welcome_v1'],
    [true, undefined, 'welcome_v1'],
    [true, 'true', 'welcome_v1'],
    [false, true, 'contact_v1'],
    [false, false, 'contact_v1'],
    ['true', true, 'contact_v1'],
    [undefined, undefined, 'contact_v1'],
  ])('welcome %s with the SMS fallback %s gives %s', (welcome, smsFallback, notice) => {
    expect(welcomeNotice(welcome, smsFallback)).toBe(notice)
  })
})

describe('noticeTextKey', () => {
  it.each([
    ['welcome_v1', 'auth.phone.notice_welcome'],
    ['welcome_v2', 'auth.phone.notice_welcome_sms'],
    ['contact_v1', 'auth.phone.notice_contact'],
    ['welcome_v9', 'auth.phone.notice_contact'],
    [undefined, 'auth.phone.notice_contact'],
  ])('reads %s from %s', (version, key) => {
    expect(noticeTextKey(version)).toBe(key)
  })
})
