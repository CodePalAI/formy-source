const EVENT_NAMES = new Set([
  'CompleteRegistration',
  'ActivatedAccount',
  'Lead',
  'InitiateCheckout',
  'Purchase',
])

const STRING_FIELDS = new Set([
  'content_name',
  'content_category',
  'status',
  'registration_method',
  'currency',
  'order_id',
  'plan_family',
  'billing_interval',
  'source_surface',
  'gate',
])

const ARRAY_FIELDS = new Set(['content_ids'])
const NUMBER_FIELDS = new Set(['value'])

function cleanString(value, maxLength = 160) {
  if (typeof value !== 'string') return null
  const cleaned = value.trim()
  return cleaned ? cleaned.slice(0, maxLength) : null
}

export function normalizeMarketingEvent(event) {
  const name = cleanString(event?.name, 64)
  const id = cleanString(event?.id, 200)
  if (!name || !EVENT_NAMES.has(name) || !id) return null

  const data = {}
  for (const [key, value] of Object.entries(event?.data || {})) {
    if (STRING_FIELDS.has(key)) {
      const cleaned = cleanString(value)
      if (cleaned !== null) data[key] = key === 'currency' ? cleaned.toUpperCase() : cleaned
      continue
    }
    if (ARRAY_FIELDS.has(key) && Array.isArray(value)) {
      const cleaned = value.map((item) => cleanString(item, 100)).filter(Boolean).slice(0, 20)
      if (cleaned.length) data[key] = cleaned
      continue
    }
    if (NUMBER_FIELDS.has(key) && typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      data[key] = value
    }
  }

  return { name, id, data }
}