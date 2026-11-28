import { parsePhoneNumberFromString } from 'libphonenumber-js/max'

export { isSmsConsentField } from '../forms/sms-consent.js'

export const SMS_MAX_RECIPIENTS = 10
export const SMS_MAX_MESSAGE_LENGTH = 1000

const MESSAGE_FIELD_TYPES = new Set([
  'text', 'number', 'email', 'phone_number', 'date', 'select', 'multi_select',
  'checkbox', 'url', 'rating', 'scale', 'slider', 'generated_id',
])

export function smsRecipientTokens(value) {
  const values = Array.isArray(value) ? value : String(value || '').split(/[,;\r\n]+/)
  return values.map(number => String(number).trim()).filter(Boolean)
}

export function smsRecipientSummary(value) {
  const numbers = new Set()
  const invalid = []
  for (const token of smsRecipientTokens(value)) {
    const normalized = token.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\u00a0\ufeff]/g, '')
    const phone = parsePhoneNumberFromString(normalized, 'IL')
    if (!phone?.isValid() || !['MOBILE', 'FIXED_LINE_OR_MOBILE'].includes(phone.getType())) {
      invalid.push(token)
    } else {
      numbers.add(phone.number)
    }
  }
  return { count: numbers.size, invalid }
}

export function smsMessageFields(fields) {
  return (fields || []).filter(field =>
    MESSAGE_FIELD_TYPES.has(field.type) && !field.hidden && !field.secret && !field.file_upload,
  )
}
