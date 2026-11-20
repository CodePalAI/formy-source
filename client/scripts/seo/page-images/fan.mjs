// The phones on a card that shows two or three templates (a hub, an
// industry, a solution, a blog post): the real phone captures of the
// templates, the very files their template pages show, beside the card's
// words. The hash of this file is the version every such card keeps
// (inputs.fan, fanRendererVersion in lib.mjs), so a change to the phones draws
// those cards again and no other card.
import { PAGE_CARD_SIZE } from '../../../lib/seo/page-images.js'

// Two phones stand side by side, the first nearer the words and a little
// higher. Three stand in a cascade: the first in front, the others behind it
// toward the words and higher, so each shows the start of its lines (the
// right side in Hebrew) and its title.
const FAN = Object.freeze({
  2: [{ end: 262, top: 50, width: 255 }, { end: 14, top: 112, width: 255 }],
  3: [{ end: 0, top: 128, width: 240 }, { end: 140, top: 84, width: 225 }, { end: 290, top: 40, width: 210 }],
})
const BORDER = 1
const RADIUS = 28
// A phone that runs off the card reaches this far past its bottom edge, so
// neither its lower corners nor the end of its shadow shows.
const OVERHANG = 40
// A phone that ends on the card ends at least this far above its bottom
// edge, so it never looks cut a hair short of it.
const MIN_CLEARANCE = 24
// The most bare ground a phone may show under the end of the form on its
// screen, in pixels, as on a hero (hero.mjs).
export const FAN_BARE_LIMIT = 32

const SHADOW = '0 30px 80px rgba(8, 20, 60, 0.45)'

function slotsOf(count) {
  const slots = FAN[count]
  if (!slots) throw new Error(`a card shows two or three phones, not ${count}`)
  return slots
}

/** How wide each capture of a card with `count` phones is drawn, in pixels: its screen, inside the phone's edge. */
export function fanScreenWidths(count) {
  return slotsOf(count).map(slot => slot.width - 2 * BORDER)
}

/**
 * Where each phone stands, the front one first, for captures drawn
 * `heights` pixels tall at fanScreenWidths. A phone is as tall as its
 * capture: one whose capture ends on the card ends with it, all four corners
 * round, and one whose capture reaches the bottom edge runs off it. Either
 * way, no phone shows an empty screen under its capture. `shown` is how much
 * of the capture shows on the card.
 */
export function fanPhones(heights) {
  const slots = slotsOf(heights?.length)
  const { height: cardHeight } = PAGE_CARD_SIZE
  return slots.map((slot, index) => {
    const end = slot.top + BORDER + heights[index]
    if (end >= cardHeight) {
      return { ...slot, height: cardHeight - slot.top + OVERHANG, radius: `${RADIUS}px ${RADIUS}px 0 0`, shown: cardHeight - slot.top - BORDER }
    }
    const clearance = cardHeight - end - BORDER
    if (clearance < MIN_CLEARANCE) {
      throw new Error(`phone ${index + 1} of ${slots.length} ends ${clearance} px above the card's bottom edge; move its slot so it ends at least ${MIN_CLEARANCE} px above it or runs off it`)
    }
    return { ...slot, height: heights[index] + 2 * BORDER, radius: `${RADIUS}px`, shown: heights[index] }
  })
}

/** The phones' style, for cardHtml. */
export function fanCss(height) {
  return `
  .fan { position: absolute; inset-inline-end: 40px; top: 0; width: 520px; height: ${height}px; }
  .fan .device { position: absolute; background: #fff; overflow: hidden; border: ${BORDER}px solid transparent;
    box-shadow: ${SHADOW}, 0 0 0 8px rgba(255, 255, 255, 0.14); }
  .fan .device img { display: block; }`
}

/**
 * The phones' markup, for cardHtml. `visual.images` are the captures as
 * data URLs, scaled to fanScreenWidths, and `visual.heights` their heights.
 */
export function fanMarkup(visual) {
  const phones = fanPhones(visual.heights)
  const widths = fanScreenWidths(phones.length)
  const devices = visual.images.map((src, index) => {
    const phone = phones[index]
    const style = `inset-inline-end:${phone.end}px;top:${phone.top}px;width:${phone.width}px;height:${phone.height}px;border-radius:${phone.radius};z-index:${phones.length - index};`
    return `<div class="device" style="${style}"><img alt="" width="${widths[index]}" height="${visual.heights[index]}" src="${src}"></div>`
  })
  return `<div class="fan">${devices.join('')}</div>`
}
