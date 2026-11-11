/**
 * The PDF letterhead ("נייר מכתבים"): the organisation's own paper, printed on
 * every page of a form's PDF, the signature-record page included.
 *
 * Stored as `form.pdf_settings.letterhead`, and as `letterhead` in a workspace
 * brand (see `workspace-brand.js`). Two kinds:
 *
 *   Artwork: the organisation's existing A4 letterhead as one image, drawn
 *   full-page behind the content. `margin_*` (mm) keep the form clear of its
 *   header, footer and side bands; the editor measures them at upload.
 *
 *     { mode: 'artwork', image, source: 'image'|'pdf',
 *       margin_top, margin_bottom, margin_side }
 *
 *   Composed: a header and footer built from parts, for an organisation that
 *   has no artwork. The logo is the form's own (or the workspace brand's).
 *
 *     { mode: 'composed', logo: bool, name, contact, rule: bool,
 *       align: 'start'|'center'|'end' }
 *
 * Mirrored in PHP by `App\Service\Forms\FormBrand::normalizeLetterhead`;
 * `client/test/fixtures/workspace-brand-vectors.json` keeps the two in step.
 */
import { normalizeImageUrl, toFiniteNumber } from './page-background.js'

export const LETTERHEAD_MODES = ['artwork', 'composed']
export const LETTERHEAD_ALIGNS = ['start', 'center', 'end']
export const LETTERHEAD_SOURCES = ['image', 'pdf']

export const LETTERHEAD_MARGIN_MIN = 10
export const LETTERHEAD_MARGIN_MAX = 90
export const LETTERHEAD_SIDE_MIN = 10
export const LETTERHEAD_SIDE_MAX = 60

export const LETTERHEAD_NAME_MAX = 120
export const LETTERHEAD_CONTACT_MAX = 240

/** The page's own padding without a letterhead (`--pdf-page-padding-block`). */
export const PDF_PAGE_PADDING_MM = 18
/** Artwork margins before the editor has measured anything. */
export const DEFAULT_ARTWORK_MARGINS = Object.freeze({ top: 40, bottom: 30, side: 18 })
/** Room a composed header and footer take, measured from the sheet's edge. */
export const COMPOSED_HEADER_MARGIN_MM = 34
export const COMPOSED_FOOTER_MARGIN_MM = 24

/** The A4 sheet, in millimetres. */
export const A4_MM = Object.freeze({ width: 210, height: 297 })

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback)

/**
 * A single printable line: trimmed, inner whitespace collapsed, control
 * characters dropped, cut at `max` characters (code points, so a Hebrew or
 * emoji character is never split in half).
 */
export function letterheadText(value, max) {
  if (typeof value !== 'string') return ''
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return Array.from(text).slice(0, max).join('').trim()
}

const margin = (value, fallback, min = LETTERHEAD_MARGIN_MIN, max = LETTERHEAD_MARGIN_MAX) =>
  Math.round(clamp(toFiniteNumber(value, fallback), min, max))

/**
 * @param {unknown} value Raw `pdf_settings.letterhead`.
 * @returns {null|object} The letterhead, or `null` when there is none.
 */
export function normalizeLetterhead(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null

  if (value.mode === 'artwork') {
    const image = normalizeImageUrl(value.image)
    if (!image) return null
    return {
      mode: 'artwork',
      image,
      source: oneOf(value.source, LETTERHEAD_SOURCES, 'image'),
      margin_top: margin(value.margin_top, DEFAULT_ARTWORK_MARGINS.top),
      margin_bottom: margin(value.margin_bottom, DEFAULT_ARTWORK_MARGINS.bottom),
      margin_side: margin(value.margin_side, DEFAULT_ARTWORK_MARGINS.side, LETTERHEAD_SIDE_MIN, LETTERHEAD_SIDE_MAX),
    }
  }

  if (value.mode === 'composed') {
    return {
      mode: 'composed',
      logo: value.logo !== false,
      name: letterheadText(value.name, LETTERHEAD_NAME_MAX),
      contact: letterheadText(value.contact, LETTERHEAD_CONTACT_MAX),
      rule: value.rule !== false,
      align: oneOf(value.align, LETTERHEAD_ALIGNS, 'start'),
    }
  }

  return null
}

/**
 * What a renderer prints for a form, or `null` for no letterhead.
 *
 * A composed letterhead with nothing to show (no name, no contact line, and no
 * logo to put in it) prints nothing at all rather than an empty band.
 *
 * @param {object} form Form with any workspace brand already applied.
 * @param {{ logo?: string }} [options] `logo` is the sanitised form logo.
 */
export function pdfLetterhead(form, { logo = '' } = {}) {
  const letterhead = normalizeLetterhead(form?.pdf_settings?.letterhead)
  if (!letterhead) return null

  if (letterhead.mode === 'artwork') {
    return {
      mode: 'artwork',
      image: letterhead.image,
      marginTop: letterhead.margin_top,
      marginBottom: letterhead.margin_bottom,
      marginSide: letterhead.margin_side,
    }
  }

  const headerLogo = letterhead.logo && logo ? logo : ''
  const hasHeader = Boolean(headerLogo || letterhead.name)
  const hasFooter = Boolean(letterhead.contact)
  if (!hasHeader && !hasFooter) return null

  return {
    mode: 'composed',
    logo: headerLogo,
    name: letterhead.name,
    contact: letterhead.contact,
    rule: letterhead.rule,
    align: letterhead.align,
    hasHeader,
    hasFooter,
    marginTop: hasHeader ? COMPOSED_HEADER_MARGIN_MM : PDF_PAGE_PADDING_MM,
    marginBottom: hasFooter ? COMPOSED_FOOTER_MARGIN_MM : PDF_PAGE_PADDING_MM,
    marginSide: PDF_PAGE_PADDING_MM,
  }
}

/**
 * How much of a sheet's height the content may use, relative to a page with
 * no letterhead. The first-guess paginator scales its weight budget by this;
 * the measured pass then corrects it against the real layout.
 */
export function letterheadContentRatio(letterhead) {
  if (!letterhead) return 1
  const usable = A4_MM.height - letterhead.marginTop - letterhead.marginBottom
  const base = A4_MM.height - 2 * PDF_PAGE_PADDING_MM
  return clamp(usable / base, 0.4, 1)
}

/**
 * CSS declarations for a `.pdf-page` carrying the letterhead and/or paper,
 * as one `style` attribute string. Both renderers use it, so they cannot
 * disagree about margins or where the artwork sits.
 *
 * @param {object|null} letterhead from `pdfLetterhead`
 * @param {object|null} paper from `pdfPaperFromBackground`
 * @param {(url: string) => string} cssUrl
 */
export function pdfPageSurfaceStyle(letterhead, paper, cssUrl) {
  const declarations = []
  if (letterhead) {
    declarations.push(
      `--pdf-page-padding-top:${letterhead.marginTop}mm`,
      `--pdf-page-padding-bottom:${letterhead.marginBottom}mm`,
      `--pdf-page-padding-inline:${letterhead.marginSide}mm`,
    )
    if (letterhead.mode === 'artwork') {
      // `repeat-y` at exactly one sheet tall: a page whose content overflows
      // onto a second sheet still gets the artwork on that sheet, aligned.
      declarations.push(
        `background-image:${cssUrl(letterhead.image)}`,
        `background-size:${A4_MM.width}mm ${A4_MM.height}mm`,
        'background-repeat:repeat-y',
        'background-position:top center',
      )
    }
    return declarations.join(';')
  }
  if (paper) {
    declarations.push(`background-color:${paper.color}`)
    if (paper.image) declarations.push(`background-image:${paper.image}`)
  }
  return declarations.join(';')
}

// ---------------------------------------------------------------------------
// Measuring uploaded artwork
// ---------------------------------------------------------------------------

const INK_DISTANCE = 30
const INK_SHARE = 0.004
// A column belongs to a side band only when a fair share of its height is ink,
// so a line drawn across the sheet does not read as a band down each side.
const SIDE_INK_SHARE = 0.03
// A row inked across most of the sheet is a rule.
const RULE_SHARE = 0.5
const RULE_REACH_MM = 20
const GAP_MM = 6
const LEAD_MM = 30
const CLEARANCE_MM = 6

const median = (values) => {
  if (!values.length) return 255
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/**
 * How deep a band reaches from an edge, in rows (or columns) of `values`, the
 * share of ink in each. A band has to begin within `lead` of its edge, and it
 * ends at the first clear `gap`, so a seal or watermark in the middle of the
 * sheet is neither a band of its own nor a reason to stretch one. A rule
 * within `reach` past that gap still belongs to the band: the line above a
 * footer's contact details often stands well clear of them.
 */
function bandDepth(values, { gap, lead, limit, from, step, threshold, reach = 0 }) {
  const share = n => values[from + n * step]
  let last = -1
  for (let n = 0; n < limit; n++) {
    if (share(n) > threshold) {
      last = n
      continue
    }
    if (last < 0 ? n < lead : n - last < gap) continue
    if (last < 0) break

    let rule = -1
    for (let m = n + 1; m < Math.min(limit, n + reach); m++) {
      if (share(m) >= RULE_SHARE) {
        rule = m
        break
      }
    }
    if (rule < 0) break
    last = rule
    n = rule
  }
  return last + 1
}

/**
 * Find the bands of an A4 letterhead and the margins that keep content clear
 * of them. Pure, so it can be tested without a canvas: the editor hands it the
 * pixels of the artwork drawn on an A4-shaped canvas.
 *
 * The paper colour is the median of a sample of the whole sheet, which is
 * mostly paper, so a tinted paper is not mistaken for ink, nor is a large seal
 * in the middle mistaken for the paper. Side bands are found first, in the middle of the
 * sheet where no header or footer reaches, and left out when the rows are
 * read; otherwise a stripe down one side would put ink in every row and the
 * header would never end.
 *
 * @param {{ data: ArrayLike<number>, width: number, height: number }} imageData
 * @returns {{ margin_top: number, margin_bottom: number, margin_side: number,
 *   bands: { top: number, bottom: number, left: number, right: number } }}
 *   `bands` in millimetres, as drawn on the sheet.
 */
export function detectLetterheadMargins(imageData) {
  const { data, width, height } = imageData || {}
  if (!data || !width || !height) {
    return {
      margin_top: DEFAULT_ARTWORK_MARGINS.top,
      margin_bottom: DEFAULT_ARTWORK_MARGINS.bottom,
      margin_side: DEFAULT_ARTWORK_MARGINS.side,
      bands: { top: 0, bottom: 0, left: 0, right: 0 },
    }
  }

  const mmPerRow = A4_MM.height / height
  const mmPerCol = A4_MM.width / width

  const reds = []
  const greens = []
  const blues = []
  for (let y = 0; y < height; y += Math.max(1, Math.floor(height / 100))) {
    for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 70))) {
      const i = (y * width + x) * 4
      const a = data[i + 3] / 255
      reds.push(data[i] * a + 255 * (1 - a))
      greens.push(data[i + 1] * a + 255 * (1 - a))
      blues.push(data[i + 2] * a + 255 * (1 - a))
    }
  }
  const paper = [median(reds), median(greens), median(blues)]

  const ink = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const a = data[i + 3] / 255
      if (a < 0.1) continue
      const r = data[i] * a + 255 * (1 - a)
      const g = data[i + 1] * a + 255 * (1 - a)
      const b = data[i + 2] * a + 255 * (1 - a)
      if (Math.max(Math.abs(r - paper[0]), Math.abs(g - paper[1]), Math.abs(b - paper[2])) > INK_DISTANCE) {
        ink[y * width + x] = 1
      }
    }
  }

  const columnShares = (y0, y1) => {
    const shares = new Float32Array(width)
    const rows = Math.max(1, y1 - y0)
    for (let x = 0; x < width; x++) {
      let count = 0
      for (let y = y0; y < y1; y++) count += ink[y * width + x]
      shares[x] = count / rows
    }
    return shares
  }
  const rowShares = (x0, x1) => {
    const shares = new Float32Array(height)
    const cols = Math.max(1, x1 - x0)
    for (let y = 0; y < height; y++) {
      let count = 0
      for (let x = x0; x < x1; x++) count += ink[y * width + x]
      shares[y] = count / cols
    }
    return shares
  }

  const cols = {
    gap: Math.max(1, Math.ceil(GAP_MM / mmPerCol)),
    lead: Math.max(1, Math.ceil(LEAD_MM / mmPerCol)),
    limit: Math.floor(width * 0.3),
    threshold: SIDE_INK_SHARE,
  }
  const rows = {
    gap: Math.max(1, Math.ceil(GAP_MM / mmPerRow)),
    lead: Math.max(1, Math.ceil(LEAD_MM / mmPerRow)),
    limit: Math.floor(height * 0.45),
    threshold: INK_SHARE,
    reach: Math.ceil(RULE_REACH_MM / mmPerRow),
  }
  const sides = (shares) => ({
    left: bandDepth(shares, { ...cols, from: 0, step: 1 }),
    right: bandDepth(shares, { ...cols, from: width - 1, step: -1 }),
  })

  const middle = sides(columnShares(Math.floor(height * 0.4), Math.ceil(height * 0.6)))
  const rowInk = rowShares(middle.left, Math.max(middle.left + 1, width - middle.right))
  const topRows = bandDepth(rowInk, { ...rows, from: 0, step: 1 })
  const bottomRows = bandDepth(rowInk, { ...rows, from: height - 1, step: -1 })

  // The side bands again, over everything between the header and the footer.
  const y0 = Math.min(height - 1, topRows)
  const between = sides(columnShares(y0, Math.max(y0 + 1, height - bottomRows)))
  const leftMm = Math.max(middle.left, between.left) * mmPerCol
  const rightMm = Math.max(middle.right, between.right) * mmPerCol
  const topMm = topRows * mmPerRow
  const bottomMm = bottomRows * mmPerRow

  const fit = (bandMm, min, max) => (bandMm > 0
    ? Math.round(clamp(Math.ceil(bandMm + CLEARANCE_MM), min, max))
    : min)

  return {
    margin_top: fit(topMm, PDF_PAGE_PADDING_MM, LETTERHEAD_MARGIN_MAX),
    margin_bottom: fit(bottomMm, PDF_PAGE_PADDING_MM, LETTERHEAD_MARGIN_MAX),
    margin_side: fit(Math.max(leftMm, rightMm), PDF_PAGE_PADDING_MM, LETTERHEAD_SIDE_MAX),
    bands: {
      top: Math.round(topMm),
      bottom: Math.round(bottomMm),
      left: Math.round(leftMm),
      right: Math.round(rightMm),
    },
  }
}
