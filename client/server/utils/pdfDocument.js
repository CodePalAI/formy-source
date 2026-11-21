import { Buffer } from 'node:buffer'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  clip,
  concatTransformationMatrix,
  drawObject,
  endPath,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
} from 'pdf-lib'
import {
  DOCUMENT_PDF_MAX_BYTES,
  DOCUMENT_PDF_MAX_PAGES,
  DOCUMENT_PDF_STORED_MAX_BYTES,
  DOCUMENT_PDF_STORED_MAX_PAGES,
  validDocumentPageSize,
} from '../../lib/forms/pdf/documentTemplate.js'

export const PDF_OVERLAY_MAX_BYTES = 20 * 1024 * 1024
export const PDF_COMPOSED_MAX_BYTES = 64 * 1024 * 1024
export const PDF_COMPOSED_MAX_PAGES = 130
export const PDF_PAGE_SIZE_TOLERANCE = 1

const MAX_OBJECTS = 100000
const name = value => PDFName.of(value)

export class PdfDocumentError extends Error {
  constructor(message, code = 'PDF_DOCUMENT_INVALID', statusCode = 422) {
    super(message)
    this.name = 'PdfDocumentError'
    this.code = code
    this.statusCode = statusCode
  }
}

function invalidPdf() {
  return new PdfDocumentError('The PDF could not be read.')
}

export function decodePdfBase64(value, maxBytes = DOCUMENT_PDF_MAX_BYTES) {
  if (typeof value !== 'string' || !value.length) {
    throw new PdfDocumentError('A base64 PDF is required.', 'PDF_DOCUMENT_BASE64_INVALID', 400)
  }
  if (value.length > Math.ceil(maxBytes / 3) * 4) {
    throw new PdfDocumentError('The PDF exceeds the size limit.', 'PDF_DOCUMENT_TOO_LARGE', 413)
  }
  // Buffer's decoder accepts whitespace, missing padding and non-zero unused
  // bits. Re-encoding checks the complete canonical standard-base64 contract.
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new PdfDocumentError('The PDF encoding is invalid.', 'PDF_DOCUMENT_BASE64_INVALID', 400)
  }
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length > maxBytes) {
    throw new PdfDocumentError('The PDF exceeds the size limit.', 'PDF_DOCUMENT_TOO_LARGE', 413)
  }
  if (bytes.toString('base64') !== value) {
    throw new PdfDocumentError('The PDF encoding is invalid.', 'PDF_DOCUMENT_BASE64_INVALID', 400)
  }
  return bytes
}

function lookup(context, value) {
  const result = context.lookup(value)
  if (value instanceof PDFRef && result === undefined) throw invalidPdf()
  return result
}

function named(value, expected) {
  return value instanceof PDFName && value.decodeText() === expected
}

function rejectUnsupportedObjects(document) {
  const { context } = document
  const objects = context.enumerateIndirectObjects()
  if (objects.length > MAX_OBJECTS) throw invalidPdf()
  const queue = objects.map(([, object]) => object)
  const visited = new Set()

  while (queue.length) {
    const object = queue.pop()
    if (!object || visited.has(object) || object instanceof PDFRef) continue
    visited.add(object)
    if (visited.size > MAX_OBJECTS) throw invalidPdf()
    if (object instanceof PDFStream) queue.push(object.dict)
    if (object instanceof PDFArray) queue.push(...object.asArray())
    if (!(object instanceof PDFDict)) continue

    const type = lookup(context, object.get(name('Type')))
    const fieldType = lookup(context, object.get(name('FT')))
    const subFilter = lookup(context, object.get(name('SubFilter')))
    if (
      named(type, 'Sig') || named(type, 'DocTimeStamp') || named(type, 'SigRef')
      || named(fieldType, 'Sig')
      || ['ByteRange', 'SigFlags', 'DocMDP', 'FieldMDP'].some(key => object.has(name(key)))
      || ['adbe.pkcs7.detached', 'adbe.pkcs7.sha1', 'adbe.x509.rsa_sha1', 'ETSI.CAdES.detached', 'ETSI.RFC3161'].some(value => named(subFilter, value))
    ) {
      // Structural rejection, not cryptographic verification. Even an empty or
      // invalid signature must not be silently invalidated by saving a copy.
      throw new PdfDocumentError('PDFs containing digital signatures are not supported.', 'PDF_DOCUMENT_SIGNED')
    }
    if (object.has(name('FT')) || named(lookup(context, object.get(name('Subtype'))), 'Widget')) {
      throw new PdfDocumentError('Interactive PDF form fields are not supported.', 'PDF_DOCUMENT_INTERACTIVE')
    }
    if (
      ['OpenAction', 'AA', 'JS', 'JavaScript', 'EmbeddedFiles', 'XFA'].some(key => object.has(name(key)))
      || named(type, 'EmbeddedFile')
      || ['JavaScript', 'Launch', 'SubmitForm', 'ImportData', 'GoToE', 'Rendition'].some(action =>
        named(lookup(context, object.get(name('S'))), action),
      )
    ) {
      throw new PdfDocumentError('Active or embedded PDF content is not supported.', 'PDF_DOCUMENT_ACTIVE_CONTENT')
    }
    queue.push(...object.values())
  }

  const acroForm = lookup(context, document.catalog.get(name('AcroForm')))
  if (acroForm !== undefined) {
    if (!(acroForm instanceof PDFDict)) throw invalidPdf()
    const fields = lookup(context, acroForm.get(name('Fields')))
    if (!(fields instanceof PDFArray) || fields.size() > 0) {
      throw new PdfDocumentError('Interactive PDF form fields are not supported.', 'PDF_DOCUMENT_INTERACTIVE')
    }
  }
}

function readBox(context, raw) {
  const box = lookup(context, raw)
  if (!(box instanceof PDFArray) || box.size() !== 4) throw invalidPdf()
  const values = box.asArray().map(value => lookup(context, value))
  if (!values.every(value => value instanceof PDFNumber && Number.isFinite(value.asNumber()))) throw invalidPdf()
  const [left, bottom, right, top] = values.map(value => value.asNumber())
  if (right <= left || top <= bottom) throw invalidPdf()
  return { left, bottom, right, top }
}

function pageGeometry(context, attributes) {
  const media = readBox(context, attributes.MediaBox)
  const crop = attributes.CropBox ? readBox(context, attributes.CropBox) : media
  // A viewer clips CropBox to MediaBox. Use that visible intersection, not
  // getSize(), which reports the unrotated media size and loses both offsets.
  const box = {
    x: Math.max(media.left, crop.left),
    y: Math.max(media.bottom, crop.bottom),
    right: Math.min(media.right, crop.right),
    top: Math.min(media.top, crop.top),
  }
  const width = box.right - box.x
  const height = box.top - box.y
  const rawRotation = attributes.Rotate ? lookup(context, attributes.Rotate) : PDFNumber.of(0)
  if (!(rawRotation instanceof PDFNumber)) throw invalidPdf()
  const angle = rawRotation.asNumber()
  if (!Number.isSafeInteger(angle) || angle % 90 !== 0) throw invalidPdf()
  const rotation = ((angle % 360) + 360) % 360
  const userUnit = attributes.UserUnit ? lookup(context, attributes.UserUnit) : PDFNumber.of(1)
  if (!(userUnit instanceof PDFNumber) || userUnit.asNumber() !== 1) {
    throw new PdfDocumentError('Scaled PDF page units are not supported.', 'PDF_DOCUMENT_PAGE_INVALID')
  }
  const display = rotation === 90 || rotation === 270 ? { width: height, height: width } : { width, height }
  if (!validDocumentPageSize(display)) {
    throw new PdfDocumentError('The PDF page dimensions are not supported.', 'PDF_DOCUMENT_PAGE_INVALID')
  }
  return { ...display, rotation, box: { x: box.x, y: box.y, width, height } }
}

/**
 * Validate the tree before pdf-lib traverses it recursively. In particular,
 * malformed Parent/Kids cycles must fail rather than hang an internal worker.
 */
function readPageGeometry(document, maxPages) {
  const { context } = document
  const root = document.catalog.get(name('Pages'))
  const queue = [{ ref: root, parent: null, inherited: {}, depth: 0 }]
  const visited = new Set()
  const pages = []
  while (queue.length) {
    const { ref, parent, inherited, depth } = queue.pop()
    if (!(ref instanceof PDFRef) || depth > 50) throw invalidPdf()
    const node = lookup(context, ref)
    if (!(node instanceof PDFDict) || visited.has(node)) throw invalidPdf()
    visited.add(node)
    if (visited.size > MAX_OBJECTS) throw invalidPdf()
    const nodeParent = node.get(name('Parent'))
    if (parent ? nodeParent !== parent : nodeParent !== undefined) throw invalidPdf()
    const attributes = { ...inherited }
    for (const key of ['MediaBox', 'CropBox', 'Rotate', 'UserUnit']) {
      if (node.has(name(key))) attributes[key] = node.get(name(key))
    }
    const type = lookup(context, node.get(name('Type')))
    if (named(type, 'Pages')) {
      const children = lookup(context, node.get(name('Kids')))
      if (!(children instanceof PDFArray) || children.size() > MAX_OBJECTS) throw invalidPdf()
      for (let index = children.size() - 1; index >= 0; index--) {
        queue.push({ ref: children.get(index), parent: ref, inherited: attributes, depth: depth + 1 })
      }
    } else if (named(type, 'Page')) {
      pages.push(pageGeometry(context, attributes))
      if (pages.length > maxPages) {
        throw new PdfDocumentError('The PDF has too many pages.', 'PDF_DOCUMENT_PAGE_LIMIT')
      }
    } else {
      throw invalidPdf()
    }
  }
  if (pages.length === 0) {
    throw new PdfDocumentError('The PDF must contain at least one page.', 'PDF_DOCUMENT_EMPTY')
  }
  return pages
}

export function inspectPdfBytes(bytes, { maxBytes = DOCUMENT_PDF_MAX_BYTES, maxPages = DOCUMENT_PDF_MAX_PAGES } = {}) {
  if (!(bytes instanceof Uint8Array) || !bytes.length) return Promise.reject(invalidPdf())
  if (bytes.length > maxBytes) {
    return Promise.reject(new PdfDocumentError('The PDF exceeds the size limit.', 'PDF_DOCUMENT_TOO_LARGE', 413))
  }
  const header = Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.length, 16)).toString('latin1')
  const end = Buffer.from(bytes.buffer, bytes.byteOffset + Math.max(0, bytes.length - 1024), Math.min(bytes.length, 1024)).toString('latin1')
  if (!/^%PDF-\d\.\d[\r\n\s]/.test(header) || !/%%EOF[\0\t\n\f\r ]*$/.test(end)) return Promise.reject(invalidPdf())

  return PDFDocument.load(bytes, {
    ignoreEncryption: false,
    updateMetadata: false,
    throwOnInvalidObject: true,
  }).catch(() => {
    // pdf-lib's parser errors can include document fragments. Never forward
    // or log those messages, including encrypted-document parsing failures.
    throw invalidPdf()
  }).then(document => {
    try {
      rejectUnsupportedObjects(document)
      const geometry = readPageGeometry(document, maxPages)
      if (document.getPageCount() !== geometry.length) throw invalidPdf()
      return { document, geometry, pages: geometry.map(({ width, height }) => ({ width, height })) }
    } catch (error) {
      if (error instanceof PdfDocumentError) throw error
      throw invalidPdf()
    }
  })
}

function multiplyMatrices(a, b) {
  return [
    a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
  ]
}

function displayToSource({ box: { x, y, width, height }, rotation }) {
  switch (rotation) {
    case 90: return [0, 1, -1, 0, x + width, y]
    case 180: return [-1, 0, 0, -1, x + width, y + height]
    case 270: return [0, -1, 1, 0, x, y + height]
    default: return [1, 0, 0, 1, x, y]
  }
}

function overlayToDisplay({ box: { width, height }, rotation }) {
  switch (rotation) {
    case 90: return [0, -1, 1, 0, 0, width]
    case 180: return [-1, 0, 0, -1, width, height]
    case 270: return [0, 1, -1, 0, height, 0]
    default: return [1, 0, 0, 1, 0, 0]
  }
}

export function composePdfDocuments(sourceBytes, overlayBytes) {
  return Promise.all([
    inspectPdfBytes(sourceBytes, { maxBytes: DOCUMENT_PDF_STORED_MAX_BYTES, maxPages: DOCUMENT_PDF_STORED_MAX_PAGES }),
    inspectPdfBytes(overlayBytes, { maxBytes: PDF_OVERLAY_MAX_BYTES, maxPages: PDF_COMPOSED_MAX_PAGES }),
  ]).then(([source, overlay]) => {
    if (overlay.pages.length < source.pages.length) {
      throw new PdfDocumentError('The overlay is missing document pages.', 'PDF_DOCUMENT_PAGE_MISMATCH')
    }
    source.pages.forEach((page, index) => {
      if (['width', 'height'].some(key => Math.abs(page[key] - overlay.pages[index][key]) > PDF_PAGE_SIZE_TOLERANCE)) {
        throw new PdfDocumentError('The overlay page dimensions do not match the document.', 'PDF_DOCUMENT_PAGE_MISMATCH')
      }
    })

    const sourcePages = source.document.getPages()
    const overlayPages = overlay.document.getPages()
    // embedPage requires a content stream even for a deliberately blank page.
    overlayPages.slice(0, sourcePages.length).forEach(page => page.pushOperators())
    return source.document.embedPages(
      overlayPages.slice(0, sourcePages.length),
      overlay.geometry.slice(0, sourcePages.length).map(({ box }) => ({
        left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height,
      })),
    ).then(embeddedPages => {
      embeddedPages.forEach((embedded, index) => {
        const target = source.geometry[index]
        const from = overlay.geometry[index]
        const roundingScale = [target.width / from.width, 0, 0, target.height / from.height, 0, 0]
        const transform = multiplyMatrices(displayToSource(target), multiplyMatrices(roundingScale, overlayToDisplay(from)))
        const page = sourcePages[index]
        const objectKey = page.node.newXObject('DocumentOverlay', embedded.ref)
        page.pushOperators(
          pushGraphicsState(),
          rectangle(target.box.x, target.box.y, target.box.width, target.box.height), clip(), endPath(),
          concatTransformationMatrix(...transform), drawObject(objectKey),
          popGraphicsState(),
        )
      })
      const extraPageIndices = overlayPages.slice(sourcePages.length).map((_, index) => sourcePages.length + index)
      return source.document.copyPages(overlay.document, extraPageIndices)
    }).then(evidencePages => {
      evidencePages.forEach(page => source.document.addPage(page))
      return source.document.save({ addDefaultPage: false, updateFieldAppearances: false })
    }).then(bytes => {
      if (bytes.length > PDF_COMPOSED_MAX_BYTES) {
        throw new PdfDocumentError('The completed PDF exceeds the size limit.', 'PDF_DOCUMENT_TOO_LARGE', 413)
      }
      return Buffer.from(bytes)
    }).catch(error => {
      if (error instanceof PdfDocumentError) throw error
      throw new PdfDocumentError('The PDF pages could not be combined.', 'PDF_DOCUMENT_COMPOSE_FAILED')
    })
  })
}
