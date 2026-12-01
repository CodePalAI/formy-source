// Formy repeatable groups — the printed record.
//
// A group answer is a list of objects. Handed to `formatAnswer()` it would be
// `JSON.stringify`d onto a page somebody files against an invoice, so the PDF
// model builds it into the table it becomes downstream: one column per child
// field, one row per entry, the owner's total underneath.
//
// The load-bearing behaviour here is pagination. A group holding twenty budget
// allocations is taller than a sheet of A4, and until now `textarea` was the
// only block allowed to divide across pages — everything else that overflowed
// got its tail clipped. On an accounting record, a clipped tail is a missing
// allocation, so a group splits on whole entries and repeats its header.

import { describe, it, expect } from 'vitest'

import {
  PDF_PAGE_WEIGHT,
  PDF_REPEATER_BLANK_ROWS,
  buildPdfBlock,
  buildPdfBlocks,
  classifyFieldType,
  formatAnswer,
  paginate,
  pdfBlockWidthClass,
} from '../../lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'
import { buildPdfTranslator } from '../../server/utils/pdfI18n'

const SECTION = 'sect-1'
const AMOUNT = 'amt-1'

const group = {
  id: 'group-1',
  name: 'פירוט תקציבי',
  type: 'repeater',
  total_field: AMOUNT,
  total_label: 'סה״כ',
  repeater: {
    fields: [
      { id: SECTION, name: 'סעיף תקציבי', type: 'text' },
      { id: AMOUNT, name: 'סכום', type: 'number', decimal_places: 2 },
    ],
  },
}

const allocations = (count, amount = 100) => Array.from({ length: count }, (_, index) => ({
  [SECTION]: `סעיף ${index + 1}`,
  [AMOUNT]: amount,
}))

const buildGroupBlock = (answer, options = {}) => buildPdfBlock(group, {
  resolveAnswer: () => answer,
  isSubmission: true,
  ...options,
})

describe('classifyFieldType', () => {
  it('gives a group its own render type instead of falling through to `text`', () => {
    expect(classifyFieldType('repeater')).toBe('repeater')
  })

  it('always takes the full width — a table has no useful half-width form', () => {
    expect(pdfBlockWidthClass(buildGroupBlock(allocations(1)))).toContain('span-12')
  })
})

describe('buildPdfBlock for a group', () => {
  it('builds a column per child field, in the definition\'s order', () => {
    const block = buildGroupBlock(allocations(2))

    expect(block.repeaterColumns.map(column => column.label)).toEqual(['סעיף תקציבי', 'סכום'])
  })

  it('builds a row per filled entry, numbered from one', () => {
    const block = buildGroupBlock([
      { [SECTION]: 'א', [AMOUNT]: 100 },
      { [SECTION]: '', [AMOUNT]: null },
      { [SECTION]: 'ג', [AMOUNT]: 100 },
    ])

    expect(block.repeaterRows.map(row => row.position)).toEqual([1, 2])
    expect(block.repeaterRows[1].cells).toEqual(['ג', '100'])
  })

  // A row is keyed by column, not by the answer's own key order. A cell the
  // respondent left blank must leave a blank cell rather than shifting every
  // value in the row one column to the left — on a budget table, that silently
  // reassigns an amount to the wrong line.
  it('keeps a blank cell in place instead of shifting the row', () => {
    const block = buildGroupBlock([{ [AMOUNT]: 100 }])

    expect(block.repeaterRows[0].cells).toEqual(['', '100'])
  })

  it('appends an answer whose child field was deleted rather than dropping it', () => {
    const block = buildGroupBlock([{ [SECTION]: 'א', 'gone-1': 'ערך יתום' }])

    expect(block.repeaterRows[0].extra).toEqual(['ערך יתום'])
  })

  it('carries the total the owner asked for', () => {
    expect(buildGroupBlock(allocations(3)).repeaterTotal).toMatchObject({
      formatted: '300.00',
      label: 'סה״כ',
    })
  })

  it('carries no total when the owner nominated no column', () => {
    const block = buildPdfBlock({ ...group, total_field: null }, {
      resolveAnswer: () => allocations(3),
      isSubmission: true,
    })

    expect(block.repeaterTotal).toBeNull()
  })

  it('reads a response under the labels pinned to it, not today\'s', () => {
    const block = buildGroupBlock(allocations(1), {
      repeaterSnapshot: {
        version: 1,
        groups: {
          'group-1': {
            fields: [
              { id: SECTION, name: 'סעיף במרץ', type: 'text' },
              { id: AMOUNT, name: 'סכום במרץ', type: 'number' },
            ],
          },
        },
      },
    })

    expect(block.repeaterColumns.map(column => column.label)).toEqual(['סעיף במרץ', 'סכום במרץ'])
  })

  // `formatAnswer` is the generic path every other block takes. A group must
  // never reach it: it would `JSON.stringify` the answer onto the page.
  it('never routes a group answer through the generic formatter', () => {
    expect(formatAnswer(buildGroupBlock(allocations(1)))).not.toContain('{')
  })
})

describe('buildPdfBlocks', () => {
  const form = { properties: [group] }
  const answers = { 'group-1': allocations(2) }

  const pinned = {
    version: 1,
    groups: { 'group-1': { fields: [{ id: SECTION, name: 'סעיף היסטורי', type: 'text' }] } },
  }

  // `FormSubmissionResource` puts `meta` outside `data`, and the submissions
  // list flattens the row and drops the envelope. The reader has to find the
  // pinned labels in either shape or a historical response silently re-labels
  // itself against today's form.
  it('finds the pinned labels on a resource envelope', () => {
    const blocks = buildPdfBlocks(form, {
      submission: { data: answers, meta: { repeaters: pinned } },
      isSubmission: true,
    })

    expect(blocks[0].repeaterColumns[0].label).toBe('סעיף היסטורי')
  })

  it('finds the pinned labels on a flattened table row', () => {
    const blocks = buildPdfBlocks(form, {
      submission: { ...answers, repeater_snapshot: pinned },
      isSubmission: true,
    })

    expect(blocks[0].repeaterColumns[0].label).toBe('סעיף היסטורי')
  })

  it('falls back to today\'s definition when nothing was pinned', () => {
    const blocks = buildPdfBlocks(form, { submission: answers, isSubmission: true })

    expect(blocks[0].repeaterColumns[0].label).toBe('סעיף תקציבי')
  })
})

describe('pagination', () => {
  const oversized = () => [buildGroupBlock(allocations(120))]

  it('divides a group taller than a sheet instead of clipping its tail', () => {
    const pages = paginate(oversized(), PDF_PAGE_WEIGHT)

    expect(pages.length).toBeGreaterThan(1)
  })

  it('loses no entry across the break', () => {
    const pages = paginate(oversized(), PDF_PAGE_WEIGHT)
    const printed = pages.flat().flatMap(block => block.repeaterRows.map(row => row.position))

    expect(printed).toEqual(Array.from({ length: 120 }, (_, index) => index + 1))
  })

  it('repeats the header on every chunk, so a continued page is still readable', () => {
    const pages = paginate(oversized(), PDF_PAGE_WEIGHT)

    for (const page of pages) {
      expect(page.at(-1)?.repeaterColumns?.length ?? page[0].repeaterColumns.length).toBe(2)
    }
  })

  it('marks every chunk after the first as a continuation', () => {
    const chunks = paginate(oversized(), PDF_PAGE_WEIGHT).flat()

    expect(chunks[0].isContinuation).toBe(false)
    expect(chunks.slice(1).every(chunk => chunk.isContinuation)).toBe(true)
  })

  // The total is the sum of every entry, so printing it on the first chunk
  // would put a number under a partial list that does not add up to it.
  it('prints the total once, under the last chunk', () => {
    const chunks = paginate(oversized(), PDF_PAGE_WEIGHT).flat()

    expect(chunks.filter(chunk => chunk.repeaterTotal).length).toBe(1)
    expect(chunks.at(-1).repeaterTotal.formatted).toBe('12000.00')
  })

  it('leaves a group that fits on one page alone', () => {
    const pages = paginate([buildGroupBlock(allocations(3))], PDF_PAGE_WEIGHT)

    expect(pages).toHaveLength(1)
    expect(pages[0][0].repeaterRows).toHaveLength(3)
    expect(pages[0][0].isContinuation).toBeFalsy()
  })
})

describe('printed output', () => {
  const render = (blocks, options = {}) => buildPdfHtml({
    title: 'טופס',
    description: '',
    isRtl: true,
    pages: [blocks],
    ...options,
  }, { t: buildPdfTranslator('he') })

  it('prints one table row per allocation, with its labels', () => {
    const html = render([buildGroupBlock(allocations(2))])

    expect(html).toContain('סעיף תקציבי')
    expect(html).toContain('סעיף 1')
    expect(html).toContain('סעיף 2')
    expect(html).toContain('pdf-block__repeater')
  })

  it('prints the total row when the owner asked for one', () => {
    const html = render([buildGroupBlock(allocations(3))])

    expect(html).toContain('300.00')
    expect(html).toContain('pdf-block__repeater-total')
  })

  it('escapes an answer rather than letting it inject markup', () => {
    const html = render([buildGroupBlock([{ [SECTION]: '<script>alert(1)</script>' }])])

    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;')
  })

  it('draws writing rows on a blank printable form so it can be filled by hand', () => {
    const blank = buildPdfBlock(group, { isSubmission: false })
    const html = render([blank], { isSubmission: false })

    expect(blank.repeaterRows).toHaveLength(0)
    expect(html.match(/<th scope="row" class="pdf-block__repeater-index">/g)?.length)
      .toBe(PDF_REPEATER_BLANK_ROWS)
  })

  it('says a group was left unanswered rather than printing an empty table', () => {
    const html = render([buildGroupBlock([])], { isSubmission: true })

    expect(html).toContain('pdf-block__repeater-empty')
  })

  // The model already divided this table into per-page chunks. Telling the
  // print engine to keep it whole would undo that and clip the tail.
  it('does not ask the print engine to keep the table whole', () => {
    const html = render([buildGroupBlock(allocations(2))])
    const avoidRule = html.match(/page-break-inside:\s*avoid[^}]*}/g)?.join('') ?? ''

    expect(avoidRule).not.toContain('pdf-block__repeater')
  })
})
