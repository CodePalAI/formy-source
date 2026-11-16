/**
 * usePdfExport — client-side PDF export composable.
 *
 * Renders the canonical PDF document into a hidden iframe using the shared
 * `pdf.css` stylesheet (inlined as `PDF_PRINT_STYLES` exported from
 * `~/lib/forms/pdf/buildPdfHtml.js`), then triggers the browser print
 * dialog so the user can choose "Save as PDF". Preview and export are
 * visually identical because both consume `buildPdfDocument()` and the
 * same stylesheet.
 *
 * Phase 1 of the Formy server-side PDF feature extracted the actual HTML
 * construction into `buildPdfHtml.js` so the same logic powers Browsershot
 * on the API side. This composable is now a thin browser-only adapter
 * that turns the produced HTML string into a print dialog.
 */

import { buildPdfDocument } from '~/lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '~/lib/forms/pdf/buildPdfHtml.js'
import { PDF_PAGINATED_ATTR } from '~/lib/forms/pdf/measuredPagination.js'
import { useWorkspaceBrand } from '~/composables/forms/useWorkspaceBrand.js'

// How long to wait for the printable document to finish measuring itself before
// printing what is on screen anyway. Its own internal cap is 5s; this is the
// outer guard for the case where the script never ran at all (blocked by a CSP,
// or an ancient engine), where the estimated layout is still a usable document.
const PAGINATION_WAIT_MS = 6000
const PAGINATION_POLL_MS = 50

/**
 * Resolve once the iframe document has repaginated itself, or give up.
 *
 * `MutationObserver` on the attribute would be tighter, but the document may
 * already be ready by the time we look, and a 50ms poll is immaterial next to
 * opening a print dialog.
 */
function waitForPagination(win, onReady, onTimeout) {
  const isReady = () => {
    try {
      return win.document?.documentElement?.getAttribute(PDF_PAGINATED_ATTR) === 'ready'
    } catch {
      return false
    }
  }
  if (isReady()) return onReady()

  const started = Date.now()
  const timer = setInterval(() => {
    if (isReady()) {
      clearInterval(timer)
      onReady()
    } else if (Date.now() - started > PAGINATION_WAIT_MS) {
      clearInterval(timer)
      onTimeout()
    }
  }, PAGINATION_POLL_MS)
}

export function usePdfExport() {
  const { t } = useI18n()
  // The fallback must print what the server would have: the form in its
  // workspace brand and letterhead (see useWorkspaceBrand).
  const { brandForm } = useWorkspaceBrand()

  const printDocument = (pdfDocument) => {
    if (typeof window === 'undefined') return

    const html = buildPdfHtml(pdfDocument, { t })

    const iframe = window.document.createElement('iframe')
    iframe.setAttribute('aria-hidden', 'true')
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = '0'
    window.document.body.appendChild(iframe)

    const cleanup = () => {
      try { window.document.body.removeChild(iframe) } catch { /* noop */ }
    }

    let cleanedUp = false
    const safeCleanup = () => {
      if (cleanedUp) return
      cleanedUp = true
      window.removeEventListener('afterprint', onAfterPrint)
      cleanup()
    }

    const onAfterPrint = () => {
      // Wait briefly so the print dialog can finalize before we remove the
      // iframe (Safari otherwise aborts the in-flight print job).
      setTimeout(safeCleanup, 500)
    }
    window.addEventListener('afterprint', onAfterPrint)

    // Hard fallback: some browsers (notably mobile Safari) never fire
    // `afterprint` if the user dismisses the dialog. Reap the iframe after
    // 60 seconds to avoid a slow memory leak from repeated exports.
    const reapTimer = setTimeout(safeCleanup, 60000)

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow
        const print = () => { win.focus(); win.print() }
        // The document repaginates itself against its own real layout (see
        // `measuredPagination.js`) and only then declares itself ready. Printing
        // before that captures the estimated pagination, which is exactly the
        // 4-pages-became-6 bug. It signals within ~5s in the worst case, so the
        // wait is bounded and always ends in a print.
        waitForPagination(win, () => setTimeout(print, 80), () => setTimeout(print, 350))
      } catch (error) {
        console.error('PDF export failed:', error)
        clearTimeout(reapTimer)
        safeCleanup()
      }
    }

    iframe.srcdoc = html
  }

  /**
   * Print a form as a blank printable document.
   *
   * `options` is forwarded to `buildPdfDocument`, so the builder's PDF preview
   * can export exactly what it is showing on screen — including the sample
   * answers typed into its web preview (`submission` + `isSubmission: false`).
   */
  const exportForm = (form, options = {}) => {
    printDocument(buildPdfDocument(brandForm(form), { isRtl: false, translate: t, ...options }))
  }

  const exportSubmission = (form, submission, { isRtl = false } = {}) => {
    printDocument(buildPdfDocument(brandForm(form), {
      isRtl,
      submission,
      includeHiddenFields: form?.pdf_settings?.include_hidden_fields === true,
      translate: t,
    }))
  }

  return { exportForm, exportSubmission }
}
