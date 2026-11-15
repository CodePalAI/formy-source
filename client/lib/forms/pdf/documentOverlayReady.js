// Like measuredPagination.js, this module is inlined into the print document.
// Keep it import-free and never interpolate respondent data into its source.
export const PDF_DOCUMENT_OVERLAY_ATTR = 'data-pdf-document-overlay'
export const PDF_DOCUMENT_READY_ATTR = 'data-pdf-document-ready'
export const PDF_DOCUMENT_ERROR_ATTR = 'data-pdf-document-error'

export function measureDocumentOverlay(root) {
  const overflow = []
  for (const zone of root.querySelectorAll('[data-pdf-document-zone]')) {
    const overflowing = zone.scrollWidth > zone.clientWidth + 1 || zone.scrollHeight > zone.clientHeight + 1
    zone.toggleAttribute('data-pdf-zone-overflow', overflowing)
    if (overflowing) overflow.push(zone.getAttribute('data-pdf-document-zone'))
  }
  return overflow
}

export function prepareDocumentOverlay(doc, timeoutMs = 5000) {
  const root = doc.documentElement
  let timer
  // Request the fonts used by these pages before observing FontFaceSet.ready.
  // Otherwise a pre-layout "ready" promise can describe only the fallback face.
  doc.body?.getBoundingClientRect()
  const assets = Promise.all([
    doc.fonts?.ready || Promise.resolve(),
    ...Array.from(doc.images).map(image => {
      if (image.complete) return image.naturalWidth ? Promise.resolve() : Promise.reject(new Error('image'))
      return image.decode()
    }),
  ])
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)
  })
  root.removeAttribute(PDF_DOCUMENT_ERROR_ATTR)
  root.removeAttribute(PDF_DOCUMENT_READY_ATTR)
  return Promise.race([assets, timeout]).then(() => {
    const overflow = measureDocumentOverlay(doc)
    if (overflow.length) {
      root.setAttribute(PDF_DOCUMENT_ERROR_ATTR, 'zone-overflow')
      root.setAttribute(PDF_DOCUMENT_READY_ATTR, 'error')
    } else {
      root.setAttribute(PDF_DOCUMENT_READY_ATTR, 'ready')
    }
    return { overflow }
  }).catch(() => {
    root.setAttribute(PDF_DOCUMENT_ERROR_ATTR, 'asset-error')
    root.setAttribute(PDF_DOCUMENT_READY_ATTR, 'error')
    return { error: 'asset-error' }
  }).finally(() => {
    clearTimeout(timer)
    // The existing driver can wait for settlement, then must refuse an overlay
    // unless data-pdf-document-ready is "ready". Never use its A4 fallback.
    root.setAttribute('data-pdf-paginated', 'ready')
  })
}

if (typeof document !== 'undefined' && document.documentElement?.hasAttribute(PDF_DOCUMENT_OVERLAY_ATTR)) {
  prepareDocumentOverlay(document)
}
