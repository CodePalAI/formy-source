/**
 * useSubmissionPdf — download a single submission as a PDF.
 *
 * Two delivery paths, tried in order:
 *
 *  1. Server render. `GET …/submissions/{id}/pdf-link` mints a short-lived
 *     signed URL for the Browsershot-rendered artifact. This is a genuine
 *     file download, identical to the PDF attached to notification emails.
 *     The endpoint 404s when `FORMY_PDF_ENABLED` is off, and 502s when the
 *     renderer itself is unavailable (no Chromium in the image). It 409s for
 *     a signed response edited after it was signed: that is said, not
 *     printed, because path 2 would print the edited answers beside the
 *     signature.
 *
 *  2. Browser print. `usePdfExport().exportSubmission()` renders the exact
 *     same canonical document (`buildPdfDocument` + `pdf.css`) into a hidden
 *     iframe and opens the print dialog so the user can pick "Save as PDF".
 *     Visually identical output; works on every deployment.
 *
 * Both paths consume the same document model, so a submission copy never
 * carries blank-form affordances (required asterisks, empty writing lines).
 *
 * The signed URL is fetched as a blob rather than assigned to an anchor's
 * `href`, for the same reason `useFormPdfDownload` does it. An anchor hands
 * the request to the browser's download manager, which owns every outcome:
 * when the server answered 502 because the renderer had failed, the customer
 * got "Site wasn't available" with a Resume button and no way back, while this
 * composable's `catch` never ran because the click had already "succeeded".
 * Fetching keeps failures inside the promise chain, where path 2 can still
 * produce the document.
 *
 * The download may redirect to a presigned S3 URL, which is cross-origin. That
 * is a plain GET with no custom headers, so it needs bucket CORS but no
 * preflight (`aws_s3_bucket_cors_configuration.uploads` in infra/terraform).
 * Where that is missing the fetch fails and the user gets the print dialog —
 * a degraded delivery of the same document, not a dead end.
 */

import { formsApi } from '~/api/forms'
import { usePdfExport } from '~/composables/usePdfExport'
import { filenameFromDisposition } from '~/composables/useFormPdfDownload'

// A submission render is a handful of pages; anything far past that is a bug,
// and buffering it in memory would be the symptom. Matches useFormPdfDownload.
const MAX_PDF_BYTES = 40 * 1024 * 1024

// The server's answer for a signed response whose answers were edited after
// signing. Not an outage: no PDF of those answers may be presented as signed,
// so the print fallback (which would print them beside the signature) is not
// offered either.
export const SIGNED_RESPONSE_AMENDED = 'signed_response_amended'

export function useSubmissionPdf() {
  const { exportSubmission } = usePdfExport()
  const { t } = useI18n()

  // Ids of submissions with an in-flight download, so a row button can show a
  // spinner and reject double clicks without the caller tracking state.
  const pending = ref(new Set())
  const deliveries = new Map()

  const isPending = (submissionId) => pending.value.has(submissionId)

  // Hebrew dashboard default; honor the form's own direction when it is set.
  // The flag on a form resource is `layout_rtl` — there is no `is_rtl`, so
  // reading that name made an explicitly LTR form still render an RTL PDF.
  const isRtlForm = (form) => form?.layout_rtl !== false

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

  const fetchPdfBlob = (url) => {
    // The URL carries its own signature; sending cookies would only widen the
    // request for no benefit (`supports_credentials` is false server-side).
    return fetch(url, { credentials: 'omit' }).then((response) => {
      if (response.status === 409) {
        return Promise.resolve()
          .then(() => response.json())
          .catch(() => ({}))
          .then((body) => {
            throw Object.assign(new Error(`pdf download refused: ${body?.code ?? 409}`), { code: body?.code ?? null })
          })
      }
      if (!response.ok) throw new Error(`pdf download failed: ${response.status}`)

      // Checked before the body is read: buffering an implausibly large
      // response is the thing the cap exists to avoid. The header is advisory
      // — absent under chunked transfer — so the blob is still checked below.
      const declaredBytes = Number(response.headers?.get?.('content-length') ?? NaN)
      if (Number.isFinite(declaredBytes) && declaredBytes > MAX_PDF_BYTES) {
        throw new Error('pdf download was implausibly large')
      }

      return response.blob().then((blob) => {
        if (!blob.size) throw new Error('pdf download was empty')
        if (blob.size > MAX_PDF_BYTES) throw new Error('pdf download was implausibly large')

        return blob.slice(0, 5).text().then((signature) => {
          if (signature !== '%PDF-') throw new Error('pdf download was not a PDF')
          return {
            blob,
            // Readable same-origin (`exposed_headers` in config/cors.php); the
            // S3 redirect only exposes ETag, so the caller's name is used there.
            filename: filenameFromDisposition(response.headers?.get?.('content-disposition')),
          }
        })
      })
    })
  }

  /**
   * @param {object} form Full form resource (needs `properties` for the fallback).
   * @param {object} submission Submission row as returned by the listing endpoint.
   * @returns {Promise<'download'|'print'>} Requested delivery, or a failure for the caller to display.
   */
  const download = (form, submission) => {
    if (import.meta.server || !form?.id || !submission?.id) {
      return Promise.reject(new Error(t('forms.submissions.pdf.download_failed')))
    }
    if (deliveries.has(submission.id)) return deliveries.get(submission.id)

    const next = new Set(pending.value)
    next.add(submission.id)
    pending.value = next

    const release = () => {
      const remaining = new Set(pending.value)
      remaining.delete(submission.id)
      pending.value = remaining
      deliveries.delete(submission.id)
    }

    const fallbackName = `${form.slug || 'form'}-${submission.id}.pdf`

    const delivery = Promise.resolve()
      .then(() => formsApi.submissions.pdfLink(form.id, submission.id))
      .then((response) => {
        const url = response?.url
        if (!url) throw new Error('missing pdf url')

        return fetchPdfBlob(url)
      })
      .then((delivery) => {
        saveBlob(delivery.blob, delivery.filename || fallbackName)
        return 'download'
      })
      .catch((error) => {
        if (error?.code === SIGNED_RESPONSE_AMENDED) {
          // Carried as `data.message`, where every caller reads a message fit
          // to show (readableServerMessage).
          const message = t('forms.submissions.pdf.amended_after_signing')
          throw Object.assign(new Error(message, { cause: error }), { code: SIGNED_RESPONSE_AMENDED, data: { message } })
        }

        // Server pipeline unavailable (disabled, no Chromium, a render the
        // document itself defeated). Fall back to the browser print pipeline,
        // which produces the same document. Logged, not shown: the user still
        // gets their file.
        console.warn('Submission PDF server render unavailable, printing instead:', error)

        return Promise.resolve()
          .then(() => exportSubmission(form, submission, { isRtl: isRtlForm(form) }))
          .then(() => 'print')
          .catch((printError) => {
            console.error('Submission PDF export failed:', printError)
            throw new Error(t('forms.submissions.pdf.download_failed'), { cause: printError })
          })
      })
      .finally(release)
    deliveries.set(submission.id, delivery)
    return delivery
  }

  return { download, isPending }
}
