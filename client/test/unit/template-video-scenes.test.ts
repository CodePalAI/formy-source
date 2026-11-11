import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { PDF_SCROLLER, findLabel, groupLabel, locateField, locateImages, parsePdfXml, pickPdfPage, scrollWithin, validPdfPage, viewerLayout } from '~/scripts/how-to-videos/pdf-view.mjs'
import { EASES, GLIDE, PHONE_SCREEN, Recorder, Segment, Stepper, captureStats, concatLines, controlName, frameCount, frameRuns, groupScroll, holeFills, mergeFrames, signatureStrokes, typingTarget, unionBox } from '~/scripts/how-to-videos/recorder.mjs'
import { pickRow, seedRows, setStackEnv } from '~/scripts/how-to-videos/seed.mjs'
import {
  DEFAULT_SUBMISSIONS,
  FEATURE_PLANS,
  PUBLIC_PLANS,
  SIGNED_LIMITS,
  STEPS,
  TOUR_DWELL_MS,
  TOUR_SCROLL_MS,
  answerFor,
  checkScenes,
  compileScenes,
  customiseForm,
  fillField,
  demoIdNumber,
  formSettings,
  normalizeSeed,
  partyIndex,
  partyOf,
  pdfFocusFields,
  pdfSource,
  phoneValue,
  prefillQuery,
  readiness,
  requiredPlan,
  resolveBlock,
  resolveField,
  resolveProperty,
  rowsOf,
  splitSegment,
  stepReference,
  storedValue,
  validateScenes,
  ownerPdfLink,
  PDF_REQUEST_MS,
  SUBMIT_MS,
  isSubmission,
  pollPdf,
} from '~/scripts/how-to-videos/steps.mjs'

// Declarative template showcase captures (scripts/how-to-videos/steps.mjs and
// seed.mjs): a worker's scenes file is data, checked before any stack is up,
// and the demo responses it seeds are invented Hebrew data.

const properties = [
  { id: 'car-header', name: 'כותרת', type: 'nf-text', content: '<h1>הסכם מכר רכב</h1><p>מלאו את פרטי הרכב והצדדים.</p>' },
  { id: 'car-seller-name', name: 'שם מלא — המוכר', type: 'text', required: true },
  { id: 'car-seller-id', name: 'תעודת זהות — המוכר', type: 'text' },
  { id: 'car-buyer-name', name: 'שם מלא — הקונה', type: 'text', required: true },
  { id: 'car-buyer-phone', name: 'טלפון — הקונה', type: 'phone_number' },
  { id: 'car-email', name: 'אימייל', type: 'email' },
  { id: 'car-gearbox', name: 'תיבת הילוכים', type: 'select', select: { options: [{ id: 'a', name: 'אוטומטית' }, { id: 'm', name: 'ידנית' }] } },
  { id: 'car-extras', name: 'תוספות', type: 'multi_select', multi_select: { options: [{ id: 'r', name: 'רדיו' }, { id: 'g', name: 'גג' }] } },
  { id: 'car-notes', name: 'הערות וסעיפים נוספים', type: 'text', multi_lines: true },
  { id: 'car-docs', name: 'צירוף מסמכים', type: 'files' },
  { id: 'car-sign-date', name: 'תאריך החתימה', type: 'date' },
  { id: 'car-buyer-signature', name: 'חתימת הקונה', type: 'signature' },
  { id: 'car-internal', name: 'שדה פנימי', type: 'text', hidden: true },
  { id: 'car-agree', name: 'אני מאשר/ת את פרטי ההסכם', type: 'checkbox' },
  { id: 'car-price', name: 'מחיר', type: 'number' },
]

const scenesFile = (overrides = {}) => ({
  template: 'car-sale-agreement-form-template',
  seed: { submissions: 2 },
  segments: [
    { kind: 'desktop', steps: [{ chapter: 'מה זה' }, { openForm: {} }, { say: 'what' }, { tour: [{ field: 'שם מלא — המוכר', label: 'הצדדים' }] }] },
    { kind: 'phone', steps: [{ openForm: {} }, { say: 'fill' }, { fill: { 'שם מלא — הקונה': 'עמיר לוי' } }, { sign: { field: 'חתימת הקונה' } }, { submit: {} }] },
    { kind: 'desktop', steps: [{ openResponses: {} }, { say: 'get' }, { openSubmission: { row: 0, focus: 'צירוף מסמכים' } }, { openPdf: {} }] },
  ],
  ...overrides,
})

describe('field references', () => {
  it('finds a field by id, id suffix, label typed with a plain hyphen, or a unique fragment', () => {
    expect(resolveField(properties, 'car-buyer-name').id).toBe('car-buyer-name')
    expect(resolveField(properties, 'buyer-phone').id).toBe('car-buyer-phone')
    expect(resolveField(properties, 'שם מלא - הקונה').id).toBe('car-buyer-name')
    expect(resolveField(properties, 'הילוכים').id).toBe('car-gearbox')
  })

  it('names the fields when a reference is ambiguous or unknown', () => {
    expect(() => resolveField(properties, 'שם מלא')).toThrow(/matches 2 fields/)
    expect(() => resolveField(properties, 'מספר רישוי')).toThrow(/no field "מספר רישוי"\. Fields: .*"שם מלא — המוכר"/)
    // Layout blocks are not fields.
    expect(() => resolveField(properties, 'כותרת')).toThrow(/no field/)
  })

  it('finds a layout block by id, name or its own text, and a field before a block', () => {
    expect(resolveBlock(properties, 'car-header').id).toBe('car-header')
    expect(resolveBlock(properties, 'כותרת').id).toBe('car-header')
    expect(resolveBlock(properties, { block: 'מלאו את פרטי הרכב' }).id).toBe('car-header')
    expect(() => resolveBlock(properties, 'תמונה')).toThrow(/no block "תמונה"\. Blocks: "כותרת" \(nf-text\)/)
    expect(resolveProperty(properties, 'מחיר').id).toBe('car-price')
    expect(resolveProperty(properties, 'כותרת').id).toBe('car-header')
    expect(() => resolveProperty(properties, 'מספר רישוי')).toThrow(/no field "מספר רישוי"/)
  })
})

describe('demo answers', () => {
  it('makes valid, distinct Israeli ID numbers', () => {
    const ids = Array.from({ length: 20 }, (_, row) => demoIdNumber(row))
    expect(new Set(ids).size).toBe(20)
    for (const id of ids) {
      expect(id).toMatch(/^\d{9}$/)
      const sum = [...id].reduce((total, digit, i) => {
        const value = Number(digit) * (i % 2 ? 2 : 1)
        return total + (value > 9 ? value - 9 : value)
      }, 0)
      expect(sum % 10, id).toBe(0)
    }
  })

  it('answers by type and label with invented people and example.com addresses', () => {
    expect(answerFor(resolveField(properties, 'אימייל'), 0).value).toMatch(/@example\.com$/)
    // Phones are stored the way the phone input saves them.
    expect(answerFor(resolveField(properties, 'טלפון — הקונה'), 0).value).toMatch(/^IL\+9725\d{8}$/)
    expect(answerFor(resolveField(properties, 'תיבת הילוכים'), 1).value).toBe('ידנית')
    expect(answerFor(resolveField(properties, 'תעודת זהות — המוכר'), 0).value).toBe(demoIdNumber(0))
    expect(answerFor(resolveField(properties, 'חתימת הקונה'), 0)).toEqual({ value: null, media: 'signature' })
  })

  it('makes the two sides of a two-party form different people', () => {
    expect(partyOf('שם מלא — המוכר')).toBe('מוכר')
    expect(partyOf('חתימת הקונה')).toBe('קונה')
    expect(partyOf('תיבת הילוכים')).toBe('')
    const seller = resolveField(properties, 'שם מלא — המוכר')
    const buyer = resolveField(properties, 'שם מלא — הקונה')
    expect(partyIndex(properties, seller)).toBe(0)
    expect(partyIndex(properties, buyer)).toBe(1)
    expect(answerFor(seller, 0, 0).value).not.toBe(answerFor(buyer, 0, 1).value)
  })
})

describe('seeded responses', () => {
  it('fills every visible field of a demo row, cycles per-row answers and keeps an explicit row to its answers', () => {
    const { rows, generic } = seedRows(properties, {
      answers: { 'תיבת הילוכים': ['ידנית', 'אוטומטית'], 'תוספות': ['רדיו', 'גג'] },
      rows: [{ 'שם מלא — הקונה': 'עמיר לוי', 'מחיר': '68000', _minutesAgo: 5 }],
    }, 3)
    expect(rows).toHaveLength(3)
    expect(rows.map((row) => row.data['car-gearbox'])).toEqual(['ידנית', 'אוטומטית', 'ידנית'])
    // A flat list for a multi-select is the whole answer of every row.
    expect(rows[2].data['car-extras']).toEqual(['רדיו', 'גג'])
    expect(rows[0].data['car-buyer-name']).toBe('עמיר לוי')
    expect(rows[0].data['car-price']).toBe(68000)
    expect(rows[1].data['car-buyer-name']).not.toBe('עמיר לוי')
    // The explicit row: its answers, required fields, and a signature; no optional extras.
    expect(rows[0].data['car-seller-name']).toBeTruthy()
    expect(rows[0].data).not.toHaveProperty('car-seller-id')
    expect(rows[0].media.map((item) => item.kind)).toEqual(['signature'])
    expect(rows[1].data['car-seller-id']).toMatch(/^\d{9}$/)
    expect(rows[1].media.map((item) => item.kind).sort()).toEqual(['files', 'signature'])
    expect(rows[0].data).not.toHaveProperty('car-internal')
    expect(rows[0].data).not.toHaveProperty('car-header')
    expect(rows[0].minutesAgo).toBe(5)
    expect(rows[1].minutesAgo).toBeLessThan(rows[2].minutesAgo)
    expect(generic).toEqual([])
  })

  it('takes explicit responses from submissions or answers lists and fills them per autofill', () => {
    const seed = { submissions: [{ 'שם מלא — הקונה': 'דנה כהן', 'חתימת הקונה': null }, { 'שם מלא — הקונה': 'יואב רז' }], autofill: 'none' }
    expect(normalizeSeed(seed).count).toBe(2)
    const { rows } = seedRows(properties, seed)
    expect(rows).toHaveLength(2)
    expect(rows[0].data).toEqual({ 'car-buyer-name': 'דנה כהן' })
    // null is unsigned; autofill 'none' leaves the rest empty.
    expect(rows[0].media).toEqual([])
    expect(rows[1].media).toEqual([])
    const all = seedRows(properties, { answers: [{ 'שם מלא — הקונה': 'דנה כהן' }], autofill: 'all' })
    expect(all.rows[0].data['car-seller-id']).toMatch(/^\d{9}$/)
    expect(normalizeSeed({}).count).toBe(DEFAULT_SUBMISSIONS)
    expect(normalizeSeed({ submissions: 6, rows: [{}] }).count).toBe(6)
    expect(normalizeSeed({ customize: { remove: ['x'] } }).customise).toEqual({ remove: ['x'] })
  })

  it('takes fixture files for a file field and flags guessed answers', () => {
    const { rows, generic } = seedRows([...properties, { id: 'x', name: 'מטרת הפנייה', type: 'text', required: true }], { files: { 'צירוף מסמכים': ['a.pdf', 'b.pdf'] } }, 1)
    expect(rows[0].media.find((item) => item.kind === 'files').files).toEqual(['a.pdf', 'b.pdf'])
    expect(generic).toEqual(['מטרת הפנייה'])
  })

  it('cycles arrays by row except whole multi-select and file answers', () => {
    expect(pickRow({ type: 'text' }, ['a', 'b'], 3)).toBe('b')
    expect(pickRow({ type: 'multi_select' }, ['a', 'b'], 3)).toEqual(['a', 'b'])
    expect(pickRow({ type: 'multi_select' }, [['a'], ['b']], 1)).toEqual(['b'])
    expect(pickRow({ type: 'files' }, ['x.pdf'], 5)).toEqual(['x.pdf'])
  })

  it('switches pricing in the worktree stack env file only when it changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'seed-env-'))
    writeFileSync(join(dir, '.env.codex'), 'APP_ENV=codex\nPRICING_ENABLED=false\n')
    expect(setStackEnv(dir, 'PRICING_ENABLED', 'true')).toBe(true)
    expect(setStackEnv(dir, 'PRICING_ENABLED', 'true')).toBe(false)
    expect(setStackEnv(join(dir, 'missing'), 'PRICING_ENABLED', 'true')).toBe(false)
  })
})

describe('form customisation and stored values', () => {
  it('edits blocks, help and field settings, removes fields, and refuses to break logic', () => {
    const { properties: next, ops } = customiseForm(properties, {
      blocks: { 'כותרת': '<h1>יום עיון</h1>' },
      help: { 'אימייל': 'לשם נשלח את ההסכם' },
      fields: { 'מחיר': { required: true, id: 'ignored' } },
      remove: ['שדה פנימי'],
    })
    expect(next.find((p) => p.id === 'car-header').content).toBe('<h1>יום עיון</h1>')
    expect(next.find((p) => p.id === 'car-email').help).toBe('לשם נשלח את ההסכם')
    expect(next.find((p) => p.id === 'car-price').required).toBe(true)
    expect(next.some((p) => p.id === 'car-internal')).toBe(false)
    // The original is untouched; ops replay the same edits on the saved form.
    expect(properties.find((p) => p.id === 'car-price').required).toBeUndefined()
    expect(ops).toEqual([
      { id: 'car-header', set: { content: '<h1>יום עיון</h1>' } },
      { id: 'car-email', set: { help: 'לשם נשלח את ההסכם' } },
      { id: 'car-price', set: { required: true } },
      { id: 'car-internal', remove: true },
    ])
    const withLogic = [...properties, { id: 'car-extra', name: 'פרטים', type: 'text', logic: { conditions: { value: { property_meta: { id: 'car-gearbox' } } } } }]
    expect(() => customiseForm(withLogic, { remove: ['תיבת הילוכים'] })).toThrow(/is used by the logic of "פרטים"/)
    expect(() => customiseForm(properties, { blocks: { 'מחיר': 'x' } })).toThrow(/no block "מחיר"/)
    expect(customiseForm(properties, null)).toEqual({ properties, ops: [] })
  })

  it('stores phones, dates and numbers the way the form saves them, and prefills by URL', () => {
    expect(phoneValue('052-123-4567')).toBe('IL+972521234567')
    expect(phoneValue('+972 52 123 4567')).toBe('IL+972521234567')
    expect(phoneValue('IL+972521234567')).toBe('IL+972521234567')
    expect(storedValue({ type: 'date' }, 'today')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(storedValue({ type: 'date', with_time: true }, 'today')).toMatch(/T09:00$/)
    expect(storedValue({ type: 'number' }, ' 12 ')).toBe(12)
    expect(storedValue({ type: 'text' }, '12')).toBe('12')
    const query = prefillQuery(properties, { 'מחיר': '68000', 'טלפון — הקונה': '0521234567', 'תוספות': ['רדיו', 'גג'], 'אני מאשר/ת': true })
    expect(query.get('car-price')).toBe('68000')
    expect(query.get('car-buyer-phone')).toBe('IL+972521234567')
    expect(query.getAll('car-extras[]')).toEqual(['רדיו', 'גג'])
    expect(query.get('car-agree')).toBe('true')
    expect(prefillQuery(properties, { 'אני מאשר/ת': false }).has('car-agree')).toBe(false)
  })
})

describe('scenes files', () => {
  it('accepts a valid file and lists its narration lines', () => {
    const report = validateScenes(scenesFile())
    expect(report.errors).toEqual([])
    expect(report.says).toEqual(['what', 'fill', 'get'])
  })

  it('reports unknown steps, compound steps, duplicate lines and a bad seed', () => {
    const report = validateScenes(scenesFile({
      seed: { plan: 'gold', rows: {}, owner: 'נועה' },
      segments: [{ kind: 'tablet', steps: [{ say: 'a' }, { say: 'a' }, { swipe: {} }, { click: 'x', wait: 2 }] }],
    }))
    expect(report.errors.join('\n')).toMatch(/seed\.plan: "gold" is not a public plan/)
    expect(report.errors.join('\n')).toMatch(/seed\.owner/)
    expect(report.errors.join('\n')).toMatch(/seed\.rows/)
    expect(report.errors.join('\n')).toMatch(/kind must be desktop or phone/)
    expect(report.errors.join('\n')).toMatch(/unknown step "swipe"/)
    expect(report.errors.join('\n')).toMatch(/exactly one key/)
    expect(report.errors.join('\n')).toMatch(/duplicate line ids a/)
  })

  it('checks fields, options, field types and fixture files against the template', () => {
    const def = scenesFile()
    def.segments[1].steps.push(
      { choose: { field: 'תיבת הילוכים', option: 'חצי אוטומטית' } },
      { sign: { field: 'תאריך החתימה' } },
      { upload: { field: 'צירוף מסמכים', files: ['fixtures/missing.pdf'] } },
      { fill: { 'מספר רישוי': '12-345-67' } },
    )
    const { errors, warnings } = checkScenes(def, properties, { resolvePath: (p) => `/scenes/${p}`, exists: () => false })
    const text = errors.join('\n')
    expect(text).toMatch(/"חצי אוטומטית" is not an option of "תיבת הילוכים" \(אוטומטית \/ ידנית\)/)
    expect(text).toMatch(/"תאריך החתימה" is a date field, not a signature/)
    expect(text).toMatch(/no file fixtures\/missing\.pdf \(looked for \/scenes\/fixtures\/missing\.pdf\)/)
    expect(text).toMatch(/no field "מספר רישוי"/)
    expect(warnings).toEqual([])
    expect(checkScenes(scenesFile(), properties).errors).toEqual([])
  })

  it('checks seeded answers, customisation, prefill and focus targets against the customised form', () => {
    const def = scenesFile({
      seed: {
        customise: { remove: ['הערות וסעיפים'], fields: { 'מחיר': { required: true } } },
        rows: [{ 'תיבת הילוכים': 'חשמלית', 'תאריך החתימה': '13/10/2025', 'טלפון — הקונה': 'שלום', 'הערות וסעיפים נוספים': 'x', _at: '2025-10-01 09:00' }],
        files: { 'צירוף מסמכים': ['fixtures/a.pdf'] },
      },
    })
    def.segments[0].steps.push(
      { openForm: { prefill: { 'מחיר': 'הרבה' }, scrollTo: 'כותרת' } },
      { focus: { column: 'מספר רישוי' } },
      { tour: [{ block: 'כותרת', label: 'פתיח' }] },
    )
    const { errors, properties: customised } = checkScenes(def, properties, { resolvePath: (p) => p, exists: () => true })
    const text = errors.join('\n')
    expect(customised.some((p) => p.id === 'car-notes')).toBe(false)
    expect(text).toMatch(/"חשמלית" is not an option of "תיבת הילוכים"/)
    expect(text).toMatch(/תאריך החתימה.*YYYY-MM-DD/)
    expect(text).toMatch(/טלפון — הקונה.*phone/)
    expect(text).toMatch(/no field "הערות וסעיפים נוספים"/)
    expect(text).toMatch(/מחיר.*number/)
    expect(text).toMatch(/no field "מספר רישוי"/)
    expect(text).not.toMatch(/פתיח|כותרת/)
    // After seeding, the form on the stack is already customised.
    expect(checkScenes(scenesFile(), customised, { customised: true }).errors).toEqual([])
  })

  it('validates the new step shapes before any template is read', () => {
    const report = validateScenes(scenesFile({
      seed: { submissions: 40, autofill: 'some', customise: { rename: {} } },
      segments: [{
        kind: 'phone',
        label: { title: 'הנרשם', note: 'בטלפון' },
        steps: [
          { openResponses: { view: 'grid' } },
          { exportResponses: { format: 'pdf' } },
          { sign: { consent: 'yes' } },
          { check: {} },
          { openForm: { prefill: ['x'] } },
          { tour: [{ label: 'בלי יעד' }] },
          { handover: { ms: 400 } },
          { click: { target: 'button', until: 5 } },
        ],
      }],
    }))
    const text = report.errors.join('\n')
    expect(text).toMatch(/at most 25 earlier responses \(got 40\)/)
    expect(text).toMatch(/seed\.autofill/)
    expect(text).toMatch(/seed\.customise\.rename: unknown/)
    expect(text).toMatch(/view is 'overview' or 'table'/)
    expect(text).toMatch(/format is xlsx or csv/)
    expect(text).toMatch(/consent is true or false/)
    expect(text).toMatch(/steps\[3\]: check needs a field/)
    expect(text).toMatch(/steps\[7\]: until is a target/)
    expect(text).toMatch(/prefill is an object keyed by field/)
    expect(text).toMatch(/every tour stop needs field, fields, block or target/)
    // A phone chip label with a note, and the handover marker, are fine.
    expect(text).not.toMatch(/\.label:|steps\[6\]/)
  })

  it('tours dwell on each stop: a short scroll, then a long hold, unless the stop says otherwise', async () => {
    const calls = []
    const s = {
      page: { locator: (selector) => ({ first: () => ({ name: selector }) }) },
      hidePointer: async () => { calls.push(['hidePointer']) },
      blurActive: async () => { calls.push(['blur']) },
      scrollTo: async (locator, wait, { block }) => { calls.push(['scroll', locator.name, wait, block]) },
      focus: async (locator, { label, kind }) => { calls.push(['focus', locator.name, label, kind]) },
      pause: async (wait) => { calls.push(['pause', wait]) },
    }
    await STEPS.tour.run(s, [
      { target: '#a', label: 'א' },
      { target: '#b', label: 'ב', scroll: 600, ms: 3000, align: 'start' },
      // rung where they are, the page still
      { target: '#c', label: 'ג', scroll: false },
      { target: '#d', label: 'ד', align: 'none' },
    ], {})
    // a stop must still read 1.2 s when the edit plays the tour up to 1.8x faster
    expect(TOUR_SCROLL_MS).toBe(400)
    expect(TOUR_DWELL_MS).toBeGreaterThanOrEqual(1200 * 1.8)
    expect(calls).toEqual([
      // no pointer on the content, and no focus ring left by a form that focuses its first field
      ['hidePointer'], ['blur'],
      ['scroll', '#a', TOUR_SCROLL_MS, 'center'], ['focus', '#a', 'א', 'tour'], ['pause', TOUR_DWELL_MS],
      ['scroll', '#b', 600, 'start'], ['focus', '#b', 'ב', 'tour'], ['pause', 3000],
      ['focus', '#c', 'ג', 'tour'], ['pause', TOUR_DWELL_MS],
      ['focus', '#d', 'ד', 'tour'], ['pause', TOUR_DWELL_MS],
    ])
    const def = scenesFile()
    def.segments[0].steps.push({ tour: [{ target: '#a', align: 'middle' }, { target: '#b', scroll: 'slow' }, { target: '#c', scroll: false, align: 'none' }] })
    const errors = validateScenes(def).errors.join('\n')
    expect(errors).toMatch(/a tour stop's align is center, start, end, none/)
    expect(errors).toMatch(/a tour stop's scroll is its glide in ms, or false for none/)
    expect(errors.match(/tour stop's/g)).toHaveLength(2)
  })

  it('shows a tour stop of several fields as one box, their whole rows, scrolled into view together', async () => {
    const calls = []
    const boxes = {
      'open-form-field-a': { x: 200, y: 100, width: 170, height: 60 },
      'open-form-field-b': { x: 20, y: 100, width: 170, height: 60 },
      'open-form-field-c': { x: 200, y: 170, width: 170, height: 60 },
    }
    const s = {
      page: {
        getByTestId: (id) => ({ first: () => ({ id, isVisible: async () => true }) }),
        // every field block on the page: one full-width field further down, one on a hidden page
        locator: () => ({ evaluateAll: async () => [...Object.values(boxes), { x: 20, y: 400, width: 350, height: 60 }, { x: 0, y: 0, width: 0, height: 0 }] }),
      },
      hidePointer: async () => { calls.push(['hidePointer']) },
      blurActive: async () => { calls.push(['blur']) },
      scrollToAll: async (blocks, wait, { block }) => { calls.push(['scrollAll', blocks.map((b) => b.id), wait, block]) },
      settledBox: async (block) => boxes[block.id],
      focusBox: async (box, { label, kind }) => { calls.push(['focusBox', box, label, kind]) },
      pause: async (wait) => { calls.push(['pause', wait]) },
    }
    const ctx = { form: { properties: [{ id: 'a', name: 'שם הרוכש', type: 'text' }, { id: 'b', name: 'טלפון', type: 'phone_number' }, { id: 'c', name: 'דוא״ל', type: 'email' }] } }
    await STEPS.tour.run(s, [{ fields: ['שם הרוכש', 'דוא״ל'], label: 'פרטי הרוכש' }, { fields: ['טלפון'], label: 'טלפון', scroll: false }], ctx)
    expect(calls).toEqual([
      ['hidePointer'], ['blur'],
      ['scrollAll', ['open-form-field-a', 'open-form-field-c'], TOUR_SCROLL_MS, 'center'],
      // the two half-width fields' rows, as wide as the form's fields
      ['focusBox', { x: 20, y: 100, width: 350, height: 130 }, 'פרטי הרוכש', 'tour'],
      ['pause', TOUR_DWELL_MS],
      // scroll: false: rung where it is
      ['focusBox', { x: 20, y: 100, width: 350, height: 60 }, 'טלפון', 'tour'],
      ['pause', TOUR_DWELL_MS],
    ])
    const def = scenesFile()
    def.segments[0].steps.push({ tour: [{ fields: ['מחיר', 'אין שדה כזה'] }] }, { tour: [{ fields: [] }] })
    const text = checkScenes(def, properties, { resolvePath: (p) => p, exists: () => true }).errors.join('\n')
    expect(text).toMatch(/no field "אין שדה כזה"/)
    expect(validateScenes(def).errors.join('\n')).toMatch(/a tour stop's fields is a list of fields/)
  })

  it('measures a group of boxes as one: its union, the rows it fills, and the scroll that shows it', () => {
    expect(unionBox([{ x: 10, y: 20, width: 30, height: 40 }, { x: 0, y: 50, width: 20, height: 30 }])).toEqual({ x: 0, y: 20, width: 40, height: 60 })
    expect(unionBox([])).toBeNull()
    expect(rowsOf([{ x: 200, y: 100, width: 170, height: 60 }], [{ x: 20, y: 300, width: 350, height: 60 }])).toEqual({ x: 20, y: 100, width: 350, height: 60 })
    // centred, from the top when taller than the screen leaves room for, or at an edge
    expect(groupScroll([{ y: 900, height: 100 }, { y: 1000, height: 150 }], 797)).toBe(627)
    expect(groupScroll([{ y: 900, height: 800 }], 797)).toBe(840)
    expect(groupScroll([{ y: 900, height: 100 }], 797, 'start')).toBe(840)
    expect(groupScroll([{ y: 900, height: 100 }], 797, 'end')).toBe(243)
    // in view already, label room above it: the page stays; an edge or 'none' as asked
    expect(groupScroll([{ y: 300, height: 100 }, { y: 420, height: 200 }], 797)).toBe(0)
    expect(groupScroll([{ y: 40, height: 100 }], 797)).toBe(-308)
    expect(groupScroll([{ y: 650, height: 120 }], 797)).toBe(312)
    expect(groupScroll([{ y: 300, height: 100 }], 797, 'start')).toBe(240)
    expect(groupScroll([{ y: 900, height: 100 }], 797, 'none')).toBe(0)
  })

  it('does not scroll, glide or log for a group already in view', async () => {
    const calls = []
    const logged = []
    const at = (y) => ({ boundingBox: async () => ({ x: 20, y, width: 350, height: 60 }) })
    const segment = {
      page: { locator: (selector) => selector },
      viewport: { height: 797 },
      beforeAction: async () => { calls.push('before') },
      log: (event) => { calls.push(['log', event.dy]); logged.push(event); return event },
      glide: async (_, { dy, ms }) => { calls.push(['glide', dy, ms]); return { ms, px: dy } },
      settledBox: async (locator) => locator.boundingBox(),
      vbox: (box) => box,
      now: () => 1,
      afterAction: () => { calls.push('after') },
    }
    await Segment.prototype.scrollToAll.call(segment, [at(300), at(370)], 400)
    expect(calls).toEqual([])
    await Segment.prototype.scrollToAll.call(segment, [at(900)], 400)
    expect(calls).toEqual(['before', ['log', 532], ['glide', 532, 400], 'after'])
    // the footage check reads which frames must change from the glide's time and travel
    expect(logged[0].glide).toEqual({ ms: 400, px: 532 })
  })

  it('glides the page with an ease-in-out sine and reports how far it went', async () => {
    let now = 0
    const frames = []
    const root = { scrollTop: 0, scrollLeft: 0, scrollBy: ({ top }) => { root.scrollTop = Math.min(500, root.scrollTop + top) }, scrollTo: ({ left, top }) => { root.scrollLeft = left; root.scrollTop = top } }
    const page = {
      document: { scrollingElement: root, documentElement: root },
      performance: { now: () => now },
      requestAnimationFrame: (fn) => { frames.push(root.scrollTop); now += 1000 / 60; setTimeout(() => fn(now), 0) },
      getComputedStyle: () => ({ overflowX: 'visible', overflowY: 'visible' }),
    }
    const saved = Object.fromEntries(Object.keys(page).map((k) => [k, globalThis[k]]))
    Object.assign(globalThis, page)
    try {
      expect(await GLIDE(root, { ms: 200, dy: 300 })).toBe(300)
      expect(root.scrollTop).toBe(300)
      // slow at both ends, fastest in the middle
      const steps = frames.slice(1).map((y, i) => y - frames[i])
      expect(steps[0]).toBeLessThan(steps[5])
      expect(steps.at(-1)).toBeLessThan(steps[5])
      // clamped by the page's end, and nothing at all once there
      expect(await GLIDE(root, { ms: 100, dy: 400 })).toBe(200)
      expect(await GLIDE(root, { ms: 100, dy: 50 })).toBe(0)
    } finally {
      Object.assign(globalThis, saved)
    }
  })

  it('captures a phone below its status bar: the page is the 390x797 under it, the screen goes to post-production', () => {
    const raw = Recorder.prototype.viewport.call({ raw: { dpr: 2.5 } }, 'phone')
    expect(raw).toEqual({ width: 390, height: 797, deviceScaleFactor: 2.5, screen: PHONE_SCREEN })
    expect(PHONE_SCREEN.height - PHONE_SCREEN.safeTop).toBe(raw.height)
    expect(Recorder.prototype.viewport.call({ raw: { dpr: 2.5 } }, 'desktop')).toEqual({ width: 1280, height: 720, deviceScaleFactor: 2.5 })
    // the how-to videos' own phone stage keeps the full screen
    expect(Recorder.prototype.viewport.call({ raw: false }, 'phone')).toEqual({ width: 390, height: 844, deviceScaleFactor: 2 })
  })

  it('warns when nothing shows the money moment or the phone', () => {
    const def = scenesFile({ segments: [{ kind: 'desktop', steps: [{ openForm: {} }, { say: 'what' }] }] })
    expect(checkScenes(def, properties).warnings).toEqual([
      'no money moment (sign, upload, pay, showPdf or exportResponses) in any segment',
      'no phone segment: the respondent side is usually shown on the phone',
    ])
  })

  it('opens each clip on a settled page: the first navigation runs before the screencast', () => {
    const { prepare, body } = splitSegment({ steps: [{ chapter: 'מה זה' }, { openForm: {} }, { say: 'what' }, { wait: 500 }] })
    expect(prepare.map((step) => step.name)).toEqual(['openForm'])
    expect(body.map((step) => step.name)).toEqual(['chapter', 'say', 'wait'])
    expect(splitSegment({ steps: [{ click: 'button' }, { openForm: {} }] }).prepare).toEqual([])
  })

  it('compiles to recorder parts: visitors sign out, owners stay signed in, a PDF becomes a still', () => {
    const scene = compileScenes(scenesFile())
    expect(scene.slug).toBe('car-sale-agreement-form-template')
    const parts = scene.parts({ base: 'http://127.0.0.1:1', form: { slug: 'demo', properties } }, {})
    expect(parts.map((part) => part.kind)).toEqual(['desktop', 'phone', 'desktop', 'card'])
    expect(parts[0].storageState).toBeNull()
    expect(parts[1].storageState).toBeNull()
    expect(parts[2]).not.toHaveProperty('storageState')
    expect(parts[3].seconds).toBe(4)
    expect(typeof parts[0].prepare).toBe('function')
    expect(() => compileScenes(scenesFile({ template: '' }))).toThrow(/template slug is required/)
  })

  it('documents every step', () => {
    const reference = stepReference()
    for (const name of Object.keys(STEPS)) expect(reference).toContain(`- ${name}:`)
  })
})

// pdftohtml -xml of a two-page agreement: Hebrew words come out letter-reversed
// in visual order, a row can hold two columns, and the buyer's signature label
// sits at the foot of page 1 with the signature at the top of page 2.
const PDF_XML = `<?xml version="1.0" encoding="UTF-8"?>
<pdf2xml producer="poppler" version="26.06.0">
<page number="1" position="absolute" top="0" left="0" height="842" width="595">
<text top="100" left="430" width="125" height="12" font="0">רכומה — אלמ םש</text>
<text top="116" left="470" width="85" height="12" font="1">יול תירוא</text>
<text top="200" left="60" width="90" height="12" font="1">123-45-678</text>
<text top="200" left="430" width="125" height="12" font="0">יושיר רפסמ</text>
<text top="600" left="480" width="73" height="12" font="0">רכומה תמיתח</text>
<image top="620" left="430" width="119" height="40" src="layout-1_1.png"/>
<text top="664" left="490" width="60" height="10" font="2">יול תירוא</text>
<text top="780" left="480" width="73" height="12" font="0">הנוקה תמיתח</text>
</page>
<page number="2" position="absolute" top="0" left="0" height="842" width="595">
<image top="40" left="430" width="119" height="40" src="layout-2_1.png"/>
<text top="300" left="430" width="120" height="12" font="0">&#x5d4;&#x5e2;&#x5e8;&#x5d5;&#x5ea;</text>
</page>
</pdf2xml>`

describe('the response PDF on screen', () => {
  const pages = parsePdfXml(PDF_XML)
  const seller = { id: 's', name: 'חתימת המוכר', type: 'signature' }
  const buyer = { id: 'b', name: 'חתימת הקונה', type: 'signature' }

  it('reads pages, images and lines, splitting a two-column row', () => {
    expect(pages.map((page) => [page.number, page.width, page.height, page.images.length])).toEqual([[1, 595, 842, 1], [2, 595, 842, 1]])
    const row = pages[0].lines.filter((line) => line.y === 200)
    expect(row).toHaveLength(2)
    expect(pages[1].lines[0].text).toBe('הערות')
  })

  it('finds a label in either reading order and the answer under it', () => {
    expect(findLabel(pages, 'שם מלא — המוכר')).toMatchObject({ page: 1, line: { y: 100 } })
    expect(findLabel(pages, 'שדה שאיננו')).toBeNull()
    const name = locateField(pages, { name: 'שם מלא — המוכר', type: 'text' })
    expect(name.page).toBe(1)
    expect(name.box.y).toBeLessThan(100)
    expect(name.box.y + name.box.h).toBeGreaterThan(128)
  })

  it('frames a signature with its image and caption, across a page break too', () => {
    const at = locateField(pages, seller)
    expect(at.page).toBe(1)
    expect(at.box.y).toBeLessThan(600)
    expect(at.box.y + at.box.h).toBeGreaterThan(674)
    expect(at.box.x).toBeLessThanOrEqual(430)
    const split = locateField(pages, buyer)
    expect(split).toMatchObject({ page: 1, next: { page: 2 } })
    expect(split.next.box.y).toBeLessThan(40)
  })

  // As the product's PDFs come out of pdftohtml: one element per word, each
  // space an element of its own (sometimes 1 pt wide), and a "/" with no
  // spaces round it an element of its own too (asset-disposal, 16.10).
  const slashXml = `<?xml version="1.0" encoding="UTF-8"?>
<pdf2xml producer="poppler" version="26.06.0">
<page number="1" position="absolute" top="0" left="0" height="842" width="595">
<text top="100" left="479" width="6" height="11" font="3"><b>ת</b></text>
<text top="101" left="485" width="4" height="11" font="4"><b>/</b></text>
<text top="100" left="489" width="29" height="11" font="3"><b>יארחאה</b></text>
<text top="101" left="518" width="2" height="11" font="4"><b> </b></text>
<text top="100" left="520" width="25" height="11" font="3"><b>תמיתח</b></text>
<image top="118" left="420" width="119" height="40" src="sig.png"/>
<text top="165" left="525" width="20" height="9" font="13">המיתח</text>
<text top="300" left="455" width="40" height="11" font="3">סופורטופא</text>
<text top="301" left="495" width="2" height="11" font="4"> </text>
<text top="301" left="497" width="4" height="11" font="4">/</text>
<text top="301" left="501" width="2" height="11" font="4"> </text>
<text top="300" left="503" width="18" height="11" font="3">הרוה</text>
<text top="301" left="521" width="2" height="11" font="4"> </text>
<text top="300" left="523" width="25" height="11" font="3">תמיתח</text>
<text top="400" left="300" width="6" height="11" font="3">ה</text>
<text top="401" left="306" width="4" height="11" font="4">/</text>
<text top="400" left="310" width="24" height="11" font="3">םשרש</text>
<text top="401" left="334" width="2" height="11" font="4"> </text>
<text top="400" left="335" width="9" height="11" font="3">ימ</text>
<text top="500" left="430" width="20" height="11" font="3">ןלהל</text>
<text top="501" left="450" width="2" height="11" font="4"> </text>
<text top="500" left="452" width="28" height="11" font="3">רכומה</text>
<text top="501" left="480" width="2" height="11" font="4"> </text>
<text top="500" left="482" width="25" height="11" font="3">תמיתח</text>
<text top="600" left="452" width="6" height="11" font="3">ר</text>
<text top="600" left="458" width="22" height="11" font="3">כומה</text>
<text top="601" left="480" width="2" height="11" font="4"> </text>
<text top="600" left="482" width="25" height="11" font="3">תמיתח</text>
</page>
</pdf2xml>`

  it('finds a label whose "/" pdftohtml writes as an element of its own, and one with a spaced " / "', () => {
    const slashPages = parsePdfXml(slashXml)
    expect(findLabel(slashPages, 'חתימת האחראי/ת')).toMatchObject({ page: 1, line: { y: 100 }, extra: 0 })
    const at = locateField(slashPages, { id: 'r', name: 'חתימת האחראי/ת', type: 'signature' })
    expect(at.page).toBe(1)
    expect(at.box.y).toBeLessThan(100)
    expect(at.box.y + at.box.h).toBeGreaterThan(174)
    expect(at.box.x).toBeLessThanOrEqual(420)
    expect(findLabel(slashPages, 'חתימת הורה / אפוטרופוס')).toMatchObject({ page: 1, line: { y: 300 } })
    // a blank element 1 pt wide still ends a word: not "ה/םשרשימ"
    expect(findLabel(slashPages, 'מי שרשם/ה')).toMatchObject({ page: 1, line: { y: 400 }, extra: 0 })
  })

  it('keeps the line a label is found on from the elements\' own words, before joining any', () => {
    // line 500 holds the label among other words; line 600 only once "ר" and "כומה" are joined
    expect(findLabel(parsePdfXml(slashXml), 'חתימת המוכר')).toMatchObject({ page: 1, line: { y: 500 }, extra: 1 })
  })

  it('picks the still: the page holding the signatures, else what the step says', () => {
    expect(pickPdfPage(undefined, { pages: 2, layout: pages, properties: [seller, buyer] })).toBe(2)
    expect(pickPdfPage('auto', { pages: 2, layout: pages, properties: [seller] })).toBe(1)
    expect(pickPdfPage(undefined, { pages: 2, layout: pages, properties: [{ name: 'שם מלא — המוכר', type: 'text' }] })).toBe(1)
    expect(pickPdfPage('first', { pages: 2 })).toBe(1)
    expect(pickPdfPage('last', { pages: 2 })).toBe(2)
    expect(pickPdfPage(2, { pages: 2 })).toBe(2)
    expect(() => pickPdfPage(3, { pages: 2 })).toThrow(/the PDF has 2 pages/)
    expect([undefined, 'auto', 'last', 4].every(validPdfPage)).toBe(true)
    expect([0, -1, 1.5, 'middle'].some(validPdfPage)).toBe(false)
  })

  it('keeps the phone viewer\'s title below the status bar, where the video draws the camera island', () => {
    const phone = viewerLayout('phone', { width: 390, height: 844 })
    expect(phone.safeTop).toBeGreaterThanOrEqual(44)
    expect(phone.pageWidth).toBe(366)
    expect(viewerLayout('desktop', { width: 1280, height: 720 }).safeTop).toBe(0)
    // a raw phone capture is already the screen below the status bar
    const raw = Recorder.prototype.viewport.call({ raw: { dpr: 2.5 } }, 'phone')
    expect(viewerLayout('phone', raw).safeTop).toBe(0)
  })

  it('scrolls the viewer with a cubic glide whose time grows with the distance', async () => {
    const calls: unknown[][] = []
    const s = {
      page: { evaluate: async (_fn: unknown, selector: string) => (selector === PDF_SCROLLER ? 100 : null) },
      scrollWithin: async (...args: unknown[]) => { calls.push(args); return 500 },
    }
    expect(await scrollWithin(s, 600)).toBe(500)
    expect(calls).toEqual([[PDF_SCROLLER, 600, { ms: 1400, ease: 'cubic', within: 'pdf' }]])
    await scrollWithin(s, 5100)
    expect(calls[1][2]).toMatchObject({ ms: 3400 })
  })

  it('logs the PDF scroll with its glide, so the footage check rates every frame of it', async () => {
    const events: Record<string, unknown>[] = []
    let now = 4
    let scrollTop = 100
    const runs: unknown[] = []
    const s = {
      stepper: null,
      beforeAction: async () => {},
      afterAction: () => {},
      now: () => now,
      log: (event: Record<string, unknown>) => {
        const entry = { t: now, ...event }
        events.push(entry)
        return entry
      },
      page: {
        locator: () => ({
          // the box's planned glide: how far it goes (clamped by what it can scroll)
          first: () => ({ evaluate: async (_fn: unknown, to: number) => Math.max(0, Math.min(900, to)) - scrollTop }),
        }),
        // the planned glide, played in real time
        evaluate: async (_fn: unknown, arg: { ms: number, ease: string }) => {
          runs.push(arg)
          now += arg.ms / 1000
          scrollTop = 600
        },
      },
    }
    expect(await Segment.prototype.scrollWithin.call(s, PDF_SCROLLER, 600, { ms: 1400, ease: 'cubic', within: 'pdf' })).toBe(500)
    expect(runs).toEqual([{ ms: 1400, ease: 'cubic' }])
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ type: 'scroll', within: 'pdf', dy: 500, glide: { ms: 1400, px: 500, ease: 'cubic' }, t: 4, end: 5.4 })
    // already there: nothing logged, nothing waited for
    expect(await Segment.prototype.scrollWithin.call(s, PDF_SCROLLER, 600, { ms: 1400, ease: 'cubic', within: 'pdf' })).toBe(0)
    expect(events).toHaveLength(1)
    expect(runs).toHaveLength(1)
    await expect(Segment.prototype.scrollWithin.call(s, PDF_SCROLLER, 0, { ease: 'bounce' })).rejects.toThrow(/unknown ease "bounce"/)
  })

  it('names each focus by its field unless the step names it', () => {
    expect(groupLabel([{ field: 'חתימת המוכר', signature: true }, { field: 'חתימת הקונה', signature: true }])).toBe('החתימות')
    expect(groupLabel([{ field: 'חתימת הקונה', signature: true }, { field: 'חתימת הקונה', signature: true }])).toBe('חתימת הקונה')
    expect(groupLabel([{ field: 'מחיר' }, { field: 'תאריך' }])).toBe('מחיר · תאריך')
    expect(groupLabel([{ field: 'מחיר' }], 'הסכום')).toBe('הסכום')
    expect(pdfFocusFields(properties, undefined).map((p) => p.id)).toEqual(['car-buyer-signature'])
    expect(pdfFocusFields(properties, false)).toEqual([])
    expect(pdfFocusFields(properties, ['מחיר']).map((p) => p.id)).toEqual(['car-price'])
  })

  it('takes the PDF from the thank-you page after submit and the owner after openSubmission', () => {
    expect(pdfSource(undefined, ['openForm', 'submit'])).toBe('thank-you')
    expect(pdfSource(undefined, ['openResponses', 'openSubmission'])).toBe('owner')
    expect(pdfSource({ source: 'thank-you-download' })).toBe('thank-you')
    expect(pdfSource('owner')).toBe('owner')
    expect(pdfSource({ source: 'email' })).toBeNull()
  })

  it('turns the thank-you PDF on for the demo form only when a scene shows it', () => {
    const thankYou = scenesFile({
      seed: { submissions: 1, settings: { pdf_settings: { include_signature_certificate: false }, confetti_on_submission: false } },
      segments: [{ kind: 'phone', steps: [{ openForm: {} }, { sign: 'חתימת הקונה' }, { submit: {} }, { showPdf: {} }] }],
    })
    expect(formSettings(thankYou)).toEqual({
      pdf_settings: { include_signature_certificate: false, enabled: true, show_on_thank_you: true },
      confetti_on_submission: false,
    })
    expect(formSettings(scenesFile())).toEqual({})
    const owner = scenesFile({ segments: [{ kind: 'desktop', steps: [{ openResponses: {} }, { openSubmission: {} }, { showPdf: { source: 'owner' } }] }] })
    expect(formSettings(owner)).toEqual({})
  })

  it('validates showPdf and openPdf before any stack is up', () => {
    const report = validateScenes(scenesFile({
      segments: [
        { kind: 'phone', steps: [{ openForm: {} }, { showPdf: { source: 'thank-you', dwell: 'soon' } }, { submit: {} }] },
        { kind: 'desktop', steps: [{ openResponses: {} }, { showPdf: { source: 'owner', focus: 3 } }, { openPdf: { page: 'middle' } }] },
        { kind: 'phone', steps: [{ openForm: {} }, { submit: {} }, { showPdf: { source: 'email', dwell: 4000 } }] },
      ],
    }))
    const text = report.errors.join('\n')
    expect(text).toMatch(/segments\[0\]\.steps\[1\]: showPdf from the thank-you page comes after submit/)
    expect(text).toMatch(/segments\[0\]\.steps\[1\]: dwell is milliseconds/)
    expect(text).toMatch(/segments\[1\]\.steps\[1\]: showPdf from the owner's side comes after openSubmission/)
    expect(text).toMatch(/segments\[1\]\.steps\[1\]: focus is 'signatures'/)
    expect(text).toMatch(/segments\[1\]\.steps\[2\]: page is 'auto', 'first', 'last' or a page number/)
    expect(text).toMatch(/segments\[2\]\.steps\[2\]: source is 'thank-you'/)
    expect(report.warnings.join('\n')).toMatch(/segments\[2\]\.steps\[2\]: a dwell over 2\.5 s is dead air/)
  })

  it('rings the attached pictures as one box, after the upload field, never a signature', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<pdf2xml producer="poppler" version="26.06.0">
<page number="1" position="absolute" top="0" left="0" height="842" width="595">
<image top="30" left="20" width="80" height="80" src="logo.png"/>
<text top="300" left="440" width="110" height="12" font="0">רכש ישולת</text>
<image top="320" left="300" width="200" height="140" src="a.png"/>
<image top="470" left="300" width="200" height="140" src="b.png"/>
<image top="470" left="40" width="40" height="40" src="icon.png"/>
<text top="640" left="470" width="80" height="12" font="0">שקבמה תמיתח</text>
<image top="660" left="380" width="170" height="70" src="sig.png"/>
</page>
</pdf2xml>`
    const pages = parsePdfXml(xml)
    const signature = locateField(pages, { id: 'sg', name: 'חתימת המבקש', type: 'signature' })
    const label = findLabel(pages, 'תלושי שכר')
    // after the upload field's label: the two payslips (the logo is above it, the icon too small, the signature excluded)
    expect(locateImages(pages, { exclude: [signature], after: { page: label.page, y: label.line.y } }))
      .toEqual({ page: 1, box: { x: 292, y: 312, w: 216, h: 306 }, count: 2 })
    // with no upload field to anchor on, every large picture on the page but the signature
    expect(locateImages(pages, { exclude: [signature] })).toMatchObject({ page: 1, count: 3 })
    expect(locateImages(pages).count).toBe(4)
    // signatures alone (119×40 pt) are no attached pictures
    expect(locateImages(parsePdfXml(PDF_XML))).toBeNull()
  })

  it('validates where the PDF opens and what it rings', () => {
    const owner = (arg) => scenesFile({ segments: [{ kind: 'desktop', steps: [{ openResponses: {} }, { openSubmission: {} }, { showPdf: { source: 'owner', ...arg } }] }] })
    expect(validateScenes(owner({ open: 'focus', focus: 'images', at: 0.48 })).errors).toEqual([])
    const text = (arg) => validateScenes(owner(arg)).errors.join('\n')
    expect(text({ open: 'middle' })).toMatch(/open is 'top' .* or 'focus'/)
    expect(text({ at: 1.2 })).toMatch(/at is where the focus's centre sits in the view, 0\.15–0\.85/)
    expect(text({ focus: ['images', 'מחיר'] })).toMatch(/focus 'images' stands alone/)
    expect(validateScenes(owner({ open: 'focus', focus: false })).warnings.join('\n')).toMatch(/nothing to open on/)
    // 'images' is no field name: it needs an upload field, else a warning
    expect(checkScenes(owner({ focus: 'images' }), properties).errors).toEqual([])
    expect(checkScenes(owner({ focus: 'images' }), properties).warnings.join('\n')).not.toMatch(/upload field/)
    const noUpload = properties.filter((p) => p.type !== 'files')
    expect(checkScenes(owner({ focus: 'images' }), noUpload).warnings.join('\n')).toMatch(/no file upload field, so focus: 'images'/)
  })

  it('exports one response as PDF briskly, clicking the format only when it is not chosen', async () => {
    const run = async (checked) => {
      const clicks = []
      const warn = console.warn
      const warned = []
      console.warn = (line) => warned.push(line)
      const radio = { name: 'radio', isChecked: async () => checked }
      const modal = {
        getByRole: () => radio,
        getByTestId: (id) => ({ name: id, waitFor: async () => {} }),
      }
      const s = {
        page: {
          getByTestId: (id) => (id === 'submission-export-modal' ? modal : { getByTestId: (inner) => ({ name: inner }) }),
          waitForResponse: async () => ({ ok: () => true, status: () => 200, json: async () => ({ url: 'https://api.test/pdf/1' }) }),
        },
        click: async (locator, opts) => { clicks.push([locator.name, opts.after, opts.cut]); return () => {} },
        still: async () => {},
      }
      try {
        const link = await ownerPdfLink(s)
        expect(link.url).toBe('https://api.test/pdf/1')
      } finally {
        console.warn = warn
      }
      return { clicks, warned }
    }
    const opened = await run(true)
    expect(opened.clicks).toEqual([['submission-export-trigger', 600, undefined], ['submission-export-submit', 0, 'pdf']])
    expect(opened.warned).toEqual([])
    const other = await run(false)
    expect(other.clicks.map(([name, after]) => [name, after])).toEqual([['submission-export-trigger', 600], ['radio', 350], ['submission-export-submit', 0]])
    expect(other.warned.join('\n')).toMatch(/did not open on PDF/)
  })

  it('fails an owner export the stack did not render with its HTTP status, so capture records it again', async () => {
    const export_ = (response) => ownerPdfLink({
      page: {
        getByTestId: (id) => ({
          name: id,
          getByTestId: (inner) => ({ name: inner, waitFor: async () => {} }),
          getByRole: () => ({ name: 'radio', isChecked: async () => true }),
        }),
        waitForResponse: async () => response,
      },
      click: async () => () => {},
      still: async () => {},
    })
    await expect(export_({ ok: () => false, status: () => 500 })).rejects.toThrow(/PDF export failed \(HTTP 500\): the local stack did not render it/)
    await expect(export_({ ok: () => false, status: () => 422 })).rejects.toThrow(/HTTP 422.*is PDF rendering on/)
    await expect(export_({ ok: () => true, status: () => 200, json: async () => ({}) })).rejects.toThrow(/without a link/)
  })

  it('fails a submission the stack did not answer with its HTTP status or a timeout, so capture records it again', async () => {
    const response = (method, url, headers = {}) => ({ url: () => url, request: () => ({ method: () => method, headers: () => headers }) })
    expect(isSubmission(response('POST', 'http://127.0.0.1:30148/forms/demo-x1/answer'))).toBe(true)
    expect(isSubmission(response('POST', 'http://127.0.0.1:30148/forms/demo-x1/answer', { precognition: 'true' }))).toBe(false)
    expect(isSubmission(response('POST', 'http://127.0.0.1:30148/forms/demo-x1/past-answer-suggestions'))).toBe(false)
    expect(isSubmission(response('GET', 'http://127.0.0.1:30148/forms/demo-x1/answer'))).toBe(false)
    // past the capture API's 180 s PHP limit: a response stored with its PDF answers (or fails) first
    expect(SUBMIT_MS).toBeGreaterThan(180000)
    const submit = ({ code, shows, errors = [] }) => {
      const calls = []
      const s = {
        page: {
          waitForResponse: (match, { timeout }) => {
            calls.push(['response', timeout])
            return code ? Promise.resolve({ status: () => code }) : Promise.reject(new Error('Timeout exceeded'))
          },
          getByRole: () => ({ last: () => ({ name: 'submit' }) }),
          locator: (selector) => ({
            // shows: true, false (the wait times out), or 'pending' (still waiting when the refusal comes)
            first: () => ({ waitFor: ({ timeout }) => { calls.push(['success', timeout]); return shows === 'pending' ? new Promise(() => {}) : shows ? Promise.resolve() : new Promise((resolve, reject) => setTimeout(() => reject(new Error('Timeout')), 20)) } }),
            allInnerTexts: async () => (selector.includes('has-error') ? errors : []),
          }),
        },
        click: async (locator, opts) => { calls.push(['click', opts.cut]); return () => calls.push(['sent']) },
        still: async () => {},
        settle: async () => {},
        pause: async () => {},
      }
      return { calls, run: STEPS.submit.run(s, { hold: 0 }, { form: { submit_button_text: 'שליחה' } }) }
    }
    const ok = submit({ code: 201, shows: true })
    await ok.run
    expect(ok.calls).toEqual([['response', SUBMIT_MS], ['click', 'submit'], ['success', SUBMIT_MS], ['sent']])
    // a 5xx is the stack's (ftv capture records it again): named 3 s after it came, not at the timeout
    const started = Date.now()
    await expect(submit({ code: 500, shows: 'pending' }).run).rejects.toThrow(/^the form was not accepted \(HTTP 500\)$/)
    expect(Date.now() - started).toBeGreaterThanOrEqual(2900)
    expect(Date.now() - started).toBeLessThan(6000)
    await expect(submit({ code: null, shows: false }).run).rejects.toThrow(/not accepted \(no answer in 185 s: timed out\)/)
    // answers the form refused are the scene's: named with what the page says
    await expect(submit({ code: 422, shows: false, errors: ['שדה חובה '] }).run).rejects.toThrow(/not accepted \(HTTP 422\): שדה חובה$/)
  })

  it('asks for a PDF the stack failed again after a backoff, and gives up with the statuses it saw', async () => {
    const pdf = { ok: () => true, status: () => 200, headers: () => ({ 'content-type': 'application/pdf' }), body: async () => 'PDF' }
    const status = (code) => ({ ok: () => false, status: () => code, headers: () => ({}) })
    const page = (answers) => {
      const seen = []
      return {
        seen,
        request: {
          get: async (url, { timeout }) => {
            seen.push(timeout)
            const answer = answers.shift()
            if (answer instanceof Error) throw answer
            return answer
          },
        },
      }
    }
    const quick = { interval: 0, backoff: [0, 0] }
    // a 404 while the queue stores it, a 500 under load: polled through
    const loaded = page([status(404), status(500), status(500), pdf])
    const got = await pollPdf(loaded, 'https://api.test/pdf/1', quick)
    expect(got).toMatchObject({ body: 'PDF', polls: 4, statuses: [404, 500, 500, 200] })
    expect(loaded.seen).toEqual([PDF_REQUEST_MS, PDF_REQUEST_MS, PDF_REQUEST_MS, PDF_REQUEST_MS])
    // a request that timed out is asked again too
    expect((await pollPdf(page([new Error('Request timed out after 150000ms'), pdf]), 'u', quick)).statuses).toEqual(['timed out', 200])
    // a third 5xx gives up, in words capture's retry knows (HTTP 5xx)
    await expect(pollPdf(page([status(500), status(502), status(500)]), 'u', quick)).rejects.toThrow(/the PDF did not download \(HTTP 500, 502, 500 over \d+ s\): the local stack did not render it/)
    await expect(pollPdf(page([new Error('socket hang up'), new Error('Timeout 150000ms exceeded'), new Error('socket hang up')]), 'u', quick)).rejects.toThrow(/HTTP timed out, timed out, timed out/)
    // a refusal is the setup's, at once; any other error is thrown as it is
    await expect(pollPdf(page([status(403), pdf]), 'u', quick)).rejects.toThrow(/HTTP 403 over .*is PDF rendering on/)
    await expect(pollPdf(page([new Error('boom')]), 'u', quick)).rejects.toThrow(/^boom$/)
  })

  it('keeps how long the file took to be ready, and the statuses only when it was not at once', () => {
    expect(readiness({ ms: 107, polls: 1, statuses: [200] })).toEqual({ ms: 107, polls: 1 })
    expect(readiness({ ms: 4300, polls: 4, statuses: [404, 404, 404, 200] })).toEqual({ ms: 4300, polls: 4, statuses: [404, 200] })
  })
})

describe('the plan a capture runs on', () => {
  // api/config/plans.php, tier by tier: feature flags and the signed-document
  // allowance (tiers at 8 spaces, their keys at 12, features at 16).
  const plansPhp = readFileSync(fileURLToPath(new URL('../../../api/config/plans.php', import.meta.url)), 'utf8')
  const tiers = (() => {
    const body = plansPhp.slice(plansPhp.indexOf("'tiers' => ["))
    const starts = [...body.matchAll(/^ {8}'(\w+)' => \[/gm)]
    return Object.fromEntries(starts.map((match, i) => {
      const text = body.slice(match.index, starts[i + 1]?.index ?? body.length)
      const at = text.indexOf("'features' => [")
      const block = text.slice(at, text.indexOf('\n            ],', at))
      const features = Object.fromEntries([...block.matchAll(/^ {16}'(\w+)' => (true|false),/gm)].map((f) => [f[1], f[2] === 'true']))
      const signed = text.match(/'signed_submissions_limit' => ([\d_]+|null)/)?.[1]
      return [match[1], { features, signed: signed === 'null' || signed === undefined ? null : Number(signed.replace(/_/g, '')) }]
    }))
  })()
  const signatureForm = [
    { id: 'name', name: 'שם מלא', type: 'text', required: true },
    { id: 'sig', name: 'חתימה', type: 'signature', required: true },
  ]
  const scenes = (seed = {}, steps = [{ openForm: {} }, { sign: 'חתימה' }, { submit: {} }]) => ({ template: 'demo', seed, segments: [{ kind: 'phone', steps }] })

  it('keeps the feature table and the signed allowances equal to plans.php', () => {
    expect(Object.keys(tiers)).toEqual([...PUBLIC_PLANS, 'enterprise'])
    for (const [feature, plan] of Object.entries(FEATURE_PLANS)) {
      const lowest = PUBLIC_PLANS.find((tier) => tiers[tier].features[feature] === true)
      expect({ feature, plan: lowest }).toEqual({ feature, plan })
    }
    for (const plan of PUBLIC_PLANS) expect({ plan, signed: tiers[plan].signed }).toEqual({ plan, signed: SIGNED_LIMITS[plan] })
  })

  it('derives the lowest plan that shows the scenes, and why', () => {
    expect(requiredPlan(scenes(), signatureForm)).toMatchObject({ plan: 'free', reasons: [] })
    const files = requiredPlan(scenes({}, [{ upload: { field: 'מסמכים', files: ['a.png'] } }]), [...signatureForm, { id: 'docs', name: 'מסמכים', type: 'files' }])
    expect(files.plan).toBe('lite')
    expect(files.reasons.map((r) => r.why)).toEqual(['"מסמכים" takes files', 'an upload step'])
    expect(requiredPlan(scenes(), [{ id: 'kids', name: 'ילדים', type: 'repeater' }]).plan).toBe('basic')
    expect(requiredPlan(scenes({ features: ['editable_submissions'] }), signatureForm).plan).toBe('basic')
    expect(requiredPlan(scenes({ settings: { redirect_url: 'https://example.com' } }), signatureForm).plan).toBe('lite')
    const images = [{ id: 'pick', name: 'דגם', type: 'select', select: { options: [{ id: 'a', name: 'א', image: 'https://example.com/a.png' }] } }]
    expect(requiredPlan(scenes(), images).plan).toBe('lite')
  })

  it('keeps signed documents under the quota warning: a default seed shrinks, an explicit one raises the plan', () => {
    // Free holds 3 of 5 before the amber warning: 1 sent, so 2 seeded.
    expect(requiredPlan(scenes(), signatureForm)).toMatchObject({ plan: 'free', seedCount: 2, signed: { seeded: 2, live: 1, limit: 5 } })
    const explicit = requiredPlan(scenes({ submissions: 5 }), signatureForm)
    expect(explicit).toMatchObject({ plan: 'lite', signed: { seeded: 5, live: 1, limit: 25 } })
    expect(explicit.seedCount).toBeUndefined()
    expect(explicit.reasons.at(-1).why).toMatch(/6 signed documents/)
    // No signature: no documents to count, the default seed stays.
    expect(requiredPlan(scenes({}, [{ submit: {} }]), [{ id: 'name', name: 'שם', type: 'text' }])).toMatchObject({ plan: 'free', signed: null })
    // A plan the scenes ask for is the floor the seed is sized on.
    expect(requiredPlan(scenes(), signatureForm, { floor: 'lite' })).toMatchObject({ plan: 'lite', signed: { seeded: DEFAULT_SUBMISSIONS } })
  })

  it('refuses the Unlimited tier and a plan below what the scenes show; warns above it', () => {
    expect(validateScenes(scenes({ plan: 'enterprise' })).errors.join('\n')).toMatch(/ללא הגבלה/)
    expect(validateScenes(scenes({ plan: 'auto' })).errors).toEqual([])
    expect(validateScenes(scenes({ features: ['sso'] })).errors.join('\n')).toMatch(/seed\.features: "sso"/)
    const withFiles = [...signatureForm, { id: 'docs', name: 'מסמכים', type: 'files' }]
    const low = checkScenes(scenes({ plan: 'free' }), withFiles)
    expect(low.errors.join('\n')).toMatch(/seed\.plan 'free' is below what the scenes show \(lite\): "מסמכים" takes files/)
    const high = checkScenes(scenes({ plan: 'pro' }), withFiles)
    expect(high.errors).toEqual([])
    expect(high.warnings.join('\n')).toMatch(/above the lowest plan that shows the scenes \(lite\)/)
    expect(high.plan).toMatchObject({ plan: 'pro', source: 'seed.plan' })
    expect(checkScenes(scenes(), withFiles).plan).toMatchObject({ plan: 'lite', source: 'derived' })
  })
})

describe('the raw clip timeline', () => {
  it('encodes exactly the recorded span: the last still stretch is not shown twice', () => {
    const frames = [{ name: 'a.jpg', at: 100 }, { name: 'b.jpg', at: 100.5 }, { name: 'c.jpg', at: 101 }]
    const { lines, runs, total } = frameRuns(frames, { startedAt: 100, endedAt: 103.05 })
    expect(total).toBe(92)
    expect(runs.map((run) => run.count)).toEqual([15, 15, 62])
    const seconds = lines.filter((line) => line.startsWith('duration ')).reduce((sum, line) => sum + Number(line.slice(9)), 0)
    expect(seconds).toBeCloseTo(92 / 30, 5)
    // ffconcat ignores the last entry's duration unless the entry is repeated;
    // the encoder stops at `total` frames so the repeat adds nothing.
    expect(lines.slice(-2)).toEqual(lines.slice(-5, -3))
    // every image is read at 30 fps (its own time base, 1/25 s, would round
    // the 1/30 s steps onto 25 a second: one frame in six shown twice)
    expect(lines.filter((line) => line.startsWith('file '))).toHaveLength(4)
    expect(lines.filter((line) => line === 'option framerate 30')).toHaveLength(4)
  })

  it('moves a focus logged in the calm before a deferred line into that line', async () => {
    const s = new Segment({ page: null, context: null, kind: 'phone', raw: true })
    s.begin(Date.now() / 1000)
    s.afterAction()
    s.lastActionEnd -= 1.05 // an action ended 1.05 s ago: 0.15 s of calm still owed
    s.say('החותם הראשון', { id: 'seller' })
    // A sign step marks its pad before its first tap.
    s.log({ type: 'focus', box: { x: 48, y: 633, w: 294, h: 194 }, label: 'חתימת המוכר', kind: 'money' })
    s.mark('signer', { name: 'אורית לוי' })
    s.log({ type: 'tap', x: 315, y: 774 })
    await s.beforeAction()
    const line = s.cues[0]
    const [focus, signer, tap] = s.events
    expect(line.start).toBeCloseTo(s.lastActionEnd - s.startedAt + 1.2, 3) // the line starts after the calm…
    expect(focus.t).toBeCloseTo(line.start + 0.001, 3) // …and the focus and marker move with it
    expect(signer.t).toBeCloseTo(line.start + 0.001, 3)
    expect(tap.t).toBeLessThan(line.start) // an action is footage: it never moves
  })
})

describe('stepped motion (raw recordings)', () => {
  // A Segment whose Stepper plays every frame at once (the real one captures
  // each); the page records the eased points it is set to.
  const stepped = ({ planned = 300 } = {}) => {
    const s = new Segment({ page: null, context: null, kind: 'desktop', raw: true })
    s.begin(Date.now() / 1000)
    const points: number[] = []
    const plans: Record<string, unknown>[] = []
    s.page = { evaluate: async (_fn: unknown, e: number) => { points.push(e) } }
    s.stepper = {
      run: async (n: number, apply: (k: number, n: number) => Promise<void>) => {
        for (let k = 1; k <= n; k += 1) await apply(k, n)
        return { stepped: true, frames: n }
      },
    }
    const locator = { evaluate: async (_fn: unknown, arg: Record<string, unknown>) => { plans.push(arg); return planned } }
    return { s, points, plans, locator }
  }

  it('counts a change in output frames and eases it in and out', () => {
    expect(frameCount(900)).toBe(27)
    expect(frameCount(1400)).toBe(42)
    expect(frameCount(0)).toBe(1)
    for (const curve of Object.values(EASES)) {
      expect(curve(0)).toBe(0)
      expect(curve(1)).toBe(1)
      expect(curve(0.5)).toBeCloseTo(0.5, 6)
    }
    expect(EASES.cubic(0.1)).toBeLessThan(EASES.sine(0.1))
  })

  it('plays a glide frame by frame: planned in the page, then one eased point a frame, ending where it goes', async () => {
    const { s, points, plans, locator } = stepped()
    const glide = await s.glide(locator, { ms: 600 })
    expect(plans).toEqual([{ dy: null, block: 'center', inline: 'nearest', stepped: true }])
    expect(glide).toEqual({ ms: 600, px: 300, ease: 'sine', stepped: true, frames: 18 })
    expect(points).toHaveLength(18)
    expect(points.at(-1)).toBe(1)
    expect(points.every((e, i) => i === 0 || e > points[i - 1])).toBe(true)
    // slow at both ends, fastest in the middle
    const steps = points.map((e, i) => e - (points[i - 1] ?? 0))
    expect(steps[0]).toBeLessThan(steps[8])
    expect(steps.at(-1)).toBeLessThan(steps[8])
  })

  it('plays no frames for a glide that cannot move, and keeps its time', async () => {
    const { s, points, locator } = stepped({ planned: 0 })
    const started = Date.now()
    expect(await s.glide(locator, { ms: 120 })).toEqual({ ms: 120, px: 0 })
    expect(points).toEqual([])
    expect(Date.now() - started).toBeGreaterThanOrEqual(110)
  })

  it('scrolls a box of its own frame by frame, logged as one scroll within it', async () => {
    const { s, points } = stepped()
    let scrollTop = 100
    s.page.locator = () => ({ first: () => ({ evaluate: async (_fn: unknown, to: number) => Math.max(0, Math.min(900, to)) - scrollTop }) })
    const dy = await s.scrollWithin('#__rec_pdf .scroller', 2000, { ms: 1400, ease: 'cubic', within: 'pdf' })
    scrollTop = 900
    expect(dy).toBe(800)
    const [event] = s.events.filter((e) => e.type === 'scroll')
    expect(event).toMatchObject({ type: 'scroll', within: 'pdf', dy: 800, glide: { ms: 1400, px: 800, ease: 'cubic', stepped: true, frames: 42 } })
    expect(points).toHaveLength(42)
    expect(points[20]).toBeCloseTo(EASES.cubic(21 / 42), 9)
    expect(await s.scrollWithin('#__rec_pdf .scroller', 2000, { ms: 1400, ease: 'cubic', within: 'pdf' })).toBe(0)
    expect(s.events.filter((e) => e.type === 'scroll')).toHaveLength(1)
  })

  it('animates a change of the page: one call a frame stepped, in real time otherwise', async () => {
    const { s } = stepped()
    const seen: number[] = []
    await expect(s.animate({ ms: 300, ease: 'bounce', apply: () => {} })).rejects.toThrow(/unknown ease/)
    await expect(s.animate({ ms: 300 })).rejects.toThrow(/apply/)
    expect(await s.animate({ ms: 300, ease: 'linear', apply: (e: number) => { seen.push(e) } })).toEqual({ ms: 300, ease: 'linear', stepped: true, frames: 9 })
    expect(seen).toEqual(Array.from({ length: 9 }, (_, i) => (i + 1) / 9))
    s.stepper = null
    seen.length = 0
    const live = await s.animate({ ms: 80, apply: (e: number) => { seen.push(e) } })
    expect(live).toEqual({ ms: 80, ease: 'sine', stepped: false })
    expect(seen.at(-1)).toBe(1)
  })

  it('glides to a target off screen frame by frame, logged as an auto scroll', async () => {
    const { s, plans } = stepped({ planned: 420 })
    s.settledBox = async () => ({ x: 600, y: 330, width: 60, height: 32 })
    s.vbox = (box) => box
    const offScreen = { waitFor: async () => {}, evaluate: async (fn: unknown, arg: Record<string, unknown>) => (arg ? (plans.push(arg), 420) : false) }
    await s.center(offScreen)
    const [scroll] = s.events.filter((e) => e.type === 'scroll')
    expect(plans).toEqual([{ block: 'center', stepped: true }])
    // 300 ms + 0.6 ms a px, 450..900 ms
    expect(scroll).toMatchObject({ auto: true, glide: { ms: 552, px: 420, ease: 'sine', stepped: true, frames: 17 }, target: { x: 600, y: 330 } })
  })

  it('freezes the page\'s animations, captures each frame on the clip\'s 30 fps grid and runs the clip clock behind the wall', async () => {
    const framesDir = mkdtempSync(join(tmpdir(), 'stepper-'))
    const sent: unknown[][] = []
    const cdp = {
      send: async (method: string, params?: Record<string, unknown>) => {
        sent.push([method, params?.playbackRate])
        // a frame takes a while to capture, as a native-size one does
        if (method === 'Page.captureScreenshot') {
          await new Promise((resolve) => setTimeout(resolve, 60))
          return { data: Buffer.from(`frame ${sent.length}`).toString('base64') }
        }
        return {}
      },
    }
    let busy = 2
    const evaluated: string[] = []
    const page = {
      evaluate: async (fn: unknown) => {
        const source = String(fn)
        if (source.includes('.stop()')) { evaluated.push('stop'); return { anims: ['transition opacity 600ms div.reveal (began)'], js: [] } }
        if (source.includes('.start()')) { evaluated.push('start'); return undefined }
        if (source.includes('getComputedTiming')) { evaluated.push('busy'); return (busy -= 1) >= 0 }
        evaluated.push('frame')
        return undefined
      },
    }
    const writes: Promise<void>[] = []
    const stepper = new Stepper({ cdp, framesDir, writes })
    const s = new Segment({ page, context: null, kind: 'desktop', raw: true })
    s.begin(Date.now() / 1000 - 2.01)
    stepper.segment = s
    s.stepper = stepper
    const during: number[] = []
    const w0 = Date.now() / 1000
    const result = await stepper.run(4, async (k: number) => { during.push(s.now()) })
    await Promise.all(writes)
    // two frames of a reveal it set off play on after its own four
    expect(result).toEqual({ stepped: true, frames: 4, drained: 2, anims: ['transition opacity 600ms div.reveal (began)'] })
    expect(stepper.frames.map((f) => f.name)).toEqual(['g001-001.jpg', 'g001-002.jpg', 'g001-003.jpg', 'g001-004.jpg', 'g001-005.jpg', 'g001-006.jpg'])
    expect(readFileSync(join(framesDir, 'g001-001.jpg'), 'utf8')).toMatch(/^frame /)
    // the first output frame at or after the start, then one every 1/30 s, each just before its slot
    const o0 = stepper.frames[0].at + 1e-4 - 1 / 30
    const slot = (o0 - s.startedAt) * 30
    expect(Math.abs(slot - Math.round(slot))).toBeLessThan(1e-6)
    expect(o0).toBeGreaterThanOrEqual(w0 - 1e-6)
    expect(o0).toBeLessThan(w0 + 1 / 30 + 0.01)
    stepper.frames.forEach((f, i) => expect(f.at).toBeCloseTo(o0 + (i + 1) / 30 - 1e-4, 6))
    during.forEach((t, i) => expect(t).toBeCloseTo(o0 + (i + 1) / 30 - s.startedAt, 6))
    // frozen first, every frame painted then captured, running again only after the guard
    expect(sent[0]).toEqual(['Animation.setPlaybackRate', 0])
    expect(sent.at(-1)).toEqual(['Animation.setPlaybackRate', 1])
    expect(sent.filter(([method]) => method === 'Page.captureScreenshot')).toHaveLength(6)
    expect(evaluated).toEqual(['start', 'frame', 'frame', 'frame', 'frame', 'busy', 'frame', 'busy', 'frame', 'busy', 'stop'])
    // the clip's clock: the last frame, plus the guard held after it
    expect(s.clock()).toBeGreaterThanOrEqual(o0 + 6 / 30 + 0.29)
    expect(s.clock()).toBeLessThan(o0 + 6 / 30 + 0.6)
    // six frames took longer than the 0.2 s they show
    expect(s.debt).toBeGreaterThan(0.05)
    expect(stepper.windows).toHaveLength(1)
    expect(stepper.windows[0].from).toBeCloseTo(w0, 1)
    expect(stepper.windows[0].debt).toBe(s.debt)
    expect(stepper.active).toBe(false)
    expect(s.frozenAt).toBe(null)
  })

  it('merges the screencast and the stepped frames on the clip clock', () => {
    const screencast = [{ name: 'f0', at: 10 }, { name: 'f1', at: 10.5 }, { name: 'f2', at: 11 }, { name: 'f3', at: 12 }, { name: 'f4', at: 13 }]
    expect(mergeFrames(screencast, null)).toBe(screencast)
    const stepper = {
      frames: [{ name: 'g1', at: 10.533, stepped: 1 }, { name: 'g2', at: 10.567, stepped: 1 }],
      windows: [{ from: 10.51, to: 11.9, debt: 0.8 }],
    }
    const merged = mergeFrames(screencast, stepper)
    // f2 came in during the stepped change: dropped; after it, the screencast moves back by the debt
    expect(merged.map((f) => f.name)).toEqual(['f0', 'f1', 'g1', 'g2', 'f3', 'f4'])
    ;[10, 10.5, 10.533, 10.567, 11.2, 12.2].forEach((at, i) => expect(merged[i].at).toBeCloseTo(at, 9))
  })

  it('fills a frame shown twice in the middle of screencast motion with a blend, nothing else', () => {
    const frames = Array.from({ length: 8 }, (_, i) => ({ name: `f${i}.jpg`, at: i }))
    const runs = (counts: number[]) => counts.map((count, source) => ({ source, count }))
    // 25 fps motion: a hitch between single frames
    expect(holeFills(runs([1, 1, 2, 1, 1]), frames)).toEqual([{ run: 2, from: 2, to: 3 }])
    expect(holeFills(runs([2, 2, 1, 2]), frames)).toEqual([{ run: 1, from: 1, to: 2 }])
    // typing (every frame twice), a still screen, a cut into a still
    expect(holeFills(runs([2, 2, 2, 2]), frames)).toEqual([])
    expect(holeFills(runs([1, 30, 1]), frames)).toEqual([])
    expect(holeFills(runs([1, 2, 9]), frames)).toEqual([])
    // stepped frames are exact already
    const withStepped = frames.map((f, i) => (i === 3 ? { ...f, stepped: 1 } : f))
    expect(holeFills(runs([1, 1, 2, 1, 1]), withStepped)).toEqual([])
  })

  it('counts only the screencast\'s own frames and motion in its delivery stats', () => {
    const frames = [
      ...Array.from({ length: 10 }, (_, i) => ({ at: 100 + 1 + i * 0.05 })),
      ...Array.from({ length: 30 }, (_, i) => ({ at: 100 + 3 + i / 30, stepped: 1 })),
    ]
    const events = [
      { t: 1, type: 'move', ms: 500 },
      { t: 3, type: 'scroll', end: 4.2, glide: { stepped: true, frames: 30 } },
    ]
    expect(captureStats(frames, 100, events)).toEqual({ frames: 10, activeFps: 20, activeSeconds: 0.5, medianGapMs: 50 })
  })

  it('shows a blended run\'s frame once, then the blend, keeping its length', () => {
    const frames = [{ name: 'a.jpg' }, { name: 'b.jpg' }, { name: 'c.jpg' }]
    const runs = [{ source: 0, count: 1 }, { source: 1, count: 2 }, { source: 2, count: 1 }]
    const lines = concatLines(runs, frames, { dir: '/x', blends: new Map([[1, 'b00001.jpg']]) })
    const rate = 'option framerate 30'
    expect(lines.slice(1)).toEqual([
      "file '/x/a.jpg'", rate, 'duration 0.033333',
      "file '/x/b.jpg'", rate, 'duration 0.033333',
      "file '/x/b00001.jpg'", rate, 'duration 0.033333',
      "file '/x/c.jpg'", rate, 'duration 0.033333',
      // the last entry again, without a duration (ffconcat keeps the last one's)
      "file '/x/c.jpg'", rate,
    ])
    const seconds = lines.filter((line) => line.startsWith('duration ')).reduce((sum, line) => sum + Number(line.slice(9)), 0)
    expect(seconds).toBeCloseTo(4 / 30, 5)
  })
})

describe('scrolling a target into view', () => {
  const centred = (moves) => {
    const s = new Segment({ page: null, context: null, kind: 'desktop', raw: true })
    s.begin(Date.now() / 1000)
    s.settledBox = async () => ({ x: 600, y: 30, width: 60, height: 32 })
    s.vbox = (box) => box
    const locator = { waitFor: async () => {}, evaluate: async () => moves }
    return { s, locator }
  }

  it('logs no scroll and waits for none when the target cannot move (a fixed header)', async () => {
    const { s, locator } = centred(false)
    const started = Date.now()
    const at = await s.center(locator)
    expect(at).toMatchObject({ x: 630, y: 46 })
    expect(s.events.filter((event) => event.type === 'scroll')).toEqual([])
    expect(Date.now() - started).toBeLessThan(250)
  })

  it('logs an auto scroll from when it began when the page moved', async () => {
    const { s, locator } = centred(true)
    await s.center(locator)
    const scrolls = s.events.filter((event) => event.type === 'scroll')
    expect(scrolls).toHaveLength(1)
    expect(scrolls[0]).toMatchObject({ auto: true, target: { x: 600, y: 30, width: 60, height: 32 } })
    expect(scrolls[0].end).toBeGreaterThanOrEqual(scrolls[0].t + 0.29)
  })
})

describe('tap labels', () => {
  it('names a control by its first short, one-line name', () => {
    expect(controlName({ aria: 'סגירה', text: 'X' })).toBe('סגירה')
    expect(controlName({ text: '  שליחה  ' })).toBe('שליחה')
    expect(controlName({ text: 'שורה\nשנייה', labels: 'שם מלא *' })).toBe('שם מלא')
    expect(controlName({ labels: 'תאריך המסירה:' })).toBe('תאריך המסירה')
    expect(controlName({ text: '', placeholder: 'הקלידו כאן' })).toBe('הקלידו כאן')
    expect(controlName({ text: 'א'.repeat(41), title: 'הורדה' })).toBe('הורדה')
    expect(controlName({ text: '   ' })).toBeNull()
    expect(controlName({})).toBeNull()
  })

  it('logs the name with the press: the step label, else the control name, none with false', async () => {
    const s = new Segment({ page: null, context: null, kind: 'phone', raw: true })
    s.begin(Date.now() / 1000)
    s.beforeAction = async () => {}
    s.afterAction = () => {}
    s.ripple = async () => {}
    s.center = async () => ({ x: 195, y: 303.5, box: { x: 48, y: 283, width: 294, height: 41 } })
    s.controlLabel = async () => 'שם המוכר'
    const locator = { tap: async () => {}, click: async () => {} }
    await s.click(locator, { after: 0 })
    await s.click(locator, { after: 0, label: 'אישור' })
    await s.click(locator, { after: 0, label: false })
    const taps = s.events.filter((event) => event.type === 'tap')
    expect(taps.map((event) => event.label)).toEqual(['שם המוכר', 'אישור', undefined])
    expect(taps.every((event) => event.box)).toBe(true)
  })

  it('cuts the wait a press starts until the next screen shows and is still (click … until)', async () => {
    const s = new Segment({ page: null, context: null, kind: 'phone', raw: true })
    s.begin(Date.now() / 1000)
    s.beforeAction = async () => {}
    s.afterAction = () => {}
    s.ripple = async () => {}
    s.center = async () => ({ x: 64, y: 24, box: { x: 24, y: 6, width: 85, height: 36 } })
    s.controlLabel = async () => 'פרסום'
    const order = []
    s.still = async () => { order.push('still') }
    s.settle = async () => { order.push('settle') }
    s.pause = async () => { order.push('hold') }
    const control = { tap: async () => { order.push('press') }, click: async () => { order.push('press') } }
    const next = { waitFor: async () => { order.push('shown') } }
    s.page = { locator: (selector) => ({ first: () => (selector === '#publish' ? control : next) }) }
    await STEPS.click.run(s, { target: '#publish', until: '#live' }, {})
    expect(order).toEqual(['press', 'shown', 'still', 'settle', 'hold'])
    const [tap, cut] = s.events
    expect(tap).toMatchObject({ type: 'tap', label: 'פרסום' })
    expect(cut).toMatchObject({ type: 'cut', reason: 'click' })
    expect(cut.end).toBeGreaterThanOrEqual(cut.t)
    // without until, a press cuts nothing
    await STEPS.click.run(s, '#publish', {})
    expect(s.events.filter((event) => event.type === 'cut')).toHaveLength(1)
  })
})

describe('the press at the touch (raw footage)', () => {
  const tapping = (raw) => {
    const s = new Segment({ page: null, context: null, kind: 'phone', raw })
    s.begin(Date.now() / 1000)
    const order = []
    s.beforeAction = async () => {}
    s.afterAction = () => {}
    s.ripple = async () => { order.push('ripple') }
    s.center = async () => ({ x: 195, y: 700, box: { x: 40, y: 680, width: 310, height: 44 } })
    s.controlLabel = async () => 'שליחה'
    const log = s.log.bind(s)
    s.log = (event) => { order.push('log'); return log(event) }
    // A trial tap still touches the screen, so the checks have to be a trial
    // click: a 'trial tap' here would be the double tap that lost typed text.
    const locator = {
      click: async ({ trial } = {}) => { order.push(trial ? 'checks' : 'click') },
      tap: async ({ trial } = {}) => { order.push(trial ? 'trial tap' : 'touch') },
    }
    return { s, order, locator }
  }

  it('logs a raw tap at the touch, after its checks, with no ripple in the page (the edit draws it)', async () => {
    const { s, order, locator } = tapping(true)
    await s.click(locator, { after: 0 })
    expect(order).toEqual(['checks', 'log', 'touch'])
    expect(s.events[0]).toMatchObject({ type: 'tap', label: 'שליחה' })
  })

  it('keeps the composed recording as it was: the ripple shows before the touch', async () => {
    const { s, order, locator } = tapping(false)
    await s.click(locator, { after: 0 })
    expect(order).toEqual(['log', 'ripple', 'touch'])
  })
})

// Signing waits out a real stroke pace (about 3.6 s of timers for two hands), which a loaded
// machine stretches past the 5 s default.
describe('signatures', { timeout: 20_000 }, () => {
  const box = { x: 24, y: 400, width: 342, height: 150 }
  // Where a hand's ink falls: a coarse grid of the pad the strokes pass through.
  const cells = (strokes) => {
    const hit = new Set()
    for (const stroke of strokes) {
      for (let i = 1; i < stroke.length; i++) {
        const [[x0, y0], [x1, y1]] = [stroke[i - 1], stroke[i]]
        for (let k = 0; k <= 8; k++) {
          const x = x0 + ((x1 - x0) * k) / 8
          const y = y0 + ((y1 - y0) * k) / 8
          hit.add(`${Math.floor(((x - box.x) / box.width) * 24)}:${Math.floor(((y - box.y) / box.height) * 10)}`)
        }
      }
    }
    return hit
  }
  const distance = (a, b) => {
    const [x, y] = [cells(a), cells(b)]
    const shared = [...x].filter((cell) => y.has(cell)).length
    return 1 - shared / (x.size + y.size - shared)
  }

  it('draws the original hand for the first unnamed signature, point for point', () => {
    const w = Math.min(box.width * 0.6, 280)
    const h = Math.min(box.height * 0.34, 48)
    const ox = box.x + (box.width - w) / 2
    const oy = box.y + box.height * 0.52
    const [first, second, line] = signatureStrokes(box)
    expect(first).toHaveLength(34)
    expect(second).toHaveLength(26)
    first.forEach(([x, y], i) => {
      const t = i / 33
      expect(x).toBeCloseTo(ox + t * w * 0.55, 9)
      expect(y).toBeCloseTo(oy - Math.sin(t * Math.PI * 3.2) * h * 0.55 - t * h * 0.15, 9)
    })
    second.forEach(([x, y], i) => {
      const t = i / 25
      expect(x).toBeCloseTo(ox + w * 0.5 + t * w * 0.5, 9)
      expect(y).toBeCloseTo(oy + Math.sin(t * Math.PI * 2.4) * h * 0.4 - h * 0.1, 9)
    })
    expect(line).toEqual([[ox + w * 0.05, oy + h * 0.6], [ox + w * 0.5, oy + h * 0.52], [ox + w * 0.95, oy + h * 0.45]])
  })

  it('keeps every point of every hand inside the pad and draws the same hand for the same signer', () => {
    for (let hand = 0; hand < 8; hand++) {
      for (const seed of [undefined, 'אורית לוי', 'אמיר חדאד', 'דנה כהן']) {
        const strokes = signatureStrokes(box, { hand, seed })
        expect(strokes).toHaveLength(3)
        for (const stroke of strokes) {
          expect(stroke.length).toBeGreaterThanOrEqual(2)
          for (const [x, y] of stroke) {
            expect(x).toBeGreaterThanOrEqual(box.x)
            expect(x).toBeLessThanOrEqual(box.x + box.width)
            expect(y).toBeGreaterThanOrEqual(box.y)
            expect(y).toBeLessThanOrEqual(box.y + box.height)
          }
        }
        expect(signatureStrokes(box, { hand, seed })).toEqual(strokes)
      }
    }
  })

  it('gives a recording\'s signers hands that look different, the two parties of a deal included', () => {
    const hands = [0, 1, 2, 3].map((hand) => signatureStrokes(box, { hand }))
    for (let i = 0; i < hands.length; i++) {
      for (let j = i + 1; j < hands.length; j++) expect(distance(hands[i], hands[j])).toBeGreaterThan(0.5)
    }
    const seller = signatureStrokes(box, { hand: 0, seed: 'אורית לוי' })
    const buyer = signatureStrokes(box, { hand: 1, seed: 'אמיר חדאד' })
    expect(distance(seller, buyer)).toBeGreaterThan(0.5)
    // the name varies a hand without leaving its family
    expect(distance(seller, hands[0])).toBeGreaterThan(0)
  })

  it('counts signatures across the segments of a recording, so a signing round never repeats a hand', async () => {
    const hands = { signed: 0 }
    const drawn = []
    const sign = async (signer) => {
      const s = new Segment({ page: null, context: null, kind: 'desktop', raw: true, hands })
      s.begin(Date.now() / 1000)
      s.beforeAction = async () => {}
      s.afterAction = () => {}
      s.movePointer = async () => {}
      s.center = async () => ({ box })
      const points = []
      s.page = { mouse: { move: async (x, y) => { points.push([x, y]) }, down: async () => {}, up: async () => {} }, evaluate: async () => {} }
      await s.sign({}, { signer })
      drawn.push(points)
    }
    await sign('אורית לוי')
    await sign('אמיר חדאד')
    expect(hands.signed).toBe(2)
    expect(drawn[0]).toEqual(signatureStrokes(box, { hand: 0, seed: 'אורית לוי' }).flat())
    expect(drawn[1]).toEqual(signatureStrokes(box, { hand: 1, seed: 'אמיר חדאד' }).flat())
  })
})

// A page over a jsdom document, with the Playwright locator calls typing makes: CSS in document
// order, first/nth, visibility by [hidden] and display: none, and the element each call acted on.
function domPage(html) {
  const { document } = new JSDOM(`<!doctype html><body>${html}</body>`).window
  const acted = []
  const shown = (element) => {
    for (let e = element; e; e = e.parentElement) if (e.hidden || e.style?.display === 'none') return false
    return true
  }
  const make = (find) => {
    const one = () => {
      const [element] = find()
      if (!element) throw new Error('no element')
      return element
    }
    return {
      find,
      first: () => make(() => find().slice(0, 1)),
      nth: (i) => make(() => find().slice(i, i + 1)),
      locator: (css) => make(() => [...new Set(find().flatMap((element) => [...element.querySelectorAll(css)]))]),
      count: async () => find().length,
      isVisible: async () => find().length > 0 && shown(find()[0]),
      evaluate: async (fn, arg) => fn(one(), arg),
      boundingBox: async () => ({ x: 0, y: 0, width: 300, height: 48, of: one() }),
      fill: async (value) => { acted.push(['fill', one(), value]) },
      pressSequentially: async (text) => { acted.push(['type', one(), text]) },
    }
  }
  const all = (css) => () => [...document.querySelectorAll(css)]
  return { document, acted, page: { locator: (css) => make(all(css)), getByTestId: (id) => make(all(`[data-testid="${id}"]`)) } }
}

// PhoneInput.vue: the field's name on the wrapper of the country picker and the number box, its id
// on the number box.
const PHONE_FIELD = `
  <div data-testid="open-form-field-car-buyer-phone">
    <label for="car-buyer-phone">טלפון — הקונה</label>
    <div name="car-buyer-phone" dir="ltr" class="grid">
      <div class="v-select"><button type="button">+972</button><input type="text" placeholder="חיפוש מדינה"></div>
      <input id="car-buyer-phone" type="text" dir="ltr" inputmode="tel" aria-label="טלפון — הקונה">
    </div>
  </div>`

describe('typing into a field', () => {
  it('types into the input inside a wrapper: a phone field\'s number box, never its country search', async () => {
    const { page, document } = domPage(`${PHONE_FIELD}
      <div data-testid="open-form-field-car-seller-name"><label>שם</label><input type="hidden" name="token"><input id="car-seller-name" name="car-seller-name" type="text"></div>
      <textarea id="car-notes" name="car-notes"></textarea>
      <div id="car-extras" name="car-extras"><button type="button">רדיו</button></div>
      <div id="car-hidden-wrap"><input type="text" hidden><textarea class="shown"></textarea></div>`)
    const tel = document.querySelector('input[inputmode="tel"]')
    const target = async (locator) => (await typingTarget(locator)).find()[0]
    // what fillField looks the field up by: the wrapper comes first, the number box is typed into
    const field = page.locator('[name="car-buyer-phone"], [id="car-buyer-phone"]').first()
    expect(field.find()[0].tagName).toBe('DIV')
    expect(await target(field)).toBe(tel)
    // a worker's own selector for the number box (the workaround) stays as it is
    expect(await target(page.locator('[name="car-buyer-phone"] input[inputmode="tel"]').first())).toBe(tel)
    // a field block, an input and a textarea
    expect(await target(page.getByTestId('open-form-field-car-buyer-phone'))).toBe(tel)
    expect(await target(page.getByTestId('open-form-field-car-seller-name'))).toBe(document.querySelector('#car-seller-name'))
    expect(await target(page.locator('[name="car-seller-name"]').first())).toBe(document.querySelector('#car-seller-name'))
    expect(await target(page.locator('#car-notes'))).toBe(document.querySelector('#car-notes'))
    // the first VISIBLE input inside; a wrapper with nothing to type into, or nothing at all, is left as it is
    expect(await target(page.locator('#car-hidden-wrap'))).toBe(document.querySelector('.shown'))
    expect(await target(page.locator('#car-extras'))).toBe(document.querySelector('#car-extras'))
    const none = page.locator('#nowhere')
    expect(await typingTarget(none)).toBe(none)
  })

  it('fills a phone field: the number box is clicked, cleared and typed into, and the logged box is its own', async () => {
    const { page, acted, document } = domPage(PHONE_FIELD)
    const logged = []
    const segment = {
      raw: true,
      click: async (locator) => { acted.push(['click', locator.find()[0]]) },
      log: (event) => { logged.push(event); return event },
      vbox: (box) => box,
      now: () => 1,
      afterAction: () => {},
    }
    const s = { page, type: (locator, text, options) => Segment.prototype.type.call(segment, locator, text, options) }
    const property = properties.find((p) => p.id === 'car-buyer-phone')
    await fillField(s, { form: { properties } }, property, '+972501234567')
    const tel = document.querySelector('input[inputmode="tel"]')
    expect(acted).toEqual([['click', tel], ['fill', tel, ''], ['type', tel, '0501234567']])
    expect(logged[0]).toMatchObject({ type: 'type', text: '0501234567' })
    expect(logged[0].box.of).toBe(tel)
  })
})
