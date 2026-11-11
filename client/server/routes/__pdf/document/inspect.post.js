import { defineEventHandler, setHeader } from 'h3'
import {
  DOCUMENT_PDF_MAX_BYTES,
  DOCUMENT_PDF_MAX_PAGES,
  DOCUMENT_PDF_STORED_MAX_BYTES,
  DOCUMENT_PDF_STORED_MAX_PAGES,
} from '../../../../lib/forms/pdf/documentTemplate.js'
import { decodePdfBase64, inspectPdfBytes } from '../../../utils/pdfDocument.js'
import { pdfDocumentHttpError, readPdfDocumentBody, verifyPdfRequestIdentity } from '../../../utils/pdfDocumentRequest.js'

const MAX_BODY_BYTES = Math.ceil(DOCUMENT_PDF_STORED_MAX_BYTES / 3) * 4 + 64 * 1024

export default defineEventHandler(event => {
  const secret = useRuntimeConfig().formyPdfSigningSecret
  setHeader(event, 'cache-control', 'no-store')
  return readPdfDocumentBody(event, MAX_BODY_BYTES).then(body => {
    verifyPdfRequestIdentity(body.token, { secret, formId: body.form_id, submissionId: null })
    const maxBytes = Number.isSafeInteger(body.max_bytes)
      ? Math.min(Math.max(1, body.max_bytes), DOCUMENT_PDF_STORED_MAX_BYTES)
      : DOCUMENT_PDF_MAX_BYTES
    const maxPages = Number.isSafeInteger(body.max_pages)
      ? Math.min(Math.max(1, body.max_pages), DOCUMENT_PDF_STORED_MAX_PAGES)
      : DOCUMENT_PDF_MAX_PAGES
    return inspectPdfBytes(decodePdfBase64(body.source_pdf, maxBytes), { maxBytes, maxPages })
  }).then(({ pages }) => ({ pages })).catch(error => {
    throw pdfDocumentHttpError(error)
  })
})
