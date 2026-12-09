/**
 * Choosing a readable text colour for a background the form owner picked.
 *
 * A Formy owner chooses one brand colour and it lands under white text on the
 * submit button, the success page and anywhere else the form paints itself.
 * Which text colour is readable on it is not a matter of taste — WCAG 1.4.3
 * asks for 4.5:1 — and it is not a matter of "is this colour light or dark"
 * either, which is what the code here used to ask.
 *
 * Three copies of the same luminance calculation existed, with three different
 * thresholds (0.45, 0.45, 0.55), and all three were wrong in the same
 * direction. White versus near-black actually crosses over at a luminance of
 * about 0.179, so every threshold above that hands white text to a band of
 * mid-tone colours where black would have been far more readable. The band is
 * wide and it is exactly where brand colours live: greens, teals, ambers,
 * mid-blues.
 *
 * Measured on a live customer form: a green submit button, `#22c55e`, luminance
 * 0.415. Under the old 0.45 threshold that is "dark enough for white text", and
 * white on it is **2.3:1** — a serious axe violation and genuinely hard to read
 * outdoors on a phone, which is where these forms get filled in. Near-black on
 * the same green is 8.1:1.
 *
 * So this asks the question that has an answer: of the two colours available,
 * which one contrasts more with the background? No threshold to tune, and the
 * result is correct for every colour rather than for the ones someone happened
 * to test.
 */

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

/**
 * WCAG AA for body-sized text is 4.5:1, and a filled control's label is never
 * "large text". The extra 0.2 is margin: the search below returns the very
 * first colour that clears the bar, so targeting 4.5 exactly lands on 4.51 and
 * leaves nothing for the rounding that happens between here and a screen.
 */
const AA_NORMAL_TEXT = 4.7

/**
 * How far a filled control may darken the owner's colour, in HSL lightness
 * points. See `accentSurface` for why there is a budget at all, and why it is
 * this number.
 */
const MAX_LIGHTNESS_DROP = 22

/**
 * Expand `#abc` to `aabbcc`, or return the six hex digits, or null.
 */
const hexDigits = (value) => {
  if (typeof value !== 'string') return null
  const match = HEX.exec(value.trim())
  if (!match) return null
  const digits = match[1]

  return digits.length === 3
    ? digits.split('').map(d => d + d).join('')
    : digits
}

/**
 * WCAG relative luminance, 0 (black) to 1 (white).
 *
 * @param {string} color a hex colour, with or without the leading `#`
 * @returns {number|null} null when the value is not a hex colour
 */
export function relativeLuminance(color) {
  const digits = hexDigits(color)
  if (digits === null) return null

  const channels = [0, 2, 4].map((offset) => {
    const value = parseInt(digits.substring(offset, offset + 2), 16) / 255

    return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4)
  })

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

/**
 * WCAG contrast ratio between two luminances, 1 to 21.
 */
export function contrastRatio(a, b) {
  const lighter = Math.max(a, b)
  const darker = Math.min(a, b)

  return (lighter + 0.05) / (darker + 0.05)
}

/**
 * Which of two candidate foregrounds reads better on this background.
 *
 * Ties go to `dark`, which only happens on a background exactly at the
 * crossover and is the safer of the two on the mid-tones where it occurs.
 *
 * @param {string} background hex colour being painted on
 * @param {object} options
 * @param {string} options.light  value to return for a dark background
 * @param {string} options.dark   value to return for a light background
 * @param {string} [options.lightColor] hex of the light candidate
 * @param {string} [options.darkColor]  hex of the dark candidate
 * @param {string} [options.fallback]   returned when `background` is unusable
 * @returns {string}
 */
export function readableTextOn(background, {
  light,
  dark,
  lightColor = '#ffffff',
  // Tailwind's `neutral-900`, which is what the call sites render.
  darkColor = '#171717',
  fallback = dark,
} = {}) {
  const backgroundLuminance = relativeLuminance(background)
  if (backgroundLuminance === null) return fallback

  const lightRatio = contrastRatio(backgroundLuminance, relativeLuminance(lightColor) ?? 1)
  const darkRatio = contrastRatio(backgroundLuminance, relativeLuminance(darkColor) ?? 0)

  return darkRatio >= lightRatio ? dark : light
}

/* ── Choosing the fill itself, not just the label ─────────────────────────
 *
 * `readableTextOn` answers "given this background, which label reads on it".
 * That is the right question when the background is fixed, and the wrong one
 * for a *filled control*, where the background is ours to choose too.
 *
 * The submit button is the case. Formy's default accent is `#3B82F6`, and on
 * it white is 3.7:1 while near-black is 5.0:1 — so the label goes black, which
 * is correct arithmetic and looks like a mistake. Nobody ships a blue button
 * with black text; every form builder there is paints white on a deeper shade
 * of the brand. That is what these functions produce: keep the owner's hue and
 * saturation, take the lightness down only until white clears AA, and use it.
 *
 * There is a budget on the darkening because "deepen until white works" is
 * unbounded, and unbounded it turns a near-white accent into a mid-grey that
 * has nothing to do with the colour anyone chose. 22 lightness points covers
 * every saturated hue — blue, red, green, teal, cyan, orange, purple, pink and
 * even yellow all clear AA inside it — and runs out on the pastels and
 * near-whites, which keep their own colour and take a dark label instead. That
 * is the right answer for them: white on a pastel is illegible at any weight,
 * whereas near-black on one is excellent.
 *
 * The honest cost: a very light *saturated* accent, amber say, has to travel a
 * long way down before white reads on it, and arrives somewhere browner than
 * its owner pictured. It is still their hue, still legible, and still clearly a
 * deliberate button — which is more than can be said for the black-on-blue it
 * replaces — but it is the case where this trade is felt.
 */

/** sRGB channels 0-255 from a hex colour, or null. */
function rgbChannels(color) {
  const digits = hexDigits(color)
  if (digits === null) return null

  return [0, 2, 4].map(offset => parseInt(digits.substring(offset, offset + 2), 16))
}

function toHex([r, g, b]) {
  const clamp = value => Math.max(0, Math.min(255, Math.round(value)))

  return `#${[r, g, b].map(c => clamp(c).toString(16).padStart(2, '0')).join('')}`
}

/** sRGB 0-255 to HSL with hue in degrees and s/l as 0-100. */
function rgbToHsl([r, g, b]) {
  const red = r / 255
  const green = g / 255
  const blue = b / 255
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const delta = max - min
  const lightness = (max + min) / 2

  if (delta === 0) return { h: 0, s: 0, l: lightness * 100 }

  const saturation = delta / (1 - Math.abs(2 * lightness - 1))
  let hue
  if (max === red) hue = ((green - blue) / delta) % 6
  else if (max === green) hue = (blue - red) / delta + 2
  else hue = (red - green) / delta + 4

  return { h: ((hue * 60) + 360) % 360, s: saturation * 100, l: lightness * 100 }
}

/** HSL back to sRGB 0-255. */
function hslToRgb({ h, s, l }) {
  const saturation = s / 100
  const lightness = l / 100
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation
  const secondary = chroma * (1 - Math.abs(((h / 60) % 2) - 1))
  const match = lightness - chroma / 2
  const sector = Math.floor(((h % 360) + 360) % 360 / 60)
  const [r, g, b] = [
    [chroma, secondary, 0],
    [secondary, chroma, 0],
    [0, chroma, secondary],
    [0, secondary, chroma],
    [secondary, 0, chroma],
    [chroma, 0, secondary],
  ][sector] ?? [0, 0, 0]

  return [(r + match) * 255, (g + match) * 255, (b + match) * 255]
}

/** Contrast of white against a hex colour, or null when it is not a colour. */
function whiteContrast(color) {
  const luminance = relativeLuminance(color)

  return luminance === null ? null : contrastRatio(luminance, 1)
}

/**
 * The fill for a control that wants a white label, derived from the owner's
 * colour.
 *
 * @param {string} color the form owner's accent, as hex
 * @param {object} [options]
 * @param {number} [options.minRatio] contrast white must reach on the fill
 * @param {number} [options.maxLightnessDrop] darkening budget, HSL points
 * @returns {{background: string, prefersLightLabel: boolean|null}}
 *   `background` is the colour to paint — the original unless darkening it was
 *   both necessary and possible within budget. `prefersLightLabel` is true when
 *   white clears `minRatio` on that background, false when it cannot, and null
 *   when `color` was not a usable colour and the caller should fall back.
 */
export function accentSurface(color, {
  minRatio = AA_NORMAL_TEXT,
  maxLightnessDrop = MAX_LIGHTNESS_DROP,
} = {}) {
  const channels = rgbChannels(color)
  if (channels === null) return { background: color, prefersLightLabel: null }

  const normalized = toHex(channels)
  if (whiteContrast(normalized) >= minRatio) {
    return { background: normalized, prefersLightLabel: true }
  }

  const hsl = rgbToHsl(channels)
  const floor = Math.max(0, hsl.l - maxLightnessDrop)

  // One point at a time so the result is the lightest colour that works —
  // darkening further than necessary throws away brand for nothing.
  for (let lightness = hsl.l - 1; lightness >= floor; lightness -= 1) {
    const candidate = toHex(hslToRgb({ ...hsl, l: lightness }))
    if (whiteContrast(candidate) >= minRatio) {
      return { background: candidate, prefersLightLabel: true }
    }
  }

  return { background: normalized, prefersLightLabel: false }
}

/**
 * `accentSurface` plus the two things a filled control actually needs: the
 * style that repaints it, and the class that colours its label.
 *
 * The style overrides `--color-form` on the control itself rather than setting
 * `background-color`, so every utility derived from it — `bg-form`, the
 * `hover:bg-form/75` mix, `outline-form` on focus — moves with it instead of
 * being left behind painting the undeepened colour.
 *
 * @param {string} color the form owner's accent, as hex
 * @param {object} [options] forwarded to `accentSurface`
 * @returns {{style: object|undefined, textClass: string, background: string}}
 */
export function filledControlTheme(color, options = {}) {
  const { background, prefersLightLabel } = accentSurface(color, options)

  if (prefersLightLabel === null) {
    return { style: undefined, textClass: 'text-white', background }
  }

  return {
    style: background.toLowerCase() === String(color).toLowerCase()
      ? undefined
      : { '--color-form': background },
    textClass: prefersLightLabel
      ? 'text-white'
      : readableTextOn(background, { light: 'text-white', dark: 'text-neutral-900' }),
    background,
  }
}
