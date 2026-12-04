export const DOCUMENT_PDF_MAX_BYTES = 10 * 1024 * 1024
export const DOCUMENT_PDF_MAX_PAGES = 30
export const ANNUAL_REPORT_PDF_MAX_BYTES = 25 * 1024 * 1024
export const ANNUAL_REPORT_PDF_MAX_PAGES = 100
export const DOCUMENT_PDF_STORED_MAX_BYTES = ANNUAL_REPORT_PDF_MAX_BYTES
export const DOCUMENT_PDF_STORED_MAX_PAGES = ANNUAL_REPORT_PDF_MAX_PAGES
export const DOCUMENT_PDF_MIN_PAGE_POINTS = 72
export const DOCUMENT_PDF_MAX_PAGE_POINTS = 2000
export const DOCUMENT_PDF_MAX_ZONES = 500

export const DOCUMENT_FIELD_TYPES = new Set([
  'text', 'email', 'phone_number', 'number', 'date', 'url',
  'select', 'multi_select', 'checkbox', 'signature',
])

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export class InvalidDocumentTemplateError extends Error {
  constructor(message = 'The document template is invalid.', code = 'PDF_DOCUMENT_TEMPLATE_INVALID') {
    super(message)
    this.name = 'InvalidDocumentTemplateError'
    this.code = code
  }
}

export function validDocumentPageSize(page) {
  return isRecord(page) && [page.width, page.height].every(value =>
    Number.isFinite(value)
    && value >= DOCUMENT_PDF_MIN_PAGE_POINTS
    && value <= DOCUMENT_PDF_MAX_PAGE_POINTS,
  )
}

/**
 * The descriptor contains geometry and immutable source identity, never a URL.
 * Validate it on the renderer as well as the API: a stale mapping must not
 * produce a successful PDF with the respondent's answer silently missing.
 */
export function validateDocumentTemplate(template, properties) {
  if (
    !isRecord(template)
    || template.version !== 1
    || typeof template.source_id !== 'string' || !UUID.test(template.source_id)
    || !Number.isSafeInteger(template.source_form_id) || template.source_form_id <= 0
    || typeof template.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(template.sha256)
    || typeof template.file_name !== 'string' || !template.file_name.trim()
    || !Number.isSafeInteger(template.byte_length) || template.byte_length <= 0
    || template.byte_length > DOCUMENT_PDF_STORED_MAX_BYTES
    || !Array.isArray(template.pages) || template.pages.length < 1
    || template.pages.length > DOCUMENT_PDF_STORED_MAX_PAGES
    || !template.pages.every(validDocumentPageSize)
    || !Array.isArray(template.zones) || template.zones.length > DOCUMENT_PDF_MAX_ZONES
  ) {
    throw new InvalidDocumentTemplateError()
  }

  const fields = new Map()
  for (const field of Array.isArray(properties) ? properties : []) {
    if (!isRecord(field) || typeof field.id !== 'string') continue
    if (fields.has(field.id)) {
      throw new InvalidDocumentTemplateError('The document has ambiguous field mappings.', 'PDF_DOCUMENT_MAPPING_INVALID')
    }
    fields.set(field.id, field)
  }

  const zoneIds = new Set()
  const zones = template.zones.map(zone => {
    if (
      !isRecord(zone)
      || typeof zone.id !== 'string' || !UUID.test(zone.id) || zoneIds.has(zone.id.toLowerCase())
      || typeof zone.field_id !== 'string' || !zone.field_id.trim()
      || !Number.isInteger(zone.page) || zone.page < 1 || zone.page > template.pages.length
      || ![zone.x, zone.y, zone.width, zone.height, zone.font_size].every(Number.isFinite)
      || zone.x < 0 || zone.y < 0 || zone.width <= 0 || zone.height <= 0
      || zone.x + zone.width > 1 + 1e-9 || zone.y + zone.height > 1 + 1e-9
      || zone.font_size < 6 || zone.font_size > 36
    ) {
      throw new InvalidDocumentTemplateError('The document contains an invalid placement.', 'PDF_DOCUMENT_ZONE_INVALID')
    }
    const field = fields.get(zone.field_id)
    if (!field || !DOCUMENT_FIELD_TYPES.has(field.type)) {
      throw new InvalidDocumentTemplateError('A mapped document field is missing or unsupported.', 'PDF_DOCUMENT_MAPPING_INVALID')
    }
    zoneIds.add(zone.id.toLowerCase())
    return {
      id: zone.id,
      field_id: zone.field_id,
      page: zone.page,
      x: zone.x,
      y: zone.y,
      width: zone.width,
      height: zone.height,
      font_size: zone.font_size,
    }
  })

  return {
    version: 1,
    source_id: template.source_id,
    source_form_id: template.source_form_id,
    sha256: template.sha256,
    file_name: template.file_name,
    byte_length: template.byte_length,
    pages: template.pages.map(({ width, height }) => ({ width, height })),
    zones,
  }
}
