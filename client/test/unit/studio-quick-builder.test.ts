import { describe, expect, it } from 'vitest'
import en from '~/i18n/lang/en.json'
import he from '~/i18n/lang/he.json'
import {
  ACCENTS,
  PRESETS,
  PRESET_KEYS,
  PRESET_NAMES,
  applyPreset,
  builderFields,
  builderPayload,
  fallbackRegions,
  groupOfPart,
  matchingPreset,
  renderErrorKey,
  formNumberExample,
  previewRetryAfterMs,
  regionsFrom,
} from '~/lib/studio/quickTemplate'
import { normalizeTemplate, quickFields } from '~/lib/studio/templates'

/**
 * The quick builder's model: the fields a builder template carries, the
 * three starting styles, what is sent, and where each group of the panel
 * sits on the page.
 */
describe('the quick builder', () => {
  it('starts a new template from the formal style, and opens a saved one as it is', () => {
    const fresh = builderFields()
    expect(fresh.preset).toBe('formal')
    for (const key of PRESET_KEYS) expect(fresh[key]).toBe(PRESETS.formal[key])
    expect(fresh.org_name_he).toBe('')

    const saved = builderFields({ org_name_he: 'המחלקה', header_layout: 'split', accent: '#0F766E', numbering: 'plain', receipt_stamp: false, lines: ['א', 'ב', 'ג', 'ד'] })
    expect(saved).toMatchObject({ org_name_he: 'המחלקה', header_layout: 'split', accent: '#0f766e', numbering: 'plain', receipt_stamp: false, preset: null })
    expect(saved.lines).toEqual(['א', 'ב', 'ג'])
    // A template from before the new fields keeps today's look: the formal style's values
    const old = builderFields({ org_name_he: 'המחלקה', lines: [], footer_he: '', declaration_he: '' })
    expect(old.header_layout).toBe('classic')
    expect(old.gender_note).toBe(true)
    // No accent (null, said so) is the engine's own black, kept; an accent off the swatches is not
    expect(builderFields({ accent: null }).accent).toBeNull()
    expect(builderFields({ accent: '#123456' }).accent).toBe(PRESETS.formal.accent)
    // The engine draws two fonts: Times New Roman for the formal style, Arial for the others
    expect([PRESETS.formal.font, PRESETS.modern.font, PRESETS.minimal.font]).toEqual(['times', 'arial', 'arial'])
    // Nothing unknown gets through
    expect(builderFields({ header_layout: 'diagonal', accent: 'red', font: 'comic', logo_size: 'huge' })).toMatchObject({ header_layout: 'classic', accent: PRESETS.formal.accent, font: PRESETS.formal.font, logo_size: 'medium' })
  })

  it('fills a style in one step, keeping the organisation\'s own content, and knows when it was changed', () => {
    const own = { ...builderFields(), org_name_he: 'המחלקה', lines: ['אגף'], footer_he: 'כתובת', declaration_he: 'נוסח משלנו', logo_asset_id: 'a1' }
    const modern = applyPreset(own, 'modern')
    expect(modern).toMatchObject({ org_name_he: 'המחלקה', lines: ['אגף'], footer_he: 'כתובת', declaration_he: 'נוסח משלנו', logo_asset_id: 'a1', header_layout: 'split', accent: '#1d4ed8', section_boxes: false })
    expect(matchingPreset(modern)).toBe('modern')
    expect(matchingPreset({ ...modern, accent: '#15803d' })).toBeNull()
    expect(applyPreset(own, 'unknown')).toBe(own)
    // The three styles differ where it shows: the layout, the accent, the sections
    expect(new Set(PRESET_NAMES.map(name => PRESETS[name].header_layout)).size).toBe(3)
    expect(PRESET_NAMES.every(name => ACCENTS.some(swatch => swatch.value === PRESETS[name].accent))).toBe(true)
    expect(PRESETS.minimal.numbering).toBe('plain')
  })

  it('sends every field, tidy, and names the style only while it still matches', () => {
    const fields = { ...applyPreset(builderFields(), 'minimal'), org_name_he: ' המחלקה ', lines: [' אגף ', '', ' '], footer_he: ' ', declaration_he: '', form_code_prefix: ' טופס ', logo_asset_id: 'a1', logo_alt_he: '' }
    const payload = builderPayload(fields)
    expect(payload).toMatchObject({ preset: 'minimal', org_name_he: 'המחלקה', lines: ['אגף'], footer_he: '', form_code_prefix: 'טופס', logo_alt_he: 'המחלקה', header_layout: 'centered', numbering: 'plain', page_numbers: true })
    for (const key of PRESET_KEYS) expect(payload).toHaveProperty(key)
    expect(builderPayload({ ...fields, scan_box: true }).preset).toBeNull()
  })

  it('opens only a builder template in the builder, with its look', () => {
    const quick = normalizeTemplate({ id: 'q', kind: 'quick', legacy: false, quick: { org_name_he: 'המחלקה', logo_url: 'data:x', header_layout: 'centered', page_numbers: false } })
    expect(quickFields(quick)).toMatchObject({ org_name_he: 'המחלקה', logo_url: 'data:x', header_layout: 'centered', page_numbers: false })
    expect(quickFields(normalizeTemplate({ id: 'btl', kind: 'quick', legacy: true, quick: null }))).toBeNull()
  })

  it('places each group on the page: the engine\'s own boxes, else bands for the layout', () => {
    expect(groupOfPart('declaration')).toBe('sign')
    expect(groupOfPart('signatures')).toBe('sign')
    expect(groupOfPart('placeholder')).toBeNull()
    const bands = fallbackRegions({ header_layout: 'classic' })
    expect(bands.map(region => region.group)).toEqual(['header', 'body', 'sign', 'footer'])
    // The bands follow the page down, without overlapping
    bands.slice(1).forEach((region, index) => expect(region.box.y).toBeGreaterThanOrEqual(bands[index].box.y + bands[index].box.h - 1e-9))
    expect(fallbackRegions({ header_layout: 'centered' })[0].box.h).toBeGreaterThan(bands[0].box.h)

    const regions = regionsFrom([
      { kind: 'header', page: 1, box: { x: 0.1, y: 0.02, w: 0.8, h: 0.12 } },
      { kind: 'declaration', page: 1, box: { x: 0.1, y: 0.7, w: 0.8, h: 0.05 } },
      { kind: 'signatures', page: 1, box: { x: 0.1, y: 0.76, w: 0.8, h: 0.06 } },
      { kind: 'footer', page: 1, box: { x: 'bad' } },
    ], { header_layout: 'classic' })
    const header = regions.find(region => region.group === 'header').box
    expect([header.x, header.y, header.w, header.h].map(value => Math.round(value * 1000) / 1000)).toEqual([0.1, 0.02, 0.8, 0.12])
    const sign = regions.find(region => region.group === 'sign').box
    expect(sign.y).toBeCloseTo(0.7)
    expect(sign.h).toBeCloseTo(0.12)
    // A part without a usable box leaves its group on the band
    expect(regions.find(region => region.group === 'footer').box).toEqual(bands.find(region => region.group === 'footer').box)
  })

  it('keeps the approvals after the signatures as a second body region, never one box over the signatures', () => {
    // As the engine draws a form with approvals: the body, the declaration and the signatures, then the approvals (body again)
    const regions = regionsFrom([
      { kind: 'header', page: 1, box: { x: 0.06, y: 0.02, w: 0.88, h: 0.14 } },
      { kind: 'body', page: 1, box: { x: 0.06, y: 0.18, w: 0.88, h: 0.4 } },
      { kind: 'declaration', page: 1, box: { x: 0.06, y: 0.59, w: 0.88, h: 0.05 } },
      { kind: 'signatures', page: 1, box: { x: 0.06, y: 0.65, w: 0.88, h: 0.06 } },
      { kind: 'body', page: 1, box: { x: 0.06, y: 0.72, w: 0.88, h: 0.16 } },
      { kind: 'footer', page: 1, box: { x: 0.06, y: 0.9, w: 0.88, h: 0.06 } },
    ], { header_layout: 'classic' })
    const body = regions.filter(region => region.group === 'body')
    expect(body.map(region => [region.key, region.first, Math.round(region.box.y * 100), Math.round(region.box.h * 100)])).toEqual([
      ['body', true, 18, 40],
      ['body-2', false, 72, 16],
    ])
    // The declaration and the signatures, with nothing between them, are one region
    const sign = regions.filter(region => region.group === 'sign')
    expect(sign).toHaveLength(1)
    expect(sign[0].box.y).toBeCloseTo(0.59)
    expect(sign[0].box.y + sign[0].box.h).toBeCloseTo(0.71)
    // No body region reaches over the signatures
    for (const region of body) {
      expect(region.box.y + region.box.h <= 0.59 || region.box.y >= 0.71).toBe(true)
    }
    // Two body boxes with nothing between them are one region; every group keeps one first region
    const joined = regionsFrom([
      { kind: 'body', page: 1, box: { x: 0.06, y: 0.2, w: 0.88, h: 0.2 } },
      { kind: 'body', page: 1, box: { x: 0.06, y: 0.4, w: 0.88, h: 0.2 } },
    ], {})
    expect(joined.filter(region => region.group === 'body').map(region => region.key)).toEqual(['body'])
    expect(joined.filter(region => region.first).map(region => region.group)).toEqual(['header', 'body', 'sign', 'footer'])
  })
})

describe('a preview refused as too many at once (429)', () => {
  const refused = (headers: Record<string, string> = {}, body: Record<string, unknown> = {}) => ({
    status: 429,
    data: { message: 'הרבה שינויים בבת אחת – התצוגה המקדימה תתעדכן בעוד כמה שניות.', code: 'too_many_drawings', pages: [], ...body },
    response: { headers: new Headers(headers) },
  })

  it('asks once more after the server\'s Retry-After, within a second and a minute', () => {
    expect(previewRetryAfterMs(refused({ 'Retry-After': '7' }))).toBe(7000)
    expect(previewRetryAfterMs(refused({}, { retry_after: 3 }))).toBe(3000)
    expect(previewRetryAfterMs(refused())).toBe(5000)
    expect(previewRetryAfterMs(refused({ 'Retry-After': '0.2' }))).toBe(1000)
    expect(previewRetryAfterMs(refused({ 'Retry-After': '900' }))).toBe(60_000)
    expect(previewRetryAfterMs({ statusCode: 429, response: { _data: { code: 'too_many_drawings' }, headers: new Headers({ 'retry-after': '4' }) } })).toBe(4000)
  })

  it('asks only once, and never for another answer', () => {
    expect(previewRetryAfterMs(refused({ 'Retry-After': '7' }), { retried: true })).toBeNull()
    expect(previewRetryAfterMs({ status: 503, data: { code: 'studio_starting' } })).toBeNull()
    expect(previewRetryAfterMs({ status: 500 })).toBeNull()
    expect(previewRetryAfterMs(null)).toBeNull()
  })
})

describe('the stage line when a page could not be drawn', () => {
  it('says the previous version stays over a page, and that none is shown before the first', () => {
    expect(renderErrorKey(true)).toBe('studio.templates.builder.render_error_kept')
    expect(renderErrorKey(false)).toBe('studio.templates.builder.render_error')
    expect(he.studio.templates.builder.render_error_kept).toBe('לא הצלחנו להציג את העדכון האחרון. העמוד מוצג כמו שהיה לפני העדכון.')
    expect(en.studio.templates.builder.render_error_kept).toBe('We couldn\'t show the latest update. The page is shown as it was before the update.')
    expect(he.studio.templates.builder.render_error).toBe('לא הצלחנו להציג את העמוד כרגע. אפשר להמשיך למלא.')
  })
})

describe('the form-number example', () => {
  it('reads as the page prints it: prefix, number, the version date in brackets', () => {
    const october = new Date(2026, 9, 18)
    expect(formNumberExample('בל/', october)).toBe('בל/ 123 (10.2026)')
    expect(formNumberExample('  בל/  ', october)).toBe('בל/ 123 (10.2026)')
    expect(formNumberExample('', october)).toBe('123 (10.2026)')
  })
})

describe('the declaration\'s wording, named apart from the declaration', () => {
  it('gives the wording\'s choice a name of its own beside the declaration\'s box, in Hebrew and in English', () => {
    for (const locale of [he, en]) {
      const builder = locale.studio.templates.builder
      expect(builder.declaration_wording.trim()).not.toBe('')
      expect(builder.declaration_wording).not.toBe(builder.declaration)
    }
  })
})
