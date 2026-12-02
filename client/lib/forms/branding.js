/**
 * Form branding geometry — cover image and logo.
 *
 * Three renderers draw the same two images: the live/preview web form
 * (`OpenForm.vue`, `OpenFormFocused.vue` via `BlockMediaLayout.vue`), the
 * in-app PDF preview (`PdfDocumentRenderer.vue`), and the server-rendered PDF
 * (`buildPdfHtml.js`). They had already drifted — the PDF ignored the focal
 * point and brightness the author set — so every derived class, style and
 * millimetre lives here rather than in each renderer.
 *
 * Normalization is deliberately total: `normalizeCoverSettings(undefined)`
 * returns the same object as `normalizeCoverSettings({})`, and the defaults
 * reproduce the pre-settings rendering exactly (224px cover band, 80px centred
 * logo). A form saved before these settings existed must look identical after.
 */

export const COVER_HEIGHTS = ['short', 'medium', 'tall']
export const LOGO_SIZES = ['small', 'medium', 'large']
export const LOGO_ALIGNMENTS = ['start', 'center', 'end']

export const COVER_ZOOM_MIN = 100
export const COVER_ZOOM_MAX = 300
export const COVER_OVERLAY_MIN = 0
export const COVER_OVERLAY_MAX = 100
export const COVER_BRIGHTNESS_MIN = -100
export const COVER_BRIGHTNESS_MAX = 100

export const DEFAULT_COVER_HEIGHT = 'medium'
export const DEFAULT_LOGO_SIZE = 'medium'
export const DEFAULT_LOGO_ALIGN = 'center'

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

// `Number(null)`, `Number('')` and `Number(false)` are all a finite `0`, so a
// bare `Number.isFinite` check would read a missing focal coordinate as "0%",
// i.e. pinned to the edge, rather than as "unset". These columns are JSON, so
// nulls genuinely arrive.
const toNumber = (value, fallback) => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return fallback
  }
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(num) ? num : fallback
}

const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback)

/** Focal point as whole-ish percentages, clamped into the image. */
export function normalizeFocalPoint(point) {
  const source = point && typeof point === 'object' ? point : {}
  return {
    x: clamp(toNumber(source.x, 50), 0, 100),
    y: clamp(toNumber(source.y, 50), 0, 100),
  }
}

/**
 * @param {object|null|undefined} settings Raw `form.cover_settings`.
 * @returns {{focal_point: {x: number, y: number}, brightness: number, height: string, zoom: number, overlay: number}}
 */
export function normalizeCoverSettings(settings) {
  const source = settings && typeof settings === 'object' ? settings : {}
  return {
    focal_point: normalizeFocalPoint(source.focal_point),
    brightness: clamp(
      Math.round(toNumber(source.brightness, 0)),
      COVER_BRIGHTNESS_MIN,
      COVER_BRIGHTNESS_MAX,
    ),
    height: oneOf(source.height, COVER_HEIGHTS, DEFAULT_COVER_HEIGHT),
    zoom: clamp(Math.round(toNumber(source.zoom, COVER_ZOOM_MIN)), COVER_ZOOM_MIN, COVER_ZOOM_MAX),
    overlay: clamp(
      Math.round(toNumber(source.overlay, COVER_OVERLAY_MIN)),
      COVER_OVERLAY_MIN,
      COVER_OVERLAY_MAX,
    ),
  }
}

/**
 * @param {object|null|undefined} settings Raw `form.logo_settings`.
 * @returns {{size: string, align: string}}
 */
export function normalizeLogoSettings(settings) {
  const source = settings && typeof settings === 'object' ? settings : {}
  return {
    size: oneOf(source.size, LOGO_SIZES, DEFAULT_LOGO_SIZE),
    align: oneOf(source.align, LOGO_ALIGNMENTS, DEFAULT_LOGO_ALIGN),
  }
}

/**
 * The `image` prop `BlockMediaLayout` expects, built from a form's cover.
 *
 * Kept here so `OpenForm` and `OpenFormFocused` cannot disagree about which
 * settings reach the renderer.
 */
export function coverMediaImage(form) {
  const settings = normalizeCoverSettings(form?.cover_settings)
  return {
    url: form?.cover_picture,
    focal_point: settings.focal_point,
    brightness: settings.brightness,
    zoom: settings.zoom,
    overlay: settings.overlay,
  }
}

// Classic layout cover band. `medium` is `h-56` (224px) — the height the band
// had before it was configurable, so untouched forms do not move.
const COVER_HEIGHT_CLASSES = {
  short: 'h-40',
  medium: 'h-56',
  tall: 'h-80',
}

/** Tailwind height class for the classic cover band. */
export function coverHeightClass(settings) {
  return COVER_HEIGHT_CLASSES[normalizeCoverSettings(settings).height]
}

/** Pixel height of the classic cover band, for measurement and tests. */
export const COVER_HEIGHT_PX = {
  short: 160,
  medium: 224,
  tall: 320,
}

export function coverHeightPx(settings) {
  return COVER_HEIGHT_PX[normalizeCoverSettings(settings).height]
}

// `medium` is `h-20` (80px) and `center`, i.e. exactly what the logo did
// before it had settings.
const LOGO_SIZE_CLASSES = {
  small: 'h-14',
  medium: 'h-20',
  large: 'h-28',
}

export function logoSizeClass(settings) {
  return LOGO_SIZE_CLASSES[normalizeLogoSettings(settings).size]
}

export const LOGO_SIZE_PX = {
  small: 56,
  medium: 80,
  large: 112,
}

export function logoSizePx(settings) {
  return LOGO_SIZE_PX[normalizeLogoSettings(settings).size]
}

/**
 * Horizontal placement, expressed with *logical* margins so a Hebrew form
 * resolves `start` to the right without a second RTL code path.
 *
 * Both logos are absolutely positioned across their header (`inset-inline: 0`),
 * so the three cases are auto-margin combinations rather than a flex
 * `justify-*`. The off-centre cases keep an explicit gutter: pinning to the
 * containing block's edge would put the logo flush against the page while the
 * centred case reserves a margin, so `start` would read as "broken", not
 * "left". The gutter differs per layout — the classic header reserves 2.5rem
 * in total, the focused header 5rem — hence the two sets.
 *
 * Every class is written out in full because Tailwind scans source text; a
 * composed `ms-${gutter}` would never be generated.
 */
const LOGO_ALIGN_CLASSES = {
  narrow: {
    start: 'ms-5 me-auto',
    center: 'mx-auto',
    end: 'ms-auto me-5',
  },
  wide: {
    start: 'ms-10 me-auto',
    center: 'mx-auto',
    end: 'ms-auto me-10',
  },
}

/**
 * @param {object|null|undefined} settings Raw `form.logo_settings`.
 * @param {'narrow'|'wide'} gutter Which header the logo sits in.
 */
export function logoAlignClass(settings, gutter = 'narrow') {
  const set = LOGO_ALIGN_CLASSES[gutter] || LOGO_ALIGN_CLASSES.narrow
  return set[normalizeLogoSettings(settings).align]
}

/**
 * CSS filter for a brightness value in -100..100.
 *
 * Positive values pair a brightness lift with a contrast cut, which is what
 * makes a photo recede behind text instead of merely glowing.
 */
export function brightnessFilter(brightness) {
  const b = clamp(toNumber(brightness, 0), COVER_BRIGHTNESS_MIN, COVER_BRIGHTNESS_MAX)
  if (b > 0) {
    const brightnessScale = clamp(1 + (b / 100), 1, 2)
    const contrastScale = clamp(1 - (b / 100), 0, 1)
    return `contrast(${contrastScale}) brightness(${brightnessScale})`
  }
  const brightnessScale = clamp((b + 100) / 100, 0, 1)
  return `brightness(${brightnessScale})`
}

/**
 * Inline style for a cover `<img>`: which part of the image shows, how far it
 * is zoomed, and how bright.
 *
 * `transform-origin` tracks the focal point rather than sitting at the centre.
 * Anchored at the centre the two controls fight each other — zooming in slides
 * the subject the author just chose back toward the middle of the frame.
 */
export function coverImageStyle(image) {
  const focal = normalizeFocalPoint(image?.focal_point)
  const zoom = clamp(toNumber(image?.zoom, COVER_ZOOM_MIN), COVER_ZOOM_MIN, COVER_ZOOM_MAX)
  const style = {
    objectPosition: `${focal.x}% ${focal.y}%`,
    filter: brightnessFilter(image?.brightness),
  }
  if (zoom !== 100) {
    style.transform = `scale(${zoom / 100})`
    style.transformOrigin = `${focal.x}% ${focal.y}%`
  }
  return style
}

/** `rgba(0,0,0,a)` tint drawn over the cover, or `null` when there is none. */
export function coverOverlayColor(overlay) {
  const value = clamp(toNumber(overlay, 0), COVER_OVERLAY_MIN, COVER_OVERLAY_MAX)
  if (value <= 0) return null
  return `rgba(0, 0, 0, ${(value / 100).toFixed(3)})`
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

/**
 * Printed cover band height in millimetres. `medium` is 34mm, the value
 * `.pdf-page__cover` has always used.
 */
export const PDF_COVER_HEIGHT_MM = {
  short: 24,
  medium: 34,
  tall: 46,
}

export function pdfCoverHeightMm(settings) {
  return PDF_COVER_HEIGHT_MM[normalizeCoverSettings(settings).height]
}

/** Printed logo height in millimetres. `medium` is 20mm, the historical value. */
export const PDF_LOGO_HEIGHT_MM = {
  small: 14,
  medium: 20,
  large: 26,
}

export function pdfLogoHeightMm(settings) {
  return PDF_LOGO_HEIGHT_MM[normalizeLogoSettings(settings).size]
}

/**
 * Inline styles for the printed branding.
 *
 * Returned as plain objects so the Vue renderer can bind them and the HTML
 * string builder can serialize them, from one definition.
 *
 * The cover is a fixed-height *frame* rather than a `max-height` on the image,
 * because zoom and the tint both need something to clip and overlay against —
 * and because the web band is a fixed height too, which is the whole point of
 * "the position is final, the image inside it moves". In practice this changes
 * nothing for the covers authors actually upload: a ~1500px-wide banner
 * already overflowed the old 34mm cap at A4 content width.
 */
export function pdfCoverFrameStyle(settings) {
  return { height: `${pdfCoverHeightMm(settings)}mm` }
}

export function pdfCoverImageStyle(settings) {
  return coverImageStyle(normalizeCoverSettings(settings))
}

export function pdfCoverOverlayColor(settings) {
  return coverOverlayColor(normalizeCoverSettings(settings).overlay)
}

/**
 * `.pdf-page__brand` is a column flex with `align-items: center`, so the logo
 * is placed with `align-self` rather than auto margins. Flex cross-axis
 * alignment follows the inline direction, so `flex-start` resolves to the
 * right-hand side of a Hebrew page without a second code path.
 */
export function pdfLogoStyle(settings) {
  const normalized = normalizeLogoSettings(settings)
  const alignSelf = {
    start: 'flex-start',
    center: 'center',
    end: 'flex-end',
  }[normalized.align]
  return {
    maxHeight: `${PDF_LOGO_HEIGHT_MM[normalized.size]}mm`,
    alignSelf,
  }
}

/**
 * `{ a: 'b', cD: 'e' }` -> `a:b;c-d:e`.
 *
 * `buildPdfHtml.js` emits a string document, so the same style objects have to
 * survive the trip through an attribute.
 */
export function styleObjectToString(style) {
  if (!style || typeof style !== 'object') return ''
  return Object.entries(style)
    .filter(([, value]) => value !== null && value !== undefined && value !== '')
    .map(([key, value]) => `${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${value}`)
    .join(';')
}
