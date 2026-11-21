import { AsYouType, isValidPhoneNumber, parsePhoneNumberFromString } from 'libphonenumber-js'

/**
 * Phone helpers for the sign-up phone field and the phone step.
 *
 * Israel is the default region: a local number ("050-123-4567") is read as
 * +972. An international number is typed with "+" or with the "00" Israelis
 * dial abroad. The client only checks the shape; the server is authoritative
 * and also rejects numbers that are not mobile, which the bundled metadata
 * cannot tell apart.
 */
export const DEFAULT_PHONE_REGION = 'IL'

/** "00" is how an international number is dialled from Israel. */
function normalizeInternationalPrefix(value) {
  const trimmed = String(value ?? '').trim()
  return trimmed.startsWith('00') ? `+${trimmed.slice(2)}` : trimmed
}

/**
 * Formats what the visitor typed, as they type it. Keeps exactly what they
 * typed when it cannot be formatted, so the field never fights the keyboard.
 */
export function formatPhoneInput(value) {
  const raw = String(value ?? '')
  if (!raw.trim()) return ''
  const normalized = normalizeInternationalPrefix(raw)
  // Only digits and a leading "+" are meaningful; anything else (letters,
  // stray symbols) is left for validation to name rather than silently eaten.
  if (/[^\d\s()+\-.]/.test(normalized)) return raw
  return new AsYouType(DEFAULT_PHONE_REGION).input(normalized) || raw
}

/**
 * E.164 when the number parses, otherwise the raw input, per the register
 * contract: the server decides and answers 422 on `phone` with its reason.
 *
 * @returns {string|null} null for an empty field
 */
export function phoneForSubmission(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  const parsed = parsePhoneNumberFromString(normalizeInternationalPrefix(raw), DEFAULT_PHONE_REGION)
  return parsed?.number ?? raw
}

/**
 * @returns {'empty'|'invalid'|'valid'}
 */
export function phoneFormatState(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return 'empty'
  const normalized = normalizeInternationalPrefix(raw)
  if (/[^\d\s()+\-.]/.test(normalized)) return 'invalid'
  return isValidPhoneNumber(normalized, DEFAULT_PHONE_REGION) ? 'valid' : 'invalid'
}

/**
 * How a stored number is shown back in the field: an Israeli number in the
 * local form people dial ("050-123-4567"), anything else internationally.
 */
export function phoneForDisplay(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  const parsed = parsePhoneNumberFromString(normalizeInternationalPrefix(raw), DEFAULT_PHONE_REGION)
  if (!parsed?.isValid()) return formatPhoneInput(raw)
  return parsed.country === DEFAULT_PHONE_REGION ? parsed.formatNational() : parsed.formatInternational()
}
