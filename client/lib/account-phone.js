/**
 * The mobile number on the account settings page.
 *
 * The notice under the field is the one the server records with the number
 * (`config/whatsapp_welcome.php`), so it must say what will really happen:
 * a welcome notice only while the welcome is live and this account would get
 * it. An account that already has a number had its one welcome (or was
 * refused it), and a changed number never earns another, so it gives its
 * number under the contact notice.
 */
import { welcomeNotice } from './auth/welcome-notice.js'

export { CONTACT_NOTICE, WELCOME_NOTICE, WELCOME_SMS_NOTICE } from './auth/welcome-notice.js'

/**
 * @param {object|null|undefined} user the GET /user payload
 * @param {unknown} welcomeLive the `auth.whatsapp_welcome` feature flag
 * @param {unknown} [smsFallback] the `auth.welcome_sms_fallback` feature flag
 * @returns {'welcome_v1'|'welcome_v2'|'contact_v1'}
 */
export function accountPhoneNotice(user, welcomeLive, smsFallback = false) {
  const welcome = welcomeLive === true && !user?.phone && Boolean(user?.whatsapp_welcome_preview)

  return welcomeNotice(welcome, smsFallback)
}

/**
 * Shown once sign-up asks for a number, and always to an account that has
 * one, so it can be corrected or removed even after the ask is switched off.
 *
 * @param {object|null|undefined} user
 * @param {unknown} phoneMode the `auth.registration_phone` feature flag
 */
export function showsAccountPhone(user, phoneMode) {
  if (!user) return false

  return Boolean(user.phone) || phoneMode === 'optional' || phoneMode === 'required'
}

/** The server refuses to clear the number while sign-up requires one. */
export function canRemoveAccountPhone(user, phoneMode) {
  return Boolean(user?.phone) && phoneMode !== 'required'
}
