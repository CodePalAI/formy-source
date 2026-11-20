import { dateAnswerParts } from './computed/dateParts.js'
import { isFullyNumeric } from './phpNumeric.js'
import { REPEATER_FREE_CHOICE_MAX_LENGTH, repeaterFlag } from './repeater.js'
import { normalizePhoneInput } from './phone-input-value.js'

export function repeaterSelectValue(field, value) {
  const option = field.select?.options?.find(option => option?.name === value || (Object.hasOwn(option || {}, 'id') && option.id === value))
  return option && Object.hasOwn(option, 'name') ? option.name : value
}

export function repeaterConditionValue(field, value) {
  if (field.type === 'select') return repeaterSelectValue(field, value)
  return normalizePhoneInput(field, value)
}

/** Invalid active inputs stay editable, but cannot keep dependent questions active. */
export function isRepeaterValueUsable(field, value) {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) return true
  if (typeof value === 'object' || (typeof value === 'number' && !Number.isFinite(value))) return false
  const length = typeof value === 'string' ? [...value].length : 0
  switch (field.type) {
    case 'number':
    case 'rating':
    case 'scale':
    case 'slider':
    case 'computed':
      return isFullyNumeric(value) && Number.isFinite(Number(value))
        && (!isFullyNumeric(field.min_value) || Number(value) >= Number(field.min_value))
        && (!isFullyNumeric(field.max_value) || Number(value) <= Number(field.max_value))
        && (field.type !== 'number' || !containsPaymentCardNumber(String(value)))
    case 'text':
      return typeof value === 'string' && length <= (isFullyNumeric(field.max_char_limit) ? Number(field.max_char_limit) : 2000) && !containsPaymentCardNumber(value)
    case 'select': {
      const listed = (field.select?.options || []).some(option => option?.name === value || (Object.hasOwn(option || {}, 'id') && option.id === value))
      const creation = repeaterFlag(field.allow_creation)
      return (listed || creation)
        && (!creation || ([...String(value)].length <= REPEATER_FREE_CHOICE_MAX_LENGTH && !containsPaymentCardNumber(String(value))))
    }
    case 'checkbox':
      return [true, false, 0, 1, '0', '1'].includes(value)
    case 'date':
      return typeof value === 'string' && (repeaterFlag(field.time_only)
        ? /^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)
        : dateAnswerParts(value) !== null)
    case 'email':
      return typeof value === 'string' && isFilterEmail(value)
    case 'phone_number':
      return typeof value === 'string' && length <= 50
    case 'url':
      return typeof value === 'string' && /^(https?:\/\/)?(www\.)?[\w.-]+\.\w+(:\d+)?(\/[^\s]*)?$/.test(value)
    default:
      return false
  }
}

function isFilterEmail(value) {
  if (value.length > 254 || /[^\x20-\x7e]/.test(value)) return false
  const at = value.lastIndexOf('@')
  const local = value.slice(0, at)
  const domain = value.slice(at + 1)
  if (at < 1 || local.length > 64) return false
  const atom = /^[a-z0-9!#$%&'*+\-/=?^_`{|}~]+(?:\.[a-z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/i
  const quoted = /^"(?:[\x21\x23-\x5b\x5d-\x7e]|\\[\x20-\x7e])*"$/
  if (!atom.test(local) && !quoted.test(local)) return false
  if (domain.startsWith('[') && domain.endsWith(']')) {
    const address = domain.slice(1, -1)
    if (/^IPv6:/i.test(address)) {
      try {
        return new URL(`http://[${address.slice(5)}]`).hostname.startsWith('[')
      } catch {
        return false
      }
    }
    const octets = address.split('.')
    return octets.length === 4 && octets.every(octet => /^\d{1,3}$/.test(octet) && Number(octet) <= 255 && String(Number(octet)) === octet)
  }
  const labels = domain.split('.')
  return labels.length > 1 && /^[a-z]/i.test(labels.at(-1))
    && labels.every(label => label.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label))
}

/** Mirrors NoPaymentCardNumberRule; this is only a dependency guard, never authority. */
function containsPaymentCardNumber(value) {
  const issuer = /^(?:4\d{15}(?:\d{3})?|5[1-5]\d{14}|2(?:22[1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720)\d{12}|3[47]\d{13}|6(?:011\d{12}|5\d{14}|4[4-9]\d{13})|3(?:0[0-5]\d{11}|[68]\d{12})|35(?:2[89]|[3-8]\d)\d{12}|62\d{14,17})$/
  const text = value.replace(/data:[^;,\s]*;base64,[A-Za-z0-9+/=]+/gi, ' ')
  for (const [run] of text.matchAll(/\d(?:[ -]?\d)+/g)) {
    const digits = run.replace(/\D/g, '')
    for (let size = 13; size <= Math.min(19, digits.length); size += 1) {
      for (const candidate of [digits.slice(0, size), digits.slice(-size)]) {
        if (!issuer.test(candidate)) continue
        let sum = 0
        for (let i = candidate.length - 1, double = false; i >= 0; i -= 1, double = !double) {
          let digit = Number(candidate[i]) * (double ? 2 : 1)
          if (digit > 9) digit -= 9
          sum += digit
        }
        if (sum % 10 === 0) return true
      }
    }
  }
  return false
}
