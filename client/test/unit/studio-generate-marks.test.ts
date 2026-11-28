import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { changedSectionMarks, specChanges } from '~/lib/studio/generate'
import { handleStudioRequest } from '~/lib/studio/mock/server'

/**
 * «טופס חדש»: what a follow-up changed is framed on the form's pages, where
 * the engine says it drew each section (`sections`, from the same answer as
 * the pages: one entry per section of the spec, in its order). A section is
 * matched by its id, else by its place; nothing is framed that cannot be
 * placed with certainty.
 */
type Field = { id: string, label: string, type: string }
const field = (id: string, label: string): Field => ({ id, label, type: 'text' })
const section = (id: string | null, n: number, title: string, fields: Field[]) => ({ ...(id ? { id } : {}), n, title, rows: [fields] })
const box = (page: number, y: number, h = 0.15) => ({ page, x: 0.0714, y, w: 0.8571, h })
const pages = [{ page: 1, url: 'p1' }, { page: 2, url: 'p2' }]

const before = {
  title: 'בקשה',
  sections: [
    section('s1', 1, 'פרטי המבקש', [field('f1', 'שם משפחה')]),
    section('s2', 2, 'פרטי חשבון הבנק', [field('f2', 'בנק')]),
  ],
}
const bankWithBranch = section('s2', 2, 'פרטי חשבון הבנק', [field('f2', 'בנק'), field('f3', 'סניף')])
const drawn = [
  { id: 's1', n: 1, title: 'פרטי המבקש', boxes: [box(1, 0.2046)] },
  { id: 's2', n: 2, title: 'פרטי חשבון הבנק', boxes: [box(1, 0.88, 0.07), box(2, 0.064, 0.21)] },
]

describe('where a follow-up\'s work is on the pages', () => {
  it('frames the section it changed where the engine drew it, the part on the next page too', () => {
    const after = { ...before, sections: [before.sections[0], bankWithBranch] }
    expect(changedSectionMarks(before, after, drawn, pages)).toEqual([
      { key: 's2-1', page: 1, box: { x: 0.0714, y: 0.88, w: 0.8571, h: 0.07 } },
      { key: 's2-2', page: 2, box: { x: 0.0714, y: 0.064, w: 0.8571, h: 0.21 } },
    ])
  })

  it('frames a section it added, and leaves the ones it did not touch alone', () => {
    const after = { ...before, sections: [...before.sections, section('s3', 3, 'הצהרת המבקש', [field('f4', 'תאריך')])] }
    const withDeclaration = [...drawn, { id: 's3', n: 3, title: 'הצהרת המבקש', boxes: [box(2, 0.3, 0.1)] }]
    expect(changedSectionMarks(before, after, withDeclaration, pages)).toEqual([
      { key: 's3-2', page: 2, box: { x: 0.0714, y: 0.3, w: 0.8571, h: 0.1 } },
    ])
  })

  it('goes by page, then down it', () => {
    const after = {
      ...before,
      sections: [section('s1', 1, 'פרטי המבקש', [field('f1', 'שם משפחה'), field('f5', 'שם פרטי')]), bankWithBranch],
    }
    expect(changedSectionMarks(before, after, [drawn[1], drawn[0]], pages).map(mark => mark.key)).toEqual(['s1-1', 's2-1', 's2-2'])
  })

  it('matches by id whatever the order of the engine\'s list', () => {
    const after = { ...before, sections: [before.sections[0], bankWithBranch] }
    expect(changedSectionMarks(before, after, [drawn[1], drawn[0]], pages).map(mark => mark.key)).toEqual(['s2-1', 's2-2'])
  })

  it('matches by place when the engine gives no ids (a draft from before them, laid out again)', () => {
    const after = { ...before, sections: [before.sections[0], bankWithBranch] }
    const unnamed = drawn.map(entry => ({ ...entry, id: null }))
    expect(changedSectionMarks(before, after, unnamed, pages).map(mark => mark.key)).toEqual(['s2-1', 's2-2'])
  })

  it('frames nothing it cannot place with certainty', () => {
    const after = { ...before, sections: [before.sections[0], bankWithBranch] }
    // The place holds another section's id, and none carries this one's
    expect(changedSectionMarks(before, after, [drawn[0], { ...drawn[1], id: 's9' }], pages)).toEqual([])
    // No id to go by, and the lists are not as long
    expect(changedSectionMarks(before, after, [{ ...drawn[1], id: null }], pages)).toEqual([])
  })

  it('frames nothing for a first form, or with no word from the engine', () => {
    const after = { ...before, sections: [before.sections[0], bankWithBranch] }
    expect(changedSectionMarks(null, after, drawn, pages)).toEqual([])
    for (const nothing of [null, undefined, []]) expect(changedSectionMarks(before, after, nothing as unknown as [], pages)).toEqual([])
    expect(changedSectionMarks(before, before, drawn, pages)).toEqual([])
  })

  it('goes by place for an id the spec repeats: the API keeps it in its first slot only', () => {
    const twice = { ...before, sections: [before.sections[0], { ...before.sections[1], id: 's1' }] }
    const after = { ...twice, sections: [twice.sections[0], { ...bankWithBranch, id: 's1' }] }
    // The later slot comes with no id; by id alone, the first section's place would be framed
    const slots = [drawn[0], { ...drawn[1], id: null }]
    // A repeated id says nothing of which is which: the sections are compared by title, so only the bank changed
    expect(specChanges(twice, after)?.updated.map(change => change.n)).toEqual([2])
    expect(changedSectionMarks(twice, after, slots, pages)).toEqual([
      { key: '#2-1', page: 1, box: { x: 0.0714, y: 0.88, w: 0.8571, h: 0.07 } },
      { key: '#2-2', page: 2, box: { x: 0.0714, y: 0.064, w: 0.8571, h: 0.21 } },
    ])
  })

  it('keeps every section in its place past one the engine could not draw, whatever the numbers its bars print', () => {
    const three = { ...before, sections: [section('s0', 1, 'הנחיות', [field('f0', 'הערה')]), ...before.sections] }
    const after = { ...three, sections: [three.sections[0], three.sections[1], { ...bankWithBranch, n: 3 }] }
    const empty = { id: null, n: null, title: '', boxes: [] }
    // No ids to go by: each slot is its section's, the empty one included, and `n` (null, or another number) plays no part
    const slots = [empty, { ...drawn[0], id: null, n: null }, { ...drawn[1], id: null, n: 7 }]
    expect(changedSectionMarks(three, after, slots, pages).map(mark => mark.key)).toEqual(['s2-1', 's2-2'])
    // A change to the section the engine could not draw frames nothing
    const notes = { ...three, sections: [section('s0', 1, 'הנחיות', [field('f0', 'הערה'), field('f9', 'תאריך')]), ...three.sections.slice(1)] }
    expect(changedSectionMarks(three, notes, slots, pages)).toEqual([])
  })

  it('keeps a box only on the answer\'s pages and on its page, one a page, cut at the page\'s edge', () => {
    const after = { ...before, sections: [before.sections[0], bankWithBranch] }
    const boxes = [
      box(3, 0.1),
      { page: 1, x: Number.NaN, y: 0.1, w: 0.5, h: 0.1 },
      { page: 1, x: 1, y: 0.1, w: 0.5, h: 0.1 },
      { page: 1, x: 0.0714, y: 0.9, w: 0.8571, h: 0.3 },
      box(1, 0.5),
      { page: 2, x: 0.0714, y: 0.2, w: 0.8571, h: 0 },
    ]
    expect(changedSectionMarks(before, after, [drawn[0], { ...drawn[1], boxes }], pages)).toEqual([
      { key: 's2-1', page: 1, box: { x: 0.0714, y: 0.9, w: 0.8571, h: expect.closeTo(0.1, 6) } },
    ])
  })
})

describe('the development stand-in answers `sections` as the API does', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-15T09:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  async function turn(body: Record<string, unknown>) {
    const pending = handleStudioRequest('POST', '/studio/902/generate', { body })
    await vi.advanceTimersByTimeAsync(4000)
    return pending as Promise<any>
  }

  it('gives each section its slot and id, and a follow-up\'s section is framed by its id', async () => {
    const asked = { role: 'user', content: 'טופס בקשה להחזר הוצאות' }
    const first = await turn({ template_id: 'btl-declaration', messages: [asked] })
    expect(first.sections).toEqual([{ id: 's1', n: 1, title: 'פרטי המבקש', boxes: [expect.objectContaining({ page: 1 })] }])

    const second = await turn({
      template_id: 'btl-declaration',
      generated_form_id: first.generated_form_id,
      messages: [asked, { role: 'assistant', content: first.reply_he }, { role: 'user', content: 'הוסיפו טלפון ודואר אלקטרוני' }],
    })
    expect(second.sections).toHaveLength(second.spec.sections.length)
    expect(changedSectionMarks(first.spec, second.spec, second.sections, second.pages).map(mark => mark.key)).toEqual(['s1-1'])
  })
})
