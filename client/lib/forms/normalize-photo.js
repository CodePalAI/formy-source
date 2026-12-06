/**
 * Turns a photograph into something the model can actually open.
 *
 * Two problems, one answer.
 *
 * The first is HEIC. Every iPhone shoots it by default, the picker offers it,
 * and the model does not read it: the vision API takes PNG, JPEG, WEBP and
 * non-animated GIF, and nothing else. A .heic sent as an image part comes back
 * a 400 — after the upload, after the author wrote their request, and now with
 * several other files in the same doomed call. There is no server-side answer
 * available to us either, because the PHP image is built with GD and GD has
 * never read HEIC. The browser is the only place that holds both the file and,
 * on Apple platforms, a decoder for it, so the conversion belongs here.
 *
 * The second is size, and it is the one that affects everyone. A photo of a
 * page off a modern phone is 12 megapixels and several megabytes, and the model
 * downsamples it hard before reading a word of it. Full resolution buys no
 * accuracy whatsoever; what it costs is the author's upload — the slowest part
 * of this feature, on the connection least able to afford it. Shrinking the
 * long edge to something the model will keep turns a forty-second upload on
 * hotel wifi into a four-second one, and nothing downstream can tell. A
 * full-length screenshot is the exception, and keeps its length: see
 * `TALL_IMAGE_RATIO`.
 *
 * A file that is already a sensible size in a format the model reads is
 * returned untouched. Nothing here ever runs on a PDF or a Word document.
 */

/** What the vision API will open. Everything else has to become one of these. */
export const MODEL_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

/**
 * The longest edge worth sending.
 *
 * Above roughly this, the model is resizing our pixels back down again. Below
 * it, small print on a scanned page stays legible — which is the whole job
 * here, and the reason this is not the 1024 a captioning app would pick.
 */
export const MAX_IMAGE_EDGE = 2000

/**
 * Taller than this, relative to its width, and the server cuts the image into
 * screen-sized pieces before the model reads it (`ImageTiler::TALL_RATIO`).
 *
 * Such an image is a full-length screenshot of a long form, and the edge limit
 * above would ruin it: a 1170x9000 capture shrunk to a 2000-pixel long edge is
 * 260 pixels wide before anything can cut it, its labels a few pixels high, and
 * the form that comes back holds only what the model could still make out. So
 * a tall image is bounded by its width instead, and keeps its length.
 */
export const TALL_IMAGE_RATIO = 2.5

/** The longest a tall image may stay - more than twenty phone screens. */
export const MAX_TALL_IMAGE_EDGE = 16000

/**
 * The most pixels ever drawn at once.
 *
 * Safari on iOS will not allocate a canvas larger than 4096x4096 (16,777,216
 * pixels), and past it the drawing fails outright rather than degrading. Only a
 * tall image can get near this; an ordinary photo stops at the edge limit.
 */
export const MAX_DRAW_PIXELS = 16_000_000

/** High enough that ruled boxes and 8pt print survive; well short of lossless. */
export const RECODE_QUALITY = 0.85

/**
 * Below this, a photo is not worth decoding to find out whether it is large.
 *
 * Decoding costs real time on a phone, and an image this small cannot be
 * anywhere near the edge limit at any plausible compression. Screenshots and
 * logos pass straight through.
 */
export const RECODE_ABOVE_BYTES = 1024 * 1024

/** Whether this is a picture at all, as opposed to a PDF or a Word file. */
export function isPhoto(file) {
  if (!file) return false
  if (typeof file.type === 'string' && file.type.startsWith('image/')) return true

  // A camera roll HEIC often arrives with an empty type, because the browser
  // has no handler registered for it. The extension is all there is.
  return /\.(hei[cf]|jpe?g|png|webp|gif)$/i.test(file.name || '')
}

/** Whether the model can read this file as it stands. */
export function isModelReadable(file) {
  return MODEL_IMAGE_TYPES.includes(file?.type)
}

/**
 * Whether it is worth decoding this file before uploading it.
 *
 * True for anything the model cannot read — those have to be converted or
 * refused — and for large photos, which are worth shrinking. False for
 * everything else, which is the common case and stays free.
 */
export function needsNormalizing(file) {
  if (!isPhoto(file)) return false
  if (!isModelReadable(file)) return true

  return (file.size || 0) > RECODE_ABOVE_BYTES
}

/** The size to draw at: never enlarged, never longer than the edge limit. */
export function targetDimensions(width, height, maxEdge = MAX_IMAGE_EDGE) {
  if (!width || !height) return { width, height, scaled: false }

  const scale = height / width > TALL_IMAGE_RATIO
    ? Math.min(
      1,
      maxEdge / width,
      MAX_TALL_IMAGE_EDGE / height,
      Math.sqrt(MAX_DRAW_PIXELS / (width * height)),
    )
    : Math.min(1, maxEdge / Math.max(width, height))

  if (scale >= 1) return { width, height, scaled: false }

  const target = {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scaled: true,
  }

  // Rounding both edges up can overshoot the pixel budget by a row or two.
  if (target.width * target.height > MAX_DRAW_PIXELS) {
    target.height = Math.floor(MAX_DRAW_PIXELS / target.width)
  }

  return target
}

/**
 * The name the converted file should carry.
 *
 * Renamed rather than left alone, because the name is what the author sees in
 * the tray and what the prompt refers the model to by name. A row reading
 * "invoice.heic" that is in fact a JPEG is a small lie that becomes a confusing
 * one the moment anything goes wrong.
 */
export function jpegName(name) {
  const base = String(name || 'image').replace(/\.[^.]+$/, '')

  return `${base || 'image'}.jpg`
}

function decodeWithImageElement(file) {
  return new Promise((resolve, reject) => {
    if (typeof Image !== 'function' || typeof URL?.createObjectURL !== 'function') {
      reject(new Error('unreadable_image'))

      return
    }

    const url = URL.createObjectURL(file)
    const image = new Image()

    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('unreadable_image'))
    }
    image.src = url
  })
}

/**
 * Get pixels out of the file, by whichever route this browser offers.
 *
 * Both are tried because they do not fail together. `createImageBitmap` is the
 * faster path and the one that works off the main thread, but Safari has
 * shipped versions that refuse HEIC there while decoding the very same file in
 * an `<img>`. HEIC is exactly the case this function exists for, so the slower
 * route is not a fallback for old browsers — it is the one that works.
 */
async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file)
    } catch {
      // Chrome and Firefox land here for HEIC, having no decoder at all.
    }
  }

  return decodeWithImageElement(file)
}

function drawToBlob(source, width, height, quality) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const context = canvas.getContext('2d')
  if (!context) throw new Error('unreadable_image')

  // Photographs have no transparency, and JPEG has no way to store it. Without
  // this, anything transparent in a PNG being shrunk turns black rather than
  // white — which on a scanned form is the difference between a readable page
  // and a rectangle.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(source, 0, 0, width, height)

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('unreadable_image'))),
      'image/jpeg',
      quality,
    )
  })
}

/**
 * Prepare a file for upload.
 *
 * Resolves to the file to send, which may be the one passed in. Rejects with
 * `unreadable_image` only when the picture cannot be decoded at all — a HEIC on
 * a browser with no decoder for it, in practice — which the caller turns into a
 * message on that one row rather than a failure of the whole drop.
 *
 * Never throws for an already-acceptable file: if re-encoding produces
 * something no better than the original, the original is what gets sent.
 */
export async function normalizePhoto(file, { maxEdge = MAX_IMAGE_EDGE, quality = RECODE_QUALITY } = {}) {
  if (!needsNormalizing(file)) return file

  const source = await decode(file)
  const width = source.width || source.naturalWidth || 0
  const height = source.height || source.naturalHeight || 0

  if (!width || !height) {
    source.close?.()
    throw new Error('unreadable_image')
  }

  const target = targetDimensions(width, height, maxEdge)

  try {
    const blob = await drawToBlob(source, target.width, target.height, quality)

    // Re-encoding a small JPEG can easily produce a larger one, and a format the
    // model already reads has nothing to gain from the round trip. Converting
    // is not optional for HEIC, so only a readable original gets this reprieve.
    if (isModelReadable(file) && blob.size >= file.size) return file

    return new File([blob], jpegName(file.name), {
      type: 'image/jpeg',
      lastModified: file.lastModified || Date.now(),
    })
  } finally {
    source.close?.()
  }
}
