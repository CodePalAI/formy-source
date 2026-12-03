import { Buffer } from 'node:buffer'
import { createError, getHeader, isError } from 'h3'
import { InvalidPdfTokenError, verifyPdfToken } from './pdfToken'
import { InvalidDocumentTemplateError } from '../../lib/forms/pdf/documentTemplate.js'
import { PdfDocumentError } from './pdfDocument.js'

const requestError = (statusCode, message, code) => createError({
  statusCode,
  message,
  data: { code },
})

export function verifyPdfRequestIdentity(token, { secret, formId, submissionId }) {
  if (!secret) throw requestError(500, 'PDF signing is not configured.', 'PDF_SIGNING_NOT_CONFIGURED')
  if (typeof token !== 'string' || !token) throw requestError(401, 'A PDF token is required.', 'PDF_TOKEN_REQUIRED')
  if (token.length > 4096) throw requestError(403, 'The PDF token is invalid.', 'PDF_TOKEN_INVALID')
  let claims
  try {
    claims = verifyPdfToken(token, { secret })
  } catch (error) {
    if (!(error instanceof InvalidPdfTokenError)) throw error
    throw requestError(403, 'The PDF token is invalid.', 'PDF_TOKEN_INVALID')
  }
  if (
    !Number.isSafeInteger(formId) || formId <= 0
    || (submissionId !== null && (!Number.isSafeInteger(submissionId) || submissionId <= 0))
  ) {
    throw requestError(400, 'Valid form and submission identifiers are required.', 'PDF_IDENTITY_INVALID')
  }
  if (
    claims.form_id !== formId
    || claims.submission_id !== submissionId
    || claims.kind !== (submissionId === null ? 'preview' : 'submission')
  ) {
    throw requestError(403, 'The PDF token does not match this request.', 'PDF_TOKEN_IDENTITY_MISMATCH')
  }
  return claims
}

function tooLarge() {
  return requestError(413, 'The PDF request exceeds the size limit.', 'PDF_DOCUMENT_TOO_LARGE')
}

function readWebStream(stream, maxBytes) {
  const reader = stream.getReader()
  const chunks = []
  let size = 0
  function next() {
    return reader.read().then(({ done, value }) => {
      if (done) return Buffer.concat(chunks, size)
      size += value.byteLength
      if (size > maxBytes) {
        chunks.length = 0
        return reader.cancel().catch(() => {}).then(() => { throw tooLarge() })
      }
      chunks.push(Buffer.from(value))
      return next()
    })
  }
  return next().finally(() => reader.releaseLock())
}

function readNodeStream(request, maxBytes) {
  if (request.aborted || request.readableEnded) {
    return Promise.reject(requestError(400, 'The PDF request could not be read.', 'PDF_REQUEST_INVALID'))
  }
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    function cleanup() {
      request.off('data', onData)
      request.off('end', onEnd)
      request.off('error', onError)
      request.off('aborted', onAborted)
    }
    function onError() {
      cleanup()
      reject(requestError(400, 'The PDF request could not be read.', 'PDF_REQUEST_INVALID'))
    }
    function onAborted() { onError() }
    function onData(chunk) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += bytes.length
      if (size > maxBytes) {
        chunks.length = 0
        cleanup()
        // Drain without retaining any more data, leaving the socket writable
        // long enough for h3 to return a useful 413 instead of a reset.
        request.resume()
        reject(tooLarge())
        return
      }
      chunks.push(bytes)
    }
    function onEnd() {
      cleanup()
      resolve(Buffer.concat(chunks, size))
    }
    request.on('data', onData)
    request.on('end', onEnd)
    request.on('error', onError)
    request.on('aborted', onAborted)
  })
}

/**
 * Bound streamed/chunked requests too, not just Content-Length or the decoded
 * base64 strings. These endpoints are internal but their bytes are uploads.
 */
export function readPdfDocumentBody(event, maxBytes) {
  const length = getHeader(event, 'content-length')
  if (length && (!/^\d+$/.test(length) || !Number.isSafeInteger(Number(length)))) {
    return Promise.reject(requestError(400, 'The PDF request length is invalid.', 'PDF_REQUEST_INVALID'))
  }
  if (length && Number(length) > maxBytes) return Promise.reject(tooLarge())
  const encoding = getHeader(event, 'content-encoding')
  if (encoding && encoding !== 'identity') {
    return Promise.reject(requestError(415, 'Compressed PDF requests are not supported.', 'PDF_REQUEST_INVALID'))
  }

  const webBody = event.web?.request?.body
  const cachedBody = event.node.req.rawBody ?? event.node.req.body
  const body = webBody
    ? readWebStream(webBody, maxBytes)
    : cachedBody !== undefined
      ? Promise.resolve(cachedBody)
      : readNodeStream(event.node.req, maxBytes)
  return body.catch(error => {
    if (isError(error)) throw error
    throw requestError(400, 'The PDF request could not be read.', 'PDF_REQUEST_INVALID')
  }).then(raw => {
    if (!(typeof raw === 'string' || raw instanceof Uint8Array)) {
      throw requestError(400, 'A JSON object is required.', 'PDF_REQUEST_INVALID')
    }
    if (Buffer.byteLength(raw) > maxBytes) throw tooLarge()
    let parsed
    try {
      parsed = JSON.parse(typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8'))
    } catch {
      throw requestError(400, 'The request body is not valid JSON.', 'PDF_REQUEST_INVALID')
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw requestError(400, 'A JSON object is required.', 'PDF_REQUEST_INVALID')
    }
    return parsed
  })
}

export function pdfDocumentHttpError(error) {
  if (error instanceof PdfDocumentError || error instanceof InvalidDocumentTemplateError) {
    return requestError(error.statusCode || 422, error.message, error.code)
  }
  return error
}
