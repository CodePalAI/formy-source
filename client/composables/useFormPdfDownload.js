/**
 * useFormPdfDownload — download a blank form as a PDF file.
 *
 * "הורדת PDF" used to open the browser's print dialog. That surprised people
 * who expected a file: they had to find "Save as PDF" themselves, and the
 * result was paginated by the browser rather than by us. A customer reported
 * both halves of that as a bug.
 *
 * Two delivery paths, tried in order — the same shape `useSubmissionPdf` uses:
 *
 *  1. Server render. `GET /open/forms/{id}/pdf-link` mints a short-lived
 *     signed URL for a Browsershot render of the blank form. The endpoint 404s
 *     when `FORMY_PDF_ENABLED` is off and 502s when Chromium is unavailable.
 *
 *  2. Browser print. The same canonical document (`buildPdfDocument` +
 *     `pdf.css`) rendered into a hidden iframe, with the print dialog opened
 *     so the user can pick "Save as PDF". Visually identical output; works on
 *     every deployment.
 *
 * A preview carrying the author's sample answers can only take path 2: those
 * answers live in the browser and were never sent to the server, so a server
 * render would come back blank. Callers pass `serverRenderable: false` for
 * that case and get the print pipeline directly.
 *
 * The signed URL is fetched as a blob rather than assigned to an anchor's
 * `href`. An anchor navigates the top-level page, so anything the server
 * returns that is *not* an attachment — a 502 when Chromium is missing, an
 * expired-signature 403 — would replace the form editor with a JSON error
 * page. Fetching keeps every failure inside this function, where it falls
 * through to print.
 */

import { formsApi } from '~/api/forms'
import { usePdfExport } from '~/composables/usePdfExport'

// A blank-form render is a handful of pages; anything far past that is a bug,
// and buffering it in memory would be the symptom.
const MAX_PDF_BYTES = 40 * 1024 * 1024

/**
 * Read the server's filename out of `Content-Disposition`.
 *
 * Cross-origin this is only readable when the API exposes the header (see
 * `exposed_headers` in `config/cors.php`); when it isn't, the caller's own
 * fallback name is used instead.
 */
export function filenameFromDisposition(disposition) {
  if (!disposition) return ''

  // RFC 6266 `filename*=UTF-8''…` wins over the ASCII `filename="…"`.
  const utf8 = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(disposition)
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1].trim())
    } catch {
      // Malformed percent-encoding: fall through to the ASCII parameter.
    }
  }

  const quoted = /filename\s*=\s*"([^"]*)"/i.exec(disposition)
  if (quoted) return quoted[1].trim()

  const bare = /filename\s*=\s*([^;]+)/i.exec(disposition)
  return bare?.[1]?.trim() ?? ''
}

/** Strip characters no filesystem accepts, so a form title can't steer a path. */
export function safePdfFilename(title, fallback = 'form') {
  const cleaned = String(title ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[/\\:*?"<>|\u0000-\u001F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)

  return `${cleaned || fallback}.pdf`
}

export function useFormPdfDownload() {
  const { exportForm } = usePdfExport()

  const saveBlob = (blob, filename) => {
    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = filename
    link.rel = 'nofollow'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    // Revoked on the next tick: revoking synchronously races the download in
    // Safari, which reads the object URL after the click handler returns.
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0)
  }

  const fetchPdfBlob = async (url) => {
    // The URL carries its own signature; sending cookies would only widen the
    // request for no benefit (`supports_credentials` is false server-side).
    const response = await fetch(url, { credentials: 'omit' })
    if (!response.ok) throw new Error(`pdf download failed: ${response.status}`)

    // Checked before the body is read, not after: buffering an implausibly
    // large response into memory is the thing the cap exists to avoid, so a
    // cap applied to an already-materialised blob would be checking for a
    // problem it had just caused. The header is advisory — absent under
    // chunked transfer, and not to be trusted on its own — so the blob is
    // still checked below.
    const declaredBytes = Number(response.headers?.get?.('content-length') ?? NaN)
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_PDF_BYTES) {
      throw new Error('pdf download was implausibly large')
    }

    const blob = await response.blob()
    if (!blob.size) throw new Error('pdf download was empty')
    if (blob.size > MAX_PDF_BYTES) throw new Error('pdf download was implausibly large')

    return {
      blob,
      filename: filenameFromDisposition(response.headers?.get?.('content-disposition')),
    }
  }

  /**
   * @param {object} form Full form resource. Needs `id` for the server path
   *   and `properties` for the print fallback.
   * @param {object} options
   * @param {object} options.exportOptions Passed to `exportForm` on the
   *   fallback path (`isRtl`, `submission`, `isSubmission`).
   * @param {boolean} [options.serverRenderable] When false, skip the server
   *   and print directly — used when the page carries browser-only answers.
   * @param {(mode: 'download'|'print') => void} [options.onDelivered] Called
   *   once the document is on its way, with the path that delivered it, so the
   *   caller can explain a print dialog the user did not ask for.
   * @returns {Promise<'download'|'print'>}
   */
  const download = async (form, { exportOptions = {}, serverRenderable = true, onDelivered } = {}) => {
    if (import.meta.server) return 'print'
    if (!form) return 'print'

    const printInstead = async () => {
      // Deliberately not wrapped: a print failure is a real error and the
      // caller surfaces it. Only the *server* path degrades silently.
      await exportForm(form, exportOptions)
      onDelivered?.('print')

      return 'print'
    }

    if (!serverRenderable || !form.id) return printInstead()

    let delivery
    try {
      const { url } = (await formsApi.pdfLink(form.id)) ?? {}
      if (!url) throw new Error('missing pdf url')

      delivery = await fetchPdfBlob(url)
    } catch (error) {
      // Server pipeline unavailable (feature off, no Chromium, network). The
      // print path renders the identical document, so this is a degraded
      // delivery rather than a failure — logged, not shown.
      console.warn('Blank form PDF server render unavailable, printing instead:', error)

      return printInstead()
    }

    saveBlob(delivery.blob, delivery.filename || safePdfFilename(form.title, `form-${form.id}`))
    onDelivered?.('download')

    return 'download'
  }

  return { download }
}
