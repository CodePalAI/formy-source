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
 *
 * The document embeds its fonts (lib/forms/pdf/pdfFonts.js). The frame is
 * sandboxed with an opaque origin and could not load the app's font files
 * itself, so they are fetched here, from wherever the app serves public/
 * (the asset CDN when `app.cdnURL` is set), checked against their pinned
 * hashes, and inlined. When that fails (a CDN or CORS hiccup, a file that no
 * longer matches its hash) the failure is logged and reported, and the
 * document prints in the system fonts: a viewer still gets their document.
 */

import { captureException } from '@sentry/core'

import { buildPdfDocument } from '~/lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '~/lib/forms/pdf/buildPdfHtml.js'
import { PdfFontError, createPdfFontLoader, withSystemFontFallback } from '~/lib/forms/pdf/pdfFonts.js'
import { useWorkspaceBrand } from '~/composables/forms/useWorkspaceBrand.js'

// Sent by the document (buildPdfHtml's printWhenReady) when printing ends.
const PRINT_DONE_MESSAGE = 'formy-pdf-print-done'

// One loader per asset base, so a page fetches each font file once however
// many documents it prints.
const fontLoaders = new Map()
const pdfFontLoaderFor = (base) => {
  if (!fontLoaders.has(base)) {
    fontLoaders.set(base, withSystemFontFallback(createPdfFontLoader(async (file) => {
      // eslint-disable-next-line formy/api-path-segment -- file is a key of the bundled font manifest (a path under public/fonts/pdf, so more than one segment), and this fetch carries no session.
      const url = `${base}/fonts/pdf/${file}`
      const response = await fetch(url)
      if (!response.ok) throw new PdfFontError(`The PDF font ${url} answered ${response.status}.`)
      return response.arrayBuffer()
    }), (error) => {
      console.warn('PDF fonts unavailable, printing in system fonts:', error)
      captureException(error, { level: 'warning', tags: { feature: 'pdf-print-fonts' } })
    }))
  }
  return fontLoaders.get(base)
}

export function usePdfExport() {
  const { t } = useI18n()
  // The fallback must print what the server would have: the form in its
  // workspace brand and letterhead (see useWorkspaceBrand).
  const { brandForm } = useWorkspaceBrand()
  const config = useRuntimeConfig()
  const loadPdfFonts = pdfFontLoaderFor(String(config.app.cdnURL || config.app.baseURL || '/').replace(/\/$/, ''))

  const printDocument = async (pdfDocument) => {
    if (typeof window === 'undefined') return

    const fontFaceCss = await loadPdfFonts(pdfDocument)

    // The document prints itself once it has paginated. The frame is
    // sandboxed without allow-same-origin: owner-written text in the document
    // never runs in this page's origin, and this page never reaches into the
    // frame either.
    const html = buildPdfHtml(pdfDocument, { t, printWhenReady: true, fontFaceCss })

    const iframe = window.document.createElement('iframe')
    iframe.setAttribute('aria-hidden', 'true')
    iframe.setAttribute('sandbox', 'allow-scripts allow-modals')
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = '0'

    let cleanedUp = false
    let reapTimer = null
    const safeCleanup = () => {
      if (cleanedUp) return
      cleanedUp = true
      clearTimeout(reapTimer)
      window.removeEventListener('message', onMessage)
      try { window.document.body.removeChild(iframe) } catch { /* noop */ }
    }

    const onMessage = (event) => {
      if (event.source !== iframe.contentWindow || event.data?.type !== PRINT_DONE_MESSAGE) return
      // Wait briefly so the print dialog can finalize before we remove the
      // iframe (Safari otherwise aborts the in-flight print job).
      setTimeout(safeCleanup, 500)
    }
    window.addEventListener('message', onMessage)

    // Hard fallback: some browsers (notably mobile Safari) never fire
    // `afterprint` if the user dismisses the dialog. Reap the iframe after
    // 60 seconds to avoid a slow memory leak from repeated exports.
    reapTimer = setTimeout(safeCleanup, 60000)

    iframe.srcdoc = html
    window.document.body.appendChild(iframe)
  }

  /**
   * Print a form as a blank printable document.
   *
   * `options` is forwarded to `buildPdfDocument`, so the builder's PDF preview
   * can export exactly what it is showing on screen — including the sample
   * answers typed into its web preview (`submission` + `isSubmission: false`).
   */
  const exportForm = (form, options = {}) => {
    return printDocument(buildPdfDocument(brandForm(form), { isRtl: false, translate: t, ...options }))
  }

  const exportSubmission = (form, submission, { isRtl = false } = {}) => {
    return printDocument(buildPdfDocument(brandForm(form), {
      isRtl,
      submission,
      includeHiddenFields: form?.pdf_settings?.include_hidden_fields === true,
      translate: t,
    }))
  }

  return { exportForm, exportSubmission }
}
