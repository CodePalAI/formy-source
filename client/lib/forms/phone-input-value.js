import { repeaterFlag } from './repeater.js'

export function normalizePhoneInput(field, value) {
  // Strip picker metadata once; malformed partial drafts must stay intact.
  if (field.type === 'phone_number' && !repeaterFlag(field.use_simple_text_input)
    && typeof value === 'string' && /^[a-z]{2}(?![a-z])/i.test(value)) return value.slice(2)
  return value
}
