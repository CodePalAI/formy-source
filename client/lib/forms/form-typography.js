/**
 * Form typography — the owner's text size and font, resolved once for every
 * surface that draws a form: the public fill page, the editor preview, the
 * template gallery and the printable PDF.
 *
 * **Text size** is a four-step scale, not a pixel value. A business owner
 * asking for "bigger letters" wants the whole form to read larger — titles,
 * questions, answers and help text together — not to tune each one. The form
 * renderer sizes text through the `--text-*` tokens (Tailwind's `text-*`
 * utilities resolve to them), so re-pointing those tokens on the form's root
 * scales every piece of text in the form and nothing outside it. Spacing is
 * left alone on purpose: it is what keeps a larger form from turning into a
 * zoomed one. `md` is the default and emits nothing at all, so a form that
 * never chose a size renders exactly as it did before the setting existed.
 *
 * **Font** is a short, curated list of faces with complete Hebrew. Rubik is the
 * product's own face and the default (stored as `null`, which every existing
 * form already holds). Every curated face is self-hosted in `css/fonts.css` as
 * per-script `unicode-range` subsets, so nothing is fetched until a page draws
 * the face, and then only the subsets it draws. A legacy free-text family
 * saved before the list existed keeps loading the way it always did.
 */

export const FORM_TEXT_SIZES = ['sm', 'md', 'lg', 'xl']
export const DEFAULT_FORM_TEXT_SIZE = 'md'

/** Multiplier on every `--text-*` token, per step. Keep in sync with the API's `Form::TEXT_SIZES`. */
export const FORM_TEXT_SCALE = Object.freeze({
  sm: 0.9,
  md: 1,
  lg: 1.15,
  xl: 1.3,
})

/**
 * @param {unknown} value
 * @returns {'sm'|'md'|'lg'|'xl'}
 */
export function normalizeFormTextSize(value) {
  return FORM_TEXT_SIZES.includes(value) ? value : DEFAULT_FORM_TEXT_SIZE
}

/**
 * Inline custom properties for the form root. Empty for the default size, so
 * default markup is identical to the markup before this setting existed.
 *
 * @param {object|null|undefined} form
 * @returns {Record<string, string>}
 */
export function formTextSizeStyle(form) {
  const size = normalizeFormTextSize(form?.text_size)
  if (size === DEFAULT_FORM_TEXT_SIZE) return {}

  return { '--form-text-scale': String(FORM_TEXT_SCALE[size]) }
}

/** `data-text-size` for the form root, or undefined (no attribute) at the default. */
export function formTextSizeAttr(form) {
  const size = normalizeFormTextSize(form?.text_size)
  return size === DEFAULT_FORM_TEXT_SIZE ? undefined : size
}

const SANS_FALLBACK = 'Rubik, Heebo, "Segoe UI Hebrew", "Arial Hebrew", system-ui, sans-serif'
const SERIF_FALLBACK = '"David Libre", "Times New Roman", "Arial Hebrew", serif'

/** The weights the form and the PDF draw, as Google Fonts spells them. */
export const PDF_WEIGHTS = '400;500;600;700'

/**
 * The curated list, in the order the picker shows it: sans faces, the rounded
 * one, then the serifs. `value` is what the `font_family` column stores;
 * `null` is the product default. `pdfWeights` overrides the weights the PDF
 * bundles (lib/forms/pdf/pdfFontSpecs.js), for a static face that lacks one of
 * them: Google Fonts, where scripts/fetch-pdf-fonts.mjs downloads them from,
 * fails the whole request for a weight a static family does not have.
 */
export const FORM_FONTS = Object.freeze([
  { value: null, family: 'Rubik', key: 'rubik', style: 'sans' },
  { value: 'Heebo', family: 'Heebo', key: 'heebo', style: 'sans' },
  { value: 'Assistant', family: 'Assistant', key: 'assistant', style: 'sans' },
  { value: 'Noto Sans Hebrew', family: 'Noto Sans Hebrew', key: 'noto', style: 'sans' },
  { value: 'IBM Plex Sans Hebrew', family: 'IBM Plex Sans Hebrew', key: 'plex', style: 'sans' },
  { value: 'Miriam Libre', family: 'Miriam Libre', key: 'miriam', style: 'sans' },
  { value: 'Fredoka', family: 'Fredoka', key: 'fredoka', style: 'rounded' },
  { value: 'Frank Ruhl Libre', family: 'Frank Ruhl Libre', key: 'frank', style: 'serif', serif: true },
  { value: 'David Libre', family: 'David Libre', key: 'david', style: 'serif', serif: true, pdfWeights: '400;500;700' },
  { value: 'Noto Serif Hebrew', family: 'Noto Serif Hebrew', key: 'notoserif', style: 'serif', serif: true },
])

/**
 * @param {unknown} value a `font_family` value
 * @returns {object|null} the curated entry, or null for a legacy family
 */
export function curatedFormFont(value) {
  if (value === null || value === undefined || value === '') return FORM_FONTS[0]
  if (typeof value !== 'string') return null
  const needle = value.trim().toLowerCase()

  return FORM_FONTS.find(font => font.family.toLowerCase() === needle) ?? null
}

/** CSS `font-family` value for a curated font, with a script-appropriate fallback. */
export function curatedFontStack(font) {
  return `"${font.family}", ${font.serif ? SERIF_FALLBACK : SANS_FALLBACK}`
}

/**
 * The `--font-family` value for the form root.
 *
 * `null` for the default keeps the root's own fallback chain in charge, as it
 * always was. A legacy free-text family passes through untouched, exactly as
 * before this list existed.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
export function formFontFamilyValue(value) {
  if (value === null || value === undefined || value === '') return null
  const font = curatedFormFont(value)
  if (!font) return value
  if (font.value === null) return null

  return curatedFontStack(font)
}

/**
 * Stylesheet URL for a legacy free-text family, or null.
 *
 * Curated faces are declared in `css/fonts.css` and need no stylesheet; asking
 * the proxy for one would download a second copy of a font the page has.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
export function formFontStylesheetUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  if (curatedFormFont(value)) return null
  const family = value.replace(/ /g, '+')

  return `/_font-proxy/css?family=${family}:wght@400,500,700,800,900&display=swap`
}

/**
 * The PDF's font, or null to keep the document's own Rubik.
 *
 * Only curated faces reach the PDF. A legacy free-text family never did, may
 * well have no Hebrew, and printing it now would change documents nobody asked
 * to change.
 *
 * The face itself is embedded in the document (lib/forms/pdf/pdfFonts.js), so
 * `family` must name one of the bundled families.
 *
 * @param {unknown} value
 * @returns {{ family: string, stack: string }|null}
 */
export function pdfFormFont(value) {
  const font = curatedFormFont(value)
  if (!font || font.value === null) return null

  return {
    family: font.family,
    stack: curatedFontStack(font).replace(/"/g, "'"),
  }
}
