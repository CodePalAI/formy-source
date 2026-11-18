/**
 * Getting a hire's document ready to upload, in the browser.
 *
 * The server never renders a PDF: whoever uploads (HR in the console, the hire
 * in the portal) turns every page into a JPEG and reads its text layer here,
 * and sends both with the original. That is what lets "smart filing" sort a
 * scanned bundle page by page, and what lets the console show thumbnails.
 *
 * `prepareFile(file)` returns `{ file, kind, pages: [{ blob, text, width, height }] }`:
 *  - a PDF: each page at about 1600px on its long edge, JPEG 0.82, with its text;
 *  - a photo: one page, upright (EXIF orientation applied), at most 2000px,
 *    JPEG 0.85. The upload's `file` becomes that same re-encoded JPEG
 *    (the camera's original stays on `original`): a phone photo is often
 *    8MB, the hire is often on mobile data, and re-encoding drops the
 *    photo's location metadata;
 *  - a Word document: no pages (the server keeps the file as is).
 *
 * Built for modest Android phones: pages are drawn one at a time, every
 * canvas is emptied as soon as its JPEG exists, and pdf.js (about 1MB) is
 * loaded only when the first PDF arrives.
 *
 * `toFormData(prep, extra)` lays the result out as the upload endpoints read
 * it (spec §4): `file`, `pages[i][image|text|width|height]`, plus `extra`.
 *
 * `uploadForm()` posts a FormData with upload progress, which fetch cannot
 * report. Its errors carry `status` and `data` like ofetch's, so the
 * `lib/server-message.js` helpers read them unchanged.
 */

export const PDF_LONG_EDGE = 1600
export const PDF_JPEG_QUALITY = 0.82
export const IMAGE_MAX_EDGE = 2000
export const IMAGE_JPEG_QUALITY = 0.85
export const MAX_FILE_BYTES = 25 * 1024 * 1024
export const MAX_PAGE_TEXT = 20_000

/** What the file picker should offer: the server's accepted types (api/config/employees.php). */
export const ACCEPT_DOCUMENTS = '.pdf,.jpg,.jpeg,.png,.heic,.heif,.webp,.doc,.docx,application/pdf,image/*'

const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'gif', 'bmp', 'avif']
const DOC_TYPES = [
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]

function prepError(code, cause) {
  const error = new Error(`file_prep_${code}`)
  error.code = code
  if (cause) error.cause = cause
  return error
}

function extensionOf(name) {
  const match = String(name ?? '').toLowerCase().match(/\.([a-z0-9]+)$/)
  return match ? match[1] : ''
}

/** 'pdf' | 'image' | 'doc', or null for a file the server will not take. */
export function fileKind(file) {
  const type = String(file?.type ?? '').toLowerCase()
  const ext = extensionOf(file?.name)
  if (type === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (DOC_TYPES.includes(type) || ext === 'doc' || ext === 'docx') return 'doc'
  if (type.startsWith('image/') || IMAGE_EXTENSIONS.includes(ext)) return 'image'
  return null
}

/** The size that fits `width × height` inside `maxEdge`, never enlarging. */
export function fitWithin(width, height, maxEdge) {
  const w = Math.max(1, Number(width) || 1)
  const h = Math.max(1, Number(height) || 1)
  const long = Math.max(w, h)
  const ratio = long > maxEdge ? maxEdge / long : 1
  return {
    width: Math.max(1, Math.round(w * ratio)),
    height: Math.max(1, Math.round(h * ratio)),
  }
}

/**
 * The pdf.js scale that draws a page of `width × height` points at about
 * `longEdge` pixels on its long side. PDFs are vectors, so a small page may
 * be drawn larger, but never past 4× (a postage-stamp page is not worth 20MB
 * of canvas).
 */
export function pdfRenderScale(width, height, longEdge = PDF_LONG_EDGE) {
  const long = Math.max(Number(width) || 0, Number(height) || 0)
  if (!long) return 1
  return Math.min(4, Math.max(0.25, longEdge / long))
}

/** A page's text from pdf.js `getTextContent().items`, line breaks kept. */
export function joinTextItems(items, max = MAX_PAGE_TEXT) {
  if (!Array.isArray(items)) return ''
  let text = ''
  for (const item of items) {
    if (typeof item?.str !== 'string') continue
    text += item.str
    text += item.hasEOL ? '\n' : ' '
    if (text.length > max * 2) break
  }
  return text
    .split('\n')
    .map(line => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((line, index, lines) => line !== '' || (index > 0 && lines[index - 1] !== ''))
    .join('\n')
    .trim()
    .slice(0, max)
}

/** "contract.heic" → "contract.jpg", for the re-encoded photo. */
export function jpegName(name) {
  const base = String(name || 'photo').replace(/\.[^./\\]+$/, '') || 'photo'
  return `${base}.jpg`
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw prepError('aborted')
}

function nextFrame() {
  return new Promise(resolve => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve())
    else setTimeout(resolve, 0)
  })
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function releaseCanvas(canvas) {
  if (!canvas) return
  // Zeroing the size frees the backing store at once; on Safari and older
  // Androids an unreferenced canvas can otherwise hold its pixels until GC.
  canvas.width = 0
  canvas.height = 0
}

function canvasToJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(prepError('encode'))), 'image/jpeg', quality)
  })
}

let pdfJsPromise = null

/** pdf.js and its worker, loaded on first use (the same pair the document editor loads). */
export function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = Promise.all([
      import('pdfjs-dist/build/pdf.mjs'),
      import('pdfjs-dist/build/pdf.worker.mjs?url'),
    ]).then(([pdfjs, worker]) => {
      if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = worker.default
      return pdfjs
    }).catch((error) => {
      pdfJsPromise = null
      throw error
    })
  }
  return pdfJsPromise
}

async function preparePdf(file, { maxPages, onProgress, signal }) {
  const pdfjs = await loadPdfJs()
  throwIfAborted(signal)
  const data = new Uint8Array(await file.arrayBuffer())
  let doc
  try {
    doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise
  } catch (error) {
    if (error?.name === 'PasswordException') throw prepError('encrypted', error)
    throw prepError('unreadable', error)
  }

  const pageCount = doc.numPages
  const pages = []
  try {
    // Past the limit the server refuses the file anyway; say so before
    // drawing forty pages on a phone.
    if (pageCount > maxPages) {
      return { file, kind: 'pdf', pages, pageCount, tooManyPages: true }
    }
    onProgress?.({ done: 0, total: pageCount })
    for (let number = 1; number <= pageCount; number++) {
      throwIfAborted(signal)
      const page = await doc.getPage(number)
      let canvas = null
      try {
        const base = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: pdfRenderScale(base.width, base.height) })
        canvas = createCanvas(Math.round(viewport.width), Math.round(viewport.height))
        const context = canvas.getContext('2d', { alpha: false })
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, canvas.width, canvas.height)
        await page.render({ canvasContext: context, viewport }).promise
        const blob = await canvasToJpeg(canvas, PDF_JPEG_QUALITY)
        const content = await page.getTextContent()
        pages.push({ blob, text: joinTextItems(content.items), width: canvas.width, height: canvas.height })
      } finally {
        releaseCanvas(canvas)
        page.cleanup()
      }
      onProgress?.({ done: number, total: pageCount })
      // Let the progress bar paint between pages on a slow phone.
      await nextFrame()
    }
  } finally {
    doc.destroy()
  }
  return { file, kind: 'pdf', pages, pageCount }
}

function decodeWithImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve({
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    })
    image.onerror = (error) => {
      URL.revokeObjectURL(url)
      reject(error)
    }
    image.src = url
  })
}

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close?.() }
    } catch {
      // Older Safari rejects the options bag, and some engines cannot decode
      // HEIC through createImageBitmap but can through <img>. Fall through.
    }
  }
  // <img> applies EXIF orientation itself (image-orientation: from-image is the default).
  return decodeWithImageElement(file)
}

async function prepareImage(file, { onProgress, signal }) {
  let decoded
  try {
    decoded = await decodeImage(file)
  } catch {
    // An image this browser cannot read (HEIC on most Androids): upload it as
    // it is and let the server make its page.
    return { file, kind: 'image', pages: [], pageCount: 1 }
  }
  throwIfAborted(signal)
  onProgress?.({ done: 0, total: 1 })
  const size = fitWithin(decoded.width, decoded.height, IMAGE_MAX_EDGE)
  let canvas = null
  let blob
  try {
    canvas = createCanvas(size.width, size.height)
    const context = canvas.getContext('2d', { alpha: false })
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, size.width, size.height)
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(decoded.source, 0, 0, size.width, size.height)
    blob = await canvasToJpeg(canvas, IMAGE_JPEG_QUALITY)
  } finally {
    releaseCanvas(canvas)
    decoded.release()
  }
  onProgress?.({ done: 1, total: 1 })
  const jpeg = typeof File === 'function'
    ? new File([blob], jpegName(file.name), { type: 'image/jpeg', lastModified: file.lastModified || Date.now() })
    : blob
  return {
    file: jpeg,
    original: file,
    kind: 'image',
    pages: [{ blob, text: '', width: size.width, height: size.height }],
    pageCount: 1,
  }
}

/**
 * Turns a picked file into what the upload endpoints take.
 *
 * Rejects with an Error whose `code` is one of: 'unsupported' (not a type the
 * server accepts), 'too_large' (over `maxBytes`), 'encrypted' (a locked PDF),
 * 'unreadable' (a broken PDF), 'aborted'. A PDF over `maxPages` resolves with
 * `tooManyPages: true` and no pages, so the caller can explain.
 */
export async function prepareFile(file, { maxPages = 30, maxBytes = MAX_FILE_BYTES, onProgress, signal } = {}) {
  if (!file) throw prepError('unsupported')
  const kind = fileKind(file)
  if (!kind) throw prepError('unsupported')
  if (maxBytes && file.size > maxBytes) throw prepError('too_large')
  throwIfAborted(signal)
  if (kind === 'pdf') return preparePdf(file, { maxPages, onProgress, signal })
  if (kind === 'image') return prepareImage(file, { onProgress, signal })
  return { file, kind: 'doc', pages: [], pageCount: null }
}

function appendExtra(form, key, value) {
  if (value === undefined || value === null) return
  if (typeof value === 'boolean') {
    form.append(key, value ? '1' : '0')
  } else if (Array.isArray(value)) {
    value.forEach((entry, index) => appendExtra(form, `${key}[${index}]`, entry))
  } else if (typeof Blob !== 'undefined' && value instanceof Blob) {
    form.append(key, value)
  } else if (typeof value === 'object') {
    Object.entries(value).forEach(([child, entry]) => appendExtra(form, `${key}[${child}]`, entry))
  } else {
    form.append(key, String(value))
  }
}

/** The multipart body for an upload: `file`, `pages[i][...]` and `extra` (booleans as 1/0). */
export function toFormData(prep, extra = {}) {
  const form = new FormData()
  const file = prep?.file
  if (file) form.append('file', file, file.name || jpegName(''))
  ;(prep?.pages ?? []).forEach((page, index) => {
    form.append(`pages[${index}][image]`, page.blob, `page-${index + 1}.jpg`)
    form.append(`pages[${index}][text]`, page.text ?? '')
    form.append(`pages[${index}][width]`, String(page.width))
    form.append(`pages[${index}][height]`, String(page.height))
  })
  Object.entries(extra ?? {}).forEach(([key, value]) => appendExtra(form, key, value))
  return form
}

/** Joins an API base ("/api", "https://api.example/") and a path ("/employee-portal/..."). */
export function joinUrl(base, path) {
  const left = String(base ?? '').replace(/\/+$/, '')
  const right = String(path ?? '').replace(/^\/+/, '')
  return left ? `${left}/${right}` : `/${right}`
}

function parseBody(xhr) {
  const text = xhr.responseText
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * POSTs `body` (a FormData) with upload progress. Resolves with the parsed
 * JSON; rejects with an Error carrying `status`, `statusCode` and `data` for
 * an HTTP failure, or named 'FetchError' with no status when the request never
 * got an answer (offline, dropped connection), which `isConnectionFailure()`
 * recognises. `onProgress({ loaded, total, fraction })` follows the upload.
 */
export function uploadForm({ url, body, headers = {}, onProgress, signal, timeout = 180_000, withCredentials = false }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(prepError('aborted'))
      return
    }
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url, true)
    xhr.timeout = timeout
    xhr.withCredentials = withCredentials
    Object.entries(headers ?? {}).forEach(([name, value]) => {
      const lower = name.toLowerCase()
      // The browser writes the multipart boundary itself.
      if (lower === 'content-type' || value === undefined || value === null) return
      xhr.setRequestHeader(name, String(value))
    })
    if (!Object.keys(headers ?? {}).some(name => name.toLowerCase() === 'accept')) {
      xhr.setRequestHeader('Accept', 'application/json')
    }

    const onAbort = () => xhr.abort()
    signal?.addEventListener?.('abort', onAbort, { once: true })
    const cleanup = () => signal?.removeEventListener?.('abort', onAbort)

    xhr.upload.onprogress = (event) => {
      if (!onProgress || !event.lengthComputable) return
      onProgress({ loaded: event.loaded, total: event.total, fraction: event.total ? event.loaded / event.total : 0 })
    }
    xhr.onload = () => {
      cleanup()
      const data = parseBody(xhr)
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data)
        return
      }
      const error = new Error(`HTTP ${xhr.status}`)
      error.status = xhr.status
      error.statusCode = xhr.status
      error.data = data
      reject(error)
    }
    const failConnection = () => {
      cleanup()
      const error = new Error('upload_connection_failed')
      error.name = 'FetchError'
      reject(error)
    }
    xhr.onerror = failConnection
    xhr.ontimeout = failConnection
    xhr.onabort = () => {
      cleanup()
      reject(prepError('aborted'))
    }
    xhr.send(body)
  })
}
