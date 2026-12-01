/**
 * Normalize author-authored rich text so *neutral* (grayscale) inline text
 * colors follow the active form theme instead of being locked to a fixed value.
 *
 * Form owners author text blocks / descriptions in a Quill rich-text editor
 * that emits inline `color` styles — most commonly `color: rgb(0, 0, 0)`
 * carried over from pasted content even when the author never deliberately
 * picked black. A hard black color is invisible on a dark form theme (and a
 * hard white color is invisible on a light theme), because an inline style
 * always wins over the stylesheet rules (`.nf-text` / `.form-description`)
 * that would otherwise make the text inherit a readable, theme-aware color.
 *
 * We strip only *neutral* (near-grayscale: black / gray / white) inline
 * `color` declarations so the text falls back to the theme color, which is
 * already dark-in-light-mode and light-in-dark-mode. Chromatic colors (a red
 * warning, a brand-blue emphasis, …) are intentional emphasis and preserved
 * verbatim — they stay legible against both light and dark surfaces.
 *
 * Pure string transform: no DOM access, so it runs identically in Node
 * (SSR / unit tests) and the browser. Presentation-only — the saved author
 * content is never mutated.
 *
 * @param {string} html Raw author HTML (post mention/heading processing).
 * @returns {string} HTML with neutral inline text colors removed.
 */

const NAMED_COLORS = {
  black: [0, 0, 0],
  white: [255, 255, 255],
}

// Channels within this spread of each other are treated as neutral. A little
// slack (24/255) catches off-black/off-white editor defaults like #1a1a1c or
// rgb(250, 250, 252) while still leaving any perceptibly hued color intact.
const NEUTRAL_CHROMA_TOLERANCE = 24

function parseColor(raw) {
  const value = String(raw).trim().toLowerCase()
  if (!value) return null

  if (NAMED_COLORS[value]) return NAMED_COLORS[value]

  let m = value.match(/^#([0-9a-f]{3})$/)
  if (m) {
    return [0, 1, 2].map((i) => parseInt(m[1][i] + m[1][i], 16))
  }

  m = value.match(/^#([0-9a-f]{6})$/)
  if (m) {
    return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16))
  }

  // rgb()/rgba(), comma- or space-separated channels.
  m = value.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/)
  if (m) {
    return [1, 2, 3].map((i) => Math.round(Number(m[i])))
  }

  return null
}

/**
 * A color is "neutral" when its RGB channels are close together — i.e. black,
 * any gray, or white. Unknown/unparseable values are treated as non-neutral so
 * we never strip something we did not clearly understand.
 */
function isNeutralColor(raw) {
  const rgb = parseColor(raw)
  if (!rgb || rgb.some((c) => Number.isNaN(c))) return false
  return Math.max(...rgb) - Math.min(...rgb) <= NEUTRAL_CHROMA_TOLERANCE
}

/**
 * Rebuild a `style` attribute body, dropping only neutral `color` declarations
 * and preserving every other declaration (including `background-color`) as-is.
 */
function cleanStyleBody(body) {
  return body
    .split(';')
    .map((decl) => decl.trim())
    .filter(Boolean)
    .filter((decl) => {
      const idx = decl.indexOf(':')
      if (idx === -1) return true
      const prop = decl.slice(0, idx).trim().toLowerCase()
      if (prop !== 'color') return true
      return !isNeutralColor(decl.slice(idx + 1))
    })
    .join('; ')
}

export function normalizeThemeableColors(html) {
  // Fast path: nothing to normalize without a `color` property present.
  if (!html || String(html).toLowerCase().indexOf('color') === -1) return html

  return String(html).replace(
    /\sstyle\s*=\s*(["'])([\s\S]*?)\1/gi,
    (full, quote, body) => {
      const cleaned = cleanStyleBody(body)
      // Drop a now-empty style attribute entirely rather than leaving style="".
      return cleaned ? ` style=${quote}${cleaned}${quote}` : ''
    },
  )
}

export default normalizeThemeableColors
