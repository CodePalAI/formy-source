/**
 * The notice under the phone field, and so the permission the server records
 * with the number (api/config/whatsapp_welcome.php). The register form, the
 * phone step and account settings all choose it here, from what the server
 * says will really happen:
 *
 * - `welcome_v2` while the WhatsApp welcome is live and a number without
 *   WhatsApp would get it by SMS (`auth.welcome_sms_fallback`),
 * - `welcome_v1` while only the WhatsApp welcome is live,
 * - `contact_v1` otherwise: the number is kept, nothing is sent.
 *
 * Each key's text lives in i18n under `auth.phone`, word for word what the
 * server registers for that version.
 */
export const WELCOME_NOTICE = 'welcome_v1'
export const WELCOME_SMS_NOTICE = 'welcome_v2'
export const CONTACT_NOTICE = 'contact_v1'

const TEXT_KEYS = Object.freeze({
  [WELCOME_NOTICE]: 'auth.phone.notice_welcome',
  [WELCOME_SMS_NOTICE]: 'auth.phone.notice_welcome_sms',
  [CONTACT_NOTICE]: 'auth.phone.notice_contact',
})

/**
 * @param {unknown} welcome whether giving the number now earns the welcome
 * @param {unknown} smsFallback the `auth.welcome_sms_fallback` feature flag
 * @returns {'welcome_v1'|'welcome_v2'|'contact_v1'}
 */
export function welcomeNotice(welcome, smsFallback) {
  if (welcome !== true) return CONTACT_NOTICE

  return smsFallback === true ? WELCOME_SMS_NOTICE : WELCOME_NOTICE
}

/** The i18n key of a notice's text; an unknown version reads as the contact notice. */
export function noticeTextKey(version) {
  return TEXT_KEYS[version] || TEXT_KEYS[CONTACT_NOTICE]
}
