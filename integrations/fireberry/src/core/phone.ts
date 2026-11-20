/*
 * Israeli phone numbers as a CRM holds them ("054-6518740", "0546518740",
 * "+972 54 651 8740") and as the channels need them.
 */

/** National digits: "+972 54-651-8740" → "0546518740". */
export function nationalDigits(raw: string | null | undefined): string {
  let digits = String(raw ?? '').replace(/\D/g, '')
  if (digits.startsWith('972')) digits = `0${digits.slice(3)}`
  return digits
}

/** A mobile number someone can get a WhatsApp or an SMS on. */
export function isIsraeliMobile(raw: string | null | undefined): boolean {
  return /^05\d{8}$/.test(nationalDigits(raw))
}

/** "+972546518740", or null when it is not a usable mobile. */
export function toE164(raw: string | null | undefined): string | null {
  const digits = nationalDigits(raw)
  return /^05\d{8}$/.test(digits) ? `+972${digits.slice(1)}` : null
}

/** "054-651-8740" for reading; the raw value when it is not a mobile. */
export function displayPhone(raw: string | null | undefined): string {
  const digits = nationalDigits(raw)
  if (!/^05\d{8}$/.test(digits)) return String(raw ?? '').trim()
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
}

/** Why a number from the card cannot be used, in plain Hebrew, or null. */
export function phoneProblem(raw: string | null | undefined): string | null {
  const digits = nationalDigits(raw)
  if (digits === '') return null
  if (/^05\d{7}$/.test(digits)) return 'נראה שחסרה ספרה במספר שבכרטיס'
  if (!/^05\d{8}$/.test(digits)) return 'זה לא נראה כמו מספר נייד'
  return null
}
