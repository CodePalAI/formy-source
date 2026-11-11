/**
 * Turning what the signer arranged on the sheet into the images that are
 * sent: the stamp with its tilt drawn in, the signature cropped to its ink,
 * the box each one filled, and the two together on a transparent sheet.
 *
 * The server draws the composite again from the layers and boxes, so the one
 * made here is for showing the signer what they made; both follow the same
 * rules so they match.
 */
import SignaturePad from 'signature_pad'
import { cropCanvas, inkBounds } from './stampDrawing.js'
import { placementSize, rotatedBox, SHEET_RATIO } from './placement.js'

/** The composite's width, the same as the server's. */
export const EXPORT_WIDTH = 1200

function newCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

/** Pen sizes for a sheet this wide, so a signature looks alike on every screen. */
export function penFor(sheetWidth) {
  return {
    minWidth: Math.max(0.6, sheetWidth * 0.0024),
    maxWidth: Math.max(2, sheetWidth * 0.0074),
    penColor: '#111111',
    velocityFilterWeight: 0.7,
    throttle: 8,
    minDistance: 2,
  }
}

/** Stroke data drawn on a sheet `fromWidth` wide, for a sheet `toWidth` wide. */
export function scaleStrokes(strokes, fromWidth, toWidth) {
  if (!Array.isArray(strokes) || !fromWidth || !toWidth || fromWidth === toWidth) return strokes || []
  const factor = toWidth / fromWidth
  return strokes.map(group => ({
    ...group,
    points: (group.points || []).map(point => ({ ...point, x: point.x * factor, y: point.y * factor })),
  }))
}

/**
 * An image layer (the stamp, or an uploaded signature) as placed: drawn
 * into the upright box that holds it, tilt included.
 *
 * @returns {{canvas: HTMLCanvasElement, box: {x: number, y: number, w: number, h: number}}}
 */
export function bakeImageLayer(source, placement, aspect, sheet, scale) {
  const box = rotatedBox(placement, aspect, sheet)
  const { width, height } = placementSize(placement, aspect, sheet)
  const canvas = newCanvas(box.w * scale, box.h * scale)
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate((placement.rotation * Math.PI) / 180)
  ctx.drawImage(source, (-width * scale) / 2, (-height * scale) / 2, width * scale, height * scale)
  return { canvas, box }
}

/**
 * The strokes drawn again at `scale`, cropped to the ink. Null when nothing
 * was drawn.
 */
export function renderStrokes(strokes, sheet, scale) {
  if (!Array.isArray(strokes) || !strokes.some(group => group?.points?.length)) return null
  const canvas = newCanvas(sheet.w * scale, sheet.h * scale)
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  const pad = new SignaturePad(canvas, { ...penFor(sheet.w), backgroundColor: 'rgba(0,0,0,0)' })
  pad.off()
  pad.fromData(strokes)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  const bounds = inkBounds(canvas, { threshold: 0, pad: Math.round(6 * scale) })
  if (!bounds) return null
  return {
    canvas: cropCanvas(canvas, bounds),
    box: {
      x: bounds.x / scale,
      y: bounds.y / scale,
      w: bounds.width / scale,
      h: bounds.height / scale,
    },
  }
}

/** Everything on the sheet, on a transparent canvas `width` wide. */
export function composeSheet(layers, sheet, width = EXPORT_WIDTH) {
  const scale = width / sheet.w
  const canvas = newCanvas(width, width / SHEET_RATIO)
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  for (const layer of layers) {
    if (!layer) continue
    ctx.drawImage(layer.canvas, layer.box.x * scale, layer.box.y * scale, layer.box.w * scale, layer.box.h * scale)
  }
  return canvas
}

/**
 * A signature given without a stamp, the way an ordinary signature field
 * keeps one: cropped to the ink, on white.
 */
export function plainSignature(layer) {
  if (!layer) return null
  const canvas = newCanvas(layer.canvas.width, layer.canvas.height)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(layer.canvas, 0, 0)
  return canvas
}

function round(value) {
  return Math.round(value * 100) / 100
}

function roundBox(box) {
  return { x: round(box.x), y: round(box.y), w: round(box.w), h: round(box.h) }
}

/**
 * The images and boxes the server is sent, plus the picture shown in the
 * field.
 *
 * @param {object} input
 * @param {{w: number, h: number}} input.sheet the sheet's size in CSS pixels
 * @param {{image: CanvasImageSource, aspect: number, placement: object, source: string}|null} input.stamp
 * @param {Array} input.strokes drawn signature, in sheet pixels
 * @param {{image: CanvasImageSource, aspect: number, placement: object}|null} input.signatureImage an uploaded signature
 * @param {number} [input.compositeWidth]
 * @returns {{value: string|null, entry: object|null}} `entry` is null when there is no stamp
 */
export function exportSheet({ sheet, stamp, strokes, signatureImage, compositeWidth = EXPORT_WIDTH }) {
  const scale = EXPORT_WIDTH / sheet.w
  const signatureLayer = signatureImage
    ? bakeImageLayer(signatureImage.image, signatureImage.placement, signatureImage.aspect, sheet, scale)
    : renderStrokes(strokes, sheet, scale)

  if (!stamp) {
    const plain = plainSignature(signatureLayer)
    return { value: plain ? plain.toDataURL('image/png') : null, entry: null }
  }

  const stampLayer = bakeImageLayer(stamp.image, stamp.placement, stamp.aspect, sheet, scale)
  const composite = composeSheet([stampLayer, signatureLayer], sheet, compositeWidth)

  return {
    value: composite.toDataURL('image/png'),
    entry: {
      stamp: stampLayer.canvas.toDataURL('image/png'),
      stamp_box: roundBox(stampLayer.box),
      signature: signatureLayer ? signatureLayer.canvas.toDataURL('image/png') : null,
      signature_box: signatureLayer ? roundBox(signatureLayer.box) : null,
      space: { w: round(sheet.w), h: round(sheet.h) },
      source: stamp.source,
      signature_source: signatureImage ? 'upload' : 'drawn',
    },
  }
}

/** A canvas or image from a data URL, for restoring a remembered or earlier stamp. */
export function imageFromDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('decode'))
    image.src = dataUrl
  })
}

/**
 * The same picture drawn narrower, until its data URL is at most `maxChars`
 * long. Resolves to the picture itself when it already fits, and to null when
 * no width tried is small enough.
 */
export async function fitDataUrl(dataUrl, maxChars, widths = [640, 480, 360]) {
  if (typeof dataUrl !== 'string' || dataUrl.length <= maxChars) return dataUrl
  const image = await imageFromDataUrl(dataUrl)
  for (const width of widths) {
    if (width >= image.naturalWidth) continue
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = Math.max(1, Math.round((image.naturalHeight * width) / image.naturalWidth))
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    const next = canvas.toDataURL('image/png')
    if (next.length <= maxChars) return next
  }
  return null
}
