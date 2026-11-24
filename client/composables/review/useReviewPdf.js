import { onBeforeUnmount, shallowRef, ref, watch } from 'vue'
import { loadDocumentPdfJs } from '~/lib/forms/document-template'

/**
 * The proposal itself, drawn by pdf.js in the browser so every sheet, the
 * lifted page and each evidence crop stay crisp at any zoom.
 *
 * One document per review: loaded once (keyed by the review id, never by its
 * signed link, which changes on every poll), shared by the table, the lift
 * and the crops. Renders are serialised per canvas — a newer render cancels
 * the one still drawing into the same canvas.
 */
export function useReviewPdf(documentRef) {
  const pdf = shallowRef(null)
  const loading = ref(false)
  const failed = ref(false)
  let loadedFor = null
  let loadingTask = null
  let controller = null
  const tasks = new WeakMap()
  const pages = new Map()

  function release() {
    controller?.abort()
    controller = null
    loadingTask?.destroy?.()
    loadingTask = null
    pages.clear()
    const current = pdf.value
    pdf.value = null
    current?.destroy?.()
  }

  function load(doc) {
    const key = doc ? `${doc.id}:${doc.version}` : null
    if (!doc?.file_url || key === loadedFor) return
    release()
    loadedFor = key
    loading.value = true
    failed.value = false
    controller = new AbortController()
    const signal = controller.signal
    fetch(doc.file_url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then((response) => {
        if (!response.ok) throw new Error(`pdf ${response.status}`)
        return response.arrayBuffer()
      })
      .then((bytes) => loadDocumentPdfJs().then((pdfjs) => {
        if (signal.aborted) return null
        loadingTask = pdfjs.getDocument({
          data: new Uint8Array(bytes),
          isEvalSupported: false,
          useSystemFonts: true,
          disableAutoFetch: true,
          disableStream: true,
        })
        return loadingTask.promise
      }))
      .then((document) => {
        if (!document || signal.aborted) return
        pdf.value = document
      })
      .catch(() => {
        if (signal.aborted) return
        failed.value = true
        loadedFor = null
      })
      .finally(() => {
        if (!signal.aborted) loading.value = false
      })
  }

  watch(() => {
    const doc = documentRef.value
    return doc?.file_url && doc.status !== 'deleted' ? doc : null
  }, (doc) => load(doc), { immediate: true })

  function page(index) {
    if (!pdf.value) return Promise.reject(new Error('pdf not ready'))
    if (!pages.has(index)) pages.set(index, pdf.value.getPage(index))
    return pages.get(index)
  }

  /**
   * Draw a page (or a clip of it, in 0..1000 page units) into a canvas whose
   * CSS width is `cssWidth`. Returns a promise that settles once drawn; a
   * render superseded on the same canvas resolves quietly.
   */
  function render(canvas, index, { cssWidth, clip = null, maxPixels = 4096 * 4096 } = {}) {
    if (!canvas || !cssWidth) return Promise.resolve(false)
    return page(index).then((pdfPage) => {
      tasks.get(canvas)?.cancel?.()
      const base = pdfPage.getViewport({ scale: 1 })
      const [x0, y0, x1, y1] = clip || [0, 0, 1000, 1000]
      const clipW = ((x1 - x0) / 1000) * base.width
      const clipH = ((y1 - y0) / 1000) * base.height
      const dpr = Math.min(globalThis.devicePixelRatio || 1, 3)
      let scale = (cssWidth / clipW) * dpr
      if (clipW * clipH * scale * scale > maxPixels) scale = Math.sqrt(maxPixels / (clipW * clipH))
      const viewport = pdfPage.getViewport({
        scale,
        offsetX: -(x0 / 1000) * base.width * scale,
        offsetY: -(y0 / 1000) * base.height * scale,
      })
      const width = Math.max(1, Math.floor(clipW * scale))
      const height = Math.max(1, Math.floor(clipH * scale))
      const scratch = document.createElement('canvas')
      scratch.width = width
      scratch.height = height
      const context = scratch.getContext('2d', { alpha: false })
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
      const task = pdfPage.render({ canvasContext: context, viewport, background: '#ffffff' })
      tasks.set(canvas, task)
      return task.promise.then(() => {
        if (tasks.get(canvas) !== task) return false
        // Swap the finished frame in at once, so a re-render never blanks what was there.
        canvas.width = width
        canvas.height = height
        canvas.getContext('2d', { alpha: false }).drawImage(scratch, 0, 0)
        tasks.delete(canvas)
        return true
      })
    }).catch((error) => {
      if (error?.name === 'RenderingCancelledException') return false
      throw error
    })
  }

  onBeforeUnmount(() => {
    release()
    loadedFor = null
  })

  return { pdf, loading, failed, render, reload: () => { loadedFor = null; load(documentRef.value) } }
}
