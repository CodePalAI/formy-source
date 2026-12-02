import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  aboveBody,
  bodyArea,
  bodyWords,
  bodyChoiceIgnores,
  boxBetween,
  clampArea,
  correctionParts,
  currentRegion,
  frameBottom,
  honestArea,
  keptAfterKey,
  keptInArea,
  insertTops,
  keptByPerson,
  leaderOffset,
  legendKinds,
  letterheadOutline,
  ownBands,
  pageHasFooter,
  roleMembers,
  sendableKind,
  steppedTop,
  isContentTarget,
  logoFileProblem,
  normalizeTemplate,
  normalizeTemplates,
  partGroups,
  partWithin,
  partsCovered,
  quickFields,
  regionNeeded,
  quickPayload,
  sameRegion,
  templateNameFromFile,
  usableSuggestion,
  wordFileProblem,
  sampleFrame,
} from '~/lib/studio/templates'
import { routeTemplates, seedTemplates } from '~/lib/studio/mock/templates'
import { keepTogether, straightQuotes } from '~/lib/studio/format'

/**
 * "טופס חדש" templates: the API's shapes read once (C's contract), the order
 * the picker shows them in, the builder's fields, the files each path takes,
 * and the development stand-in behaving as the contract says.
 */
const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h })

describe('studio templates', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads a template and orders the default first, a failed one last', () => {
    const list = normalizeTemplates({
      data: [
        { id: 1, name_he: 'ישנה', kind: 'quick', status: 'ready', updated_at: '2026-10-01' },
        { id: 2, name_he: 'לא נקראה', kind: 'word', status: 'failed', updated_at: '2026-10-17' },
        { id: 3, name_he: 'ברירת המחדל', kind: 'word', status: 'ready', is_default: true, updated_at: '2026-09-01' },
        { id: 4, name_he: 'חדשה', kind: 'formy', status: 'analyzing', updated_at: '2026-10-16' },
      ],
    })
    expect(list.map(template => template.id)).toEqual(['3', '4', '1', '2'])
    expect(list[0]).toMatchObject({ name: 'ברירת המחדל', isDefault: true, kind: 'word' })
    expect(normalizeTemplate({ id: 5, name: 'בלי שם עברי', kind: 'other', status: 'odd' })).toMatchObject({ name: 'בלי שם עברי', kind: 'quick', status: 'ready' })
    expect(normalizeTemplate({ name_he: 'בלי מזהה' })).toBeNull()
  })

  it('reads parts and regions as page fractions, and where the content goes now', () => {
    const template = normalizeTemplate({
      id: 't',
      kind: 'word',
      parts: [
        { id: 'h', kind: 'header', page: 1, box: box(0.1, 0.02, 0.8, 0.1), label_he: 'כותרת עליונה' },
        { id: 'b', kind: 'fixed_text', page: 1, box: box(0.1, 0.3, 0.8, 0.4) },
        { id: 'x', kind: 'fixed_text', page: 1, box: null },
      ],
      suggested_region: { page: 1, box: box(0.1, 0.15, 0.8, 0.6) },
      content_region: null,
    })!
    expect(template.parts.map(part => part.id)).toEqual(['h', 'b'])
    expect(currentRegion(template)).toEqual(template.suggestedRegion)
    expect(isContentTarget(template.parts[0])).toBe(false)
    expect(isContentTarget(template.parts[1])).toBe(true)
    expect(partWithin(template.parts[1], template.suggestedRegion)).toBe(true)
    expect(partWithin(template.parts[0], template.suggestedRegion)).toBe(false)
    expect(sameRegion({ page: 1, box: box(0.1, 0.15, 0.8, 0.6) }, template.suggestedRegion)).toBe(true)
  })

  it('opens only a builder template in the builder, and sends its fields tidy', () => {
    // A template from before the builder (its own settings, quick null, legacy), and a Word one: never the builder.
    expect(quickFields(normalizeTemplate({ id: 1, kind: 'quick', settings: { org_name_he: 'x' }, quick: null }))).toBeNull()
    // A builder template with no organisation name yet still opens in the builder.
    expect(quickFields(normalizeTemplate({ id: 5, kind: 'quick', quick: { org_name_he: null, lines: [] } }))).toMatchObject({ org_name_he: '' })
    expect(quickFields(normalizeTemplate({ id: 2, kind: 'word', quick: { org_name_he: 'x' } }))).toBeNull()
    expect(quickFields(normalizeTemplate({ id: 4, kind: 'quick', legacy: true, quick: { org_name_he: 'x' } }))).toBeNull()
    const fields = quickFields(normalizeTemplate({ id: 3, kind: 'quick', quick: { org_name_he: 'המחלקה', lines: ['א', 'ב', 'ג', 'ד'], footer_he: 'תחתית', logo_alt_he: 'סמל המחלקה' } }))
    expect(fields).toMatchObject({ org_name_he: 'המחלקה', lines: ['א', 'ב', 'ג'], footer_he: 'תחתית', declaration_he: '', logo_alt_he: 'סמל המחלקה' })
    expect(quickPayload({ ...fields, logo_asset_id: 'a2' }).logo_alt_he).toBe('סמל המחלקה')

    expect(quickPayload({ org_name_he: '  המחלקה ', logo_asset_id: 'a1', lines: [' אגף ', '', '  '], footer_he: ' ', declaration_he: 'הצהרה ' })).toEqual({
      org_name_he: 'המחלקה',
      logo_asset_id: 'a1',
      logo_alt_he: 'המחלקה',
      lines: ['אגף'],
      footer_he: '',
      declaration_he: 'הצהרה',
    })
  })

  it('turns a drag on the page into a region, and a click into none', () => {
    expect(boxBetween({ x: 0.8, y: 0.6 }, { x: 0.1, y: 0.2 })).toEqual({ x: 0.1, y: 0.2, w: 0.7, h: 0.4 })
    expect(boxBetween({ x: -0.2, y: 0.1 }, { x: 0.5, y: 1.4 })).toEqual({ x: 0, y: 0.1, w: 0.5, h: 0.9 })
    expect(boxBetween({ x: 0.5, y: 0.5 }, { x: 0.51, y: 0.7 })).toBeNull()
  })

  it('takes a Word file up to 25MB and a PNG or JPG logo up to 2MB, naming what is wrong', () => {
    expect(wordFileProblem({ name: 'נייר.docx', size: 1000 })).toBeNull()
    expect(wordFileProblem({ name: 'ישן.DOC', size: 1000 })).toBeNull()
    expect(wordFileProblem({ name: 'טופס.pdf', size: 1000 })).toBe('upload_not_word')
    expect(wordFileProblem({ name: 'גדול.docx', size: 26 * 1024 * 1024 })).toBe('upload_too_big')
    expect(wordFileProblem({ name: 'ריק.docx', size: 0 })).toBe('upload_empty')
    expect(wordFileProblem(null)).toBe('upload_none')
    expect(logoFileProblem({ name: 'logo.png', size: 1000 })).toBeNull()
    expect(logoFileProblem({ name: 'logo', type: 'image/jpeg', size: 1000 })).toBeNull()
    expect(logoFileProblem({ name: 'logo.gif', type: 'image/gif', size: 1000 })).toBe('quick_logo_not_image')
    expect(logoFileProblem({ name: 'logo.png', size: 3 * 1024 * 1024 })).toBe('quick_logo_too_big')
  })

  it('reads a Word file into labelled parts, moves the content to a part, and refuses to delete the last template', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-17T09:00:00Z'))
    const state: any = { templates: seedTemplates([{ id: 'seed', name: 'הבסיסית', description: '', thumbnail_url: 'data:x' }]) }

    const uploaded = routeTemplates(state, 'POST', ['templates', 'word'], { file: { name: 'נייר מכתבים.docx' } }).template
    expect(uploaded).toMatchObject({ status: 'analyzing', kind: 'word', name_he: 'נייר מכתבים' })

    vi.setSystemTime(new Date('2026-10-17T09:00:05Z'))
    const ready = routeTemplates(state, 'GET', ['templates', uploaded.id]).template
    expect(ready.status).toBe('ready')
    expect(ready.parts.map((part: any) => part.kind)).toEqual(['header', 'fixed_text', 'fixed_text', 'declaration', 'signatures', 'footer'])
    expect(ready.suggested_region).toBeTruthy()
    expect(ready.content_region).toBeNull()

    const moved = routeTemplates(state, 'PATCH', ['templates', uploaded.id], { name_he: 'נייר האגף', content_region: { part_id: 'p-body' } }).template
    expect(moved.name_he).toBe('נייר האגף')
    expect(moved.content_region).toEqual({ page: 1, box: ready.parts[2].box })
    // null: back to the region suggested.
    expect(routeTemplates(state, 'PATCH', ['templates', uploaded.id], { content_region: null }).template.content_region).toBeNull()

    // Until the engine reads a file's parts: its pages, no parts, no suggestion.
    const plain = routeTemplates(state, 'POST', ['templates', 'word'], { file: { name: 'טופס ללא חלקים.docx' } }).template
    vi.setSystemTime(new Date('2026-10-17T09:00:10Z'))
    expect(routeTemplates(state, 'GET', ['templates', plain.id]).template).toMatchObject({ status: 'ready', parts: [], suggested_region: null })
    routeTemplates(state, 'DELETE', ['templates', plain.id])

    // The default goes: the newest left takes its place.
    routeTemplates(state, 'DELETE', ['templates', 'seed'])
    expect(state.templates.map((template: any) => [template.id, template.is_default])).toEqual([[uploaded.id, true]])
    expect(() => routeTemplates(state, 'DELETE', ['templates', uploaded.id])).toThrowError(/היחידה/)
  })

  it('says a file it could not read, and keeps a builder template\'s fields', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-17T09:00:00Z'))
    const state: any = { templates: [] }
    const bad = routeTemplates(state, 'POST', ['templates', 'word'], { file: { name: 'קובץ שגיאה.docx' } }).template
    vi.setSystemTime(new Date('2026-10-17T09:00:05Z'))
    expect(routeTemplates(state, 'GET', ['templates', bad.id]).template).toMatchObject({ status: 'failed' })

    const quick = routeTemplates(state, 'POST', ['templates', 'quick'], { name_he: 'מהירה', org_name_he: 'המחלקה', lines: ['אגף'] }).template
    expect(quickFields(normalizeTemplate(quick))).toMatchObject({ org_name_he: 'המחלקה', lines: ['אגף'] })
    // A content region is a Word template's only.
    expect(() => routeTemplates(state, 'PATCH', ['templates', quick.id], { content_region: null })).toThrowError(/Word/)
    expect(() => routeTemplates(state, 'POST', ['templates', 'quick'], { name_he: ' ' })).toThrowError(/שם/)
  })
})

describe('studio quoting', () => {
  it('writes typographic quotes as straight ones and keeps a short phrase on one line', () => {
    expect(straightQuotes('המילה „פקס“ ו«וואטסאפ»')).toBe('המילה "פקס" ו"וואטסאפ"')
    expect(keepTogether('בדואר, בפקס או')).toBe('בדואר,\u00A0בפקס\u00A0או')
    const long = 'משפט ארוך מאוד שלא כדאי להשאיר בשורה אחת בכרטיס צר'
    expect(keepTogether(long)).toBe(long)
  })
})

describe('studio templates polling', () => {
  it('asks again while a file is read, or a new picture is on its way, and not forever', async () => {
    const { templatesPollInterval } = await import('~/composables/studio/useStudioTemplates')
    const now = Date.parse('2026-10-17T10:00:00Z')
    expect(templatesPollInterval([{ status: 'analyzing' }], now)).toBe(1500)
    expect(templatesPollInterval([{ status: 'ready', thumbnailUrl: null, updatedAt: '2026-10-17T09:59:30Z' }], now)).toBe(3000)
    expect(templatesPollInterval([{ status: 'ready', thumbnailUrl: null, updatedAt: '2026-10-17T09:30:00Z' }], now)).toBe(false)
    expect(templatesPollInterval([{ status: 'ready', thumbnailUrl: 'data:x', updatedAt: '2026-10-17T09:59:30Z' }], now)).toBe(false)
  })
})

describe('studio templates on a real analysis', () => {
  // Engine 0.5.3.2's T2 (no marker), through C's mapping: one block per paragraph, the content suggested before the signatures.
  const part = (id: string, kind: string, y0: number, y1: number) => ({ id, kind, page: 1, box: { x: 0.151, y: y0, w: 0.698, h: y1 - y0 }, label: '' })
  const t2 = [
    part('b0', 'fixed_text', 0.084, 0.136),
    part('b1', 'fixed_text', 0.135, 0.153),
    part('b2', 'fixed_text', 0.151, 0.169),
    part('b5', 'fixed_text', 0.201, 0.219),
    part('b15', 'signatures', 0.372, 0.406),
    part('b18', 'fixed_text', 0.427, 0.441),
    part('footer', 'footer', 0.925, 0.958),
  ]
  const suggestedLine = { page: 1, box: { x: 0.1512, y: 0.3686, w: 0.6976, h: 0.006 }, partId: null }

  it('shows an insertion between blocks as a line, and the marker it replaces as a box', async () => {
    const { regionShape, regionForPart, currentPartId } = await import('~/lib/studio/templates')
    expect(regionShape(suggestedLine)).toBe('line')
    expect(currentPartId(t2, suggestedLine)).toBe('b15')

    // T1: the marker paragraph is the suggestion, replaced by the content.
    const marker = part('b5', 'fixed_text', 0.1816, 0.1992)
    const markerRegion = { page: 1, box: { ...marker.box } }
    expect(regionShape(markerRegion)).toBe('box')
    expect(regionForPart(marker, markerRegion)).toEqual({ page: 1, box: marker.box })
    expect(currentPartId([marker], markerRegion)).toBe('b5')

    // Any other block: the content goes just before it.
    const before = regionForPart(t2[3], markerRegion)
    expect(before.insertion).toBe(true)
    expect(regionShape(before)).toBe('line')
    expect(before.box.y).toBeCloseTo(0.197, 3)
    expect(currentPartId(t2, before, 'b5')).toBe('b5')
  })

  it('names runs of one kind once, and keeps every kept block out of the content', async () => {
    const { partGroups } = await import('~/lib/studio/templates')
    const groups = partGroups(t2, 1, suggestedLine)
    // One stretch of fixed text up to the signatures, where the content starts.
    expect(groups.map(group => [group.kind, group.partIds])).toEqual([
      ['fixed_text', ['b0', 'b1', 'b2', 'b5']],
      ['signatures', ['b15']],
      ['fixed_text', ['b18']],
      ['footer', ['footer']],
    ])
    expect(groups[0].box.y).toBeCloseTo(0.084, 3)
    expect(groups[0].box.y + groups[0].box.h).toBeCloseTo(0.219, 3)

    // The content starting between two blocks of fixed text splits their stretch there.
    const between = { page: 1, box: { x: 0.151, y: 0.18, w: 0.698, h: 0.006 } }
    expect(partGroups(t2, 1, between).slice(0, 2).map(group => group.partIds)).toEqual([['b0', 'b1', 'b2'], ['b5']])

    // The marker the content replaces is shown by the content's own box, not outlined again.
    const marker = part('m', 'fixed_text', 0.25, 0.27)
    expect(partGroups([...t2, marker], 1, { page: 1, box: marker.box }).flatMap(group => group.partIds)).not.toContain('m')
  })

  it('gives a line of text a target taller than itself, never into its neighbour', async () => {
    const { hitBoxes } = await import('~/lib/studio/templates')
    const hits = hitBoxes([t2[3], t2[4], t2[5]])
    const [b5, b15, b18] = hits
    expect(b5.box.y).toBeLessThan(0.201)
    expect(b15.box.y + b15.box.h).toBeLessThanOrEqual((0.406 + 0.427) / 2 + 1e-9)
    expect(b18.box.y).toBeGreaterThanOrEqual((0.406 + 0.427) / 2 - 1e-9)
  })

  it('stacks names beside the page level with what they name, pushed down only as needed', async () => {
    const { stackLabels } = await import('~/lib/studio/templates')
    const stacked = stackLabels([
      { key: 'a', y: 0.1, height: 20 },
      { key: 'b', y: 0.105, height: 20 },
      { key: 'c', y: 0.5, height: 20 },
    ], 500)
    expect(stacked.map(label => [label.key, label.top])).toEqual([['a', 48], ['b', 71], ['c', 248]])
  })

  it('reads where a saved template writes its content, and names a card\'s kind only when it has one', async () => {
    const { builderMade, contentRegionOf, kindLabelKey } = await import('~/lib/studio/templates')
    expect(contentRegionOf({ parts: t2, contentRegion: { page: 1, box: t2[3].box, partId: 'b5' }, suggestedRegion: suggestedLine })?.box.y).toBeCloseTo(0.197, 3)
    expect(contentRegionOf({ parts: t2, contentRegion: null, suggestedRegion: suggestedLine })).toEqual(suggestedLine)
    expect(kindLabelKey({ kind: 'word' })).toBe('kind_word')
    expect(kindLabelKey({ kind: 'formy' })).toBe('kind_formy')
    // Seeded before kinds, the organisation's template reads as quick: `legacy` says no builder made it.
    expect(kindLabelKey(normalizeTemplate({ id: 'btl', kind: 'quick', legacy: true, has_base_docx: false }))).toBeNull()
    expect(builderMade(normalizeTemplate({ id: 'btl', kind: 'quick', legacy: true }))).toBe(false)
    // The list has no builder fields: the kind and `legacy` name a builder template there as on its page.
    const listed = normalizeTemplate({ id: 'q', kind: 'quick', legacy: false })
    expect(listed?.quick).toBeNull()
    expect(kindLabelKey(listed)).toBe('kind_quick')
    expect(builderMade(listed)).toBe(true)
    expect(kindLabelKey(normalizeTemplate({ id: 'q', kind: 'quick', legacy: false, quick: { org_name_he: 'המחלקה' } }))).toBe('kind_quick')
  })

  it('reads a title as a block of its own, and an empty line as white space', async () => {
    const { PART_KINDS } = await import('~/lib/studio/templates')
    const template = normalizeTemplate({
      id: 't',
      kind: 'word',
      parts: [
        { id: 'b0', kind: 'title', page: 1, box: box(0.1, 0.1, 0.8, 0.03), label_he: 'כותרת' },
        { id: 'b1', kind: 'empty', page: 1, box: box(0.1, 0.14, 0.8, 0.02), label_he: 'שורה ריקה' },
        { id: 'b2', kind: 'stamp', page: 1, box: box(0.1, 0.2, 0.8, 0.03) },
      ],
    })
    expect(template?.parts.map(part => [part.id, part.kind])).toEqual([['b0', 'title'], ['b2', 'fixed_text']])
    // The content can go before a title, as before any block of the body.
    expect(isContentTarget(template?.parts[0])).toBe(true)
    // The legend names the kinds as a page has them, top to bottom.
    expect(PART_KINDS.slice(0, 3)).toEqual(['header', 'title', 'fixed_text'])
    expect(PART_KINDS.indexOf('signatures')).toBeLessThan(PART_KINDS.indexOf('footer'))
  })

  it('lists templates as the API does: no builder fields or pages, and `legacy` on each', () => {
    const state: any = { templates: seedTemplates([{ id: 'seed', name: 'הבסיסית', description: '', thumbnail_url: 'data:x' }]) }
    const made = routeTemplates(state, 'POST', ['templates', 'quick'], { name_he: 'מהירה', org_name_he: 'המחלקה', lines: [] }).template
    expect(made.quick).toMatchObject({ org_name_he: 'המחלקה' })
    const list = routeTemplates(state, 'GET', ['templates']).data
    const seeded = list.find((entry: any) => entry.id === 'seed')
    const listed = list.find((entry: any) => entry.id === made.id)
    expect(seeded).toMatchObject({ kind: 'quick', legacy: true, has_base_docx: false })
    expect(listed).toMatchObject({ kind: 'quick', legacy: false })
    expect(listed).not.toHaveProperty('quick')
    expect(listed).not.toHaveProperty('pages')
    expect(listed).not.toHaveProperty('parts')
  })
})

describe('studio templates: what is never replaced', () => {
  it('puts the content before a declaration or the signatures, never in their place', async () => {
    const { regionForPart, regionShape } = await import('~/lib/studio/templates')
    const declaration = { id: 'd', kind: 'declaration', page: 1, box: { x: 0.1, y: 0.4, w: 0.8, h: 0.05 }, label: '' }
    // Even a suggestion that coincides with the declaration's own box.
    const region = regionForPart(declaration, { page: 1, box: { ...declaration.box } })
    expect(regionShape(region)).toBe('line')
    expect(region.box.y).toBeLessThan(declaration.box.y)
    const signatures = { ...declaration, id: 's', kind: 'signatures' }
    expect(regionShape(regionForPart(signatures, { page: 1, box: { ...signatures.box } }))).toBe('line')
  })
})

describe('studio templates: where the start marker sits', () => {
  it('sits in the white space between two blocks, not over the text below', async () => {
    const { insertionY } = await import('~/lib/studio/templates')
    const above = { id: 'b12', kind: 'fixed_text', page: 1, box: { x: 0.15, y: 0.322, w: 0.7, h: 0.018 } }
    const below = { id: 'b15', kind: 'signatures', page: 1, box: { x: 0.15, y: 0.372, w: 0.7, h: 0.034 } }
    const region = { page: 1, box: { x: 0.15, y: 0.3686, w: 0.7, h: 0.006 } }
    expect(insertionY(region, [above, below])).toBeCloseTo((0.34 + 0.372) / 2, 4)
    // No room between them: the engine's own line.
    const tight = { ...above, box: { ...above.box, y: 0.355 } }
    expect(insertionY(region, [tight, below])).toBeCloseTo(0.3716, 4)
  })
})

describe('studio templates: the file\'s marker', () => {
  it('knows the «[[תוכן הטופס]]» marker, by kind or as the suggested box, and never as fixed text', async () => {
    const { normalizeTemplate, regionForPart, regionShape } = await import('~/lib/studio/templates')
    const box = { x: 0.0952, y: 0.1314, w: 0.8095, h: 0.0327 }
    const template = normalizeTemplate({
      id: 'demo',
      kind: 'word',
      parts: [
        { id: 'b0', kind: 'fixed_text', page: 1, box },
        { id: 'b1', kind: 'declaration', page: 1, box: { x: 0.0952, y: 0.163, w: 0.8095, h: 0.048 } },
      ],
      suggested_region: { page: 1, box },
    })!
    expect(template.parts[0].kind).toBe('placeholder')
    expect(template.parts[1].kind).toBe('declaration')
    // The marker is the one part the content goes in place of.
    expect(regionShape(regionForPart(template.parts[0], null))).toBe('box')
    // As C sends it.
    const sent = normalizeTemplate({ id: 'x', kind: 'word', parts: [{ id: 'm', kind: 'placeholder', page: 1, box }], suggested_region: null })!
    expect(sent.parts[0].kind).toBe('placeholder')
  })
})

describe('studio templates: stretches around the marker', () => {
  it('names the fixed text above and below the marker the content replaces as two stretches', async () => {
    const { partGroups } = await import('~/lib/studio/templates')
    const line = (id: string, y: number, kind = 'fixed_text') => ({ id, kind, page: 1, box: { x: 0.08, y, w: 0.84, h: 0.018 } })
    const marker = line('b5', 0.182, 'placeholder')
    const parts = [line('b0', 0.063), line('b3', 0.148), marker, line('b8', 0.234), line('b11', 0.312)]
    const groups = partGroups(parts, 1, { page: 1, box: { ...marker.box } })
    expect(groups.map(group => group.partIds)).toEqual([['b0', 'b3'], ['b8', 'b11']])
  })
})

describe('studio templates: a Word file corrected on its page (R4)', () => {
  const raw = {
    id: 't1',
    kind: 'word',
    status: 'ready',
    layout: 'full_form',
    warnings: [
      { code: 'full_form', text_he: 'זה טופס מלא.', part_id: null, action: 'mark_region' },
      { code: 'footer_inside_body', text_he: 'טבלת הקשר נקראה כחלק מהגוף.', part_id: 'b9', action: 'pick_part' },
      { code: 'odd', text_he: 'הערה.', action: 'dance' },
      { code: 'empty', text_he: '  ' },
    ],
    parts: [
      { id: 'h1', kind: 'header', page: 1, box: box(0.1, 0.03, 0.8, 0.06) },
      { id: 'b1', kind: 'title', page: 1, box: box(0.1, 0.14, 0.8, 0.03) },
      { id: 'b2', kind: 'fixed_text', page: 1, box: box(0.1, 0.2, 0.8, 0.02) },
      { id: 'b3', kind: 'ignore', page: 1, box: box(0.1, 0.24, 0.8, 0.02), kind_source: 'person', engine_kind: 'fixed_text', applied: false },
      { id: 'd1', kind: 'declaration', page: 1, box: box(0.1, 0.6, 0.8, 0.05) },
      { id: 'f1', kind: 'footer', page: 1, box: box(0.1, 0.9, 0.8, 0.05) },
    ],
    suggested_region: null,
  }

  it('reads the layout, the warnings with their one action, and who said what each part is', () => {
    const template = normalizeTemplate(raw)!
    expect(template.layout).toBe('full_form')
    expect(template.warnings.map(warning => [warning.code, warning.action, warning.partId])).toEqual([
      ['full_form', 'mark_region', null],
      ['footer_inside_body', 'pick_part', 'b9'],
      ['odd', 'none', null],
    ])
    const ignored = template.parts.find(part => part.id === 'b3')!
    expect(ignored).toMatchObject({ kind: 'ignore', kindSource: 'person', engineKind: 'fixed_text', applied: false })
    expect(template.parts.find(part => part.id === 'b2')).toMatchObject({ kindSource: 'engine', engineKind: 'fixed_text', applied: true })
    expect(normalizeTemplate({ ...raw, layout: 'poster' })!.layout).toBeNull()
  })

  it('reads a list\'s line as part of its list, and whether the engine applies marked roles', () => {
    const template = normalizeTemplate({ ...raw, parts: [{ id: 'l1', kind: 'fixed_text', page: 1, box: box(0.1, 0.3, 0.8, 0.02), group: 'g1', group_kind: 'checklist' }] })!
    expect(template.parts[0].group).toBe('g1')
    expect(template.partKindsApplied).toBe(true)
    expect(normalizeTemplate({ ...raw, part_kinds_applied: false })!.partKindsApplied).toBe(false)
  })

  it('never offers a line or a strip too thin to write in as where the form goes', () => {
    expect(usableSuggestion({ page: 2, box: box(0.15, 0.957, 0.7, 0.006) })).toBeNull()
    expect(usableSuggestion({ page: 1, box: box(0.1, 0.3, 0.8, 0.05), insertion: true })).toBeNull()
    expect(usableSuggestion({ page: 1, box: box(0.1, 0.13, 0.8, 0.033) })).toEqual({ page: 1, box: box(0.1, 0.13, 0.8, 0.033) })
    expect(usableSuggestion(null)).toBeNull()
  })

  it('finds the body between the header and the footer, and what an area writes over', () => {
    const template = normalizeTemplate(raw)!
    const area = bodyArea(template.parts, 1)!
    expect(area.page).toBe(1)
    expect(area.box.y).toBeCloseTo(0.098, 3)
    expect(area.box.y + area.box.h).toBeCloseTo(0.892, 3)
    // The body's blocks go; the declaration, header and footer never do
    expect(partsCovered(template.parts, area).map(part => part.id)).toEqual(['b1', 'b2', 'b3'])
    expect(partsCovered(template.parts, { page: 1, box: box(0.1, 0.19, 0.8, 0.026) }).map(part => part.id)).toEqual(['b2'])
    expect(partsCovered(template.parts, { page: 2, box: box(0, 0, 1, 1) })).toEqual([])
    expect(bodyArea([], 1)).toBeNull()
  })

  it('names a template from its file without the download copy\'s «(1)»', () => {
    expect(templateNameFromFile('דף עזר לפקיד (1).docx')).toBe('דף עזר לפקיד')
    expect(templateNameFromFile('נייר_מכתבים_2026.doc')).toBe('נייר מכתבים 2026')
    expect(templateNameFromFile('טופס (2) סופי.docx')).toBe('טופס (2) סופי')
  })

  it('reads a whole form\'s "mark a place first" as a step, not a failure', () => {
    const cause = { status: 422, data: { message: 'סמנו בעמוד איפה יבוא הטופס החדש.', code: 'region_needed', action: 'mark_region' } }
    expect(regionNeeded(cause)).toEqual({ message: 'סמנו בעמוד איפה יבוא הטופס החדש.' })
    expect(regionNeeded({ status: 422, data: { message: 'אחר' } })).toBeNull()
    expect(regionNeeded({ status: 500, data: { code: 'region_needed' } })).toBeNull()
  })

  it('keeps an area on its page and taller than a line', () => {
    expect(clampArea(box(-0.1, 0.98, 0.5, 0.001))).toEqual({ x: 0, y: 0.97, w: 0.5, h: 0.03 })
    expect(clampArea(box(0.9, 0.2, 0.5, 0.2))).toEqual({ x: 0.5, y: 0.2, w: 0.5, h: 0.2 })
  })

  describe('the frame the engine honours', () => {
    const page = [
      { id: 'h1', kind: 'header', page: 1, box: box(0.1, 0.03, 0.8, 0.06) },
      { id: 'b1', kind: 'title', page: 1, box: box(0.1, 0.2, 0.8, 0.04) },
      { id: 'b2', kind: 'fixed_text', page: 1, box: box(0.1, 0.3, 0.8, 0.1) },
      { id: 'b3', kind: 'signatures', page: 1, box: box(0.1, 0.6, 0.8, 0.08) },
      { id: 'f1', kind: 'footer', page: 1, box: box(0.1, 0.9, 0.8, 0.05) },
      { id: 'p2', kind: 'fixed_text', page: 2, box: box(0.1, 0.1, 0.8, 0.1) },
    ]

    it('starts a form before any block of the body, or after the last, never in the header or footer', () => {
      expect(insertTops(page, 1)).toEqual([0.2, 0.3, 0.6, 0.68])
      expect(insertTops(page, 3)).toEqual([])
    })

    it('runs a form on to the footer, or to the end of a page that has none', () => {
      expect(frameBottom(page, 1)).toBeCloseTo(0.892, 5)
      expect(frameBottom(page, 2)).toBe(0.94)
    })

    it('snaps a drawn frame\'s top to the nearest place and drops its height: it runs to the footer', () => {
      const area = honestArea(page, 1, box(0.12, 0.33, 0.7, 0.05))
      expect(area.x).toBe(0.12)
      expect(area.w).toBe(0.7)
      expect(area.y).toBeCloseTo(0.294, 5)
      expect(area.y + area.h).toBeCloseTo(0.892, 5)
      // Already honest, it stays where it is
      expect(honestArea(page, 1, area).y).toBeCloseTo(area.y, 5)
    })

    it('never takes the frame\'s top up into a header that ends right above the block', () => {
      const tight = [
        { id: 'header', kind: 'header', page: 1, box: box(0.1, 0.0455, 0.8, 0.1484) },
        { id: 'b0', kind: 'fixed_text', page: 1, box: box(0.1, 0.1939, 0.8, 0.04) },
        { id: 'footer', kind: 'footer', page: 1, box: box(0.1, 0.8962, 0.8, 0.058) },
      ]
      expect(honestArea(tight, 1, box(0.1, 0.1, 0.8, 0.2)).y).toBeCloseTo(0.1939, 5)
    })

    it('keeps a block a person said to keep as text out of the area\'s reach, but not one only put back', () => {
      expect(keptByPerson({ id: 'b1', kind: 'fixed_text', kindSource: 'person' })).toBe(true)
      expect(keptByPerson({ id: 'b1', kind: 'fixed_text', kindSource: 'engine' })).toBe(false)
      expect(keptByPerson({ id: 'b1', kind: 'ignore', kindSource: 'person' })).toBe(false)
      expect(keptByPerson({ id: 'b1', kind: 'fixed_text', kindSource: 'person' }, new Set(['b1']))).toBe(false)
    })

    it('knows which bands the Word file has of its own, and whether a page has a footer to run to', () => {
      const header = { id: 'header', kind: 'header', engineKind: 'header', roles: [], page: 1, box: box(0.1, 0.03, 0.8, 0.06) }
      const footer = { id: 'footer', kind: 'footer', engineKind: 'footer', roles: [], page: 1, box: box(0.1, 0.9, 0.8, 0.05) }
      const body = { id: 'b1', kind: 'fixed_text', engineKind: 'fixed_text', roles: ['fixed_text', 'ignore'], page: 1, box: box(0.1, 0.2, 0.8, 0.05) }
      expect(ownBands([header, footer, body])).toEqual({ header: true, footer: true })
      expect(ownBands([footer, body])).toEqual({ header: false, footer: true })
      expect(ownBands([body])).toEqual({ header: false, footer: false })
      // A body block marked the header by a person is not the file's own
      expect(ownBands([{ ...body, kind: 'header' }])).toEqual({ header: false, footer: false })
      expect(pageHasFooter([header, footer, body], 1)).toBe(true)
      expect(pageHasFooter([header, body], 1)).toBe(false)
      expect(pageHasFooter([header, footer, body], 2)).toBe(false)
    })

    it('opens the first of several blocks a folded warning names', () => {
      const template = normalizeTemplate({ id: 't1', parts: [], warnings: [
        { code: 'part_not_applied', text_he: 'הסימונים של 2 חלקים לא ישפיעו על הטפסים.', part_id: null, part_ids: ['b4', 'b6'], action: 'pick_part' },
        { code: 'part_not_applied', text_he: 'הסימון של החלק הזה לא ישפיע על הטפסים.', part_id: 'b9', action: 'pick_part' },
      ] })
      expect(template.warnings.map(warning => warning.partId)).toEqual(['b4', 'b9'])
      expect(template.warnings.every(warning => warning.action === 'pick_part')).toBe(true)
    })

    it('keeps the letterhead at the top of the body out of the frame\'s reach: no place above it, never covered', () => {
      const page = [
        { id: 'h', kind: 'header', page: 1, box: box(0.1, 0.03, 0.8, 0.02) },
        { id: 'lh', kind: 'fixed_text', letterhead: true, page: 1, box: box(0.1, 0.06, 0.8, 0.08) },
        { id: 'b1', kind: 'title', page: 1, box: box(0.1, 0.16, 0.8, 0.03) },
        { id: 'b2', kind: 'fixed_text', page: 1, box: box(0.1, 0.2, 0.8, 0.3) },
        { id: 'f', kind: 'footer', page: 1, box: box(0.1, 0.92, 0.8, 0.04) },
      ]
      expect(insertTops(page, 1)).toEqual([0.16, 0.2, 0.5])
      // A title the engine measures a hair inside the letterhead's box is still the first place under it
      const touching = page.map(part => (part.id === 'b1' ? { ...part, box: box(0.1, 0.1385, 0.8, 0.03) } : part))
      expect(insertTops(touching, 1)[0]).toBe(0.1385)
      // A frame dragged up over the letterhead starts under it
      expect(honestArea(page, 1, box(0.1, 0.05, 0.8, 0.2)).y).toBeCloseTo(0.154, 5)
      expect(partsCovered(page, { page: 1, box: box(0.1, 0.05, 0.8, 0.86) }).map(part => part.id)).toEqual(['b1', 'b2'])
      expect(normalizeTemplate({ id: 't', parts: [{ id: 'lh', kind: 'fixed_text', page: 1, box: { x: 0, y: 0, w: 1, h: 0.1 }, letterhead: true }, { id: 'b', kind: 'fixed_text', page: 1, box: { x: 0, y: 0.2, w: 1, h: 0.1 } }] }).parts.map(part => part.letterhead)).toEqual([true, false])
    })

    it('never lifts the frame\'s top onto the line that ends right above the place', () => {
      const lines = [
        { id: 'b1', kind: 'fixed_text', page: 1, box: box(0.1, 0.3, 0.8, 0.0275) },
        { id: 'b2', kind: 'fixed_text', page: 1, box: box(0.1, 0.33, 0.8, 0.02) },
        { id: 'f1', kind: 'footer', page: 1, box: box(0.1, 0.9, 0.8, 0.05) },
      ]
      expect(honestArea(lines, 1, box(0.1, 0.331, 0.8, 0.1)).y).toBeCloseTo(0.3275, 5)
    })

    it('saves a block the engine read as a title as fixed text: the API takes a person\'s six roles only', () => {
      expect(sendableKind({ roles: ['header', 'footer', 'declaration', 'signatures', 'fixed_text', 'ignore'] }, 'title')).toBe('fixed_text')
      expect(sendableKind({ roles: [] }, 'placeholder')).toBe('fixed_text')
      expect(sendableKind({ roles: ['fixed_text', 'ignore'] }, 'ignore')).toBe('ignore')
    })

    it('gives a list a frame, declaration or signatures role as one, and leaves one line out on its own', () => {
      const list = [
        { id: 'l1', kind: 'fixed_text', page: 1, group: 'g1', box: box(0.1, 0.5, 0.8, 0.02) },
        { id: 'l2', kind: 'fixed_text', page: 1, group: 'g1', box: box(0.1, 0.52, 0.8, 0.02) },
        { id: 'l3', kind: 'fixed_text', page: 2, group: 'g1', box: box(0.1, 0.1, 0.8, 0.02) },
        { id: 'solo', kind: 'fixed_text', page: 1, group: null, box: box(0.1, 0.7, 0.8, 0.02) },
      ]
      expect(roleMembers(list, list[1], 'footer').map(part => part.id)).toEqual(['l1', 'l2'])
      expect(roleMembers(list, list[1], 'declaration').map(part => part.id)).toEqual(['l1', 'l2'])
      expect(roleMembers(list, list[1], 'ignore').map(part => part.id)).toEqual(['l2'])
      expect(roleMembers(list, list[1], 'fixed_text').map(part => part.id)).toEqual(['l2'])
      expect(roleMembers(list, list[3], 'header').map(part => part.id)).toEqual(['solo'])
    })

    it('keeps a frame on a page with no place to start where it is, honoured again and again', () => {
      // No body block on the page: nothing to snap to, and no lead to take it up each time
      const bare = [
        { id: 'h', kind: 'header', page: 1, box: box(0.1, 0.02, 0.8, 0.1) },
        { id: 'f', kind: 'footer', page: 1, box: box(0.1, 0.92, 0.8, 0.04) },
      ]
      const once = honestArea(bare, 1, box(0.1, 0.294, 0.8, 0.3))
      expect(once.y).toBeCloseTo(0.294, 5)
      const twice = honestArea(bare, 1, once)
      expect(twice.y).toBeCloseTo(0.294, 5)
    })

    it('steps past places that snap to the same top, so ↓ never stands still', () => {
      // A header box reaching 0.18 over lines starting at 0.15 and 0.172: both draw the frame at 0.18
      const reaching = [
        { id: 'h', kind: 'header', page: 1, box: box(0.1, 0.02, 0.8, 0.16) },
        { id: 'l1', kind: 'fixed_text', page: 1, box: box(0.1, 0.15, 0.8, 0.02) },
        { id: 'l2', kind: 'fixed_text', page: 1, box: box(0.1, 0.172, 0.8, 0.02) },
        { id: 'l3', kind: 'fixed_text', page: 1, box: box(0.1, 0.4, 0.8, 0.02) },
        { id: 'f', kind: 'footer', page: 1, box: box(0.1, 0.92, 0.8, 0.04) },
      ]
      const area = honestArea(reaching, 1, box(0.1, 0.15, 0.8, 0.3))
      expect(area.y).toBeCloseTo(0.18, 5)
      const next = steppedTop(reaching, 1, area, 1)
      expect(next).toBe(0.4)
      expect(honestArea(reaching, 1, { ...area, y: next }).y).toBeGreaterThan(area.y)
      expect(steppedTop(reaching, 1, area, -1)).toBeUndefined()
    })

    it('steps the top one place up or down from the keyboard, and stops at either end', () => {
      const area = honestArea(page, 1, box(0.1, 0.3, 0.8, 0.1))
      expect(steppedTop(page, 1, area, 1)).toBe(0.6)
      expect(steppedTop(page, 1, area, -1)).toBe(0.2)
      expect(steppedTop(page, 1, honestArea(page, 1, box(0.1, 0.2, 0.8, 0.1)), -1)).toBeUndefined()
      expect(steppedTop(page, 1, honestArea(page, 1, box(0.1, 0.7, 0.8, 0.1)), 1)).toBeUndefined()
    })
  })

  it('names the organisation\'s logo and details at the top of the body apart from the text under it', () => {
    const page = [
      { id: 'lh', kind: 'fixed_text', letterhead: true, page: 1, box: box(0.1, 0.06, 0.8, 0.08) },
      { id: 'b1', kind: 'fixed_text', page: 1, box: box(0.1, 0.16, 0.8, 0.03) },
      { id: 'b2', kind: 'fixed_text', page: 1, box: box(0.1, 0.2, 0.8, 0.3) },
    ]
    expect(partGroups(page, 1, null).map(group => [group.kind, group.partIds])).toEqual([['letterhead', ['lh']], ['fixed_text', ['b1', 'b2']]])
  })

  it('lists what a whole form keeps in page order, and names its body by what bounds it', () => {
    const header = { id: 'h', kind: 'header', engineKind: 'header', roles: [] }
    const footer = { id: 'f', kind: 'footer', engineKind: 'footer', roles: [] }
    const body = { id: 'b', kind: 'fixed_text', engineKind: 'fixed_text', roles: ['fixed_text'] }
    const logo = { ...body, id: 'lh', letterhead: true }
    const declaration = { ...body, id: 'd', kind: 'declaration' }
    const signatures = { ...body, id: 's', kind: 'signatures' }
    expect(bodyWords([header, footer, body])).toEqual({ kept: ['bands'], rest: 'whole', useBody: 'use_body', areaBody: 'area_body' })
    expect(bodyWords([header, body])).toEqual({ kept: ['header'], rest: 'whole', useBody: 'use_body_header', areaBody: 'area_body_header' })
    expect(bodyWords([body])).toEqual({ kept: [], rest: 'whole', useBody: 'use_body_none', areaBody: 'area_body_none' })
    // The logo and details are kept, and bound the body whatever the footer
    expect(bodyWords([header, logo, footer, body])).toEqual({ kept: ['bands', 'letterhead'], rest: 'rest', useBody: 'use_body_letterhead', areaBody: 'area_body_letterhead' })
    expect(bodyWords([logo, body]).useBody).toBe('use_body_letterhead')
    // The declaration and signatures are kept too (the form goes in before them): the rest of the body is replaced
    expect(bodyWords([header, logo, body, declaration, signatures, footer]).kept).toEqual(['bands', 'letterhead', 'declaration_signatures'])
    expect(bodyWords([header, body, declaration, footer])).toMatchObject({ kept: ['bands', 'declaration'], rest: 'rest' })
    expect(bodyWords([body, signatures]).kept).toEqual(['signatures'])
    // Left out by the person, they are not kept
    expect(bodyWords([header, footer, { ...declaration, kind: 'ignore' }])).toMatchObject({ kept: ['bands'], rest: 'whole' })
  })

  it('never starts the frame inside the logo and details above, however their box overlaps the next line\'s', () => {
    const page = [
      { id: 'h', kind: 'header', page: 1, box: box(0.1, 0.02, 0.8, 0.03) },
      { id: 'lh', kind: 'fixed_text', letterhead: true, page: 1, box: box(0.1, 0.0587, 0.8, 0.0841) },
      { id: 'b1', kind: 'title', page: 1, box: box(0.1, 0.1416, 0.8, 0.03) },
      { id: 'b2', kind: 'fixed_text', page: 1, box: box(0.1, 0.18, 0.8, 0.3) },
      { id: 'f', kind: 'footer', page: 1, box: box(0.1, 0.92, 0.8, 0.04) },
    ]
    const area = honestArea(page, 1, box(0.1, 0.1428, 0.8, 0.7))
    expect(area.y).toBeCloseTo(0.1428, 4)
    // ↑ from there finds nothing above it, ↓ the next place
    expect(steppedTop(page, 1, area, -1)).toBeUndefined()
    expect(steppedTop(page, 1, area, 1)).toBe(0.18)
  })

  it('draws one outline round the logo and details, across the page\'s text and half into each margin, never below them', () => {
    const page = [
      { id: 'h', kind: 'header', page: 1, box: box(0.1, 0.02, 0.8, 0.03) },
      { id: 'b0', kind: 'fixed_text', letterhead: true, page: 1, box: box(0.4, 0.06, 0.2, 0.05) },
      { id: 'b1', kind: 'fixed_text', letterhead: true, page: 1, box: box(0.35, 0.1, 0.3, 0.03) },
      { id: 'b2', kind: 'fixed_text', page: 1, box: box(0.12, 0.2, 0.76, 0.3) },
    ]
    const outline = letterheadOutline(page, 1)
    expect(outline.partIds).toEqual(['b0', 'b1'])
    // Half into each margin: the text runs 0.1–0.9
    expect(outline.box.x).toBeCloseTo(0.05, 5)
    expect(outline.box.x + outline.box.w).toBeCloseTo(0.95, 5)
    expect(outline.box.y).toBeCloseTo(0.056, 5)
    expect(outline.box.y + outline.box.h).toBeCloseTo(0.13, 5)
    expect(letterheadOutline(page, 2)).toBeNull()
    // Not up against the header or the next block here: its line is drawn just outside its box
    expect(outline).toMatchObject({ underHeader: false, abovePart: false })
    // Never up into the file's own header just over it, even where the header's box runs into its own
    const tight = page.map(part => (part.id === 'h' ? { ...part, box: box(0.1, 0.02, 0.8, 0.039) } : part))
    expect(letterheadOutline(tight, 1).box.y).toBeCloseTo(0.059, 5)
    const overlapping = page.map(part => (part.id === 'h' ? { ...part, box: box(0.1, 0.02, 0.8, 0.043) } : part))
    expect(letterheadOutline(overlapping, 1).box.y).toBeCloseTo(0.063, 5)
    expect(letterheadOutline(overlapping, 1).underHeader).toBe(true)
    // The next block starting inside its box (as on 06): the outline ends at that block's top, and says so
    const crowded = [...page.filter(part => part.id !== 'b2'), { id: 'b3', kind: 'title', page: 1, box: box(0.1, 0.128, 0.8, 0.05) }]
    const tight2 = letterheadOutline(crowded, 1)
    expect(tight2.abovePart).toBe(true)
    expect(tight2.box.y + tight2.box.h).toBeCloseTo(0.128, 5)
    // A block well under it is not "right under it"
    expect(letterheadOutline([...page.filter(part => part.id !== 'b2'), { id: 'b3', kind: 'title', page: 1, box: box(0.1, 0.2, 0.8, 0.05) }], 1).abovePart).toBe(false)
    expect(letterheadOutline(page.filter(part => !part.letterhead), 1)).toBeNull()
  })

  it('runs a label\'s rule to the middle of a thin strip, and 8px down for anything taller', () => {
    // A Word header of a line: 191–198 of a 1000px page, its label at 189
    expect(189 + leaderOffset({ top: 189, mid: 0.1945 }, 1000)).toBe(195)
    expect(leaderOffset({ top: 298, mid: 0.4 }, 1000)).toBe(8)
    // A label pushed below what it names keeps its rule just under its top line
    expect(leaderOffset({ top: 260, mid: 0.2 }, 1000)).toBe(3)
    expect(leaderOffset({ top: 10 }, 1000)).toBe(8)
  })

  it('lists every kind the file has in page order, the organisation\'s logo and details right under the header', () => {
    const counts = new Map([['footer', 1], ['fixed_text', 3], ['letterhead', 1], ['header', 1], ['ignore', 2], ['placeholder', 1]])
    expect(legendKinds(counts)).toEqual([
      { kind: 'header', count: 1 },
      { kind: 'letterhead', count: 1 },
      { kind: 'fixed_text', count: 3 },
      { kind: 'footer', count: 1 },
      { kind: 'ignore', count: 2 },
    ])
  })

  it('counts a block that ends above the body the engine reads (a letterhead) as not the body\'s', () => {
    const body = { page: 1, box: box(0.1, 0.143, 0.8, 0.75) }
    expect(aboveBody({ id: 'b0', page: 1, box: box(0.1, 0.059, 0.8, 0.084) }, body)).toBe(true)
    expect(aboveBody({ id: 'b1', page: 1, box: box(0.1, 0.142, 0.8, 0.031) }, body)).toBe(false)
    expect(aboveBody({ id: 'p2', page: 2, box: box(0.1, 0.05, 0.8, 0.05) }, body)).toBe(false)
    expect(aboveBody({ id: 'b0', page: 1, box: box(0.1, 0.059, 0.8, 0.084) }, null)).toBe(false)
  })

  describe('«כל הגוף שבין הכותרות» on a whole form, then the frame moved', () => {
    const fixed = (id: string, page: number, y: number, kind = 'fixed_text') => ({ id, kind, engineKind: kind, kindSource: 'engine', page, box: box(0.1, y, 0.8, 0.05) })
    const parts = [fixed('p1a', 1, 0.2), fixed('p1b', 1, 0.4), fixed('p2a', 2, 0.2), fixed('p2b', 2, 0.4, 'title')]

    it('leaves the other pages\' body out as a choice, and neither a drag nor ↓ brings it back', () => {
      // The choice: page 2's body left out, as a person's; the area covers page 1's
      const chosen = bodyChoiceIgnores(parts, 1)
      expect(chosen).toEqual(['p2a', 'p2b'])
      const first = correctionParts(parts, { overrides: new Map(chosen.map(id => [id, 'ignore'])), covered: new Set(['p1a', 'p1b']) })
      expect(first.changes).toEqual([{ id: 'p1a', kind: 'ignore' }, { id: 'p1b', kind: 'ignore' }, { id: 'p2a', kind: 'ignore' }, { id: 'p2b', kind: 'ignore' }])
      // Only what the area covers is the area's to put back
      expect(first.ignoredNow).toEqual(['p1a', 'p1b'])
      const autoIgnored = new Set(first.ignoredNow)
      const saved = parts.map(part => ({ ...part, kind: 'ignore', kindSource: 'person' }))

      // A drag down past p1a: it comes back as read, page 2 stays out
      const drag = correctionParts(saved, { covered: new Set(['p1b']), autoIgnored })
      expect(drag.changes).toEqual([{ id: 'p1a', kind: 'fixed_text' }])

      // ↓ to the next place, off page 1's body altogether: page 1 comes back, page 2 still stays out
      const step = correctionParts(saved, { covered: new Set(), autoIgnored })
      expect(step.changes).toEqual([{ id: 'p1a', kind: 'fixed_text' }, { id: 'p1b', kind: 'fixed_text' }])
    })

    it('leaves alone what is not the choice\'s: a block a person said, or a doubted one', () => {
      expect(bodyChoiceIgnores(parts, 1, { skip: part => part.id === 'p2b' })).toEqual(['p2a'])
      expect(bodyChoiceIgnores([...parts, { ...fixed('h2', 2, 0.02), kind: 'header' }], 1)).toEqual(['p2a', 'p2b'])
    })
  })
})

describe('the declaration and signatures inside the frame (FR3-01)', () => {
  const parts = [
    { id: 'b1', page: 1, kind: 'placeholder', box: { x: 0.1, y: 0.30, w: 0.8, h: 0.03 } },
    { id: 'b2', page: 1, kind: 'declaration', box: { x: 0.1, y: 0.60, w: 0.8, h: 0.08 } },
    { id: 'b3', page: 1, kind: 'signatures', box: { x: 0.1, y: 0.72, w: 0.8, h: 0.06 } },
    { id: 'b4', page: 2, kind: 'signatures', box: { x: 0.1, y: 0.40, w: 0.8, h: 0.06 } },
    { id: 'b5', page: 1, kind: 'footer', box: { x: 0, y: 0.92, w: 1, h: 0.06 } },
  ]

  it('finds the kept parts the frame reaches over, on its own page only', () => {
    const area = { page: 1, box: { x: 0.05, y: 0.3, w: 0.9, h: 0.6 } }
    expect(keptInArea(parts, area).map(part => part.id)).toEqual(['b2', 'b3'])
    expect(keptAfterKey(keptInArea(parts, area))).toBe('declaration_signatures')
  })

  it('leaves out a declaration that starts above the frame: it comes before the form', () => {
    const above = [{ id: 'd0', page: 1, kind: 'declaration', box: { x: 0.1, y: 0.25, w: 0.8, h: 0.1 } }, ...parts.slice(2)]
    expect(keptInArea(above, { page: 1, box: { x: 0.05, y: 0.3, w: 0.9, h: 0.6 } }).map(part => part.id)).toEqual(['b3'])
    // At the frame's very top (the form placed just before it), it counts
    expect(keptInArea(parts, { page: 1, box: { x: 0.05, y: 0.602, w: 0.9, h: 0.3 } }).map(part => part.id)).toEqual(['b2', 'b3'])
  })

  it('keeps what the file has after them too, never written over: the demo template (letterhead seed)', () => {
    // tpl-real-demo: «את הטופס יש להגיש למינהל משאבי אנוש» (b3) is the file's line under the signatures
    const letterhead = [
      { id: 'header', page: 1, kind: 'header', box: { x: 0.0952, y: 0.0303, w: 0.8095, h: 0.1019 } },
      { id: 'footer', page: 1, kind: 'footer', box: { x: 0.0952, y: 0.9192, w: 0.8095, h: 0.0505 } },
      { id: 'b0', page: 1, kind: 'placeholder', box: { x: 0.0952, y: 0.1314, w: 0.8095, h: 0.0327 } },
      { id: 'b1', page: 1, kind: 'declaration', box: { x: 0.0952, y: 0.1629, w: 0.8095, h: 0.0481 } },
      { id: 'b2', page: 1, kind: 'signatures', box: { x: 0.0952, y: 0.2098, w: 0.8095, h: 0.0809 } },
      { id: 'b3', page: 1, kind: 'fixed_text', box: { x: 0.0952, y: 0.2895, w: 0.8095, h: 0.0186 } },
    ]
    // The frame from the marker on to the footer, as the page draws it
    const frame = { page: 1, box: { x: 0.0952, y: 0.1314, w: 0.8095, h: 0.7798 } }
    expect(keptInArea(letterhead, frame).map(part => part.id)).toEqual(['b1', 'b2', 'b3'])
    expect(keptAfterKey(keptInArea(letterhead, frame))).toBe('declaration_signatures')
    // Only the marker the form fills is under the frame (the page leaves it out): the card says no «במקום…»
    expect(partsCovered(letterhead, frame).map(part => part.id)).toEqual(['b0'])
    // A body block above the declaration is still written over
    const before = [...letterhead, { id: 'b9', page: 1, kind: 'fixed_text', box: { x: 0.0952, y: 0.145, w: 0.8095, h: 0.012 } }]
    expect(partsCovered(before, frame).map(part => part.id)).toEqual(['b0', 'b9'])
  })

  it('on a whole form, writes over the old body after them: only the declaration and signatures stay', () => {
    // full_form: the old form's body after its signatures is the old form's, and the new form takes its place
    const whole = [
      { id: 'd', page: 1, kind: 'declaration', box: { x: 0.1, y: 0.6, w: 0.8, h: 0.06 } },
      { id: 's', page: 1, kind: 'signatures', box: { x: 0.1, y: 0.67, w: 0.8, h: 0.06 } },
      { id: 'old', page: 1, kind: 'fixed_text', box: { x: 0.1, y: 0.75, w: 0.8, h: 0.05 } },
      { id: 'f', page: 1, kind: 'footer', box: { x: 0, y: 0.92, w: 1, h: 0.06 } },
    ]
    const frame = { page: 1, box: { x: 0.05, y: 0.2, w: 0.9, h: 0.7 } }
    expect(keptInArea(whole, frame, { trailing: false }).map(part => part.id)).toEqual(['d', 's'])
    expect(partsCovered(whole, frame, { trailing: false }).map(part => part.id)).toEqual(['old'])
    expect(keptAfterKey(keptInArea(whole, frame, { trailing: false }))).toBe('declaration_signatures')
    // The same parts as a letterhead: the line after them follows the form
    expect(keptInArea(whole, frame).map(part => part.id)).toEqual(['d', 's', 'old'])
    expect(partsCovered(whole, frame)).toEqual([])
  })

  it('names one kind alone, and none when the frame ends above them or is a line', () => {
    expect(keptAfterKey(keptInArea(parts, { page: 1, box: { x: 0.05, y: 0.3, w: 0.9, h: 0.35 } }))).toBe('declaration')
    expect(keptInArea(parts, { page: 1, box: { x: 0.05, y: 0.3, w: 0.9, h: 0.2 } })).toEqual([])
    expect(keptAfterKey([])).toBeNull()
    expect(keptInArea(parts, { page: 1, box: { x: 0.05, y: 0.5, w: 0.9, h: 0.006 }, insertion: true })).toEqual([])
  })
})

describe('the template\'s sample framed where our content landed', () => {
  it('frames the first body the engine drew, as POST /templates/{id}/test gives it', () => {
    const answer = {
      pages: [{ page: 1, url: 'data:image/png;base64,x' }],
      parts: [
        { kind: 'header', page: 1, box: { x: 0.06, y: 0.02, w: 0.88, h: 0.14 } },
        { kind: 'body', page: 1, box: { x: 0.06, y: 0.72, w: 0.88, h: 0.16 } },
        { kind: 'signatures', page: 1, box: { x: 0.06, y: 0.65, w: 0.88, h: 0.06 } },
        { kind: 'body', page: 1, box: { x: 0.06, y: 0.18, w: 0.88, h: 0.4 } },
      ],
    }
    // The form's own body, not the approvals after the signatures: the frame never spans the signatures
    expect(sampleFrame(answer)).toEqual({ page: 1, box: { x: 0.06, y: 0.18, w: 0.88, h: 0.4 } })
    expect(sampleFrame({ pages: [], parts: [{ kind: 'body', page: '2', box: { x: '0.1', y: '0.1', w: '0.8', h: '0.5' } }] }))
      .toEqual({ page: 2, box: { x: 0.1, y: 0.1, w: 0.8, h: 0.5 } })
  })

  it('frames a Word template\'s sample where the form\'s content starts, passing over its title alone (engine 0.5.3.16)', () => {
    // Engine 0.5.3.16's real render of the technion template (A's fixture generate-template-parts.json, case
    // `technion`): the form's title alone at the foot of page 2, its sections from the top of page 3
    const technion = {
      pages: [1, 2, 3, 4].map(page => ({ page, url: `p${page}` })),
      parts: [
        { kind: 'body', page: 2, box: { x: 0.0605, y: 0.7724, w: 0.879, h: 0.0229 } },
        { kind: 'body', page: 3, box: { x: 0.0605, y: 0.1301, w: 0.879, h: 0.7275 } },
        { kind: 'declaration', page: 4, box: { x: 0.0605, y: 0.1282, w: 0.879, h: 0.0358 } },
        { kind: 'signatures', page: 4, box: { x: 0.0605, y: 0.164, w: 0.879, h: 0.1738 } },
      ],
    }
    expect(sampleFrame(technion)).toEqual({ page: 3, box: { x: 0.0605, y: 0.1301, w: 0.879, h: 0.7275 } })

    // Its `appraisers` case: the title and the first section at the foot of page 3, the rest on page 4.
    // The first run holding content is framed, not the tallest
    const appraisers = {
      pages: [1, 2, 3, 4].map(page => ({ page, url: `p${page}` })),
      parts: [
        { kind: 'body', page: 3, box: { x: 0.1512, y: 0.5335, w: 0.6976, h: 0.1985 } },
        { kind: 'body', page: 4, box: { x: 0.1512, y: 0.0862, w: 0.6976, h: 0.6888 } },
      ],
    }
    expect(sampleFrame(appraisers)).toEqual({ page: 3, box: { x: 0.1512, y: 0.5335, w: 0.6976, h: 0.1985 } })

    // A sliver is passed over as before, for the run that follows; the approvals after the signatures never framed first
    const sliver = {
      parts: [
        { kind: 'body', page: 1, box: { x: 0.08, y: 0.86, w: 0.84, h: 0.0119 } },
        { kind: 'body', page: 2, box: { x: 0.08, y: 0.07, w: 0.84, h: 0.42 } },
        { kind: 'declaration', page: 2, box: { x: 0.08, y: 0.5, w: 0.84, h: 0.08 } },
        { kind: 'signatures', page: 2, box: { x: 0.08, y: 0.58, w: 0.84, h: 0.06 } },
        { kind: 'body', page: 2, box: { x: 0.08, y: 0.64, w: 0.84, h: 0.12 } },
      ],
    }
    expect(sampleFrame(sliver)).toEqual({ page: 2, box: { x: 0.08, y: 0.07, w: 0.84, h: 0.42 } })
  })

  it('frames a very short form by its first run at least a line tall, when none holds more', () => {
    const short = { kind: 'body', page: 1, box: { x: 0.1, y: 0.3, w: 0.8, h: 0.03 } }
    expect(sampleFrame({ parts: [short] })).toEqual({ page: 1, box: short.box })
    const line = { kind: 'body', page: 1, box: { x: 0.1, y: 0.3, w: 0.8, h: 0.012 } }
    expect(sampleFrame({ parts: [line] })).toEqual({ page: 1, box: line.box })
    expect(sampleFrame({ parts: [{ ...line, box: { ...line.box, h: 0.0119 } }] })).toBeNull()
  })

  it('frames nothing when the engine does not say where (a Word template\'s sample before engine 0.5.3.16)', () => {
    expect(sampleFrame({ pages: [{ page: 1, url: 'x' }], parts: [] })).toBeNull()
    // The form's own declaration and signatures alone say nothing of where its body is
    expect(sampleFrame({ parts: [{ kind: 'declaration', page: 1, box: { x: 0.1, y: 0.6, w: 0.8, h: 0.1 } }, { kind: 'signatures', page: 1, box: { x: 0.1, y: 0.7, w: 0.8, h: 0.08 } }] })).toBeNull()
    expect(sampleFrame({ pages: [{ page: 1, url: 'x' }] })).toBeNull()
    // The stand-in's old guess at the shape is not the API's: not read
    expect(sampleFrame({ content: [{ page: 1, box: { x: 0.1, y: 0.2, w: 0.8, h: 0.3 } }] })).toBeNull()
    expect(sampleFrame({ parts: [{ kind: 'body', page: 1, box: { x: 0.1, y: 0.5, w: 0.8, h: 0.005 } }] })).toBeNull()
    expect(sampleFrame(null)).toBeNull()
  })

  it('answers a Word template\'s sample with the form\'s body as the API does, and frames it; our own page as before', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-27T09:00:00Z'))
    const state: any = { templates: seedTemplates([{ id: 'seed', name: 'הבסיסית', description: '', thumbnail_url: 'data:x' }]) }
    const word = routeTemplates(state, 'POST', ['templates', 'word'], { file: { name: 'נייר מכתבים.docx' } }).template
    vi.setSystemTime(new Date('2026-10-27T09:00:05Z'))
    routeTemplates(state, 'GET', ['templates', word.id])
    const wordSample = routeTemplates(state, 'POST', ['templates', word.id, 'test'])
    expect(wordSample.parts.map((part: any) => part.kind)).toEqual(['body'])
    expect(sampleFrame(wordSample)).toEqual({ page: 1, box: wordSample.parts[0].box })

    const quick = routeTemplates(state, 'POST', ['templates', 'quick'], { name_he: 'מהירה', org_name_he: 'המחלקה', lines: [] }).template
    const ownPage = routeTemplates(state, 'POST', ['templates', quick.id, 'test'])
    expect(sampleFrame(ownPage)).toEqual({ page: 1, box: { x: 56 / 595, y: 124 / 842, w: 483 / 595, h: 258 / 842 } })
  })
})
