/**
 * Drawing a company stamp ("חותמת") on a canvas.
 *
 * Shared by the free stamp maker on the blog and by the signature field's
 * "create a stamp" step, so a stamp made in either looks the same. Everything
 * here draws on a 2D context it is handed: no component state, which keeps it
 * testable and lets the signature field render at print resolution.
 */

export const STAMP_FONT = '"Rubik", "Heebo", system-ui, sans-serif'

/** Ink colours real Israeli stamps come in. Values are the ink, not the UI. */
export const STAMP_INKS = Object.freeze([
  { id: 'blue', value: '#1d4ed8' },
  { id: 'purple', value: '#6d28d9' },
  { id: 'black', value: '#111827' },
  { id: 'red', value: '#b91c1c' },
  { id: 'green', value: '#047857' },
])

export const STAMP_SHAPES = Object.freeze(['rect', 'round'])

/** The registration a company stamp states under its name. */
export const STAMP_ID_TYPES = Object.freeze(['company', 'dealer'])

const ID_PREFIX = Object.freeze({ company: 'ח.פ.', dealer: 'ע.מ.' })

function clean(value, max) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

/**
 * What a stamp built from the signer's answers says, and how it looks.
 *
 * @param {{name?: string, idType?: string, idNumber?: string, address?: string, shape?: string, color?: string}} input
 */
export function stampSpecFromDetails(input = {}) {
  const shape = STAMP_SHAPES.includes(input.shape) ? input.shape : 'rect'
  const name = clean(input.name, 40)
  const number = clean(input.idNumber, 20)
  const idLine = number ? `${ID_PREFIX[input.idType] || ID_PREFIX.company} ${number}` : ''
  const address = clean(input.address, 42)
  const color = STAMP_INKS.some(ink => ink.value === input.color) ? input.color : STAMP_INKS[0].value

  if (shape === 'round') {
    return { shape, color, doubleBorder: true, top: name, center: idLine, bottom: address }
  }

  return { shape, color, doubleBorder: false, lines: [name, idLine, address].filter(Boolean) }
}

export function stampHasContent(spec) {
  if (!spec) return false
  if (spec.shape === 'round') return Boolean(clean(spec.top, 60) || clean(spec.center, 40) || clean(spec.bottom, 60))
  return Array.isArray(spec.lines) && spec.lines.some(line => clean(line, 60))
}

function fitFontSize(ctx, text, maxWidth, startPx, minPx, weight = 700) {
  let size = startPx
  do {
    ctx.font = `${weight} ${size}px ${STAMP_FONT}`
    if (ctx.measureText(text).width <= maxWidth) break
    size -= 1
  } while (size > minPx)
  return Math.max(size, minPx)
}

// Hebrew along a circular arc. RTL: the first character sits on the right.
function drawArcText(ctx, text, cx, cy, radius, { position, fontPx, color }) {
  const chars = Array.from(text)
  if (!chars.length) return
  ctx.save()
  ctx.font = `700 ${fontPx}px ${STAMP_FONT}`
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const letterSpacing = fontPx * 0.08
  const widths = chars.map(char => (ctx.measureText(char).width || fontPx * 0.5) + letterSpacing)
  const arcLength = widths.reduce((sum, width) => sum + width, 0) - letterSpacing
  // A long name is squeezed along its half of the ring rather than allowed
  // to run into the other line.
  const totalAngle = Math.min(arcLength / radius, Math.PI * 0.92)
  const squeeze = totalAngle / ((arcLength / radius) || 1)
  if (position === 'top') {
    let angle = -Math.PI / 2 + totalAngle / 2
    for (let i = 0; i < chars.length; i += 1) {
      const advance = (widths[i] / radius) * squeeze
      const glyphAngle = angle - advance / 2
      ctx.save()
      ctx.translate(cx + radius * Math.cos(glyphAngle), cy + radius * Math.sin(glyphAngle))
      ctx.rotate(glyphAngle + Math.PI / 2)
      ctx.fillText(chars[i], 0, 0)
      ctx.restore()
      angle -= advance
    }
  } else {
    let angle = Math.PI / 2 - totalAngle / 2
    for (let i = 0; i < chars.length; i += 1) {
      const advance = (widths[i] / radius) * squeeze
      const glyphAngle = angle + advance / 2
      ctx.save()
      ctx.translate(cx + radius * Math.cos(glyphAngle), cy + radius * Math.sin(glyphAngle))
      ctx.rotate(glyphAngle - Math.PI / 2)
      ctx.fillText(chars[i], 0, 0)
      ctx.restore()
      angle += advance
    }
  }
  ctx.restore()
}

function drawCenterText(ctx, text, cx, cy, maxWidth, startPx, color) {
  const size = fitFontSize(ctx, text, maxWidth, startPx, 11)
  ctx.save()
  ctx.font = `700 ${size}px ${STAMP_FONT}`
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, cx, cy)
  ctx.restore()
}

function roundRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

// The first line is the name and is set larger, the way a company stamp reads.
function drawRectLines(ctx, lines, cx, cy, maxWidth, maxHeight, color) {
  if (!lines.length) return
  const weights = lines.map((_, index) => (index === 0 && lines.length > 1 ? 1.25 : 1))
  const unit = maxHeight / weights.reduce((sum, weight) => sum + weight, 0)
  let ratio = 0.72
  lines.forEach((line, index) => {
    const row = unit * weights[index]
    const fitted = fitFontSize(ctx, line, maxWidth, row * 0.72, 8, index === 0 ? 800 : 600)
    ratio = Math.min(ratio, fitted / row)
  })
  ctx.save()
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  let y = cy - maxHeight / 2
  lines.forEach((line, index) => {
    const row = unit * weights[index]
    ctx.font = `${index === 0 ? 800 : 600} ${Math.max(8, row * ratio)}px ${STAMP_FONT}`
    ctx.fillText(line, cx, y + row / 2)
    y += row
  })
  ctx.restore()
}

/**
 * Draw `spec` centred in a `width` x `height` area of `ctx`, in the
 * context's own units. The caller clears and scales.
 */
export function drawStamp(ctx, spec, width, height) {
  if (!ctx || !spec) return
  const color = spec.color || STAMP_INKS[0].value
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  const cx = width / 2
  const cy = height / 2

  if (spec.shape === 'round') {
    const outer = Math.min(width, height) / 2 - Math.max(4, Math.min(width, height) * 0.03)
    ctx.lineWidth = Math.max(2.5, outer * 0.045)
    ctx.beginPath()
    ctx.arc(cx, cy, outer, 0, Math.PI * 2)
    ctx.stroke()
    if (spec.doubleBorder) {
      ctx.lineWidth = Math.max(1.5, outer * 0.022)
      ctx.beginPath()
      ctx.arc(cx, cy, outer * 0.84, 0, Math.PI * 2)
      ctx.stroke()
    }
    const textRadius = outer * (spec.doubleBorder ? 0.92 : 0.85)
    const top = clean(spec.top, 60)
    const bottom = clean(spec.bottom, 60)
    const center = clean(spec.center, 40)
    if (top) drawArcText(ctx, top, cx, cy, textRadius, { position: 'top', fontPx: outer * 0.14, color })
    if (bottom) drawArcText(ctx, bottom, cx, cy, textRadius, { position: 'bottom', fontPx: outer * 0.12, color })
    if (top && bottom) {
      for (const sepAngle of [0, Math.PI]) {
        ctx.beginPath()
        ctx.arc(cx + textRadius * Math.cos(sepAngle), cy + textRadius * Math.sin(sepAngle), Math.max(2, outer * 0.035), 0, Math.PI * 2)
        ctx.fill()
      }
    }
    if (center) drawCenterText(ctx, center, cx, cy, outer * 1.3, outer * 0.22, color)
  } else {
    const margin = Math.max(6, Math.min(width, height) * 0.04)
    const rectWidth = Math.min(width - margin * 2, (height - margin * 2) / 0.56)
    const rectHeight = rectWidth * 0.56
    const x = cx - rectWidth / 2
    const y = cy - rectHeight / 2
    ctx.lineWidth = Math.max(2.5, rectWidth * 0.02)
    roundRectPath(ctx, x, y, rectWidth, rectHeight, rectWidth * 0.04)
    ctx.stroke()
    if (spec.doubleBorder) {
      const inset = rectWidth * 0.045
      ctx.lineWidth = Math.max(1.5, rectWidth * 0.012)
      roundRectPath(ctx, x + inset, y + inset, rectWidth - inset * 2, rectHeight - inset * 2, rectWidth * 0.03)
      ctx.stroke()
    }
    const lines = (spec.lines || []).map(line => clean(line, 60)).filter(Boolean)
    drawRectLines(ctx, lines, cx, cy, rectWidth * 0.84, rectHeight * 0.68, color)
  }
  ctx.restore()
}

/** The bounds of a canvas's visible pixels, padded, or null when it is empty. */
export function inkBounds(canvas, { threshold = 8, pad = 0 } = {}) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const { width, height } = canvas
  const data = ctx.getImageData(0, 0, width, height).data
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y += 1) {
    const row = y * width * 4
    for (let x = 0; x < width; x += 1) {
      if (data[row + x * 4 + 3] > threshold) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < minX || maxY < minY) return null
  const x = Math.max(0, minX - pad)
  const y = Math.max(0, minY - pad)
  return {
    x,
    y,
    width: Math.min(width, maxX + pad + 1) - x,
    height: Math.min(height, maxY + pad + 1) - y,
  }
}

/** A new canvas holding `bounds` of `canvas`, optionally on white. */
export function cropCanvas(canvas, bounds, { white = false, createCanvas = () => document.createElement('canvas') } = {}) {
  const out = createCanvas()
  out.width = bounds.width
  out.height = bounds.height
  const ctx = out.getContext('2d')
  if (white) {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, bounds.width, bounds.height)
  }
  ctx.drawImage(canvas, bounds.x, bounds.y, bounds.width, bounds.height, 0, 0, bounds.width, bounds.height)
  return out
}

/** Wait briefly for the stamp's face, so the first drawing is not set in a fallback. */
export function loadStampFont(timeoutMs = 1200) {
  if (typeof document === 'undefined' || !document.fonts?.load) return Promise.resolve()
  return Promise.race([
    Promise.all([
      document.fonts.load(`800 32px ${STAMP_FONT}`, 'אבג'),
      document.fonts.load(`600 32px ${STAMP_FONT}`, 'אבג'),
      document.fonts.load(`700 32px ${STAMP_FONT}`, 'אבג'),
    ]).catch(() => {}),
    new Promise(resolve => setTimeout(resolve, timeoutMs)),
  ])
}

/**
 * A stamp on its own transparent canvas, cropped to the ink.
 *
 * @param {object} spec from {@link stampSpecFromDetails}
 * @param {{size?: number, createCanvas?: () => HTMLCanvasElement}} [options] `size` is the long side in pixels
 * @returns {HTMLCanvasElement|null}
 */
export function renderStampCanvas(spec, { size = 900, createCanvas = () => document.createElement('canvas') } = {}) {
  if (!stampHasContent(spec)) return null
  const canvas = createCanvas()
  canvas.width = size
  canvas.height = spec.shape === 'round' ? size : Math.round(size * 0.6)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  drawStamp(ctx, spec, canvas.width, canvas.height)
  const bounds = inkBounds(canvas, { pad: Math.round(size * 0.012) })
  return bounds ? cropCanvas(canvas, bounds, { createCanvas }) : null
}
