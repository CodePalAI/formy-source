/**
 * The account mobile as the admin console shows it.
 *
 * The API stores and sends the number in E.164 (`phone`) alongside how it
 * reads on screen (`phone_display`: national for Israeli numbers, international
 * otherwise), so every surface formats it the same way without shipping a
 * phone library to the browser. These helpers only pick between the two and
 * build the links; they never reformat.
 */
import { whatsappLink } from './whatsapp-welcome.js'

/** The stored E.164 number, or '' when the account has none. */
export function userPhone(person) {
  const phone = person?.phone
  return typeof phone === 'string' && phone.trim() !== '' ? phone.trim() : ''
}

/** How the number reads on screen, falling back to the raw value. */
export function userPhoneDisplay(person) {
  const phone = userPhone(person)
  if (!phone) return ''
  const display = person?.phone_display
  return typeof display === 'string' && display.trim() !== '' ? display.trim() : phone
}

/** `tel:` link for the number, or null without one. */
export function phoneTelHref(e164) {
  const digits = String(e164 || '').replace(/[^\d+]/g, '')
  return /\d/.test(digits) ? `tel:${digits}` : null
}

/** `https://wa.me/…` link for the number, or null without one. */
export function phoneWhatsappHref(e164) {
  return whatsappLink(e164)
}

/**
 * "Name · email · phone"-style identity line for single-line surfaces (the
 * command palette suffix, CSV cells). Blank parts are dropped, never shown as
 * "null".
 */
export function joinIdentity(...parts) {
  return parts.map((part) => (part === null || part === undefined ? '' : String(part).trim()))
    .filter(Boolean)
    .join(' · ')
}
