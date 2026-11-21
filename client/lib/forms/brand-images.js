/**
 * Preparing brand images in the browser, before they are uploaded as form
 * assets (`/open/forms/assets/upload`, images only, 5 MB at most):
 *
 * - a page background photo becomes two renditions, 2560 and 1080 pixels
 *   wide, plus its average colour (the placeholder painted until the photo
 *   loads, and what the PDF paper and the legibility check go by);
 * - a letterhead becomes one A4 sheet at 200 dpi, from an image or from the
 *   first page of a PDF, with the margins its artwork needs;
 * - a logo goes as it is when it can, or is redrawn as a PNG.
 *
 * A PDF is drawn by pdf.js here, in the author's browser: the server only
 * ever receives the finished image, and never parses a PDF for this.
 */
import { loadDocumentPdfJs } from '~/lib/forms/document-template'
import { storeFile } from '~/lib/file-uploads.js'
import { formsApi } from '~/api/forms.js'
import {
  PAGE_BACKGROUND_LARGE_WIDTH,
  PAGE_BACKGROUND_SMALL_WIDTH,
  averageColor,
} from './page-background.js'
import { A4_MM, detectLetterheadMargins } from './letterhead.js'

/** The largest source file the editor will read (it re-encodes everything). */
export const BRAND_SOURCE_MAX_BYTES = 25 * 1024 * 1024
/** The asset endpoint refuses anything above 5 MB; leave headroom. */
const ASSET_MAX_BYTES = 4.5 * 1024 * 1024
/** A4 at 200 dpi: crisp in print, a few hundred KB as a PNG. */
export const LETTERHEAD_PX = Object.freeze({ width: 1654, height: 2339 })

export class BrandImageError extends Error {
  /** @param {'not_image'|'not_supported'|'not_letterhead'|'too_large'|'unreadable'|'pdf_unreadable'|'upload_failed'} code */
  constructor(code, cause) {
    super(code)
    this.code = code
    this.cause = cause
  }
}

const isPdf = file => file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '')
const isImage = file => typeof file?.type === 'string' && file.type.startsWith('image/')

function canvas(width, height) {
  const element = document.createElement('canvas')
  element.width = Math.max(1, Math.round(width))
  element.height = Math.max(1, Math.round(height))
  return element
}

function toBlob(element, type, quality) {
  return new Promise((resolve, reject) => {
    element.toBlob(blob => (blob ? resolve(blob) : reject(new BrandImageError('unreadable'))), type, quality)
  })
}

/** Decode an image file, honouring a phone photo's orientation. */
function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file, { imageOrientation: 'from-image' })
      .catch(() => decodeWithElement(file))
  }
  return decodeWithElement(file)
}

function decodeWithElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new BrandImageError('unreadable'))
    }
    image.src = url
  })
}

const sizeOf = image => ({
  width: image.width || image.naturalWidth || 0,
  height: image.height || image.naturalHeight || 0,
})

function drawScaled(image, width) {
  const { width: w, height: h } = sizeOf(image)
  const scale = Math.min(1, width / w)
  const out = canvas(w * scale, h * scale)
  const context = out.getContext('2d')
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, out.width, out.height)
  return out
}

function checkSource(file, accept, wrongType) {
  if (!file) throw new BrandImageError('unreadable')
  if (!accept(file)) throw new BrandImageError(wrongType(file))
  if (file.size > BRAND_SOURCE_MAX_BYTES) throw new BrandImageError('too_large')
}

/**
 * @param {File} file
 * @returns {Promise<{ large: Blob, small: Blob, color: string }>}
 */
export function preparePageBackground(file) {
  return Promise.resolve().then(() => {
    checkSource(file, isImage, candidate => (isPdf(candidate) ? 'not_supported' : 'not_image'))
    return decodeImage(file)
  }).then((image) => {
    const { width, height } = sizeOf(image)
    if (!width || !height) throw new BrandImageError('unreadable')

    const sample = drawScaled(image, 48)
    const color = averageColor(sample.getContext('2d').getImageData(0, 0, sample.width, sample.height))

    return Promise.all([
      toBlob(drawScaled(image, PAGE_BACKGROUND_LARGE_WIDTH), 'image/jpeg', 0.82),
      toBlob(drawScaled(image, PAGE_BACKGROUND_SMALL_WIDTH), 'image/jpeg', 0.78),
    ]).then(([large, small]) => {
      image.close?.()
      if (large.size > ASSET_MAX_BYTES) throw new BrandImageError('too_large')
      return { large, small, color }
    })
  }).catch((error) => {
    throw error instanceof BrandImageError ? error : new BrandImageError('unreadable', error)
  })
}

/** Formats a logo keeps as uploaded (the asset endpoint takes them as they are). */
const LOGO_PASSTHROUGH_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])
/** Wide enough for any header at print resolution, small enough to load at once. */
export const LOGO_MAX_WIDTH = 1200

/**
 * A logo, ready to upload: a PNG, JPG or WebP of a sensible size goes as it
 * is; anything else (an SVG, a GIF, a huge export) is redrawn as a PNG, which
 * keeps a transparent background transparent.
 *
 * @param {File} file
 * @returns {Promise<Blob>}
 */
export function prepareLogo(file) {
  return Promise.resolve().then(() => {
    checkSource(file, isImage, () => 'not_image')
    if (LOGO_PASSTHROUGH_TYPES.has(file.type) && file.size <= ASSET_MAX_BYTES) {
      return file
    }
    return decodeImage(file).then((image) => {
      const { width, height } = sizeOf(image)
      if (!width || !height) throw new BrandImageError('unreadable')
      const drawn = drawScaled(image, LOGO_MAX_WIDTH)
      image.close?.()
      return toBlob(drawn, 'image/png')
    }).then((blob) => {
      if (blob.size > ASSET_MAX_BYTES) throw new BrandImageError('too_large')
      return blob
    })
  }).catch((error) => {
    throw error instanceof BrandImageError ? error : new BrandImageError('unreadable', error)
  })
}

/**
 * Lay artwork onto an A4 sheet. A sheet-shaped image fills it; anything much
 * wider than tall is read as a header strip and set across the top, so an
 * organisation that only has its header as an image still gets a letterhead.
 */
function layOnSheet(source, sourceWidth, sourceHeight) {
  const sheet = canvas(LETTERHEAD_PX.width, LETTERHEAD_PX.height)
  const context = sheet.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, sheet.width, sheet.height)
  context.imageSmoothingQuality = 'high'

  const sheetRatio = LETTERHEAD_PX.height / LETTERHEAD_PX.width
  const ratio = sourceHeight / sourceWidth
  if (Math.abs(ratio - sheetRatio) / sheetRatio <= 0.08) {
    context.drawImage(source, 0, 0, sheet.width, sheet.height)
  } else if (ratio < 1) {
    const height = sheet.width * ratio
    context.drawImage(source, 0, 0, sheet.width, height)
  } else {
    const scale = Math.min(sheet.width / sourceWidth, sheet.height / sourceHeight)
    const width = sourceWidth * scale
    const height = sourceHeight * scale
    context.drawImage(source, (sheet.width - width) / 2, 0, width, height)
  }
  return sheet
}

function renderPdfFirstPage(file) {
  return file.arrayBuffer()
    .then(buffer => loadDocumentPdfJs().then(pdfjs => pdfjs.getDocument({
      data: new Uint8Array(buffer),
      isEvalSupported: false,
      disableAutoFetch: true,
      disableStream: true,
    }).promise))
    .then(pdf => pdf.getPage(1).then((page) => {
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: LETTERHEAD_PX.width / base.width })
      const out = canvas(viewport.width, viewport.height)
      return page.render({ canvasContext: out.getContext('2d'), viewport, background: '#ffffff' }).promise
        .then(() => ({ canvas: out, pageCount: pdf.numPages }))
        .finally(() => {
          page.cleanup?.()
          pdf.destroy?.()
        })
    }))
    .catch((error) => {
      throw error instanceof BrandImageError ? error : new BrandImageError('pdf_unreadable', error)
    })
}

/**
 * @param {File} file An image, or a PDF whose first page is the letterhead.
 * @returns {Promise<{ blob: Blob, source: 'image'|'pdf', pageCount: number,
 *   margins: { margin_top: number, margin_bottom: number, margin_side: number } }>}
 */
export function prepareLetterheadArtwork(file) {
  return Promise.resolve().then(() => {
    checkSource(file, candidate => isImage(candidate) || isPdf(candidate), () => 'not_letterhead')
    if (isPdf(file)) {
      return renderPdfFirstPage(file).then(({ canvas: page, pageCount }) => ({
        sheet: layOnSheet(page, page.width, page.height),
        source: 'pdf',
        pageCount,
      }))
    }
    return decodeImage(file).then((image) => {
      const { width, height } = sizeOf(image)
      if (!width || !height) throw new BrandImageError('unreadable')
      const sheet = layOnSheet(image, width, height)
      image.close?.()
      return { sheet, source: 'image', pageCount: 1 }
    })
  }).then(({ sheet, source, pageCount }) => {
    // One pixel per millimetre is plenty to find where the artwork ends.
    const probe = canvas(A4_MM.width, A4_MM.height)
    const probeContext = probe.getContext('2d')
    probeContext.imageSmoothingQuality = 'high'
    probeContext.drawImage(sheet, 0, 0, probe.width, probe.height)
    const { margin_top, margin_bottom, margin_side } = detectLetterheadMargins(
      probeContext.getImageData(0, 0, probe.width, probe.height),
    )

    return toBlob(sheet, 'image/png').then((png) => {
      if (png.size <= ASSET_MAX_BYTES) return png
      return toBlob(sheet, 'image/jpeg', 0.9)
    }).then((blob) => {
      if (blob.size > ASSET_MAX_BYTES) throw new BrandImageError('too_large')
      return { blob, source, pageCount, margins: { margin_top, margin_bottom, margin_side } }
    })
  }).catch((error) => {
    throw error instanceof BrandImageError ? error : new BrandImageError('unreadable', error)
  })
}

/**
 * Upload a prepared image as a form asset and resolve with its public URL.
 *
 * @param {Blob} blob
 * @param {string} name a short ASCII base name, e.g. `letterhead`
 * @param {{ signal?: AbortSignal }} [options]
 */
export function uploadBrandAsset(blob, name, { signal } = {}) {
  const extension = { 'image/png': 'png', 'image/webp': 'webp' }[blob.type] || 'jpg'
  const file = new File([blob], `${name}.${extension}`, { type: blob.type })
  const requestOptions = signal ? { signal } : {}
  return storeFile(file, { options: requestOptions })
    .then(response => formsApi.assets.upload({
      url: `${name}_${response.uuid}.${response.extension}`,
    }, requestOptions))
    .then((response) => {
      if (!response?.url) throw new BrandImageError('upload_failed')
      return response.url
    })
    .catch((error) => {
      if (error?.name === 'AbortError') throw error
      throw error instanceof BrandImageError ? error : new BrandImageError('upload_failed', error)
    })
}
