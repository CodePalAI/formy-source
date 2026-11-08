import opnformConfig from '~/opnform.config.js'

/**
 * A link that opens a WhatsApp chat with us, optionally with a first line
 * already written.
 *
 * Every Israeli competitor that sells well keeps a person one tap away, and
 * WhatsApp is where Israeli business owners expect to find them. Used where
 * someone is deciding whether to pay, so a question does not end the visit.
 *
 * @returns {string | null} null when no WhatsApp number is configured.
 */
export function whatsappContactUrl(message = '') {
  const base = opnformConfig?.links?.whatsapp
  if (typeof base !== 'string' || !/^https:\/\/wa\.me\/\d{8,15}$/.test(base)) return null

  const text = String(message ?? '').trim()

  return text ? `${base}?text=${encodeURIComponent(text)}` : base
}
