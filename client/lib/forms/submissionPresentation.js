import { PAYMENT_ROW_KEY } from './payments/owner-payment.js'
import { isProviderPaymentBlock } from './payments/resolvePaymentAmount.js'

const SYSTEM_COLUMNS = new Set([
  'id', 'select', 'actions', 'created_at', 'status', 'signing_status', 'ip_address',
])

export function submissionFields(form, { includeRemoved = true } = {}) {
  const normalize = (value) => Array.isArray(value) ? value : Object.values(value || {})
  const seen = new Set()
  const fields = []

  for (const [properties, isRemoved] of [
    [normalize(form?.properties), false],
    [includeRemoved ? normalize(form?.removed_properties) : [], true],
  ]) {
    for (const property of properties) {
      if (!property?.id || typeof property.type !== 'string' || property.type.startsWith('nf-') || seen.has(property.id)) continue
      seen.add(property.id)
      const { columns, ...rest } = property
      fields.push({
        ...rest,
        ...(property.type === 'matrix' ? { matrix_columns: columns } : {}),
        accessorKey: property.id,
        header: property.name,
        isRemoved,
      })
    }
  }

  return fields
}

export function submissionPreviewColumns(columns, limit = 3) {
  return columns
    .filter(column => !column.isRemoved && !SYSTEM_COLUMNS.has(column.id) && !column.id.startsWith('meta.'))
    .slice(0, limit)
}

export function hasSubmissionValue(value) {
  if (value === null || value === undefined || value === '') return false
  if (Array.isArray(value)) return value.length > 0
  return typeof value !== 'object' || Object.keys(value).length > 0
}

/**
 * What a response holds for a column. A provider payment block has no answer
 * of its own: what it shows is the payment the server verified.
 */
export function submissionCellValue(submission, column) {
  if (isProviderPaymentBlock(column)) return submission?.[PAYMENT_ROW_KEY] ?? null
  return submission?.[column?.id]
}

export function submissionTitle(submission, column, fallback) {
  const value = column ? submission?.[column.id] : null
  return typeof value === 'string' && value.trim() !== ''
    ? value
    : typeof value === 'number' ? String(value) : fallback
}
