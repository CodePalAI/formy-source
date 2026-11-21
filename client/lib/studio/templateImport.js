/**
 * Headers from an existing file, and a template described in words.
 *
 * The import sheet takes a PDF, a Word file, an image or a library form; the
 * engine finds the page's header and footer bands, the person confirms or
 * moves their inner edges, and the template then prints those bands as
 * images. Bands here are fractions of the page's height from its top: the
 * header runs from `y0` (the page's top) to its inner edge `y1`, the footer
 * from its inner edge `y0` to `y1` (the page's foot).
 */
import { ACCENTS, FONTS, HEADER_LAYOUTS, LOGO_SIZES, NUMBERINGS, PRESETS, PRESET_KEYS, PRESET_NAMES, QUICK_LINES_MAX } from '~/lib/studio/quickTemplate'

export const IMPORT_MAX_BYTES = 15 * 1024 * 1024
export const IMPORT_ACCEPT = [
  '.pdf', '.doc', '.docx', '.png', '.jpg', '.jpeg',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
].join(',')

/** A band shorter than this is not marked. */
export const BAND_MIN = 0.02
/** The body between the two inner edges, at the least. */
export const BAND_GAP = 0.08
/** How far a header may reach down, and a footer up. */
export const HEADER_MAX = 0.6
export const FOOTER_MIN = 0.4
/** Below this, two fractions are the same: rounding never folds a band that was kept at the least. */
const EPSILON = 1e-6
/** One arrow key's step, and with Shift. */
export const EDGE_STEP = 0.005
export const EDGE_STEP_LARGE = 0.025

/** What a file is to the import: `pdf`, `word` or `image`, else null. */
export function importKind(file) {
  const name = String(file?.name ?? '').toLowerCase()
  const type = String(file?.type ?? '').toLowerCase()
  if (/\.pdf$/.test(name) || type === 'application/pdf') return 'pdf'
  if (/\.docx?$/.test(name) || type === 'application/msword' || type.includes('wordprocessingml')) return 'word'
  if (/\.(png|jpe?g)$/.test(name) || /^image\/(png|jpeg)$/.test(type)) return 'image'
  return null
}

/** Why a file cannot be a source (an i18n key under studio.templates.import), or null. */
export function importFileProblem(file) {
  if (!file) return 'problem_none'
  if (!importKind(file)) return 'problem_type'
  if (Number(file.size) === 0) return 'problem_empty'
  if (Number(file.size) > IMPORT_MAX_BYTES) return 'problem_size'
  return null
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value))
}

function round(value) {
  return Math.round(value * 10000) / 10000
}

/** Whether a band is tall enough to be marked (the least, give or take a rounding). */
export function bandMarked(band) {
  return Boolean(band) && band.y1 - band.y0 >= BAND_MIN - EPSILON
}

/**
 * The engine's analysis as the sheet reads it. Bands are fractions of the
 * page's height; given in points (with `page_size_pt`), they are converted.
 * A band shorter than `BAND_MIN` was not found.
 */
export function normalizeAnalysis(response) {
  const data = response?.analysis ?? response?.source ?? response ?? {}
  const size = data.page_size_pt ?? null
  const heightPt = Number(size?.height ?? size?.h ?? (Array.isArray(size) ? size[1] : null)) || null
  const widthPt = Number(size?.width ?? size?.w ?? (Array.isArray(size) ? size[0] : null)) || null
  const fraction = (value) => {
    const number = Number(value)
    if (!Number.isFinite(number)) return null
    return clamp(number > 1.0001 && heightPt ? number / heightPt : number, 0, 1)
  }
  const band = (raw) => {
    if (!raw || typeof raw !== 'object') return null
    const y0 = fraction(raw.y0)
    const y1 = fraction(raw.y1)
    if (y0 === null || y1 === null || !bandMarked({ y0, y1 })) return null
    const confidence = Number(raw.confidence)
    return { y0, y1, confidence: Number.isFinite(confidence) ? confidence : null }
  }
  const kind = ['pdf', 'word', 'image'].includes(data.kind) ? data.kind : 'pdf'
  const width = Number(data.width ?? data.page_width) || widthPt || 595
  const height = Number(data.height ?? data.page_height) || heightPt || 842
  return {
    sourceId: data.source_id === undefined || data.source_id === null ? null : String(data.source_id),
    name: String(data.name ?? data.file_name ?? data.title ?? '').trim(),
    kind,
    page: Math.max(1, Math.floor(Number(data.page) || 1)),
    pageCount: Math.max(1, Math.floor(Number(data.page_count) || 1)),
    pageUrl: data.page_url ?? data.page_image_url ?? data.url ?? null,
    width,
    height,
    header: band(data.header),
    footer: band(data.footer),
    // The engine's word on an image: one strip (a banner) or a page with its own bands
    banner: typeof data.banner === 'boolean' ? data.banner : null,
    candidates: removalCandidates(data),
  }
}

/**
 * What the engine would take out of the page, before anything is cut: the
 * source's own page number, form code, version date or title, each with its
 * place on the page (fractions from the top-left).
 */
function removalCandidates(data) {
  const raw = data.removal_candidates ?? data.candidates ?? []
  return (Array.isArray(raw) ? raw : [])
    .map((entry) => {
      const box = entry?.page_box ?? entry?.box ?? null
      const y = Number(box?.y)
      const h = Number(box?.h)
      if (!REMOVED_KINDS.includes(entry?.kind) || !Number.isFinite(y) || !Number.isFinite(h)) return null
      return { kind: entry.kind, text: typeof entry.text === 'string' ? entry.text : '', middle: y + h / 2 }
    })
    .filter(Boolean)
}

/** The kinds the engine would take out of a band as it is now marked: those whose place sits inside it. */
export function candidatesIn(analysis, bands, which) {
  if (!bandInUse(bands, which)) return []
  const band = bands[which]
  const kinds = (analysis?.candidates ?? []).filter(entry => entry.middle >= band.y0 && entry.middle <= band.y1).map(entry => entry.kind)
  return removedKinds(kinds)
}

/**
 * Whether the source is one band, whole: an image the engine read as a
 * strip (a banner, a letterhead) rather than as a page. A page-shaped image
 * is read like a scan, both bands found on it.
 */
export function wholeBand(analysis) {
  if (typeof analysis?.banner === 'boolean') return analysis.banner
  return analysis?.kind === 'image'
    && Boolean(analysis.header) && analysis.header.y0 <= 0.01 && analysis.header.y1 >= 0.99
    && !analysis.footer
}

/**
 * The bands the sheet starts with: each one found is in use at the engine's
 * edge; one not found is folded against its edge of the page, unused, ready
 * to be dragged open. A strip is one band, the header unless said otherwise.
 */
export function initialBands(analysis) {
  return {
    header: analysis?.header
      ? { use: true, y0: analysis.header.y0, y1: analysis.header.y1, found: true }
      : { use: false, y0: 0, y1: 0, found: false },
    footer: analysis?.footer
      ? { use: true, y0: analysis.footer.y0, y1: analysis.footer.y1, found: true }
      : { use: false, y0: 1, y1: 1, found: false },
    imageRole: 'header',
  }
}

/**
 * A band's inner edge moved to `edge`: kept inside its half of the page and
 * clear of the other band. A folded band dragged open past `BAND_MIN` is put
 * to use, once; a switch turned off later stays off.
 */
export function moveEdge(bands, which, edge) {
  const next = { header: { ...bands.header }, footer: { ...bands.footer }, imageRole: bands.imageRole }
  if (which === 'header') {
    const high = Math.min(HEADER_MAX, next.footer.y0 - (bandMarked(next.footer) ? BAND_GAP : 0))
    next.header.y1 = round(clamp(edge, next.header.y0, Math.max(next.header.y0, high)))
    if (!next.header.found && !next.header.opened && bandMarked(next.header)) {
      next.header.use = true
      next.header.opened = true
    }
  } else {
    const low = Math.max(FOOTER_MIN, next.header.y1 + (bandMarked(next.header) ? BAND_GAP : 0))
    next.footer.y0 = round(clamp(edge, Math.min(next.footer.y1, low), next.footer.y1))
    if (!next.footer.found && !next.footer.opened && bandMarked(next.footer)) {
      next.footer.use = true
      next.footer.opened = true
    }
  }
  return next
}

/**
 * A band's outer edge moved to `edge`: the header's top, the footer's foot,
 * kept at least `BAND_MIN` from its inner edge. Moving it in leaves out what
 * the page prints at its very edge (a scan's page number).
 */
export function moveOuterEdge(bands, which, edge) {
  const next = { header: { ...bands.header }, footer: { ...bands.footer }, imageRole: bands.imageRole }
  // Rounded away from the inner edge, so the band never ends up a hair under the least
  if (which === 'header') next.header.y0 = Math.floor(clamp(edge, 0, Math.max(0, next.header.y1 - BAND_MIN)) * 10000) / 10000
  else next.footer.y1 = Math.ceil(clamp(edge, Math.min(1, next.footer.y0 + BAND_MIN), 1) * 10000) / 10000
  return next
}

/** A band's outer edge: the header's top, the footer's foot. */
export function outerEdge(bands, which) {
  return which === 'header' ? bands.header.y0 : bands.footer.y1
}

/** A band's inner edge: the header's foot, the footer's top. */
export function innerEdge(bands, which) {
  return which === 'header' ? bands.header.y1 : bands.footer.y0
}

/** Whether a band is marked and in use. */
export function bandInUse(bands, which) {
  const band = bands?.[which]
  return Boolean(band?.use) && bandMarked(band)
}

/**
 * What the crop is asked for: the bands in use (a strip whole, as the header
 * or the footer), or null for a band left out.
 */
export function cropBands(analysis, bands) {
  if (wholeBand(analysis)) {
    const whole = { y0: 0, y1: 1 }
    return bands.imageRole === 'footer' ? { header: null, footer: whole } : { header: whole, footer: null }
  }
  const pick = which => (bandInUse(bands, which) ? { y0: round(bands[which].y0), y1: round(bands[which].y1) } : null)
  return { header: pick('header'), footer: pick('footer') }
}

/** What the engine may take out of a band: the source's own numbers, and a library form's own title. */
export const REMOVED_KINDS = ['page_number', 'form_code', 'version_date', 'title']

/**
 * The crop's answer, `{ header: { asset_id, url, removed } }` or flat
 * `header_image_asset_id`, as `{ header, footer }`; `removed` is what the
 * engine took out of the band (the source's own page number, form code,
 * version date, or a library form's title), by kind.
 */
export function normalizeCrop(response) {
  const data = response?.crop ?? response ?? {}
  const one = (which) => {
    const nested = data[which]
    const id = nested?.asset_id ?? data[`${which}_image_asset_id`] ?? null
    const url = nested?.url ?? data[`${which}_image_url`] ?? null
    const entries = Array.isArray(nested?.removed) ? nested.removed : Array.isArray(data[`${which}_removed`]) ? data[`${which}_removed`] : []
    // Each item as it came, its words kept (a form code's prefix is read from them)
    const removedItems = entries
      .map(entry => (typeof entry === 'string' ? { kind: entry, text: '' } : { kind: entry?.kind, text: typeof entry?.text === 'string' ? entry.text : '' }))
      .filter(entry => REMOVED_KINDS.includes(entry.kind))
    const removed = removedItems.map(entry => entry.kind)
    return id ? { assetId: String(id), url, removed: [...new Set(removed)], removedItems } : null
  }
  return { header: one('header'), footer: one('footer') }
}

/**
 * The organisation's own form-number prefix ("בל/", "BL/", "טופס/") read off
 * a form code the engine took out, or ''.
 */
export function sourcePrefix(items = []) {
  for (const item of Array.isArray(items) ? items : []) {
    if (item?.kind !== 'form_code') continue
    const match = String(item.text ?? '').match(/^\s*([^\d\s_()]{1,8}\s*\/)/)
    if (match) return match[1].replace(/\s+/g, '')
  }
  return ''
}

/**
 * The prefix a cut fills in: the source's own, so its form number still
 * reads as the organisation writes it, only where the template has none.
 * Null leaves the field as it is.
 */
export function prefixAfterCut(current, items) {
  if (String(current ?? '').trim()) return null
  return sourcePrefix(items) || null
}

/** «השארה כמו בקובץ»: the prefix as it was before the cut filled it in, while it is still the one filled in; else null. */
export function prefixAfterKeep(current, fill) {
  if (!fill || current !== fill.value) return null
  return fill.before
}

/** What was taken out of a band, in a fixed order (page number, form code, version date, title). */
export function removedKinds(removed = []) {
  return REMOVED_KINDS.filter(kind => removed.includes(kind))
}

/**
 * A band put back as it is in its file prints the file's own numbers again:
 * which of the template's own, among those switched on, would print a second time.
 */
export function numbersKeptInBand(removed = [], fields = {}) {
  const kinds = removedKinds(removed)
  return {
    pageNumbers: kinds.includes('page_number') && Boolean(fields.page_numbers),
    formNumber: (kinds.includes('form_code') || kinds.includes('version_date')) && Boolean(fields.form_number),
  }
}

// --- Described in words -----------------------------------------------------------

/** The fields a description may set: the text and the look, never a logo or an image. */
export const DESCRIBE_KEYS = [
  'org_name_he', 'lines', 'footer_he', 'declaration_he', 'form_code_prefix',
  'header_layout', 'logo_size', 'accent', 'font', 'numbering', 'section_boxes',
  'receipt_stamp', 'scan_box', 'applicant_signature', 'page_numbers', 'form_number', 'gender_note',
]

const BOOLEAN_KEYS = ['section_boxes', 'receipt_stamp', 'scan_box', 'applicant_signature', 'page_numbers', 'form_number', 'gender_note']
const TEXT_KEYS = ['org_name_he', 'footer_he', 'declaration_he', 'form_code_prefix']

/**
 * Words about the look ("בסגנון מודרני ובלי צבע"), which belong to the style
 * and the colour, never in a name, a line or the footer's text.
 */
const LOOK_WORDS = /סגנון|בלי צבע|ללא צבע|בצבע|גופן|עיצוב/

export function looksLikeStyleWords(text) {
  return LOOK_WORDS.test(String(text ?? ''))
}
const TEXT_LIMITS = { org_name_he: 120, footer_he: 200, declaration_he: 2000, form_code_prefix: 20 }

/** One described value made valid, or undefined when it is not one the builder can take. */
function describedValue(key, value) {
  if (TEXT_KEYS.includes(key)) {
    if (typeof value !== 'string' || looksLikeStyleWords(value)) return undefined
    return value.trim().slice(0, TEXT_LIMITS[key])
  }
  if (key === 'lines') {
    if (!Array.isArray(value)) return undefined
    const given = value.map(line => String(line ?? '').trim()).filter(Boolean)
    const kept = given.filter(line => !looksLikeStyleWords(line))
    // Lines that were all about the look leave the lines as they are
    if (given.length && !kept.length) return undefined
    return kept.slice(0, QUICK_LINES_MAX)
  }
  if (BOOLEAN_KEYS.includes(key)) return typeof value === 'boolean' ? value : undefined
  if (key === 'header_layout') return HEADER_LAYOUTS.includes(value) ? value : undefined
  if (key === 'logo_size') return LOGO_SIZES.includes(value) ? value : undefined
  if (key === 'font') return FONTS.includes(value) ? value : undefined
  if (key === 'numbering') return NUMBERINGS.includes(value) ? value : undefined
  if (key === 'accent') {
    if (value === null) return null
    const hex = typeof value === 'string' ? value.toLowerCase() : ''
    return ACCENTS.some(swatch => swatch.value === hex) ? hex : undefined
  }
  return undefined
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * The description's patch, kept to what the builder can take and to what
 * actually changes: unknown keys, a logo, an image or a value outside the
 * lists are left out.
 */
export function describedPatch(raw, fields = {}) {
  const source = raw?.fields ?? raw?.patch ?? raw ?? {}
  const patch = {}
  DESCRIBE_KEYS.forEach((key) => {
    if (!(key in source)) return
    const value = describedValue(key, source[key])
    if (value === undefined) return
    const before = key === 'lines'
      ? (fields.lines ?? []).map(line => String(line ?? '').trim()).filter(Boolean)
      : fields[key]
    if (!same(value, before)) patch[key] = value
  })
  return patch
}

const LOOK_KEYS = ['header_layout', 'logo_size', 'accent', 'font', 'numbering', 'section_boxes']

function cleanLines(lines) {
  return (Array.isArray(lines) ? lines : []).map(line => String(line ?? '').trim()).filter(Boolean)
}

/**
 * A description's whole answer over the fields: its style first (`preset`,
 * outside `fields`), then its patch. `applied` is every field it changes,
 * with its new value (what one «ביטול» puts back); `changes` names them for
 * the line, the style as one item.
 */
export function describedOutcome(raw, fields = {}) {
  const preset = PRESET_NAMES.includes(raw?.preset) ? raw.preset : null
  const base = preset ? { ...fields, ...PRESETS[preset], preset } : { ...fields }
  const patch = describedPatch(raw, base)
  const next = { ...base, ...patch }
  const applied = {}
  ;[...new Set(['preset', ...DESCRIBE_KEYS, ...PRESET_KEYS])].forEach((key) => {
    const now = key === 'lines' ? cleanLines(fields.lines) : fields[key]
    const then = key === 'lines' ? cleanLines(next.lines) : next[key]
    if (!same(now, then) && !(key === 'preset' && then === undefined)) applied[key] = then
  })
  const styled = Boolean(preset) && PRESET_KEYS.some(key => !same(fields[key], PRESETS[preset][key]))
  return { preset, applied, changes: [...(styled ? [{ key: 'preset', preset }] : []), ...describedChanges(patch)] }
}

/**
 * What a patch changed, as the change line names it: `{ key, count? }` per
 * item, in the page's order (the letterhead, its lines, the look, the
 * declaration, the footer). Keys are under studio.templates.builder.describe.changed.
 */
export function describedChanges(patch = {}) {
  const changes = []
  const has = key => key in patch
  if (has('org_name_he')) changes.push({ key: 'org' })
  if (has('lines')) changes.push({ key: patch.lines.length ? 'lines' : 'lines_none', count: patch.lines.length })
  if (has('receipt_stamp')) changes.push({ key: 'receipt_stamp' })
  if (has('scan_box')) changes.push({ key: 'scan_box' })
  if (LOOK_KEYS.some(has)) changes.push({ key: 'look' })
  if (has('declaration_he')) changes.push({ key: 'declaration' })
  if (has('applicant_signature')) changes.push({ key: 'signature' })
  if (has('footer_he')) changes.push({ key: 'footer_text' })
  if (has('page_numbers')) changes.push({ key: 'page_numbers' })
  if (has('form_number') || has('form_code_prefix')) changes.push({ key: 'form_number' })
  if (has('gender_note')) changes.push({ key: 'gender_note' })
  return changes
}
