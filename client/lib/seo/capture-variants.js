/**
 * @fileoverview Smaller copies of the product captures that pages show
 * (public/img/product, public/img/tools), so a phone loads a capture at the
 * size it shows it, and AVIF where AVIF is clearly smaller
 * (docs/seo/images/README.md, "Captures").
 *
 * A capture is taken at twice its CSS size. scripts/seo/page-images/
 * captures.mjs writes its copies under /img/captures/, each named
 * after its bytes, and lists them in data/seo/capture-variants.generated.js
 * by the master's path. The <img> goes on loading the master, so its URL,
 * the one the page's ImageObject names, never changes; the <source> elements
 * offer the copies. A capture with no copies yet keeps its single WebP.
 *
 * Plain ESM, so the build script can read it.
 */
import { CAPTURE_VARIANTS } from '../../data/seo/capture-variants.generated.js'

export const CAPTURE_COPY_ROOT = '/img/captures'
export const CAPTURE_MASTER_DIRS = Object.freeze(['/img/product', '/img/tools'])
export const CAPTURE_TYPES = Object.freeze({ avif: 'image/avif', webp: 'image/webp' })

/**
 * How wide the help center and the workflow guides show a capture, by its
 * display (data/help/screenshots.js, data/guides/figures.js): the full
 * column, at most 768 CSS pixels inside 20 to 24 pixels of padding a side;
 * a narrow dialog, at most 576; a phone capture, at most 320.
 */
export const ARTICLE_CAPTURE_SIZES = Object.freeze({
  column: '(min-width: 816px) 768px, calc(100vw - 2.5rem)',
  narrow: '(min-width: 616px) 576px, calc(100vw - 2.5rem)',
  phone: '(min-width: 360px) 320px, calc(100vw - 2.5rem)',
})

/** The `sizes` of a capture in an article, by its display. */
export const articleCaptureSizes = display => ARTICLE_CAPTURE_SIZES[display] || ARTICLE_CAPTURE_SIZES.column

const MASTER = /^\/img\/(?:product|tools)\/([a-z0-9][a-z0-9-]*)\.(jpg|webp)$/

/** A capture master's path, `/img/product/<stem>.jpg` (or `.webp` when it has no JPEG), split up. */
export function captureMaster(path) {
  const match = typeof path === 'string' ? path.match(MASTER) : null
  return match ? { path, stem: match[1], format: match[2], webp: path.replace(/\.jpg$/, '.webp') } : null
}

/** The file of one copy of a capture: `<stem>-<width>.<hash>.<format>`. */
export function captureCopySrc(master, width, hash, format) {
  const parsed = captureMaster(master)
  if (!parsed) throw new Error(`not a capture master: ${master}`)
  return `${CAPTURE_COPY_ROOT}/${parsed.stem}-${width}.${hash}.${format}`
}

/**
 * The files of a capture's entry, by format, from the smallest width up.
 * A width whose hash is empty is the master's own WebP, which keeps its name.
 */
export function captureFiles(master, entry) {
  const files = {}
  for (const format of Object.keys(CAPTURE_TYPES)) {
    const widths = entry?.[format]
    if (!widths) continue
    files[format] = Object.entries(widths)
      .map(([width, hash]) => ({
        width: Number(width),
        src: hash ? captureCopySrc(master, Number(width), hash, format) : captureMaster(master).webp,
      }))
      .sort((a, b) => a.width - b.width)
  }
  return files
}

/**
 * The <source> elements of a capture shown from `jpg` (its master) with the
 * WebP `webp`: AVIF first when it has any, then WebP, each at every width it
 * has, with `sizes` saying how wide the page shows it. Without copies, or
 * when its copies are `stale` (older than the capture), the single WebP it
 * had before.
 */
export function captureSources({ jpg, webp }, { assetUrl = path => path, sizes = '', stale = [], variants = CAPTURE_VARIANTS } = {}) {
  const older = new Set(stale)
  const master = [jpg, webp].find(path => path && variants[path] && !older.has(path))
  if (!master) return webp ? [{ type: CAPTURE_TYPES.webp, srcset: assetUrl(webp) }] : []
  const files = captureFiles(master, variants[master])
  const srcset = list => list.map(file => `${assetUrl(file.src)} ${file.width}w`).join(', ')
  return ['avif', 'webp']
    .filter(format => files[format]?.length)
    .map(format => ({ type: CAPTURE_TYPES[format], srcset: srcset(files[format]), ...(sizes ? { sizes } : {}) }))
}
