import { httpStatusOf } from '~/lib/sentry/httpStatus.js'

/**
 * The quick builder's model: the fields a builder template carries (C's
 * `quick`, A's template settings), the three starting styles, the accent
 * swatches and fonts, the four groups of the panel and where each sits on
 * the page. Names and values as agreed with A and C (Saturday 17.10).
 */

export const HEADER_LAYOUTS = ['classic', 'split', 'centered']
export const LOGO_SIZES = ['small', 'medium', 'large']
export const NUMBERINGS = ['badge', 'plain']
/** The engine's two fonts (A's 0.5.3.3 image has no Hebrew serif of its own). */
export const FONTS = ['arial', 'times']

/** Seven accent swatches, darkest to lightest; each has a name in the i18n. A template that never chose one keeps the engine's black (null). */
export const ACCENTS = [
  { key: 'graphite', value: '#374151' },
  { key: 'blue', value: '#1d4ed8' },
  { key: 'teal', value: '#0f766e' },
  { key: 'green', value: '#15803d' },
  { key: 'amber', value: '#b45309' },
  { key: 'wine', value: '#9f1239' },
  { key: 'mist', value: '#64748b' },
]

/** What a preset sets; the organisation's own name, logo, lines and texts are never touched. */
export const PRESET_KEYS = ['header_layout', 'logo_size', 'receipt_stamp', 'scan_box', 'accent', 'font', 'numbering', 'section_boxes', 'applicant_signature', 'page_numbers', 'form_number', 'gender_note']

export const PRESETS = {
  formal: {
    header_layout: 'classic',
    logo_size: 'medium',
    receipt_stamp: true,
    scan_box: true,
    accent: '#374151',
    font: 'times',
    numbering: 'badge',
    section_boxes: true,
    applicant_signature: true,
    page_numbers: true,
    form_number: true,
    gender_note: true,
  },
  modern: {
    header_layout: 'split',
    logo_size: 'medium',
    receipt_stamp: false,
    scan_box: false,
    accent: '#1d4ed8',
    font: 'arial',
    numbering: 'badge',
    section_boxes: false,
    applicant_signature: true,
    page_numbers: true,
    form_number: true,
    gender_note: false,
  },
  minimal: {
    header_layout: 'centered',
    logo_size: 'small',
    receipt_stamp: false,
    scan_box: false,
    accent: '#64748b',
    font: 'arial',
    numbering: 'plain',
    section_boxes: false,
    applicant_signature: true,
    page_numbers: true,
    form_number: true,
    gender_note: false,
  },
}

export const PRESET_NAMES = ['formal', 'modern', 'minimal']

export const QUICK_LINES_MAX = 3

/** A new template starts from the formal style, the look most organisations' forms already have. */
export const DEFAULT_PRESET = 'formal'

function pick(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback
}

function bool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

/**
 * The builder's fields from a template's `quick` (or nothing, for a new
 * one): every field present, a missing one from the default style, as
 * today's look.
 */
export function builderFields(quick = null) {
  const source = quick && typeof quick === 'object' ? quick : {}
  const base = PRESETS[pick(source.preset, PRESET_NAMES, DEFAULT_PRESET)]
  // An accent is one of the swatches; null (said so) is the engine's own black
  const hex = typeof source.accent === 'string' && /^#[0-9a-f]{6}$/i.test(source.accent) ? source.accent.toLowerCase() : undefined
  const accent = hex && ACCENTS.some(swatch => swatch.value === hex) ? hex : ('accent' in source && source.accent === null ? null : base.accent)
  return {
    preset: pick(source.preset, PRESET_NAMES, quick ? null : DEFAULT_PRESET),
    org_name_he: typeof source.org_name_he === 'string' ? source.org_name_he : '',
    logo_asset_id: source.logo_asset_id ?? null,
    logo_alt_he: typeof source.logo_alt_he === 'string' ? source.logo_alt_he : '',
    lines: (Array.isArray(source.lines) ? source.lines : []).map(line => String(line ?? '')).slice(0, QUICK_LINES_MAX),
    footer_he: String(source.footer_he ?? ''),
    declaration_he: String(source.declaration_he ?? ''),
    form_code_prefix: typeof source.form_code_prefix === 'string' ? source.form_code_prefix : '',
    header_layout: pick(source.header_layout, HEADER_LAYOUTS, base.header_layout),
    logo_size: pick(source.logo_size, LOGO_SIZES, base.logo_size),
    receipt_stamp: bool(source.receipt_stamp, base.receipt_stamp),
    scan_box: bool(source.scan_box, base.scan_box),
    accent,
    font: pick(source.font, FONTS, base.font),
    numbering: pick(source.numbering, NUMBERINGS, base.numbering),
    section_boxes: bool(source.section_boxes, base.section_boxes),
    applicant_signature: bool(source.applicant_signature, base.applicant_signature),
    page_numbers: bool(source.page_numbers, base.page_numbers),
    form_number: bool(source.form_number, base.form_number),
    gender_note: bool(source.gender_note, base.gender_note),
    // A band taken from an existing file prints in place of the built one; the built fields stay as they are
    header_image_asset_id: source.header_image_asset_id ?? null,
    header_image_name: typeof source.header_image_name === 'string' ? source.header_image_name : '',
    footer_image_asset_id: source.footer_image_asset_id ?? null,
    footer_image_name: typeof source.footer_image_name === 'string' ? source.footer_image_name : '',
  }
}

/** Whether a band (`header` or `footer`) prints from an existing file. */
export function bandFromFile(fields, band) {
  return Boolean(fields?.[`${band}_image_asset_id`])
}

/** A starting style over the fields: its values, the organisation's own content kept. */
export function applyPreset(fields, name) {
  const preset = PRESETS[name]
  if (!preset) return fields
  return { ...fields, ...preset, preset: name }
}

/** The style the fields still match exactly, or null once anything was changed by hand. */
export function matchingPreset(fields) {
  return PRESET_NAMES.find(name => PRESET_KEYS.every(key => fields[key] === PRESETS[name][key])) ?? null
}

/** What the builder sends: empty lines left out, the logo described by the organisation's name. */
export function builderPayload(fields = {}) {
  const orgName = String(fields.org_name_he ?? '').trim()
  return {
    preset: matchingPreset(fields),
    org_name_he: orgName,
    logo_asset_id: fields.logo_asset_id ?? null,
    logo_alt_he: fields.logo_asset_id ? (String(fields.logo_alt_he ?? '').trim() || orgName || undefined) : undefined,
    lines: (fields.lines ?? []).map(line => String(line ?? '').trim()).filter(Boolean).slice(0, QUICK_LINES_MAX),
    footer_he: String(fields.footer_he ?? '').trim(),
    declaration_he: String(fields.declaration_he ?? '').trim(),
    form_code_prefix: String(fields.form_code_prefix ?? '').trim(),
    ...Object.fromEntries(PRESET_KEYS.map(key => [key, fields[key]])),
    header_image_asset_id: fields.header_image_asset_id ?? null,
    header_image_name: fields.header_image_asset_id ? String(fields.header_image_name ?? '').trim() : '',
    footer_image_asset_id: fields.footer_image_asset_id ?? null,
    footer_image_name: fields.footer_image_asset_id ? String(fields.footer_image_name ?? '').trim() : '',
  }
}

/** The form-number line as the page prints it: the prefix, the number, the version date in brackets ("בל/ 123 (10.2026)"). */
export function formNumberExample(prefix = '', date = new Date()) {
  const version = `${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`
  const lead = String(prefix ?? '').trim()
  return `${lead ? `${lead} ` : ''}123 (${version})`
}

/**
 * A preview refused as one drawing too many (429: a person's previews are
 * capped a minute, and the API says «התצוגה המקדימה תתעדכן בעוד כמה שניות»):
 * how long to wait before asking once more, from the server's `Retry-After`
 * (seconds; else 5 s; within 1 s and a minute). Null for any other answer, and
 * for the one already asked again, which then says it could not update.
 */
export function previewRetryAfterMs(error, { retried = false } = {}) {
  if (retried || httpStatusOf(error) !== 429) return null
  const body = error?.data ?? error?.response?._data
  const header = error?.response?.headers?.get?.('retry-after')
  const seconds = [body && typeof body === 'object' ? body.retry_after : null, header]
    .map(value => (value === null || value === undefined || value === '' ? Number.NaN : Number(value)))
    .find(value => Number.isFinite(value) && value > 0)
  return seconds ? Math.min(Math.max(seconds * 1000, 1000), 60_000) : 5_000
}

/**
 * The stage's line when a page could not be drawn: over a page already shown,
 * that page is the previous version and stays; with none yet, there is none.
 */
export function renderErrorKey(hasPage) {
  return hasPage ? 'studio.templates.builder.render_error_kept' : 'studio.templates.builder.render_error'
}

/** The panel's groups, in the page's order, and the parts of the page each one draws. */
export const GROUPS = [
  { key: 'header', parts: ['header'] },
  { key: 'body', parts: ['body'] },
  { key: 'sign', parts: ['declaration', 'signatures'] },
  { key: 'footer', parts: ['footer'] },
]

export function groupOfPart(kind) {
  return GROUPS.find(group => group.parts.includes(kind))?.key ?? null
}

/**
 * Where each group sits on an A4 page, as fractions from the top-left, when
 * the preview does not say: the letterhead band, the body, the declaration
 * and signatures above the footer, and the footer.
 */
export function fallbackRegions(fields = {}) {
  const headerHeight = fields.header_layout === 'centered' ? 0.2 : 0.155
  return [
    { group: 'header', page: 1, box: { x: 0.06, y: 0.02, w: 0.88, h: headerHeight } },
    { group: 'body', page: 1, box: { x: 0.06, y: headerHeight + 0.035, w: 0.88, h: 0.71 - headerHeight - 0.035 } },
    { group: 'sign', page: 1, box: { x: 0.06, y: 0.72, w: 0.88, h: 0.17 } },
    { group: 'footer', page: 1, box: { x: 0.06, y: 0.9, w: 0.88, h: 0.08 } },
  ]
}

/**
 * The groups' regions from the preview's `parts` (the engine's own boxes; a
 * group may have several on a page, never overlapping). A group's boxes are
 * joined into one region only where nothing of another group lies between
 * them, so the approvals after the signatures are a second body region, never
 * one box over the signatures. Each region lights and opens its group; the
 * first of a group (`first`) is its one control for the keyboard. The fallback
 * stands for a group the preview does not name.
 */
export function regionsFrom(parts = [], fields = {}) {
  const fallback = fallbackRegions(fields)
  const valid = (Array.isArray(parts) ? parts : [])
    .filter(part => part?.box && ['x', 'y', 'w', 'h'].every(key => Number.isFinite(Number(part.box[key]))))
    .map(part => ({
      group: groupOfPart(part.kind),
      page: Number(part.page) || 1,
      box: { x: Number(part.box.x), y: Number(part.box.y), w: Number(part.box.w), h: Number(part.box.h) },
    }))
    .filter(part => part.group)
  return fallback.flatMap((region) => {
    const own = valid.filter(part => part.group === region.group && part.page === region.page).sort((a, b) => a.box.y - b.box.y)
    if (!own.length) return [{ ...region, key: region.group, first: true }]
    const others = valid.filter(part => part.group !== region.group && part.page === region.page)
    const runs = []
    for (const { box } of own) {
      const run = runs[runs.length - 1]
      if (run && !others.some(other => lies(other.box, run, box))) {
        run.x = Math.min(run.x, box.x)
        run.right = Math.max(run.right, box.x + box.w)
        run.bottom = Math.max(run.bottom, box.y + box.h)
      }
      else {
        runs.push({ x: box.x, y: box.y, right: box.x + box.w, bottom: box.y + box.h })
      }
    }
    return runs.map((run, index) => ({
      ...region,
      key: index ? `${region.group}-${index + 1}` : region.group,
      first: index === 0,
      box: { x: run.x, y: run.y, w: run.right - run.x, h: run.bottom - run.y },
    }))
  })
}

/** Whether `box` lies between the joined `run` and the `next` box down the page (a sliver at either edge is not). */
function lies(box, run, next) {
  const sliver = 0.002
  const across = box.x < Math.max(run.right, next.x + next.w) && box.x + box.w > Math.min(run.x, next.x)
  return across && box.y < next.y - sliver && box.y + box.h > run.bottom + sliver
}
