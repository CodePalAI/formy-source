/**
 * pdfAccent — deriving the printed accent colour from the form's brand colour.
 *
 * `--pdf-accent` drives the page top rule, the meta badges, checkbox and radio
 * fills, rating stars and active scale pills. It was hardcoded to near-black,
 * so an owner who picked a brand colour still got an all-black PDF.
 *
 * Two things make this less trivial than reading `form.color`.
 *
 * **It has to be opt-in.** `forms.color` is NOT NULL and defaults to #3B82F6,
 * so every form that already exists has a colour. Deriving unconditionally
 * would repaint every customer's PDF at once. The switch is
 * `pdf_settings.accent_from_brand`, and an absent key means off — which is
 * every row saved before today. `resolvePdfAccent` returns the exact previous
 * constants in that case, so the un-opted output is unchanged.
 *
 * **A brand colour is chosen for a screen, not for paper.** The accent is used
 * three ways and a pale colour breaks two of them:
 *
 *   - as a background under text (meta badge, active scale pill), where the
 *     foreground used to be a hardcoded white that a pale accent erases;
 *   - as a foreground on white paper (rating stars), which a pale accent
 *     erases just as thoroughly;
 *   - as a plain fill (top rule, checkbox mark), where pale is merely weak.
 *
 * So two values come out, not one. The accent is darkened toward black only as
 * far as it takes to clear 3:1 against white paper — WCAG 1.4.11's non-text
 * contrast minimum, and enough to survive the greyscale printing these forms
 * routinely get. The ink that goes *on* the accent is then whichever of white
 * or near-black contrasts better, reusing the same measurement the web form
 * uses for its own brand-coloured surfaces rather than a second opinion.
 *
 * Hue is preserved: scaling all three channels by one factor moves the colour
 * straight toward black, so a customer's blue stays blue and only loses
 * lightness. It is deliberately not a perceptual (LCH) darkening — this runs in
 * a Nitro route with no colour library, and channel scaling is exact, cheap and
 * reproducible across all three PDF surfaces.
 */

import { contrastRatio, readableTextOn, relativeLuminance } from '../readable-text.js'
import { readPdfSetting } from '../pdfSettings.js'

/** Must match `--pdf-accent` in `css/pdf.css` and `PDF_PRINT_STYLES`. */
export const PDF_DEFAULT_ACCENT = '#111111'

/** Must match `--pdf-accent-ink` in both stylesheets. */
export const PDF_DEFAULT_ACCENT_INK = '#ffffff'

/** Relative luminance of the paper. Everything is printed on white. */
const PAPER_LUMINANCE = 1

/** WCAG 1.4.11 non-text contrast. The accent is a graphic, not body copy. */
const MIN_PAPER_CONTRAST = 3

/** Darkening resolution. 50 steps is finer than print can resolve. */
const DARKEN_STEPS = 50

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

/**
 * Canonical `#rrggbb`, or null for anything that is not a hex colour.
 *
 * This is the only gate between a form's `color` column and a `style`
 * attribute. The API validates that column as `required|string` with no format
 * constraint, so it can hold arbitrary text; returning null for it (and
 * falling back to the default accent) is what makes interpolating the result
 * into CSS safe.
 *
 * @param {string} value
 * @returns {string|null}
 */
export function normalizeHex(value) {
  if (typeof value !== 'string') return null
  const match = HEX.exec(value.trim())
  if (!match) return null
  const digits = match[1].toLowerCase()

  return '#' + (digits.length === 3 ? digits.split('').map(d => d + d).join('') : digits)
}

const channelsOf = (hex) => [1, 3, 5].map(offset => parseInt(hex.substring(offset, offset + 2), 16))

const toHex = (channels) => '#' + channels
  .map(value => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0'))
  .join('')

const paperContrast = (hex) => contrastRatio(relativeLuminance(hex) ?? 0, PAPER_LUMINANCE)

/**
 * The colour itself if it already reads on white paper, otherwise the lightest
 * straight-toward-black darkening of it that does.
 *
 * Steps rather than solving analytically because the sRGB transfer curve makes
 * the closed form ugly, and 50 fixed steps keep the result identical on every
 * surface and every run. Integer stepping avoids the drift of repeated
 * subtraction.
 *
 * @param {string} value hex colour
 * @param {number} [minRatio]
 * @returns {string|null} null when `value` is not a hex colour
 */
export function darkenToContrast(value, minRatio = MIN_PAPER_CONTRAST) {
  const hex = normalizeHex(value)
  if (!hex) return null
  if (paperContrast(hex) >= minRatio) return hex

  const channels = channelsOf(hex)
  for (let step = 1; step <= DARKEN_STEPS; step++) {
    const factor = 1 - step / DARKEN_STEPS
    const candidate = toHex(channels.map(channel => channel * factor))
    if (paperContrast(candidate) >= minRatio) return candidate
  }

  // Unreachable — the final step is black, at 21:1 — but a colour utility
  // should not depend on a loop bound for its return value.
  return '#000000'
}

/**
 * True when this form asked for its brand colour on paper.
 *
 * @param {object} form
 * @returns {boolean}
 */
export function usesBrandAccent(form) {
  return readPdfSetting(form, 'accent_from_brand', false) === true
}

/**
 * The accent pair for a form.
 *
 * `branded` is false whenever the result is the historical default, so the
 * renderers can skip emitting any override at all and leave the un-opted
 * document byte-identical to what it printed before this existed.
 *
 * @param {object} form
 * @returns {{accent: string, accentInk: string, branded: boolean}}
 */
export function resolvePdfAccent(form) {
  const unbranded = {
    accent: PDF_DEFAULT_ACCENT,
    accentInk: PDF_DEFAULT_ACCENT_INK,
    branded: false,
  }

  if (!usesBrandAccent(form)) return unbranded

  const accent = darkenToContrast(form?.color)
  if (!accent) return unbranded

  return {
    accent,
    accentInk: readableTextOn(accent, { light: PDF_DEFAULT_ACCENT_INK, dark: '#171717' }),
    branded: true,
  }
}
