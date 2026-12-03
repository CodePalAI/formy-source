import { describe, expect, it } from 'vitest'
import { fieldDir, isolateNumbers, numberRuns, textDir } from '~/lib/studio/format'
import {
  normalizeBoxes,
  normalizeChatMessage as normalizeMessage,
  normalizeDocument,
  normalizeExport,
  normalizeExports,
  mergeLineBoxes,
  normalizeItem,
  normalizeOccurrence,
  normalizePage,
  normalizePlan,
  normalizeQuestions,
  normalizeRun,
  runCan,
} from '~/lib/studio/normalize'

/**
 * The client and the API were written in parallel against one contract. These
 * pin the shapes the screens rely on, including the alternatives the contract
 * allows, so a small difference on the server is a change in one file.
 */
describe('studio response normalizers', () => {
  it('reads a resource collection and a bare paginator alike', () => {
    expect(normalizePage({ data: [1, 2], meta: { total: 40, current_page: 2, last_page: 4, per_page: 2 } }))
      .toEqual({ items: [1, 2], total: 40, page: 2, lastPage: 4, perPage: 2 })
    expect(normalizePage({ data: [1], total: 1, current_page: 1, last_page: 1, per_page: 50 }))
      .toEqual({ items: [1], total: 1, page: 1, lastPage: 1, perPage: 50 })
    expect(normalizePage([1, 2, 3]).total).toBe(3)
    expect(normalizePage(null)).toEqual({ items: [], total: 0, page: 1, lastPage: 1, perPage: 0 })
  })

  it('turns questions_he strings and question objects into one shape', () => {
    expect(normalizeQuestions({ questions_he: ['לאיזה מספר וואטסאפ להפנות?'] })).toEqual([
      expect.objectContaining({ id: 'q1', text: 'לאיזה מספר וואטסאפ להפנות?', kind: 'text', blocking: false }),
    ])

    const [policy] = normalizeQuestions({
      questions: [{
        id: 'legal_name',
        text_he: 'מה לעשות במסמכים משפטיים?',
        kind: 'choice',
        options: [{ value: 'review', label_he: 'לסמן לבדיקה' }, { value: 'keep', label_he: 'להשאיר' }],
        default: 'review',
        blocking: true,
        policy: 'legal_contexts',
      }],
    })
    expect(policy).toMatchObject({
      id: 'legal_name',
      kind: 'choice',
      default: 'review',
      blocking: true,
      policy: 'legal_contexts',
      options: [{ value: 'review', label: 'לסמן לבדיקה' }, { value: 'keep', label: 'להשאיר' }],
    })
  })

  it('normalizes rules, keeping rename variants and the legal policy', () => {
    const plan = normalizePlan({
      summary_he: 'החלפת שם הארגון',
      rules: [
        {
          id: 'r1',
          type: 'rename_entity',
          find: 'המוסד לביטוח לאומי',
          replace: 'הביטוח הלאומי',
          legal_contexts: 'review',
          variants: [{ text: 'במוסד לביטוח לאומי', replacement: 'בביטוח הלאומי', count: '412', document_count: 388 }],
          ambiguous: [{ pattern: 'המוסד', proposed_replace: 'הביטוח הלאומי', note_he: 'מקוצר' }],
        },
        { type: 'replace_logo', enabled: false },
      ],
    })

    expect(plan.summary).toBe('החלפת שם הארגון')
    expect(plan.rules[0]).toMatchObject({
      enabled: true,
      legalContexts: 'review',
      variants: [{ text: 'במוסד לביטוח לאומי', replace: 'בביטוח הלאומי', count: 412, documents: 388 }],
      ambiguous: [{ id: 'r1-a1', pattern: 'המוסד', proposedReplace: 'הביטוח הלאומי', note: 'מקוצר' }],
    })
    expect(plan.rules[1]).toMatchObject({ id: 'r2', enabled: false, variants: [], exceptions: [] })
  })

  it('unwraps a run and fills its counts', () => {
    const run = normalizeRun({ run: { id: 7, status: 'running', counts: { total: '460', done: 12 }, options: { notify_email: true }, scope: { document_count: 460 } } })

    expect(run.id).toBe('7')
    expect(run.counts).toEqual({
      total: 460, done: 12, green: 0, yellow: 0, red: 0, unchanged: 0, approved: 0, rejected: 0, rolled_back: 0, skipped: 0, awaiting_review: 0,
    })
    expect(run.notifyEmail).toBe(true)
    expect(run.documentCount).toBe(460)
    expect(normalizeRun(null)).toBeNull()
  })

  it('reads highlight boxes as fractions, scaling pixel boxes down', () => {
    expect(normalizeBoxes([{ x: 0.5, y: 0.1, w: 0.2, h: 0.05 }], 910, 1287)).toEqual([{ x: 0.5, y: 0.1, w: 0.2, h: 0.05 }])
    const scaled = normalizeBoxes([{ x: 455, y: 128.7, width: 182, height: 64.35 }], 910, 1287)[0]
    expect(scaled.x).toBeCloseTo(0.5)
    expect(scaled.y).toBeCloseTo(0.1)
    expect(scaled.w).toBeCloseTo(0.2)
    expect(scaled.h).toBeCloseTo(0.05)
    expect(normalizeBoxes([[0.1, 0.2, 0.3, 0.25]])[0]).toEqual({ x: 0.1, y: 0.2, w: expect.closeTo(0.2), h: expect.closeTo(0.05) })
    expect(normalizeBoxes([{ x: 0.1, y: 0.1, w: 0, h: 0.1 }])).toEqual([])
  })

  it('draws one highlight per phrase when the engine boxes each glyph', () => {
    // A Word form from the BTL library, as the engine answered (910×1287 crop).
    const glyphs = [
      { h: 0.01658, w: 0.02475, x: 0.74329, y: 0.10193 },
      { h: 0.01658, w: 0.0045, x: 0.73878, y: 0.10193 },
      { h: 0.01658, w: 0.0185, x: 0.72025, y: 0.10193 },
      { h: 0.01658, w: 0.01316, x: 0.70705, y: 0.10193 },
    ]
    const [box] = mergeLineBoxes(glyphs, 1287 / 910)
    expect(mergeLineBoxes(glyphs, 1287 / 910)).toHaveLength(1)
    expect(box.x).toBeCloseTo(0.70705)
    expect(box.x + box.w).toBeCloseTo(0.76804)
    expect(box.h).toBeCloseTo(0.01658)
  })

  it('keeps a logo apart from the line of text beside it, and lines apart', () => {
    // t972: the renamed line and the emblem next to it.
    const pdf = [{ h: 0.03239, w: 0.17336, x: 0.64481, y: 0.07509 }, { h: 0.08384, w: 0.1049, x: 0.82737, y: 0.05467 }]
    expect(mergeLineBoxes(pdf, 1287 / 910)).toHaveLength(2)
    const twoLines = [{ x: 0.1, y: 0.1, w: 0.2, h: 0.02 }, { x: 0.1, y: 0.13, w: 0.2, h: 0.02 }]
    expect(mergeLineBoxes(twoLines)).toHaveLength(2)
    const farApart = [{ x: 0.1, y: 0.1, w: 0.1, h: 0.02 }, { x: 0.6, y: 0.1, w: 0.1, h: 0.02 }]
    expect(mergeLineBoxes(farApart)).toHaveLength(2)
  })

  it('reads an item’s grade, reasons and page images', () => {
    const item = normalizeItem({
      item: {
        id: 3,
        status: 'yellow',
        qa: { reasons_he: ['שורה עברה לשורה הבאה'] },
        pages: [{ page: 1, before_b64: 'AAA', after_url: 'https://x/after.png', boxes: [{ x: 0.1, y: 0.1, w: 0.1, h: 0.1 }] }],
      },
    })

    expect(item.grade).toBe('yellow')
    expect(item.reasons).toEqual(['שורה עברה לשורה הבאה'])
    expect(item.pages[0].before).toBe('data:image/png;base64,AAA')
    expect(item.pages[0].after).toBe('https://x/after.png')
  })

  it('keeps the QA grade when a person has decided', () => {
    expect(normalizeItem({ id: 1, status: 'approved', qa: { grade: 'green' } }).grade).toBe('green')
    expect(normalizeItem({ id: 1, status: 'approved', grade: 'yellow', qa: { grade: 'yellow' } }).grade).toBe('yellow')
  })

  it('keeps informational notes apart from reasons, on a verified document too', () => {
    const noted = normalizeItem({ id: 4, status: 'green', qa: { grade: 'green', reasons_he: [], reason_codes: ['font_fallback_new_line'], notes_he: ['שורה חדשה בגופן חלופי', '', null] } })
    expect(noted.grade).toBe('green')
    expect(noted.notes).toEqual(['שורה חדשה בגופן חלופי'])
    expect(noted.reasons).toEqual([])
    expect(normalizeItem({ id: 5, status: 'green', qa: { grade: 'green' } }).notes).toEqual([])
  })

  it('shows a document the engine left alone as unchanged, whatever QA said', () => {
    expect(normalizeItem({ id: 1, status: 'unchanged', grade: null, qa: { grade: 'green' } }).grade).toBe('unchanged')
    expect(normalizeItem({ id: 2, status: 'unchanged', grade: 'yellow', qa: { grade: 'yellow' } }).grade).toBe('unchanged')
    expect(normalizeItem({ id: 3, status: 'red', grade: 'red', qa: { grade: 'red' } }).grade).toBe('red')
    expect(normalizeItem({ id: 4, status: 'unchanged', changes: [{ rule_id: 'r1' }] }).changeCount).toBe(0)
  })

  it('tells reason codes the server did not send from an empty list', () => {
    expect(normalizeItem({ id: 1, status: 'yellow', qa: { grade: 'yellow' } }).reasonCodesKnown).toBe(false)
    expect(normalizeItem({ id: 2, status: 'yellow', qa: { grade: 'yellow', reason_codes: [] } }).reasonCodesKnown).toBe(true)
  })

  it('protects a citation of the law whatever the flag says', () => {
    expect(normalizeOccurrence({ id: 'o1', context_class: 'law_citation' }).protected).toBe(true)
    expect(normalizeOccurrence({ id: 'o2', context_class: 'brand_reference' }).protected).toBe(false)
    expect(normalizeOccurrence({ id: 'o3', protected: true }).protected).toBe(true)
  })

  it('leaves an occurrence unclassified until the classifier has seen it', () => {
    const occurrence = normalizeOccurrence({ id: 'o4', context_class: null, suggestion: null })
    expect(occurrence.contextClass).toBeNull()
    expect(occurrence.suggestion).toBeNull()
  })

  it('keeps what the server allows next, and lets it refuse what it does not say', () => {
    const run = normalizeRun({ run: { id: 'r', plan_hash: 'abc', can: { cancel: false, review: true } } })
    expect(run.planHash).toBe('abc')
    expect(runCan(run, 'cancel')).toBe(false)
    expect(runCan(run, 'review')).toBe(true)
    expect(runCan(run, 'rollback')).toBe(true)
    expect(runCan(normalizeRun({ id: 'x' }), 'cancel')).toBe(true)
  })

  it('sorts a document’s versions newest first', () => {
    const doc = normalizeDocument({ document: { id: 'd', versions: [{ number: 1 }, { number: 3 }, { number: 2 }] } })
    expect(doc.versions.map(version => version.number)).toEqual([3, 2, 1])
  })

  it('reads an export job from either url field', () => {
    expect(normalizeExport({ export: { id: 9, status: 'ready', file_url: 'https://x.zip' } })).toMatchObject({ id: '9', url: 'https://x.zip' })
  })

  it('reads the numbered parts of a large export, and a single export as its only part', () => {
    expect(normalizeExports({ export: { id: 9, status: 'queued' } })).toMatchObject([{ id: '9', part: null, parts: null }])
    expect(normalizeExports({
      export: { id: 'a', part: 1, parts: 2 },
      exports: [{ id: 'a', part: '1', parts: 2, file_name: 'studio-part-1-of-2.zip' }, { id: 'b', part: 2, parts: '2' }],
    }).map(job => [job.id, job.part, job.parts, job.filename])).toEqual([['a', 1, 2, 'studio-part-1-of-2.zip'], ['b', 2, 2, null]])
    expect(normalizeExports(null)).toEqual([])
  })

  it('keeps the forms a part of the request left as it was concerns, to light them', () => {
    const plan = normalizePlan({
      rules: [],
      unsupported: [
        { text_he: 'בעוד 7 טפסים «בפקס» מופיע במשפט אחר. לא שינינו אותם אוטומטית.', document_ids: [11, '12'] },
        { text_he: 'לתרגם את הטפסים לאנגלית', reason_he: 'הסטודיו לא מתרגם' },
        'נוסח חופשי',
      ],
    })
    expect(plan.unsupported.map(part => part.documentIds)).toEqual([['11', '12'], null, null])
    expect(plan.unsupported[1]).toMatchObject({ text: 'לתרגם את הטפסים לאנגלית', reason: 'הסטודיו לא מתרגם' })
  })
})

describe('numbers inside Hebrew', () => {
  it('keeps a phone number or a dashed code as one run', () => {
    expect(numberRuns('בפקס למספר 02-6709000). לא שינינו')).toEqual([
      { text: 'בפקס למספר ', number: false },
      { text: '02-6709000', number: true },
      { text: '). לא שינינו', number: false },
    ])
    expect(numberRuns('בעוד 7 טפסים')).toEqual([{ text: 'בעוד 7 טפסים', number: false }])
    expect(numberRuns('טופס 972')).toEqual([{ text: 'טופס ', number: false }, { text: '972', number: true }])
    expect(numberRuns(null)).toEqual([])
  })

  it('isolates each number in the text itself, whole and left to right, as one line of text', () => {
    // No element around the number: Chrome painted "בפקס" as "בקס" at the
    // start of a wrapped line that a <span dir="ltr"> followed.
    expect(isolateNumbers('הטופס בפקס למספר 02-6709000). לא שינינו')).toBe('הטופס בפקס למספר \u206602\u2060-\u20606709000\u2069). לא שינינו')
    expect(isolateNumbers('בעוד 7 טפסים')).toBe('בעוד 7 טפסים')
    expect(isolateNumbers('טופס 972')).toBe('טופס \u2066972\u2069')
    expect(isolateNumbers(null)).toBe('')
  })
})

describe('the direction of a label that may begin in Latin', () => {
  it('reads Hebrew right to left even when it begins with a Latin word', () => {
    expect(textDir('PDF לא נגיש')).toBe('rtl')
    expect(textDir('מזכירים «בפקס»')).toBe('rtl')
    expect(textDir('Word ישן')).toBe('rtl')
  })

  it('leaves a label with no Hebrew to its own direction', () => {
    expect(textDir('Untagged PDF')).toBe('auto')
    expect(textDir('02-6709000')).toBe('auto')
    expect(textDir(null)).toBe('auto')
  })
})

describe('the direction of a text field', () => {
  it('follows the page while the field is empty, so its hint reads right to left', () => {
    expect(fieldDir('')).toBeUndefined()
    expect(fieldDir('   ')).toBeUndefined()
    expect(fieldDir(null)).toBeUndefined()
    expect(fieldDir(undefined)).toBeUndefined()
  })

  it('follows its own text once something is typed', () => {
    expect(fieldDir('מחלקת השירות')).toBe('rtl')
    expect(fieldDir('Zoom עם הלקוח')).toBe('rtl')
    expect(fieldDir('Customer service')).toBe('auto')
  })
})

describe('Hebrew and Arabic, said out loud (R4)', () => {
  it('reads the split by language, the API\'s line for it, and each form\'s languages', () => {
    const message = normalizeMessage({
      id: 'm1',
      role: 'assistant',
      kind: 'question',
      count: 626,
      document_ids: ['d1', 'd2'],
      documents: [{ id: 'd1', title: 'א', languages: ['he', 'ar', 'xx'] }, { id: 'd2', title: 'ب' }],
      by_language: { he: 500, ar: 100, both: 26 },
      languages_he: '626 טפסים: 500 בעברית · 100 בערבית · 26 בשתי השפות',
    })
    expect(message!.byLanguage).toEqual({ he: 500, ar: 100, both: 26 })
    expect(message!.languagesText).toBe('626 טפסים: 500 בעברית · 100 בערבית · 26 בשתי השפות')
    expect(message!.documents.map((doc: any) => doc.languages)).toEqual([['he', 'ar'], []])
    expect(normalizeMessage({ id: 'm2', role: 'assistant', kind: 'question' })!.byLanguage).toBeNull()
  })

  it('reads a rename\'s Arabic row and whether the engine writes Arabic yet', () => {
    const plan = normalizePlan({
      arabic_write: false,
      rules: [
        { id: 'r1', type: 'rename_entity', find: 'המוסד לביטוח לאומי', replace: 'הביטוח הלאומי' },
        { id: 'r1-ar', type: 'rename_entity', language: 'ar', find: 'مؤسسة التأمين الوطني', replace: 'التأمين الوطني', of_rule: 'r1', enabled: false, note_he: 'בערבית נמצאו 140 מופעים ב-106 טפסים.' },
      ],
    })!
    expect(plan.arabicWrite).toBe(false)
    expect(plan.rules.map((rule: any) => [rule.language, rule.ofRule])).toEqual([['he', null], ['ar', 'r1']])
    expect(plan.rules[1].note).toBe('בערבית נמצאו 140 מופעים ב-106 טפסים.')
    expect(normalizePlan({ rules: [{ id: 'r', type: 'rename_entity', language: 'ar', locked: true }] })!.rules[0].locked).toBe(true)
    expect(plan.rules[0].locked).toBe(false)
    expect(normalizePlan({ arabic_write: true, rules: [] })!.arabicWrite).toBe(true)
  })
})

describe('an Arabic row whose name the lookup read off the forms', () => {
  it('carries looked_up as lookedUp, its note as the server wrote it', () => {
    const plan = normalizePlan({
      rules: [
        { id: 'r1-ar', type: 'rename_entity', language: 'ar', find: 'مؤسسة التأمين الوطني', replace: 'التأمين الوطني', looked_up: true, note_he: 'השם בערבית נמצא אוטומטית בטפסים. כדאי לבדוק אותו לפני ההפעלה.' },
        { id: 'r1', type: 'rename_entity', find: 'המוסד לביטוח לאומי', replace: 'הביטוח הלאומי' },
      ],
    })
    expect(plan.rules[0].lookedUp).toBe(true)
    expect(plan.rules[0].note).toBe('השם בערבית נמצא אוטומטית בטפסים. כדאי לבדוק אותו לפני ההפעלה.')
    expect(plan.rules[1].lookedUp).toBe(false)
  })
})
