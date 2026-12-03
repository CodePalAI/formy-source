import { describe, expect, it } from 'vitest'
import {
  boxStyle,
  checksBySection,
  evidenceClip,
  formParts,
  groupByPage,
  liveStage,
  ltrRuns,
  marksOn,
  mailtoLink,
  marksByPage,
  peopleChips,
  placesOf,
  readingOrder,
  relativeTime,
  screenFiles,
  stepFinding,
  tableLayout,
  verdictKey,
  whatsappLink,
} from '../../lib/review/format'

/**
 * "עין שנייה" — the pure decisions behind the review screens: what folds on
 * the light table, the reading order of marks, how a verdict and a stage
 * read, which files a drop may send.
 */

const finding = (id: string, page: number | null, extra: Record<string, unknown> = {}) => ({
  id,
  page,
  number: Number(id.replace(/\D/g, '')) || 0,
  severity: 'blocking',
  status: 'open',
  bbox: page ? [100, 100, 200, 120] : null,
  ...extra,
})

describe('review light table layout', () => {
  it('lays out every marked page and folds each run of clean pages into one stack', () => {
    const marks = marksByPage([finding('f1', 1), finding('f2', 4, { severity: 'review' }), finding('f3', 4)])
    expect(marks).toEqual({ 1: { blocking: 1, review: 0, note: 0 }, 4: { blocking: 1, review: 1, note: 0 } })
    expect(tableLayout(7, marks)).toEqual([
      { type: 'page', index: 1 },
      { type: 'fold', from: 2, to: 3 },
      { type: 'page', index: 4 },
      { type: 'fold', from: 5, to: 7 },
    ])
  })

  it('folds nothing while the check runs: a page not read yet is not known clean', () => {
    expect(tableLayout(3, {}, { done: false }).map((item) => item.type)).toEqual(['page', 'page', 'page'])
  })

  it('leaves dismissed findings off the table', () => {
    expect(marksByPage([finding('f1', 2, { status: 'dismissed' })])).toEqual({})
  })

  it('never folds a page for a note, but counts it', () => {
    const marks = marksByPage([finding('n1', 2, { severity: 'note' })])
    expect(marks).toEqual({ 2: { blocking: 0, review: 0, note: 1 } })
    expect(tableLayout(3, marks).map((item) => item.type)).toEqual(['fold'])
  })

  it('marks every place of a finding with its number, and counts it once on each page', () => {
    const merged = finding('f7', 1, {
      severity: 'review',
      locations: [
        { page: 1, bbox: [100, 100, 200, 120], label_he: 'א' },
        { page: 3, bbox: [100, 300, 200, 320], label_he: 'ב' },
        { page: 3, bbox: [500, 300, 600, 320], label_he: 'ג' },
      ],
    })
    expect(placesOf(merged)).toHaveLength(3)
    expect(marksOn([merged], 3).map((mark) => [mark.number, mark.bbox[0]])).toEqual([[7, 100], [7, 500]])
    expect(marksByPage([merged])).toEqual({ 1: { blocking: 0, review: 1, note: 0 }, 3: { blocking: 0, review: 1, note: 0 } })
  })
})

describe('review finding order', () => {
  it('groups by page in reading order, the whole-proposal findings first', () => {
    const groups = groupByPage([finding('f3', 2), finding('f1', 1), finding('f4', null), finding('f2', 1)])
    expect(groups.map((group) => group.page)).toEqual([null, 1, 2])
    expect(groups[1].findings.map((item) => item.id)).toEqual(['f1', 'f2'])
  })

  it('steps through open findings in the order the list shows them, wrapping around and skipping dismissed ones', () => {
    const list = [finding('f1', 1), finding('f2', 2, { status: 'dismissed' }), finding('f3', 3), finding('f4', null), finding('n5', 1, { severity: 'note' })]
    expect(readingOrder(list).map((item) => item.id)).toEqual(['f4', 'f1', 'f3'])
    expect(readingOrder(list, { notes: true }).map((item) => item.id)).toEqual(['f4', 'f1', 'f3', 'n5'])
    expect(stepFinding(list, 'f1', 1)?.id).toBe('f3')
    expect(stepFinding(list, 'f3', 1)?.id).toBe('f4')
    expect(stepFinding(list, 'f4', -1)?.id).toBe('f3')
    expect(stepFinding(list, null, 1)?.id).toBe('f4')
    expect(stepFinding([], null, 1)).toBeNull()
  })

  it('isolates left-to-right runs inside Hebrew text', () => {
    expect(ltrRuns('חסר תאריך 01/MM/YYYY בעמוד +1')).toEqual([
      { text: 'חסר תאריך ', ltr: false },
      { text: '01/MM/YYYY', ltr: true },
      { text: ' בעמוד ', ltr: false },
      { text: '+1', ltr: true },
    ])
    expect(ltrRuns('')).toEqual([])
    expect(ltrRuns(null)).toEqual([])
  })
})

describe('review marks geometry', () => {
  it('places a 0..1000 box as percentages of its page', () => {
    expect(boxStyle([100, 250, 300, 260])).toEqual({ left: '10%', top: '25%', width: '20%', height: '1%' })
    expect(boxStyle(null)).toBeNull()
  })

  it('frames evidence with context, inside the page, and re-expresses the box inside the frame', () => {
    const clip = evidenceClip([900, 950, 990, 980], 595, 842)
    const [x0, y0, x1, y1] = clip.region
    expect(x0).toBeGreaterThanOrEqual(0)
    expect(y0).toBeGreaterThanOrEqual(0)
    expect(x1).toBeLessThanOrEqual(1000)
    expect(y1).toBeLessThanOrEqual(1000)
    // The box stays inside its frame.
    expect(clip.box[0]).toBeGreaterThanOrEqual(0)
    expect(clip.box[2]).toBeLessThanOrEqual(1000.5)
    expect(clip.ratioW).toBeGreaterThan(clip.ratioH)
  })
})

describe('review words', () => {
  it('names verdicts, and an unknown form plainly', () => {
    expect(verdictKey('blocked')).toBe('review.verdict.blocked')
    expect(verdictKey(null)).toBe('review.verdict.pending')
    expect(formParts({ carrier_he: 'הראל', product_he: 'בריאות', confidence: 0.9 }, 9)).toMatchObject({ known: true, carrier: 'הראל', pages: 9 })
    expect(formParts({ carrier_he: 'הראל', confidence: 0.3 }, 9).known).toBe(false)
    expect(formParts(null, 4).known).toBe(false)
  })

  it('shows the real stage, never an invented one', () => {
    expect(liveStage({ status: 'queued', stage: null })).toEqual({ key: 'review.stage.queued', values: {} })
    expect(liveStage({ status: 'processing', stage: 'checking', progress: { pages_total: 7, pages_done: 0 } }).key).toBe('review.stage.checking_start')
    expect(liveStage({ status: 'processing', stage: 'checking', progress: { pages_total: 7, pages_done: 3 } }))
      .toEqual({ key: 'review.stage.checking', values: { done: 3, total: 7 } })
    expect(liveStage({ status: 'processing', stage: 'verifying', progress: { verifying: 9 } }))
      .toEqual({ key: 'review.stage.verifying', values: { count: 9 } })
    expect(liveStage({ status: 'processing', stage: 'verifying', progress: { verifying: 0 } }).key).toBe('review.stage.reasoning')
  })

  it('puts the main people first and each name once', () => {
    const chips = peopleChips([
      { role: 'payer', name: 'משלם' },
      { role: 'child', index: 1, name: 'ילד' },
      { role: 'primary', name: 'ראשי' },
      { role: 'policyholder', name: 'ראשי' },
      { role: 'second', name: '' },
    ])
    expect(chips.map((person) => person.name)).toEqual(['ראשי', 'ילד', 'משלם'])
  })

  it('sorts each checklist section failures first', () => {
    const sections = checksBySection([
      { rule_id: 'a', section_he: 'חתימות', status: 'pass' },
      { rule_id: 'b', section_he: 'חתימות', status: 'fail' },
      { rule_id: 'c', section_he: 'תשלום', status: 'na' },
    ])
    expect(sections[0]).toMatchObject({ section: 'חתימות', passed: 1 })
    expect(sections[0].checks.map((check) => check.rule_id)).toEqual(['b', 'a'])
  })

  it('builds share links that carry the whole message', () => {
    expect(whatsappLink('שלום\nעמ׳ 1')).toBe(`https://wa.me/?text=${encodeURIComponent('שלום\nעמ׳ 1')}`)
    expect(mailtoLink('נושא', 'גוף')).toBe(`mailto:?subject=${encodeURIComponent('נושא')}&body=${encodeURIComponent('גוף')}`)
  })

  it('says when, briefly', () => {
    const now = Date.parse('2026-10-19T12:00:00Z')
    expect(relativeTime('2026-10-19T11:59:50Z', 'en', now)).toBe('now')
    expect(relativeTime('2026-10-19T11:50:00Z', 'en', now)).toBe('10 min. ago')
    expect(relativeTime('bad', 'he', now)).toBe('')
  })
})

describe('review drop screening', () => {
  const file = (name: string, size = 1000, type = 'application/pdf') => ({ name, size, type }) as File

  it('sends PDFs within the limits and says why the rest stay', () => {
    const { accepted, rejected } = screenFiles([
      file('a.pdf'),
      file('b.PDF', 1000, ''),
      file('c.docx', 1000, 'application/msword'),
      file('d.pdf', 30 * 1024 * 1024),
      file('e.pdf'),
    ], { maxFiles: 2, maxFileMb: 25 })
    expect(accepted.map((item) => item.name)).toEqual(['a.pdf', 'b.PDF'])
    expect(rejected).toEqual([
      { name: 'c.docx', reason: 'not_pdf' },
      { name: 'd.pdf', reason: 'too_large' },
      { name: 'e.pdf', reason: 'too_many' },
    ])
  })
})
