import { sha256 } from 'js-sha256'
import { DOCUMENT_PDF_STORED_MAX_BYTES, DOCUMENT_PDF_STORED_MAX_PAGES } from './pdf/documentTemplate.js'

// What an ordinary original-PDF upload may be (the editor's limits).
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024
export const DOCUMENT_MAX_PAGES = 30
// What a stored document may be, whichever upload created it: an annual
// report (25 MiB, 100 pages) is read and verified with the same code.
export const DOCUMENT_STORED_MAX_BYTES = DOCUMENT_PDF_STORED_MAX_BYTES
export const DOCUMENT_STORED_MAX_PAGES = DOCUMENT_PDF_STORED_MAX_PAGES
export const DOCUMENT_MAX_ZONES = 200
export const DOCUMENT_REVIEW_KEY = 'formDocumentReview'
export const DOCUMENT_FIELD_TYPES = new Set([
  'text', 'email', 'phone_number', 'number', 'date', 'url',
  'select', 'multi_select', 'checkbox', 'signature',
])

export function documentFields(properties = []) {
  return (Array.isArray(properties) ? properties : []).filter(field =>
    field?.id && DOCUMENT_FIELD_TYPES.has(field.type) && !field.hidden && !field.web_only,
  )
}

export function isDocumentTemplate(template) {
  return template?.version === 1
    && typeof template.source_id === 'string'
    && typeof template.source_url === 'string' && template.source_url.length > 0
    && /^[a-f0-9]{64}$/i.test(template.sha256 || '')
    && /^[a-f0-9]{64}$/i.test(template.revision_hash || '')
    && Number.isInteger(template.byte_length)
    && template.byte_length > 0
    && template.byte_length <= DOCUMENT_STORED_MAX_BYTES
    && Array.isArray(template.pages)
    && template.pages.length > 0
    && template.pages.length <= DOCUMENT_STORED_MAX_PAGES
    && template.pages.every(page => Number.isFinite(page.width) && page.width > 0
      && Number.isFinite(page.height) && page.height > 0)
    && Array.isArray(template.zones)
}

export function validDocumentZone(zone, template, fields) {
  return fields.some(field => field.id === zone.field_id)
    && Number.isInteger(zone.page) && zone.page >= 1 && zone.page <= template.pages.length
    && ['x', 'y', 'width', 'height', 'font_size'].every(key => Number.isFinite(zone[key]))
    && zone.x >= 0 && zone.y >= 0 && zone.width > 0 && zone.height > 0
    && zone.x + zone.width <= 1.000001 && zone.y + zone.height <= 1.000001
    && zone.font_size >= 6 && zone.font_size <= 36
}

export function createDocumentZone(field, page, point = { x: 0.1, y: 0.1 }) {
  const width = field.type === 'checkbox' ? 0.05 : 0.3
  const height = field.type === 'signature' ? 0.1 : 0.045
  return {
    id: crypto.randomUUID(),
    field_id: field.id,
    page,
    x: Math.round(Math.min(Math.max(point.x, 0), 1 - width) * 10000) / 10000,
    y: Math.round(Math.min(Math.max(point.y, 0), 1 - height) * 10000) / 10000,
    width,
    height,
    font_size: 12,
  }
}

export function safeDocumentSignature(value) {
  if (typeof value !== 'string' || value.length > DOCUMENT_MAX_BYTES * 1.4) return null
  const match = /^data:image\/(png|jpeg);base64,([a-z0-9+/]+={0,2})$/i.exec(value)
  if (!match) return null
  const matchesHeader = match[1].toLowerCase() === 'png' ? match[2].startsWith('iVBORw0KGgo') : match[2].startsWith('/9j/')
  return matchesHeader ? value : null
}

export function documentAnswerText(value, field, t = key => key) {
  if (value === null || value === undefined || value === '') return ''
  if (field?.type === 'signature') {
    const uploadedImage = typeof value === 'string' && /^[^/\\]+_[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(?:png|jpe?g)$/i.test(value)
    return value === true || safeDocumentSignature(value) || uploadedImage ? t('document_template.signature_attached') : ''
  }
  if (field?.type === 'checkbox') return value === true || value === 1 || value === 'true' ? '✓' : ''
  if (field?.type === 'phone_number' && typeof value === 'string') return value.replace(/^[A-Z]{2}(?=\+)/, '')
  if (Array.isArray(value)) return value.map(item => documentAnswerText(item, null, t)).filter(Boolean).join(', ')
  if (typeof value === 'object') {
    if (value.start && value.end) return [value.start, value.end].map(part => documentAnswerText(part, null, t)).join(' – ')
    return documentAnswerText(value.name ?? value.label ?? value.value ?? value.start, null, t)
  }
  return String(value).slice(0, 4000)
}

function sourceError(code) {
  return Object.assign(new Error(code), { code })
}

// Read the response with a hard byte ceiling, including when Content-Length is
// absent or incorrect. The source is never passed to a third-party PDF service.
function readSourceBytes(response, signal) {
  if (!response.ok) throw sourceError('load_failed')
  if (Number(response.headers?.get('content-length')) > DOCUMENT_STORED_MAX_BYTES) throw sourceError('too_large')
  if (!response.body?.getReader) {
    return response.arrayBuffer().then(buffer => {
      if (buffer.byteLength > DOCUMENT_STORED_MAX_BYTES) throw sourceError('too_large')
      return new Uint8Array(buffer)
    })
  }
  const reader = response.body.getReader()
  const chunks = []
  let length = 0
  function read() {
    return reader.read().then(({ done, value }) => {
      if (signal?.aborted) {
        reader.cancel().catch(() => {})
        throw sourceError('aborted')
      }
      if (done) {
        const bytes = new Uint8Array(length)
        let offset = 0
        chunks.forEach(chunk => { bytes.set(chunk, offset); offset += chunk.byteLength })
        return bytes
      }
      length += value.byteLength
      if (length > DOCUMENT_STORED_MAX_BYTES) {
        reader.cancel().catch(() => {})
        throw sourceError('too_large')
      }
      chunks.push(value)
      return read()
    })
  }
  return read().finally(() => reader.releaseLock())
}

export function fetchVerifiedDocument(template, { signal, fetcher = globalThis.fetch } = {}) {
  return Promise.resolve().then(() => {
    if (!isDocumentTemplate(template)) throw sourceError('invalid_source')
    const url = new URL(template.source_url, globalThis.location?.href)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw sourceError('invalid_source')
    return fetcher(url.href, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
  }).then(response => readSourceBytes(response, signal))
    .then(bytes => {
      if (bytes.byteLength !== template.byte_length || sha256(bytes) !== template.sha256.toLowerCase()) {
        throw sourceError('hash_mismatch')
      }
      return bytes
    })
}

export function loadDocumentPdfJs() {
  return Promise.all([
    import('pdfjs-dist/build/pdf.mjs'),
    import('pdfjs-dist/build/pdf.worker.mjs?url'),
  ]).then(([pdfjs, worker]) => {
    if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  })
}
