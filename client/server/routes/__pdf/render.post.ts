/**
 * Formy PDF feature — Nuxt SSR HTML render endpoint.
 *
 * Internal-only POST endpoint that turns a (form + submission) JSON
 * payload into a standalone HTML document ready for Browsershot. The
 * companion PHP service `App\Services\Pdf\SubmissionPdfRenderer` POSTs
 * here with an HMAC-signed token (see `pdfToken.ts`), receives the HTML,
 * and feeds it to a headless Chromium that produces the final PDF.
 *
 * Security:
 *   - Signed token (TTL-bound, HMAC-SHA256, body-independent) authorises
 *     the call. The shared secret lives in `pdf.signing_secret` on the
 *     PHP side and `runtimeConfig.formyPdfSigningSecret` on the Nuxt
 *     side; they MUST match.
 *   - Token claims must agree with the body (form_id, submission_id) to
 *     prevent token-replay across forms.
 *   - The route is unauthenticated by design: the HMAC IS the auth
 *     signal. Do NOT expose this URL on the public internet — bind it to
 *     the Nuxt service's internal address only (docker network in prod,
 *     localhost in dev). Configurable via `FORMY_PDF_NUXT_INTERNAL_BASE`.
 *
 * Request body:
 *   {
 *     "token": "<base64url(json)>.<base64url(hmac)>",
 *     "form": <FormResource-shaped object>,
 *     "submission": <FormSubmissionResource-shaped object | null>,
 *     "locale": "he" | "en" | ...,
 *     "is_rtl": boolean
 *   }
 *
 * Response: `text/html; charset=utf-8` standalone document, with the fonts it
 * is drawn in embedded as data: URLs (lib/forms/pdf/pdfFonts.js), read from
 * the server assets nuxt.config.ts bundles from public/fonts/pdf. Chromium
 * therefore fetches no font, and a missing or altered font file fails the
 * render rather than printing in a fallback face.
 */

import { defineEventHandler, readBody, createError, setHeader } from 'h3'

import { buildPdfDocument } from '~/lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '~/lib/forms/pdf/buildPdfHtml.js'
import { PdfFontError, createPdfFontLoader } from '~/lib/forms/pdf/pdfFonts.js'

import { buildPdfTranslator } from '../../utils/pdfI18n'
import { pdfDocumentHttpError, verifyPdfRequestIdentity } from '../../utils/pdfDocumentRequest.js'

interface RenderRequestBody {
  token?: unknown
  form?: unknown
  submission?: unknown
  signature_evidence?: unknown
  locale?: unknown
  is_rtl?: unknown
  include_hidden_fields?: unknown
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)

// One loader per server process: each font file is read and checked against
// its pinned hash once, and a failed read is retried on the next render.
const loadPdfFonts = createPdfFontLoader(async (file: string) => {
  const data = await useStorage('assets:pdf-fonts').getItemRaw(file)
  if (data === null || data === undefined) {
    throw new PdfFontError(`The PDF font file ${file} is missing from the server assets.`)
  }
  return data
})

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig()
  const secret = (config.formyPdfSigningSecret as string | undefined)
    ?? (config.public?.formyPdfSigningSecret as string | undefined)
  if (!secret) {
    throw createError({
      statusCode: 500,
      statusMessage: 'מפתח החתימה ל-PDF אינו מוגדר בצד Nuxt.',
    })
  }

  let body: RenderRequestBody
  try {
    body = (await readBody(event)) as RenderRequestBody
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'גוף הבקשה אינו JSON תקין.' })
  }

  if (!isObject(body)) {
    throw createError({ statusCode: 400, statusMessage: 'גוף הבקשה חייב להיות אובייקט JSON.' })
  }

  if (!isObject(body.form)) {
    throw createError({ statusCode: 400, statusMessage: 'השדה `form` בגוף הבקשה חייב להיות אובייקט.' })
  }

  if (body.submission !== undefined && body.submission !== null && !isObject(body.submission)) {
    throw createError({ statusCode: 400, message: 'The submission must be an object or null.' })
  }
  verifyPdfRequestIdentity(body.token, {
    secret,
    formId: body.form.id,
    submissionId: isObject(body.submission) ? body.submission.id : null,
  })

  const locale = typeof body.locale === 'string' ? body.locale : 'en'
  const isRtl = body.is_rtl === true || body.is_rtl === 'true'
  // Fail closed: anything other than an explicit opt-in redacts hidden
  // fields, so a caller that forgets the flag cannot leak them.
  const includeHiddenFields = body.include_hidden_fields === true
    || body.include_hidden_fields === 'true'

  const form = body.form as Record<string, unknown>
  const submission = isObject(body.submission) ? body.submission : null
  // Optional secure electronic-signature evidence bundle. Rendered as a
  // completion-certificate page only when the submission carried a captured
  // signature trail (PHP sends null otherwise).
  const signatureEvidence = isObject(body.signature_evidence) ? body.signature_evidence : null

  const t = buildPdfTranslator(locale)
  let html
  try {
    const pdfDocument = buildPdfDocument(form, {
      isRtl,
      submission,
      signatureEvidence,
      includeHiddenFields,
      verifyBaseUrl: (config.public?.appUrl as string | undefined) || '',
      // Group cells carry booleans, which are words on paper rather than marks.
      translate: t,
    })
    html = buildPdfHtml(pdfDocument, { t, fontFaceCss: await loadPdfFonts(pdfDocument) })
  } catch (error) {
    throw pdfDocumentHttpError(error)
  }

  // Set headers explicitly so Browsershot doesn't try to interpret the
  // response as JSON. Charset matters for Hebrew + RTL.
  setHeader(event, 'content-type', 'text/html; charset=utf-8')
  // Internal-only — disallow caching so a token replay never hits a
  // stale cache entry; tokens are one-shot anyway.
  setHeader(event, 'cache-control', 'no-store')
  return html
})
