import { defineEventHandler, setHeader } from 'h3'
import { DOCUMENT_PDF_STORED_MAX_BYTES } from '../../../../lib/forms/pdf/documentTemplate.js'
import { composePdfDocuments, decodePdfBase64, PDF_OVERLAY_MAX_BYTES } from '../../../utils/pdfDocument.js'
import { pdfDocumentHttpError, readPdfDocumentBody, verifyPdfRequestIdentity } from '../../../utils/pdfDocumentRequest.js'

const MAX_BODY_BYTES = Math.ceil(DOCUMENT_PDF_STORED_MAX_BYTES / 3) * 4
  + Math.ceil(PDF_OVERLAY_MAX_BYTES / 3) * 4 + 64 * 1024

export default defineEventHandler(event => {
  const secret = useRuntimeConfig().formyPdfSigningSecret
  setHeader(event, 'cache-control', 'no-store')
  return readPdfDocumentBody(event, MAX_BODY_BYTES).then(body => {
    verifyPdfRequestIdentity(body.token, {
      secret, formId: body.form_id, submissionId: body.submission_id,
    })
    return composePdfDocuments(
      decodePdfBase64(body.source_pdf, DOCUMENT_PDF_STORED_MAX_BYTES),
      decodePdfBase64(body.overlay_pdf, PDF_OVERLAY_MAX_BYTES),
    )
  }).then(bytes => {
    setHeader(event, 'content-type', 'application/pdf')
    setHeader(event, 'content-length', bytes.length)
    return bytes
  }).catch(error => {
    throw pdfDocumentHttpError(error)
  })
})
