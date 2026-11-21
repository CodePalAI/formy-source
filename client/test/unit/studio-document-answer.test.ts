import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeChatMessage, normalizeQuote } from '~/lib/studio/normalize'
import { answerParagraphs, quoteGroups, versionKind } from '~/lib/studio/citations'
import { phaseFor } from '~/lib/studio/chat'
import { handleStudioRequest } from '~/lib/studio/mock/server'

/**
 * A question about what a form says: the answer marks the quotes it rests
 * on, [1], [2]…, each checked against the form and placed on its page.
 */
const answer = {
  id: 'm1',
  role: 'assistant',
  kind: 'document',
  answer_he: 'זו בקשה לקבלת מענק [1]. יש לצרף צילום תעודת זהות [2].\nיש לחתום בסוף הטופס [3].',
  document_ids: ['d1'],
  documents: [{
    id: 'd1',
    version_id: 'v7',
    title: 'בקשה לקבלת מענק',
    form_code: '972',
    folder: 'מענקים',
    format: 'pdf',
    thumbnail_url: null,
    truncated: true,
    other_versions: [{ id: 'd2', title: 'طلب منحة', folder: 'ערבית', language: 'ar', format: 'pdf' }, { id: null }],
    something_new: { nested: true },
  }],
  quotes: [
    { n: 1, document_id: 'd1', text: 'בקשה לקבלת מענק', page: 1, rects: [[100, 84.2, 300, 101]], page_width_pt: 595.3, page_height_pt: 841.9 },
    { n: 2, document_id: 'd1', text: 'צילום תעודת זהות', page: 2, rects: [], page_width_pt: 595.3, page_height_pt: 841.9 },
    { n: 3, document_id: 'd1', text: 'חתימת המבקש', page: null, rects: [] },
    { n: 3, document_id: 'd1', text: 'כפול', page: 1 },
  ],
  dropped_quotes: 1,
  notes_he: ['ציטוט אחד לא נמצא בטופס והוסר מהתשובה.'],
  extra_field: 'ignored',
}

describe('a document answer, as the client reads it', () => {
  it('keeps the forms it read, the version it read, and their other copies', () => {
    const message = normalizeChatMessage(answer)
    expect(message.kind).toBe('document')
    expect(phaseFor(message)).toBe('document')
    expect(message.documentIds).toEqual(['d1'])
    expect(message.documents[0]).toMatchObject({ id: 'd1', versionId: 'v7', formCode: '972', truncated: true })
    expect(message.documents[0].otherVersions).toEqual([{ id: 'd2', title: 'طلب منحة', folder: 'ערבית', language: 'ar', format: 'pdf' }])
    expect(message.droppedQuotes).toBe(1)
    expect(message.notes).toEqual(['ציטוט אחד לא נמצא בטופס והוסר מהתשובה.'])
    expect(message.answer).toContain('[1]')
  })

  it('places a quote on its page in fractions, from PDF points at the top-left', () => {
    const quote = normalizeQuote(answer.quotes[0])
    expect(quote).toMatchObject({ n: 1, documentId: 'd1', page: 1 })
    expect(quote.boxes).toHaveLength(1)
    expect(quote.boxes[0].x).toBeCloseTo(100 / 595.3)
    expect(quote.boxes[0].y).toBeCloseTo(84.2 / 841.9)
    expect(quote.boxes[0].w).toBeCloseTo(200 / 595.3)
    expect(quote.boxes[0].h).toBeCloseTo(16.8 / 841.9)
  })

  it('keeps a quote with no place, and never one with no number or a second with the same number', () => {
    const message = normalizeChatMessage(answer)
    expect(message.quotes.map(quote => quote.n)).toEqual([1, 2, 3])
    expect(message.quotes[1]).toMatchObject({ page: 2, boxes: [] })
    expect(message.quotes[2]).toMatchObject({ page: null, boxes: [] })
    expect(normalizeQuote({ n: 'x', text: 'a' })).toBeNull()
    expect(normalizeQuote({ n: 0, text: 'a' })).toBeNull()
  })

  it('drops a rectangle it cannot read, and keeps one drawn backwards inside the page', () => {
    const quote = normalizeQuote({ n: 1, text: 'א', page: 1, page_width_pt: 100, page_height_pt: 200, rects: [[80, 40, 20, 20], ['a', 1, 2, 3], [5, 5], [10, 10, 10, 30], [90, 190, 130, 230]] })
    expect(quote.boxes).toHaveLength(2)
    const [backwards, overflowing] = quote.boxes
    expect([backwards.x, backwards.y, backwards.w, backwards.h].map(value => Math.round(value * 1000) / 1000)).toEqual([0.2, 0.1, 0.6, 0.1])
    expect([overflowing.x, overflowing.y, overflowing.w, overflowing.h].map(value => Math.round(value * 1000) / 1000)).toEqual([0.9, 0.95, 0.1, 0.05])
  })

  it('places nothing on a page it cannot measure', () => {
    expect(normalizeQuote({ n: 1, text: 'א', page: 1, rects: [[1, 2, 3, 4]] }).boxes).toEqual([])
  })

  it('gives a quote that names no form to the answer\'s only form, and to no form in a comparison', () => {
    const single = normalizeChatMessage({ ...answer, quotes: [{ n: 1, text: 'א', page: 1 }] })
    expect(single.quotes[0].documentId).toBe('d1')
    const compare = normalizeChatMessage({ ...answer, documents: [...answer.documents, { id: 'd3', title: 'ב', form_code: '8003' }], quotes: [{ n: 1, text: 'א' }] })
    expect(compare.quotes[0].documentId).toBe('')
    expect(quoteGroups(compare.documents, compare.quotes)).toEqual([{ document: null, quotes: compare.quotes }])
  })
})

describe('reading the answer with its quotes', () => {
  const quotes = normalizeChatMessage(answer).quotes

  it('splits the answer into paragraphs, each mark kept with the word before it and the punctuation after it', () => {
    const paragraphs = answerParagraphs(answer.answer_he, quotes)
    expect(paragraphs).toHaveLength(2)
    expect(paragraphs[0]).toEqual([
      { text: 'זו בקשה לקבלת ' },
      { quotes: [quotes[0]], before: 'מענק', after: '.' },
      { text: ' יש לצרף צילום תעודת ' },
      { quotes: [quotes[1]], before: 'זהות', after: '.' },
    ])
    expect(paragraphs[1]).toEqual([
      { text: 'יש לחתום בסוף ' },
      { quotes: [quotes[2]], before: 'הטופס', after: '.' },
    ])
  })

  it('keeps marks that follow each other together, and a mark that opens a line on its own', () => {
    expect(answerParagraphs('בשניהם חותמים בסוף הטופס [1][2].', quotes)).toEqual([[
      { text: 'בשניהם חותמים בסוף ' },
      { quotes: [quotes[0], quotes[1]], before: 'הטופס', after: '.' },
    ]])
    expect(answerParagraphs('[3] חתימה', quotes)).toEqual([[
      { quotes: [quotes[2]], before: '', after: '' },
      { text: ' חתימה' },
    ]])
  })

  it('leaves out a mark with no quote, and the space it leaves before punctuation', () => {
    expect(answerParagraphs('המענק הוא 500 ש״ח [9]. ותו לא', quotes)).toEqual([[{ text: 'המענק הוא 500 ש״ח. ותו לא' }]])
    expect(answerParagraphs('', quotes)).toEqual([])
    expect(answerParagraphs(null, quotes)).toEqual([])
  })

  it('groups a comparison\'s quotes by form, in the order of the forms', () => {
    const documents = [{ id: 'a' }, { id: 'b' }]
    const groups = quoteGroups(documents, [
      { n: 2, documentId: 'b' },
      { n: 1, documentId: 'a' },
      { n: 3, documentId: 'a' },
      { n: 4, documentId: 'zz' },
    ])
    expect(groups.map(group => [group.document?.id ?? null, group.quotes.map(quote => quote.n)])).toEqual([['a', [1, 3]], ['b', [2]], [null, [4]]])
    expect(quoteGroups([{ id: 'a' }], [])).toEqual([])
  })

  it('names what makes another copy of a form different', () => {
    expect(versionKind({ language: 'ar' })).toBe('arabic')
    expect(versionKind({ folder: 'גרסאות נגישות (טקסט)', language: 'he', format: 'pdf' })).toBe('accessible')
    expect(versionKind({ language: 'he', format: 'docx' })).toBe('word')
    expect(versionKind({ language: 'mixed', format: 'pdf' })).toBe('copy')
    expect(versionKind(null)).toBe('copy')
  })
})

async function call(method: string, path: string, options: Record<string, unknown> = {}) {
  const pending = handleStudioRequest(method, path, options)
  await vi.advanceTimersByTimeAsync(1000)
  return pending as Promise<any>
}

async function settle(workspace: number, message: string) {
  const sent = await call('POST', `/studio/${workspace}/chat`, { body: { message } })
  vi.setSystemTime(Date.now() + 5000)
  const { turn } = await call('GET', `/studio/${workspace}/chat/turns/${sent.turn.id}`)
  return turn
}

describe('the stand-in answers what a form says the way the API does', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-15T09:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads one form, every [n] with its quote on the version it read', async () => {
    const turn = await settle(951, 'מה צריך לצרף לטופס 972?')
    const result = turn.result
    expect(result.kind).toBe('document')
    expect(result.document_ids).toEqual(result.documents.map((doc: any) => doc.id))
    expect(result.documents).toHaveLength(1)
    expect(result.documents[0]).toMatchObject({ form_code: '972' })
    expect(result.documents[0].version_id).toBeTruthy()
    const marks = [...result.answer_he.matchAll(/\[(\d+)\]/g)].map(match => Number(match[1]))
    expect(marks).toEqual(result.quotes.map((quote: any) => quote.n))
    result.quotes.forEach((quote: any) => {
      expect(quote).toMatchObject({ page: 1, page_width_pt: 595, page_height_pt: 842 })
      expect(quote.rects[0]).toHaveLength(4)
    })
    expect(turn.steps.map((step: any) => step.key)).toEqual(['find_form', 'read', 'quotes'])
    expect(result).not.toHaveProperty('_read')
  })

  it('compares two forms, each quote with its own form', async () => {
    const turn = await settle(952, 'מה ההבדל בין טופס 972 לטופס 8003?')
    const result = turn.result
    expect(result.kind).toBe('document')
    expect(result.documents.map((doc: any) => doc.form_code)).toEqual(['972', '8003'])
    expect(new Set(result.quotes.map((quote: any) => quote.document_id))).toEqual(new Set(result.document_ids))
  })

  it('asks back for more than two forms, or a form the library does not have', async () => {
    expect((await settle(953, 'השוו בין טופס 972, טופס 8003 וטופס 100')).result.kind).toBe('clarify')
    expect((await settle(954, 'מה כתוב בטופס 99999?')).result.kind).toBe('clarify')
  })
})
