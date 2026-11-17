import { filenameFromDisposition } from '~/composables/useFormPdfDownload'
import { ATTRIBUTION_PARAMETERS, attributionColumnId } from '~/lib/forms/submissionAttribution'
import { isRepeater } from '~/lib/forms/repeater'
import { BATCH_FILL_COLUMN_ID } from '~/lib/forms/batchFillProvenance'
import { showsDraftResponses } from '~/lib/forms/save-for-later.js'

export const EXPORT_FORMATS = {
  xlsx: { extension: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', data: true },
  csv: { extension: 'csv', mime: 'text/csv', data: true },
  json: { extension: 'json', mime: 'application/json', data: true },
  pdf: { extension: 'pdf', mime: 'application/pdf' },
  pdf_zip: { extension: 'zip', mime: 'application/zip' },
  attachments_zip: { extension: 'zip', mime: 'application/zip' },
}

const TABLE_ONLY_COLUMNS = new Set(['id', 'select', 'actions', 'signing_status', 'ip_address'])
// A row per line item needs a real table to land in. JSON keeps its nesting
// and the archives are one file per response, so neither has a row to split.
const ITEM_ROW_FORMATS = new Set(['xlsx', 'csv'])
const MAX_DIRECT_BYTES = 64 * 1024 * 1024
const MAX_ENVELOPE_BYTES = 64 * 1024

function properties(value) {
  return Array.isArray(value) ? value : Object.values(value || {})
}

function exactCount(value) {
  return Number.isInteger(value) && value >= 0 ? value : null
}

export function exportFields(form, columns = {}) {
  const seen = new Set(['created_at', 'status'])
  const fields = [
    { id: 'created_at', labelKey: 'editor.export.created_at', default: true },
    ...(showsDraftResponses(form) ? [{ id: 'status', labelKey: 'editor.export.status', default: true }] : []),
  ]
  for (const [list, removed] of [[properties(form?.properties), false], [properties(form?.removed_properties), true]]) {
    for (const field of list) {
      if (!field?.id || seen.has(field.id) || TABLE_ONLY_COLUMNS.has(field.id) ||
        typeof field.type !== 'string' || field.type.startsWith('nf-') || field.id.startsWith('meta.')) continue
      seen.add(field.id)
      fields.push({
        id: field.id,
        name: field.name,
        type: field.type,
        hidden: !!field.hidden,
        removed,
        default: !removed,
      })
    }
  }
  for (const parameter of ATTRIBUTION_PARAMETERS) {
    const id = attributionColumnId(parameter)
    if (typeof columns[id] !== 'boolean') continue
    fields.push({
      id,
      labelKey: `forms.submissions.attribution.${parameter}`,
      attribution: true,
      default: false,
    })
  }
  // Who created a response from the batch fill list, whenever the table
  // offers that column: part of "all fields", like any column of the table.
  if (typeof columns[BATCH_FILL_COLUMN_ID] === 'boolean') {
    fields.push({
      id: BATCH_FILL_COLUMN_ID,
      labelKey: 'forms.submissions.columns.batch_fill',
      default: true,
    })
  }
  return fields
}

export function createExportContext(props, submission = props.submission) {
  const ids = [...new Set((props.selectedIds || []).filter(id => typeof id === 'number' || (typeof id === 'string' && id !== '')))]
  return {
    form: JSON.parse(JSON.stringify(props.form)),
    submission: submission?.id != null ? JSON.parse(JSON.stringify(submission)) : null,
    selectedIds: ids,
    columns: { ...props.columns },
    totalCount: exactCount(props.totalCount),
    filteredCount: exactCount(props.filteredCount),
    search: String(props.search || '').trim(),
    status: props.status || 'all',
    paymentStatus: props.paymentStatus || 'all',
  }
}

export function hasExportFilter(context) {
  return !!context.search || context.status !== 'all' || (context.paymentStatus ?? 'all') !== 'all'
}

export function exportScopes(context) {
  if (context.submission) return [{ value: 'one', count: 1 }]
  return [
    { value: 'all', count: context.totalCount },
    ...(hasExportFilter(context) ? [{ value: 'filtered', count: context.filteredCount }] : []),
    ...(context.selectedIds.length ? [{ value: 'selected', count: context.selectedIds.length }] : []),
  ]
}

export function defaultExportScope(context) {
  if (context.submission) return 'one'
  if (context.selectedIds.length) return 'selected'
  return hasExportFilter(context) ? 'filtered' : 'all'
}

export function availableExportFormats(context) {
  const hasUploads = [context.form.properties, context.form.removed_properties].flatMap(properties).some(field =>
    field?.id && (field.type === 'files' || field.type === 'signature' || (field.type === 'url' && field.file_upload)),
  )
  return [
    ...(context.submission ? ['pdf'] : []),
    'xlsx', 'csv', 'json',
    ...(!context.submission ? ['pdf_zip'] : []),
    ...(hasUploads ? ['attachments_zip'] : []),
  ]
}

/**
 * Groups this form could be split by, one row per entry.
 *
 * Only live groups: a group that has been deleted from the form has no
 * questions left to become columns, so a file split by it would be a page of
 * blanks.
 */
export function itemRowGroups(form) {
  return properties(form?.properties)
    .filter(property => isRepeater(property) && property.id)
    .map(property => ({ id: property.id, name: property.name }))
}

export function canSplitByItem(context, format) {
  return ITEM_ROW_FORMATS.has(format) && itemRowGroups(context?.form).length > 0
}

export function hasVisibleExportColumns(context) {
  return !!context && exportFields(context.form, context.columns)
    .some(field => !field.removed && context.columns?.[field.id] === true)
}

export function buildExportPayload(context, { scope, format, columnMode = 'all', customColumns = [], itemGroupId = null }) {
  if (!exportScopes(context).some(item => item.value === scope && item.count !== 0) ||
      !availableExportFormats(context).includes(format) || format === 'pdf') {
    throw new Error('invalid_export_selection')
  }
  if (EXPORT_FORMATS[format].data && columnMode === 'visible' && !hasVisibleExportColumns(context)) {
    throw new Error('no_visible_export_columns')
  }
  const fields = exportFields(context.form, context.columns)
  const chosen = new Set(customColumns)
  const columns = Object.fromEntries(fields.map(field => [
    field.id,
    columnMode === 'custom' ? chosen.has(field.id) : columnMode === 'visible'
      ? !field.removed && context.columns[field.id] === true : field.default,
  ]))
  if (EXPORT_FORMATS[format].data && !Object.values(columns).some(Boolean)) {
    throw new Error('no_export_columns')
  }
  const payload = { format, columns: EXPORT_FORMATS[format].data ? columns : {} }
  // Silence rather than an error when the choice cannot apply: the modal only
  // offers it where it is possible, so a stale value here means the format was
  // changed afterwards, and the owner still wants their download.
  if (itemGroupId && canSplitByItem(context, format) &&
      itemRowGroups(context.form).some(group => group.id === itemGroupId)) {
    payload.row_mode = 'items'
    payload.repeater_field_id = itemGroupId
  }
  if (scope === 'one') payload.submissionIds = [context.submission.id]
  if (scope === 'selected') payload.submissionIds = [...context.selectedIds]
  if (scope === 'filtered') {
    if (context.search) payload.search = context.search
    if (context.status !== 'all') payload.status = context.status
    if ((context.paymentStatus ?? 'all') !== 'all') payload.payment_status = context.paymentStatus
  }
  return payload
}

function cleanFilename(filename) {
  return String(filename || '').replace(/[/\\:*?"<>|]/g, '-')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 180)
}

export function exportFilename(context, format, disposition) {
  return cleanFilename(filenameFromDisposition(disposition)) ||
    `${cleanFilename(context.form.slug) || 'form'}-${context.submission?.id ?? 'submissions'}.${EXPORT_FORMATS[format].extension}`
}

function readBoundedBody(body, mime, limit) {
  if (body instanceof Blob) {
    if (!body.size || body.size > limit) return Promise.reject(new Error('invalid_export_size'))
    return Promise.resolve(body)
  }
  if (!body?.getReader) return Promise.reject(new Error('invalid_export_response'))
  const reader = body.getReader()
  const chunks = []
  let size = 0
  function read() {
    return reader.read().then(({ done, value }) => {
      if (done) {
        if (!size) throw new Error('invalid_export_size')
        return new Blob(chunks, { type: mime })
      }
      size += value.byteLength
      if (size > limit) {
        return reader.cancel().then(() => { throw new Error('invalid_export_size') })
      }
      chunks.push(value)
      return read()
    })
  }
  return read().finally(() => reader.releaseLock())
}

/**
 * Attachment disposition always wins. Without it, only an explicit job
 * envelope is control data. When CORS hides disposition, recognize the
 * versioned JSON export shape (and legacy row arrays) without rewriting bytes.
 */
export function parseExportResponse(response, context, format) {
  const mime = (response.headers?.get('content-type') || '').split(';')[0].trim().toLowerCase()
  const disposition = response.headers?.get('content-disposition') || ''
  const attachment = /^\s*attachment\b/i.test(disposition)
  const envelope = mime === 'application/json' && !attachment
  const limit = envelope && format !== 'json' ? MAX_ENVELOPE_BYTES : MAX_DIRECT_BYTES
  const size = Number(response.headers?.get('content-length'))
  const expectedMime = EXPORT_FORMATS[format]?.mime
  if (!response.ok) {
    return normalizeExportError({ status: response.status, response, data: response.body })
      .then(error => { throw error })
  }
  if (size > limit || (!envelope && mime !== expectedMime)) {
    return Promise.resolve(response.body?.cancel?.()).then(() => { throw new Error('invalid_export_response') })
  }
  return readBoundedBody(response.body, mime, limit).then(blob => {
    if (envelope) {
      return blob.text().then(JSON.parse).then(data => {
        if (format === 'json' && isJsonExportData(data)) {
          return { kind: 'file', blob, filename: exportFilename(context, format, disposition) }
        }
        if (data?.is_async !== true || !['string', 'number'].includes(typeof data.job_id) || String(data.job_id).trim() === '') {
          throw Object.assign(new Error('invalid_export_response'), { data, status: response.status })
        }
        return { kind: 'job', jobId: data.job_id }
      })
    }
    return { kind: 'file', blob, filename: exportFilename(context, format, disposition) }
  })
}

function isJsonExportData(data) {
  return Array.isArray(data) || (
    Number.isInteger(data?.schema_version) && data.schema_version > 0 &&
    data.form && typeof data.form === 'object' && !Array.isArray(data.form) &&
    data.form.id != null && Array.isArray(data.fields) && Array.isArray(data.submissions)
  )
}

export function normalizeExportError(error) {
  const body = error?.data ?? error?.response?._data ?? error?.response?.body
  const mime = error?.response?.headers?.get?.('content-type') || body?.type || ''
  if ((!body?.getReader && !(body instanceof Blob)) || mime.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return Promise.resolve(error)
  }
  return Promise.resolve().then(() => readBoundedBody(body, 'application/json', MAX_ENVELOPE_BYTES))
    .then(blob => blob.text())
    .then(JSON.parse)
    .then(data => Object.assign(new Error('export_request_failed'), {
      data,
      status: error.status ?? error.response?.status,
    }))
    .catch(() => error)
}

export function generatedExportDownload(response, context, format) {
  const url = new URL(response.file_url)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('invalid_export_response')
  }
  if (response.content_type && response.content_type.split(';')[0] !== EXPORT_FORMATS[format].mime) {
    throw new Error('invalid_export_response')
  }
  return {
    url: url.href,
    filename: cleanFilename(response.filename) || exportFilename(context, format),
  }
}
