/**
 * Where a stamp sits on the signing sheet, as pure numbers.
 *
 * A placement is `{ x, y, w, rotation }`: the stamp's centre as a fraction of
 * the sheet's width and height, its width as a fraction of the sheet's width,
 * and its tilt in degrees. Fractions rather than pixels so the stamp stays put
 * when the sheet changes size (a phone turned sideways, the full-screen sheet
 * opening), which is also what makes the result the same on every screen.
 */

/** The sheet is always this wide for its height, on every device. */
export const SHEET_RATIO = 5 / 2

/** A stamp no narrower than this share of the sheet stays legible. */
export const MIN_WIDTH_SHARE = 0.12

const MIN_WIDTH_PX = 44

/** A wide stamp first lands at about half the sheet's width. */
const DEFAULT_WIDE_SHARE = 0.5

/** A round or square one fits the sheet's height, with a margin. */
const DEFAULT_HEIGHT_SHARE = 0.84

/** How far a stamp may be dragged past the edge before it pulls back. */
const RUBBER_BAND = 0.55

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value
}

/** Degrees, folded into (-180, 180]. */
export function normalizeAngle(degrees) {
  let angle = degrees % 360
  if (angle > 180) angle -= 360
  if (angle <= -180) angle += 360
  return angle
}

/**
 * The first placement: centred, untilted, sized so a wide company stamp takes
 * about half the width and a round one fits the height.
 *
 * @param {number} aspect the stamp's width divided by its height
 */
export function defaultPlacement(aspect, sheet) {
  const ratio = aspect > 0 && Number.isFinite(aspect) ? aspect : 1
  let width
  let height
  if (ratio >= 1.3) {
    width = sheet.w * DEFAULT_WIDE_SHARE
    height = width / ratio
    if (height > sheet.h * DEFAULT_HEIGHT_SHARE) {
      height = sheet.h * DEFAULT_HEIGHT_SHARE
      width = height * ratio
    }
  } else {
    height = sheet.h * DEFAULT_HEIGHT_SHARE
    width = height * ratio
    if (width > sheet.w * DEFAULT_WIDE_SHARE) {
      width = sheet.w * DEFAULT_WIDE_SHARE
    }
  }
  return { x: 0.5, y: 0.5, w: width / sheet.w, rotation: 0 }
}

/** The smallest and largest width share for a stamp of this aspect, untilted. */
export function widthLimits(aspect, sheet) {
  const ratio = aspect > 0 && Number.isFinite(aspect) ? aspect : 1
  const min = Math.max(MIN_WIDTH_SHARE, MIN_WIDTH_PX / sheet.w)
  // As tall as the sheet at most, and never wider than it.
  const max = Math.max(min, Math.min(1, (sheet.h * ratio) / sheet.w))
  return { min, max }
}

/** The box a placement fills on the sheet, before any tilt, in sheet pixels. */
export function placementSize(placement, aspect, sheet) {
  const width = placement.w * sheet.w
  return { width, height: width / (aspect > 0 ? aspect : 1) }
}

/**
 * The upright box that holds the stamp once tilted. The tilt is drawn into
 * the stamp's own image when the sheet is exported, so this is the box that
 * image fills.
 */
export function rotatedBox(placement, aspect, sheet) {
  const { width, height } = placementSize(placement, aspect, sheet)
  const radians = (placement.rotation * Math.PI) / 180
  const cos = Math.abs(Math.cos(radians))
  const sin = Math.abs(Math.sin(radians))
  const w = width * cos + height * sin
  const h = width * sin + height * cos
  return {
    x: placement.x * sheet.w - w / 2,
    y: placement.y * sheet.h - h / 2,
    w,
    h,
  }
}

/**
 * Resistance past a limit: the further the drag, the less it moves, so the
 * edge is felt rather than hit. `overshoot` and `dimension` share a unit.
 */
export function rubberBand(overshoot, dimension, constant = RUBBER_BAND) {
  if (overshoot === 0 || dimension <= 0) return 0
  const sign = overshoot < 0 ? -1 : 1
  const distance = Math.abs(overshoot)
  return sign * (1 - 1 / ((distance * constant) / dimension + 1)) * dimension
}

/** A value past [min, max] pulled back by {@link rubberBand}. */
export function bandedValue(value, min, max, dimension) {
  if (value < min) return min + rubberBand(value - min, dimension)
  if (value > max) return max + rubberBand(value - max, dimension)
  return value
}

/**
 * The widest the stamp may be at its tilt: a tilted stamp needs more room, and
 * the whole of it has to fit on the sheet.
 */
export function fittingWidth(placement, aspect, sheet) {
  const { min, max } = widthLimits(aspect, sheet)
  const box = rotatedBox({ ...placement, w: max }, aspect, sheet)
  const fit = Math.min(1, sheet.w / (box.w || 1), sheet.h / (box.h || 1))
  return { min, max: Math.max(min, max * fit) }
}

/**
 * Where the centre may go so that all of the stamp stays on the sheet. A
 * stamp pressed half off the paper is a mistake, so it never settles there.
 */
export function centerLimits(placement, aspect, sheet) {
  const box = rotatedBox(placement, aspect, sheet)
  const range = (half) => (half >= 0.5 ? { min: 0.5, max: 0.5 } : { min: half, max: 1 - half })
  return { x: range(box.w / 2 / sheet.w), y: range(box.h / 2 / sheet.h) }
}

/** A placement brought inside every limit: its size, then all of it on the sheet. */
export function clampPlacement(placement, aspect, sheet) {
  const rotation = normalizeAngle(placement.rotation)
  const { min, max } = fittingWidth({ ...placement, rotation }, aspect, sheet)
  const w = clamp(placement.w, min, max)
  const limits = centerLimits({ ...placement, w, rotation }, aspect, sheet)
  return {
    x: clamp(placement.x, limits.x.min, limits.x.max),
    y: clamp(placement.y, limits.y.min, limits.y.max),
    w,
    rotation,
  }
}

/** The same placement while a gesture runs: past a limit, it resists. */
export function bandedPlacement(placement, aspect, sheet) {
  const { min, max } = fittingWidth(placement, aspect, sheet)
  // Scale resists in proportion, so growing and shrinking feel alike.
  const w = placement.w > max
    ? max * Math.exp(rubberBand(Math.log(placement.w / max), 1))
    : placement.w < min
      ? min * Math.exp(rubberBand(Math.log(placement.w / min), 1))
      : placement.w
  const limits = centerLimits({ ...placement, w }, aspect, sheet)
  return {
    x: bandedValue(placement.x, limits.x.min, limits.x.max, 0.5),
    y: bandedValue(placement.y, limits.y.min, limits.y.max, 0.5),
    w,
    rotation: placement.rotation,
  }
}

/**
 * Two fingers: the stamp follows their midpoint, grows with their spread and
 * turns with their angle, all about the point under the fingers, so whatever
 * the signer grabbed stays under their fingers.
 *
 * @param start the placement and the two touch points when the gesture began
 * @param now the two touch points now (sheet pixels)
 */
export function pinchPlacement(start, now, sheet) {
  const [a0, b0] = start.points
  const [a1, b1] = now
  const mid0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 }
  const mid1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 }
  const span0 = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1
  const span1 = Math.hypot(b1.x - a1.x, b1.y - a1.y) || 1
  const scale = span1 / span0
  const turn = Math.atan2(b1.y - a1.y, b1.x - a1.x) - Math.atan2(b0.y - a0.y, b0.x - a0.x)

  // The stamp's centre, relative to where the fingers met, scaled and turned
  // with them.
  const cx = start.placement.x * sheet.w - mid0.x
  const cy = start.placement.y * sheet.h - mid0.y
  const cos = Math.cos(turn)
  const sin = Math.sin(turn)
  const nx = (cx * cos - cy * sin) * scale + mid1.x
  const ny = (cx * sin + cy * cos) * scale + mid1.y

  return {
    x: nx / sheet.w,
    y: ny / sheet.h,
    w: start.placement.w * scale,
    rotation: start.placement.rotation + (turn * 180) / Math.PI,
  }
}

/** Scale about a point (a wheel over the stamp, a button): the point stays put. */
export function scaleAbout(placement, factor, point, sheet) {
  const cx = placement.x * sheet.w
  const cy = placement.y * sheet.h
  return {
    ...placement,
    x: (point.x + (cx - point.x) * factor) / sheet.w,
    y: (point.y + (cy - point.y) * factor) / sheet.h,
    w: placement.w * factor,
  }
}

/** The tilt a rotate handle at `pointer` asks for, given where the drag began. */
export function handleRotation(startPlacement, startPointer, pointer, sheet) {
  const cx = startPlacement.x * sheet.w
  const cy = startPlacement.y * sheet.h
  const from = Math.atan2(startPointer.y - cy, startPointer.x - cx)
  const to = Math.atan2(pointer.y - cy, pointer.x - cx)
  return normalizeAngle(startPlacement.rotation + ((to - from) * 180) / Math.PI)
}

/** Near-upright and near-quarter tilts land exactly, the way paper is lined up. */
export function snapRotation(degrees, within = 2) {
  const angle = normalizeAngle(degrees)
  for (const target of [-180, -90, 0, 90, 180]) {
    if (Math.abs(angle - target) <= within) return normalizeAngle(target)
  }
  return angle
}

/**
 * One keyboard step. Arrows move (Shift: further), + and - resize, [ and ]
 * turn (by physical key, so a Hebrew layout works the same), Home centres.
 * Returns null for any other key.
 *
 * Arrow left and right move the stamp the way the arrow points, whatever the
 * page's direction: it is a picture being moved, not text.
 */
export function keyboardStep(placement, event) {
  const fine = !event.shiftKey
  const move = fine ? 0.01 : 0.05
  const grow = fine ? 1.04 : 1.12
  const turn = fine ? 1 : 5
  switch (event.key) {
    case 'ArrowLeft': return { ...placement, x: placement.x - move }
    case 'ArrowRight': return { ...placement, x: placement.x + move }
    case 'ArrowUp': return { ...placement, y: placement.y - move * SHEET_RATIO }
    case 'ArrowDown': return { ...placement, y: placement.y + move * SHEET_RATIO }
    case '+':
    case '=':
      return { ...placement, w: placement.w * grow }
    case '-':
    case '_':
      return { ...placement, w: placement.w / grow }
    case 'Home': return { ...placement, x: 0.5, y: 0.5 }
    default:
      break
  }
  if (event.code === 'NumpadAdd') return { ...placement, w: placement.w * grow }
  if (event.code === 'NumpadSubtract') return { ...placement, w: placement.w / grow }
  if (event.code === 'BracketLeft') return { ...placement, rotation: placement.rotation - turn }
  if (event.code === 'BracketRight') return { ...placement, rotation: placement.rotation + turn }
  return null
}

/** Two placements that look the same on screen. */
export function samePlacement(a, b) {
  if (!a || !b) return a === b
  return Math.abs(a.x - b.x) < 1e-4 && Math.abs(a.y - b.y) < 1e-4
    && Math.abs(a.w - b.w) < 1e-4 && Math.abs(normalizeAngle(a.rotation - b.rotation)) < 0.05
}

/**
 * Where a layer's handles go, in pixels of a sheet `sheet.w` by `sheet.h`:
 * one on each corner of its frame (the frame sits `frame` pixels outside the
 * layer) and a turning handle `reach` pixels off the middle of its top edge,
 * on a stem. Every handle stays `margin` inside the sheet, so one is always
 * within reach, even with the layer at an edge or filling the sheet. With no
 * room above the layer the turning handle goes below it, and with no room on
 * either side it sits on the layer itself, without the stem.
 */
export function handlePositions(placement, aspect, sheet, { frame = 6, reach = 33, stem = [6, 26], margin = 9 } = {}) {
  const { width, height } = placementSize(placement, aspect, sheet)
  const cx = placement.x * sheet.w
  const cy = placement.y * sheet.h
  const angle = (placement.rotation * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const at = (lx, ly) => ({ x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos })
  const fits = (p) => p.x >= margin && p.x <= sheet.w - margin && p.y >= margin && p.y <= sheet.h - margin
  const pull = (p) => ({ x: clamp(p.x, margin, sheet.w - margin), y: clamp(p.y, margin, sheet.h - margin) })

  const fw = width / 2 + frame
  const fh = height / 2 + frame
  const corners = [['nw', -fw, -fh], ['ne', fw, -fh], ['se', fw, fh], ['sw', -fw, fh]]
    .map(([corner, lx, ly]) => ({ corner, ...pull(at(lx, ly)) }))

  for (const side of [-1, 1]) {
    const rotate = at(0, side * (height / 2 + reach))
    if (fits(rotate)) {
      const from = at(0, side * (height / 2 + stem[0]))
      const to = at(0, side * (height / 2 + stem[1]))
      return { corners, rotate, stem: { x1: from.x, y1: from.y, x2: to.x, y2: to.y } }
    }
  }
  return { corners, rotate: pull(at(0, -(height / 2 + reach))), stem: null }
}
