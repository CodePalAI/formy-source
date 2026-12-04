/**
 * A form's page background: what fills the page around the form card in the
 * classic layout, and behind the question in the focused layout when the form
 * has no cover image (a cover is the focused layout's background and wins).
 *
 * Stored as `form.settings.page_background`, and as `page_background` in a
 * workspace brand (see `workspace-brand.js`). One of:
 *
 *   { type: 'color', color: '#rrggbb' }
 *   { type: 'gradient', from: '#rrggbb', to: '#rrggbb', angle: 0..360 }
 *   { type: 'image', image: 'https://…', image_small?: 'https://…',
 *     color: '#rrggbb', focal_point: { x, y }, brightness: -100..100,
 *     overlay: 0..80 }
 *
 * `color` on an image is the photo's average colour, measured in the browser
 * at upload. It is painted before the photo arrives, so the page never flashes
 * white, and it is what the legibility rules below reason about.
 *
 * Mirrored in PHP by `App\Service\Forms\FormBrand::normalizePageBackground`;
 * `client/test/fixtures/workspace-brand-vectors.json` keeps the two in step.
 */
import { brightnessFilter } from './branding.js'
import { contrastRatio as luminanceContrast, relativeLuminance as wcagLuminance } from './readable-text.js'

export const PAGE_BACKGROUND_TYPES = ['color', 'gradient', 'image']
export const PAGE_BACKGROUND_OVERLAY_MAX = 80
export const PAGE_BACKGROUND_DEFAULT_ANGLE = 160
export const PAGE_BACKGROUND_URL_MAX = 2048

// Calm, paper-like swatches first, then a few deep tones for a bold page.
// Every one of them was checked against the white card: the lightest still
// separates from it, and the deepest still carries the progress bar.
export const PAGE_BACKGROUND_SWATCHES = Object.freeze([
  '#F5F5F4',
  '#F1F5F9',
  '#EEF2FF',
  '#ECFDF5',
  '#FEF3C7',
  '#FCE7F3',
  '#E0F2FE',
  '#1E293B',
  '#1E3A8A',
  '#14532D',
])

export const PAGE_BACKGROUND_GRADIENTS = Object.freeze([
  Object.freeze({ id: 'dawn', from: '#FDF2E9', to: '#E8F0FE', angle: 160 }),
  Object.freeze({ id: 'mint', from: '#ECFDF5', to: '#E0F2FE', angle: 160 }),
  Object.freeze({ id: 'sand', from: '#FAF7F2', to: '#EDE4D6', angle: 180 }),
  Object.freeze({ id: 'lilac', from: '#F5F3FF', to: '#FDF2F8', angle: 160 }),
  Object.freeze({ id: 'ocean', from: '#0F172A', to: '#1E3A8A', angle: 160 }),
  Object.freeze({ id: 'forest', from: '#052E16', to: '#166534', angle: 160 }),
])

const HEX6 = /^#[0-9a-f]{6}$/i
const HEX3 = /^#[0-9a-f]{3}$/i

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

const NUMERIC = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i

/**
 * A finite number from a number or a plain decimal string, else `fallback`.
 * Stricter than `Number()` (which reads `[]`, `' '` and `'0x10'` as numbers)
 * so the PHP mirror can accept exactly the same spellings.
 */
export function toFiniteNumber(value, fallback) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback
  if (typeof value !== 'string') return fallback
  const text = value.trim()
  if (!NUMERIC.test(text)) return fallback
  const num = Number(text)
  return Number.isFinite(num) ? num : fallback
}

/** `#abc` and `#AABBCC` become `#aabbcc`; anything else is `null`. */
export function normalizeHex(value) {
  if (typeof value !== 'string') return null
  const hex = value.trim()
  if (HEX6.test(hex)) return hex.toLowerCase()
  if (HEX3.test(hex)) return `#${hex.slice(1).split('').map(c => c + c).join('')}`.toLowerCase()
  return null
}

/**
 * An absolute http(s) URL with no control characters, or `null`. Background
 * and letterhead images go into CSS `url()` and into a server-side Chromium,
 * so nothing else is accepted: no `data:`, no relative path, no `javascript:`.
 */
export function normalizeImageUrl(value) {
  if (typeof value !== 'string') return null
  const url = value.trim()
  // Counted in characters (code points), as the PHP mirror counts them.
  if (!url || Array.from(url).length > PAGE_BACKGROUND_URL_MAX) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(url)) return null
  return /^https?:\/\/[^\s/]/i.test(url) ? url : null
}

/** A quoted CSS `url()` for a URL that already passed `normalizeImageUrl`. */
export function cssUrl(url) {
  return `url("${String(url).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`
}

/**
 * @param {unknown} value Raw `settings.page_background`.
 * @returns {null|object} The background, or `null` when there is none.
 */
export function normalizePageBackground(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null

  if (value.type === 'color') {
    const color = normalizeHex(value.color)
    return color ? { type: 'color', color } : null
  }

  if (value.type === 'gradient') {
    const from = normalizeHex(value.from)
    const to = normalizeHex(value.to)
    if (!from || !to) return null
    return {
      type: 'gradient',
      from,
      to,
      angle: Math.round(clamp(toFiniteNumber(value.angle, PAGE_BACKGROUND_DEFAULT_ANGLE), 0, 360)),
    }
  }

  if (value.type === 'image') {
    const image = normalizeImageUrl(value.image)
    if (!image) return null
    const small = normalizeImageUrl(value.image_small)
    const focal = value.focal_point && typeof value.focal_point === 'object' ? value.focal_point : {}
    return {
      type: 'image',
      image,
      ...(small ? { image_small: small } : {}),
      color: normalizeHex(value.color) || '#d4d4d4',
      focal_point: {
        x: clamp(toFiniteNumber(focal.x, 50), 0, 100),
        y: clamp(toFiniteNumber(focal.y, 50), 0, 100),
      },
      brightness: Math.round(clamp(toFiniteNumber(value.brightness, 0), -100, 100)),
      overlay: Math.round(clamp(toFiniteNumber(value.overlay, 0), 0, PAGE_BACKGROUND_OVERLAY_MAX)),
    }
  }

  return null
}

// ---------------------------------------------------------------------------
// Colour maths (WCAG 2.x relative luminance and contrast)
// ---------------------------------------------------------------------------

const hexToRgb = (hex) => {
  const normalized = normalizeHex(hex)
  if (!normalized) return null
  return [1, 3, 5].map(i => parseInt(normalized.slice(i, i + 2), 16))
}

const rgbToHex = rgb => `#${rgb.map(c => Math.round(clamp(c, 0, 255)).toString(16).padStart(2, '0')).join('')}`

/** Mix two colours; `amount` 0 is all `a`, 1 is all `b`. */
export function mixHex(a, b, amount) {
  const ra = hexToRgb(a)
  const rb = hexToRgb(b)
  if (!ra || !rb) return normalizeHex(a) || normalizeHex(b)
  const t = clamp(amount, 0, 1)
  return rgbToHex(ra.map((c, i) => c + (rb[i] - c) * t))
}

/**
 * WCAG relative luminance of a hex colour, 0 (black) to 1 (white). The formula
 * lives once, in readable-text.js; this only reads anything that is not a hex
 * colour as white, so the checks here never meet a null.
 */
export function relativeLuminance(hex) {
  const normalized = normalizeHex(hex)
  return normalized ? wcagLuminance(normalized) : 1
}

/** WCAG contrast ratio between two hex colours, 1 to 21. */
export function contrastRatio(a, b) {
  return luminanceContrast(relativeLuminance(a), relativeLuminance(b))
}

// The luminance where black and white text read equally well on a colour:
// (L + 0.05)^2 = 0.05 * 1.05.
const TONE_THRESHOLD = Math.sqrt(0.0525) - 0.05

/**
 * The colour the eye averages a background to, before dark mode. For a photo
 * this is its measured average, moved the way its brightness and overlay
 * controls move it; close enough to decide which way text should lean.
 */
export function pageBackgroundAverage(background) {
  const bg = normalizePageBackground(background)
  if (!bg) return null
  if (bg.type === 'color') return bg.color
  if (bg.type === 'gradient') return mixHex(bg.from, bg.to, 0.5)

  let average = bg.color
  if (bg.brightness > 0) average = mixHex(average, '#ffffff', bg.brightness / 100 * 0.6)
  if (bg.brightness < 0) average = mixHex(average, '#000000', -bg.brightness / 100)
  if (bg.overlay > 0) average = mixHex(average, '#000000', bg.overlay / 100)
  return average
}

// Dark mode lays a black veil over a light background, just thick enough to
// bring it down to about the darkness of Formy's own dark page: a pastel page
// neither glares around the dark card nor turns a flat mid-grey. A background
// that is already dark, such as the curated ocean and forest, is shown as
// designed, and the veil eases in between the two so that no two similar
// backgrounds look far apart. A photo keeps a little more of itself.
const DARK_TARGET = { color: '#1c1c1c', image: '#2b2b2b' }
const DARK_VEIL_MAX = 0.9
const DARK_VEIL_FROM = 0.1
const DARK_VEIL_FULL = 0.3

/**
 * How thick dark mode's veil is over this background, 0 to 0.9.
 *
 * @param {object|null} background
 * @returns {number}
 */
export function pageBackgroundDarkVeil(background) {
  const bg = normalizePageBackground(background)
  const average = pageBackgroundAverage(bg)
  if (!average) return 0
  const luminance = relativeLuminance(average)
  const target = relativeLuminance(bg.type === 'image' ? DARK_TARGET.image : DARK_TARGET.color)
  if (luminance <= DARK_VEIL_FROM || luminance <= target) return 0

  let low = 0
  let high = DARK_VEIL_MAX
  for (let step = 0; step < 12; step++) {
    const mid = (low + high) / 2
    if (relativeLuminance(mixHex(average, '#000000', mid)) > target) low = mid
    else high = mid
  }
  const t = clamp((luminance - DARK_VEIL_FROM) / (DARK_VEIL_FULL - DARK_VEIL_FROM), 0, 1)
  return Math.round(high * t * t * (3 - 2 * t) * 100) / 100
}

/** The colour the page averages to as the respondent sees it. */
const seenAverage = (background, dark) => {
  const average = pageBackgroundAverage(background)
  if (!average || !dark) return average
  return mixHex(average, '#000000', pageBackgroundDarkVeil(background))
}

/**
 * Whether the painted page reads as light or dark.
 *
 * @param {object|null} background
 * @param {{ dark?: boolean }} [options]
 * @returns {'light'|'dark'|null}
 */
export function pageBackgroundTone(background, { dark = false } = {}) {
  const seen = seenAverage(background, dark)
  if (!seen) return null
  return relativeLuminance(seen) < TONE_THRESHOLD ? 'dark' : 'light'
}

// The card the questions sit on, in each mode (`bg-white`, and the
// `notion-dark-light` token in dark mode).
const CARD_LIGHT = '#ffffff'
const CARD_DARK = '#2e2e2e'

/**
 * Legibility facts the editor reports and the renderer acts on.
 *
 * Questions always sit on a solid card once a background is painted, so their
 * own contrast never depends on the background. What can still go wrong is the
 * card disappearing into a background of nearly its own colour; the renderer
 * then draws a firmer edge.
 */
export function pageBackgroundLegibility(background, { dark = false } = {}) {
  const seen = seenAverage(background, dark)
  if (!seen) return null
  const card = dark ? CARD_DARK : CARD_LIGHT
  const cardContrast = contrastRatio(seen, card)
  return {
    tone: relativeLuminance(seen) < TONE_THRESHOLD ? 'dark' : 'light',
    cardContrast: Math.round(cardContrast * 100) / 100,
    // Below this the card's soft shadow is all that separates it.
    cardBlends: cardContrast < 1.12,
  }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

/**
 * Inline style for the full-bleed layer behind the form: the colour or
 * gradient itself, or a photo's placeholder colour under its `<img>`.
 */
export function pageBackgroundLayerStyle(background) {
  const bg = normalizePageBackground(background)
  if (!bg) return null
  if (bg.type === 'color') return { backgroundColor: bg.color }
  if (bg.type === 'gradient') {
    return {
      backgroundColor: mixHex(bg.from, bg.to, 0.5),
      backgroundImage: `linear-gradient(${bg.angle}deg, ${bg.from}, ${bg.to})`,
    }
  }
  return { backgroundColor: bg.color }
}

/** Width of the small rendition generated at upload, in CSS pixels. */
export const PAGE_BACKGROUND_SMALL_WIDTH = 1080
/** Width of the large rendition generated at upload. */
export const PAGE_BACKGROUND_LARGE_WIDTH = 2560
export const PAGE_BACKGROUND_SIZES = '(max-width: 768px) 60vw, 100vw'

/**
 * `<img>` attributes for a photo background. The small rendition only exists
 * for photos uploaded through the editor, which makes both; a pasted URL is a
 * single source.
 *
 * `sizes` undersells the slot on phones on purpose: a full-bleed photo behind
 * a card, usually under an overlay, never needs 1170 device pixels of detail,
 * and the honest `100vw` would send every 3x phone the 2560px rendition.
 */
export function pageBackgroundImageAttrs(background) {
  const bg = normalizePageBackground(background)
  if (!bg || bg.type !== 'image') return null
  const attrs = {
    src: bg.image_small || bg.image,
    style: {
      objectPosition: `${bg.focal_point.x}% ${bg.focal_point.y}%`,
      filter: brightnessFilter(bg.brightness),
    },
  }
  if (bg.image_small) {
    attrs.srcset = `${bg.image_small} ${PAGE_BACKGROUND_SMALL_WIDTH}w, ${bg.image} ${PAGE_BACKGROUND_LARGE_WIDTH}w`
    attrs.sizes = PAGE_BACKGROUND_SIZES
  }
  return attrs
}

/**
 * The background a rendered form paints behind itself, or `null`. A form with
 * a transparent background paints none, since it shows the page it is
 * embedded in, and in the focused layout a cover photo already is the
 * background.
 */
export function formPageBackground(form) {
  if (!form || typeof form !== 'object' || form.transparent_background) return null
  if (!form.document_template && form.presentation_style === 'focused' && form.cover_picture) return null
  return normalizePageBackground(form.settings?.page_background)
}

/**
 * The ring around the card the questions sit on: Formy's hairline, or a
 * firmer edge when the background is nearly the card's own colour.
 */
export function pageBackgroundCardRing(background) {
  const legibility = pageBackgroundLegibility(background)
  return legibility?.cardBlends ? 'ring-neutral-950/15' : 'ring-neutral-950/5'
}

/**
 * The ground under the notices above a form (a draft an emailed link
 * reopened, a payment left unfinished). They are translucent alerts, legible
 * on Formy's own page and lost on a photo or a strong colour, so whenever
 * something is painted behind them they sit on the card's surface. `cover` is
 * a focused form's cover photo, which is its background there.
 */
export function pageBackgroundNoticeSurface(background, { cover = false } = {}) {
  if (!cover && !normalizePageBackground(background)) return ''
  return [
    'rounded-xl p-1',
    'bg-white/95 dark:bg-notion-dark-light/95 backdrop-blur-sm',
    `ring-1 ${pageBackgroundCardRing(background)} dark:ring-white/10`,
    'shadow-lg dark:shadow-none',
  ].join(' ')
}

/** The black veil over a photo, or `null`. */
export function pageBackgroundOverlayColor(background) {
  const bg = normalizePageBackground(background)
  if (!bg || bg.type !== 'image' || bg.overlay <= 0) return null
  return `rgba(0, 0, 0, ${(bg.overlay / 100).toFixed(2)})`
}

// ---------------------------------------------------------------------------
// PDF paper
// ---------------------------------------------------------------------------

/**
 * The least of a background that reaches the printed page. A full-strength
 * navy page would make black ink unreadable and empty a printer cartridge; at
 * 14% it is a tint that still says "this is ours".
 */
export const PDF_PAPER_TINT = 0.14

/**
 * How light the paper stays when more of the colour fits: black ink keeps
 * 18:1 on it, so a pale page prints as it looks instead of fading to white.
 */
export const PDF_PAPER_MIN_LUMINANCE = 0.85

const paperTint = (color) => {
  if (relativeLuminance(mixHex('#ffffff', color, PDF_PAPER_TINT)) < PDF_PAPER_MIN_LUMINANCE) {
    return mixHex('#ffffff', color, PDF_PAPER_TINT)
  }
  let low = PDF_PAPER_TINT
  let high = 1
  for (let i = 0; i < 16; i += 1) {
    const mid = (low + high) / 2
    if (relativeLuminance(mixHex('#ffffff', color, mid)) >= PDF_PAPER_MIN_LUMINANCE) low = mid
    else high = mid
  }
  return mixHex('#ffffff', color, low)
}

/**
 * The printed page's paper, when the form asked for one that matches its page
 * background (a letterhead, when there is one, is the paper instead). A photo
 * is never printed, since it would fight every answer on the page; its paper
 * is a tint of the photo's average colour.
 *
 * @returns {null|{ color: string, image: string|null }}
 */
export function pdfPaperFromBackground(background) {
  const bg = normalizePageBackground(background)
  if (!bg) return null
  if (bg.type === 'color' || bg.type === 'image') return { color: paperTint(bg.color), image: null }
  const from = paperTint(bg.from)
  const to = paperTint(bg.to)
  return {
    color: mixHex(from, to, 0.5),
    image: `linear-gradient(${bg.angle}deg, ${from}, ${to})`,
  }
}

// ---------------------------------------------------------------------------
// Upload helpers (pure; the editor feeds them canvas pixels)
// ---------------------------------------------------------------------------

/**
 * Average colour of RGBA pixel data, ignoring transparent pixels.
 *
 * @param {{ data: ArrayLike<number> }} imageData
 * @returns {string} `#rrggbb`
 */
export function averageColor(imageData) {
  const data = imageData?.data
  if (!data || !data.length) return '#d4d4d4'
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  for (let i = 0; i + 3 < data.length; i += 4) {
    const a = data[i + 3] / 255
    if (a < 0.05) continue
    r += data[i] * a + 255 * (1 - a)
    g += data[i + 1] * a + 255 * (1 - a)
    b += data[i + 2] * a + 255 * (1 - a)
    n += 1
  }
  if (!n) return '#d4d4d4'
  return rgbToHex([r / n, g / n, b / n])
}
