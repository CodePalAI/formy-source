/**
 * Which part of a page to show when there is only room for a strip of it.
 *
 * A preview card is a few hundred pixels wide; a whole A4 page at that size
 * is unreadable, and the change is usually one line of it. So the card shows
 * the first cluster of changed areas, padded with enough of the page around
 * it to read the line in context.
 */

const GAP = 0.08
const PAD_X = 0.06
const PAD_Y = 0.03
const MIN_WIDTH = 0.5
const MIN_HEIGHT = 0.07

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

/** Boxes grouped top to bottom; boxes closer than `gap` vertically share a group. */
export function clusterBoxes(boxes, gap = GAP) {
  const sorted = [...(boxes ?? [])]
    .filter(box => box && box.w > 0 && box.h > 0)
    .sort((a, b) => a.y - b.y)

  const clusters = []
  sorted.forEach((box) => {
    const last = clusters[clusters.length - 1]
    if (last && box.y <= last.bottom + gap) {
      last.boxes.push(box)
      last.bottom = Math.max(last.bottom, box.y + box.h)
    } else {
      clusters.push({ boxes: [box], bottom: box.y + box.h })
    }
  })
  return clusters.map(cluster => cluster.boxes)
}

/**
 * The region `{ x, y, w, h }` (fractions of the page) to show, or the top of
 * the page when there are no boxes.
 */
export function focusRegion(boxes, { minWidth = MIN_WIDTH, minHeight = MIN_HEIGHT } = {}) {
  const [first] = clusterBoxes(boxes)
  if (!first) return { x: 0, y: 0, w: 1, h: 0.3 }

  let left = Math.min(...first.map(box => box.x)) - PAD_X
  let right = Math.max(...first.map(box => box.x + box.w)) + PAD_X
  let top = Math.min(...first.map(box => box.y)) - PAD_Y
  let bottom = Math.max(...first.map(box => box.y + box.h)) + PAD_Y

  if (right - left < minWidth) {
    const grow = (minWidth - (right - left)) / 2
    left -= grow
    right += grow
  }
  if (bottom - top < minHeight) {
    const grow = (minHeight - (bottom - top)) / 2
    top -= grow
    bottom += grow
  }

  // Slide back inside the page rather than cutting the region short.
  if (left < 0) { right -= left; left = 0 }
  if (right > 1) { left -= right - 1; right = 1 }
  if (top < 0) { bottom -= top; top = 0 }
  if (bottom > 1) { top -= bottom - 1; bottom = 1 }

  const x = clamp(left, 0, 1)
  const y = clamp(top, 0, 1)
  return { x, y, w: clamp(right, 0, 1) - x, h: clamp(bottom, 0, 1) - y }
}

/** Inline styles that place a full-page image so only `region` shows in its frame. */
export function regionStyles(region, pageAspect = 1.414) {
  return {
    frame: { aspectRatio: `${region.w} / ${region.h * pageAspect}` },
    image: {
      position: 'absolute',
      width: `${100 / region.w}%`,
      left: `${(-region.x / region.w) * 100}%`,
      top: `${(-region.y / region.h) * 100}%`,
    },
  }
}

const OUTLINE_PAD = 0.004

/**
 * The engine pads a changed line's box by about 3 pt above and below (about
 * 0.0037 of a page's height); a mark drawn on the line itself trims it off.
 */
export const LINE_PAD = 0.0037

/**
 * A changed area as it is marked on its page: a hair wider than the box, never
 * off the page, and no taller. `inset` trims the box's own padding off its top
 * and bottom (at most a fifth of its height each), so the mark sits on its
 * line: reaching into the line above, a mark's edge reads as that line struck
 * through.
 */
export function outlineRegion(box, pad = OUTLINE_PAD, { inset = 0 } = {}) {
  const trim = Math.min(inset, Math.max(0, box.h) * 0.2)
  const x = clamp(box.x - pad, 0, 1)
  const y = clamp(box.y + trim, 0, 1)
  return {
    x,
    y,
    w: clamp(box.x + box.w + pad, 0, 1) - x,
    h: clamp(box.y + box.h - trim, 0, 1) - y,
  }
}
