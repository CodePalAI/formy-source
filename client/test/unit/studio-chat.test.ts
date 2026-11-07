import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'
import {
  answerActionIds,
  answerScope,
  applyError,
  applyMessage,
  createTurn,
  exportScopeFromRequest,
  isSettled,
  phaseFor,
  pinBody,
  scopeBody,
  scopeFromAnswer,
  scopeFromMessage,
  scopeFromRun,
  scopeFromSelection,
  sendableChangeScope,
  THINKING_MAX_POLLS,
  THINKING_MAX_SECONDS,
  THINKING_POLL_MS,
  turnRunId,
  turnsFromMessages,
  wordingsHeadline,
} from '~/lib/studio/chat'
import {
  normalizeChatMessage,
  normalizeChecks,
  normalizeConversation,
  normalizePlan,
  normalizeRule,
  snippetSegments,
} from '~/lib/studio/normalize'

/**
 * The library chat is a turn per request. Whatever the studio answers, the
 * screen draws from the turn's phase alone, so each answer has to land in
 * exactly one phase, and a thinking turn has to keep its steps until it
 * settles.
 */
describe('studio chat turns', () => {
  const question = normalizeChatMessage({
    id: 'm1',
    role: 'assistant',
    kind: 'question',
    answer_he: '11 מתוך 569 טפסים מזכירים פקס.',
    count: 11,
    total: 569,
    document_ids: ['a', 'b', 'c'],
    documents: [{ id: 'a', title: 'תביעה לדמי לידה', form_code: '50', snippets: [{ text: 'טלפון 02-6709211 | פקס 02-6709000', highlights: [[17, 20]] }] }],
    check: { kind: 'phrase_present', params: { phrase: 'פקס' }, label_he: 'מזכירים פקס' },
  })

  it('puts every kind of answer in its own phase', () => {
    expect(phaseFor(question)).toBe('answered')
    expect(phaseFor(normalizeChatMessage({ id: 'm', kind: 'change', run: { id: 'r1', status: 'planning' } }))).toBe('plan')
    expect(phaseFor(normalizeChatMessage({ id: 'm', kind: 'clarify', question_he: 'איזה מספר?' }))).toBe('clarify')
    expect(phaseFor(normalizeChatMessage({ id: 'm', kind: 'unsupported', message_he: 'לא אפשרי' }))).toBe('unsupported')
    expect(phaseFor(normalizeChatMessage({ id: 'm', kind: 'question', status: 'thinking' }))).toBe('thinking')
    expect(phaseFor(normalizeChatMessage({ id: 'm', kind: 'question', status: 'failed', error_he: 'תקלה' }))).toBe('error')
    expect(phaseFor(null)).toBe('error')
  })

  it('keeps the thinking steps until the answer brings its own', () => {
    const thinking = normalizeChatMessage({
      id: 'm1',
      status: 'thinking',
      steps: [
        { key: 'understand', label_he: 'מבינים את השאלה', status: 'done' },
        { key: 'search', label_he: 'מחפשים ב-569 מסמכים', status: 'active' },
      ],
    })
    let turn = applyMessage(createTurn({ id: 't1', text: 'אילו טפסים מזכירים פקס?' }), thinking)
    expect(turn.phase).toBe('thinking')
    expect(turn.steps.map(step => step.status)).toEqual(['done', 'active'])
    expect(isSettled(turn)).toBe(false)

    turn = applyMessage(turn, question)
    expect(turn.phase).toBe('answered')
    expect(turn.steps).toHaveLength(2)
    expect(isSettled(turn)).toBe(true)
  })

  it('says which run a change opened, and lets a failed turn be sent again', () => {
    const change = applyMessage(createTurn({ id: 't2', text: 'הסירו את שורת הפקס' }), normalizeChatMessage({ id: 'm2', kind: 'change', run: { run: { id: 'run-9', status: 'planning' } } }))
    expect(turnRunId(change)).toBe('run-9')

    const failed = applyError(createTurn({ id: 't3', text: 'x' }), { cause: { status: 500 } })
    expect(failed.phase).toBe('error')
    expect(failed.error.retryable).toBe(true)
    expect(turnRunId(failed)).toBeNull()
  })

  it('rebuilds turns from a stored conversation', () => {
    const conversation = normalizeConversation({
      conversation: {
        id: 'c1',
        title_he: 'פקס',
        messages: [
          { id: 'u1', role: 'user', text: 'אילו טפסים מזכירים פקס?' },
          { id: 'm1', role: 'assistant', kind: 'question', answer_he: '11 טפסים', document_ids: ['a'] },
          { id: 'u2', role: 'user', text: 'הסירו את שורת הפקס' },
          { id: 'm2', role: 'assistant', kind: 'change', run: { id: 'r1', status: 'planning' } },
        ],
      },
    })
    const turns = turnsFromMessages(conversation.messages)
    expect(turns.map(turn => [turn.text, turn.phase])).toEqual([
      ['אילו טפסים מזכירים פקס?', 'answered'],
      ['הסירו את שורת הפקס', 'plan'],
    ])
  })

  it('turns an answer into the scope of the next request', () => {
    const scope = scopeFromAnswer(question)
    expect(scope).toMatchObject({ kind: 'answer', count: 3, messageId: 'm1' })
    expect(scopeBody(scope)).toEqual({ document_ids: ['a', 'b', 'c'] })
    expect(scopeFromAnswer(normalizeChatMessage({ id: 'x', kind: 'question', document_ids: [] }))).toBeNull()

    expect(scopeBody(scopeFromSelection({ documentIds: ['d1'] }))).toEqual({ document_ids: ['d1'] })
    expect(scopeBody(scopeFromSelection({ filter: { format: 'pdf' }, count: 40 }))).toEqual({ filter: { format: 'pdf' } })
    expect(scopeFromSelection({})).toBeNull()
    expect(scopeBody(null)).toBeNull()
  })
})

describe('studio chat answers', () => {
  it('reads a question’s answer, documents, snippets and the check it would pin', () => {
    const message = normalizeChatMessage({
      message: {
        id: 'm1',
        kind: 'question',
        answer_he: '2 טפסים מזכירים פקס.',
        document_ids: ['a', 'b'],
        documents: [{ id: 'a', title: 'א', match_count: 2, snippets: ['טלפון ופקס'] }],
        check: { kind: 'phrase_present', params: { phrase: 'פקס' }, label_he: 'מזכירים פקס' },
      },
    })
    expect(message.answer).toBe('2 טפסים מזכירים פקס.')
    expect(message.count).toBe(2)
    expect(message.documents[0]).toMatchObject({ id: 'a', matchCount: 2, snippets: [{ text: 'טלפון ופקס', highlights: [] }] })
    expect(message.check).toEqual({ kind: 'phrase_present', params: { phrase: 'פקס' }, label: 'מזכירים פקס' })
  })

  it('reads clarify suggestions and the unsupported parts with their alternatives', () => {
    const clarify = normalizeChatMessage({ id: 'm', kind: 'clarify', question_he: 'איזה מספר?', suggestions: ['‎*6050', { label_he: 'אחר', message: 'מספר אחר' }] })
    expect(clarify.suggestions).toEqual([
      { label: '‎*6050', message: '‎*6050', count: null, documentIds: [], patch: null },
      { label: 'אחר', message: 'מספר אחר', count: null, documentIds: [], patch: null },
    ])
    const grounded = normalizeChatMessage({ id: 'm', kind: 'clarify', question_he: '?', options: [{ label_he: '04-8812345', count: 2, document_ids: [1, 2] }] })
    expect(grounded.suggestions[0]).toMatchObject({ label: '04-8812345', count: 2, documentIds: ['1', '2'] })

    const unsupported = normalizeChatMessage({
      id: 'm',
      kind: 'unsupported',
      message_he: 'את זה אי אפשר אוטומטית.',
      parts: [{ text_he: 'שינוי צבע', reason_he: 'רק טקסט' }],
      alternatives: [{ kind: 'download_docx', label_he: 'להוריד כ-Word' }, { kind: 'x' }],
    })
    expect(unsupported.parts).toEqual([{ text: 'שינוי צבע', reason: 'רק טקסט' }])
    expect(unsupported.alternatives).toEqual([{ kind: 'download_docx', label: 'להוריד כ-Word', message: null, documentIds: [] }])

    const importable = normalizeChatMessage({
      id: 'm',
      kind: 'unsupported',
      message_he: 'טופס מקוון לא נוצר מכאן אוטומטית.',
      alternatives: [{ kind: 'import_form', label_he: 'יצירת טופס מקוון מטופס 972', message: null, document_ids: [972] }],
    })
    expect(importable.alternatives).toEqual([{ kind: 'import_form', label: 'יצירת טופס מקוון מטופס 972', message: null, documentIds: ['972'] }])
  })

  it('keeps an answer by folder, each folder with its forms', () => {
    const answer = normalizeChatMessage({
      id: 'm',
      kind: 'question',
      answer_he: '53 טפסים מזכירים פקס.',
      document_ids: [1, 2, 3],
      groups: [
        { folder: 'אבטלה', label_he: 'אבטלה', count: 31, document_ids: [1, 2] },
        { folder: 'נכות', count: 22, document_ids: [3] },
        { folder: 'ריק', label_he: 'ריק', document_ids: [] },
        { label_he: 'בלי מזהה', document_ids: [4] },
      ],
    })
    expect(answer.groups).toEqual([
      { folder: 'אבטלה', label: 'אבטלה', count: 31, documentIds: ['1', '2'] },
      { folder: 'נכות', label: 'נכות', count: 22, documentIds: ['3'] },
      { folder: '', label: 'בלי מזהה', count: 1, documentIds: ['4'] },
    ])
    expect(normalizeChatMessage({ id: 'q', kind: 'question', answer_he: 'x' }).groups).toEqual([])
  })

  it('treats a kind it does not know as a plain note, and a user message as text', () => {
    expect(normalizeChatMessage({ id: 'm', kind: 'something_new', text_he: 'הודעה' })).toMatchObject({ kind: 'note', text: 'הודעה' })
    expect(normalizeChatMessage({ id: 'u', role: 'user', text: 'שאלה' })).toMatchObject({ kind: 'user', text: 'שאלה' })
  })

  it('marks snippet ranges safely: clamped, ordered and merged', () => {
    expect(snippetSegments({ text: 'טלפון ופקס', highlights: [[6, 10]] })).toEqual([
      { text: 'טלפון ', mark: false },
      { text: 'ופקס', mark: true },
    ])
    expect(snippetSegments({ text: 'abcdef', highlights: [[3, 5], [0, 2], [1, 3], [9, 12], [4, 2]] })).toEqual([
      { text: 'abcde', mark: true },
      { text: 'f', mark: false },
    ])
    expect(snippetSegments('בלי סימון')).toEqual([{ text: 'בלי סימון', mark: false }])
  })
})

describe('studio checks and generic rules', () => {
  it('reads checks with their counts, defaults and removability', () => {
    const { status, checks } = normalizeChecks({
      status: 'computing',
      checks: [
        { id: 'old_name', label_he: 'עם השם הישן', kind: 'phrase_present', count: 512, total: 569, default: true },
        { id: 'k2', label_he: 'מזכירים פקס', kind: 'phrase_present', count: null, removable: false },
      ],
    })
    expect(status).toBe('computing')
    expect(checks[0]).toMatchObject({ id: 'old_name', label: 'עם השם הישן', count: 512, total: 569, isDefault: true, removable: true })
    expect(checks[1]).toMatchObject({ count: null, removable: false, isDefault: false })
  })

  it('reads replace_text pairs, delete_text samples and insert placements', () => {
    const replace = normalizeRule({
      id: 'r5',
      type: 'replace_text',
      digits_flexible: true,
      morphology: 'none',
      pairs: [{ find: '08-1234567', replace: '*6050', counts: { occurrences: 140, documents: 96 }, variants: [{ text: '08 1234567', replacement: '*6050', occurrences: 12, documents: 9 }] }],
    })
    expect(replace.pairs).toEqual([{ find: '08-1234567', replace: '*6050', occurrences: 140, documents: 96, variants: [{ text: '08 1234567', replace: '*6050', count: 12, documents: 9 }] }])
    expect(replace.digitsFlexible).toBe(true)

    const single = normalizeRule({ type: 'replace_text', find: 'דואר רשום', replace: 'דואר', counts: { occurrences: 3, documents: 2 } })
    expect(single.pairs[0]).toMatchObject({ find: 'דואר רשום', replace: 'דואר' })
    expect(single.documentCount).toBe(2)

    const remove = normalizeRule({ type: 'delete_text', find: 'פקס', scope: 'line', sample: { before: 'טלפון | פקס', after: 'טלפון' } })
    expect(remove).toMatchObject({ scope: 'line', sample: { before: 'טלפון | פקס', after: 'טלפון' } })
    expect(normalizeRule({ type: 'delete_text', find: 'x' }).scope).toBe('span')

    expect(normalizeRule({ type: 'insert_text', placement: { after_text: 'טלפון' } }).placement).toEqual({ kind: 'after_text', anchor: 'טלפון' })
    expect(normalizeRule({ type: 'insert_text' }).placement).toEqual({ kind: 'footer', anchor: null })
  })

  it('lists what a mixed request cannot do', () => {
    const plan = normalizePlan({ rules: [], unsupported: [{ text_he: 'שינוי צבע', reason_he: 'רק טקסט', alternative_he: 'להוריד כ-Word' }, 'תרגום', {}] })
    expect(plan.unsupported).toEqual([
      { text: 'שינוי צבע', reason: 'רק טקסט', alternative: 'להוריד כ-Word', documentIds: null },
      { text: 'תרגום', reason: '', alternative: null, documentIds: null },
    ])
  })
})

describe('studio chat pinning and run flips', () => {
  const check = { kind: 'query', params: { query: { all: [{ phrase: 'פקס' }] } }, label_he: 'מזכירים פקס' }

  it('pins a question by its turn, and an edited reading by the reading itself', () => {
    const answered = applyMessage({ ...createTurn({ id: 't1', text: 'q' }), turnId: 'srv-1' }, normalizeChatMessage({ id: 'm1', kind: 'question', check }))
    expect(pinBody(answered)).toEqual({ message_id: 'srv-1' })
    expect(pinBody({ ...answered, edited: true })).toEqual({ kind: 'query', params: check.params, label_he: 'מזכירים פקס' })
    // Narrowed to one folder, the saved question says so: its count is that folder's.
    const narrowed = { ...answered, edited: true, message: { ...answered.message, check: { ...answered.message.check, params: { query: { all: [{ phrase: 'פקס' }], filters: { folders: ['אבטלה'] } } } } } }
    expect(pinBody(narrowed, { folderLabel: folder => `בתיקייה ${folder}` }).label_he).toBe('מזכירים פקס · בתיקייה אבטלה')
    expect(pinBody(narrowed).label_he).toBe('מזכירים פקס')
    expect(pinBody(applyMessage(createTurn({ id: 't2', text: 'q' }), normalizeChatMessage({ id: 'm2', kind: 'question', check: null })))).toBeNull()
  })

  it('turns a run item into the cell it paints', async () => {
    const { cellGrade } = await import('~/composables/studio/useStudioRunFlips')
    expect(cellGrade({ status: 'pending' })).toBe('processing')
    expect(cellGrade({ status: 'processing' })).toBe('processing')
    expect(cellGrade({ status: 'green', grade: 'green' })).toBe('green')
    expect(cellGrade({ status: 'approved', grade: 'yellow' })).toBe('yellow')
    expect(cellGrade({ status: 'unchanged', grade: null })).toBeNull()
    expect(cellGrade(null)).toBeNull()
  })
})

describe('an empty pin never stands for the whole library', () => {
  it('takes the pinned forms, else the answer\'s, and never an empty pin', () => {
    expect(answerActionIds(['d3'], ['d1', 'd2', 'd3'])).toEqual(['d3'])
    expect(answerActionIds([], ['d1', 'd2'])).toEqual(['d1', 'd2'])
    expect(answerActionIds(null, ['d1'])).toEqual(['d1'])
    expect(answerActionIds([], [])).toEqual([])
  })

  it('downloads an answer\'s forms, and nothing (not the library) when it has none', () => {
    expect(answerScope(['d2'], ['d1', 'd2'])).toEqual({ kind: 'answer', count: 1, documentIds: ['d2'] })
    expect(answerScope([], ['d1', 'd2'])).toEqual({ kind: 'answer', count: 2, documentIds: ['d1', 'd2'] })
    expect(answerScope([], [])).toBeNull()
    expect(answerScope(null, undefined)).toBeNull()
  })

  it('sends a change about an answer\'s forms only with forms in it', () => {
    expect(sendableChangeScope(null)).toBe(true)
    expect(sendableChangeScope({ kind: 'answer', count: 2, documentIds: ['d1', 'd2'] })).toBe(true)
    // An empty pin would build these; with no scope the request would reach every form
    expect(sendableChangeScope({ kind: 'answer', count: 0, documentIds: [] })).toBe(false)
    expect(sendableChangeScope({ kind: 'answer', count: 3, documentIds: [] })).toBe(false)
    expect(scopeBody({ kind: 'answer', count: 0, documentIds: [] })).toBeNull()
  })
})

describe('a run asked again keeps the forms it was asked about', () => {
  it('reads how the request was asked from the API (scope.request, POST /chat\'s shape)', () => {
    expect(scopeFromRun({ scope: { document_count: 3, filter: null, request: { document_ids: [11, '12', '13'] } } }))
      .toEqual({ kind: 'selection', documentIds: ['11', '12', '13'], count: 3 })
    expect(scopeFromRun({ scope: { document_count: 40, filter: { folder: 'אבטלה' }, request: { filter: { folder: 'אבטלה' } } } }))
      .toEqual({ kind: 'filter', filter: { folder: 'אבטלה' }, count: 40 })
    // The whole library on purpose, and forms not known: null, so the page says the library
    expect(scopeFromRun({ scope: { document_count: 580, filter: null, request: null } })).toBeNull()
    expect(scopeFromRun({ scope: { document_count: 3, filter: null, request: { document_ids: [] } } })).toBeNull()
    expect(scopeBody(scopeFromRun({ scope: { document_count: 2, filter: null, request: { document_ids: ['7', '9'] } } }))).toEqual({ document_ids: ['7', '9'] })
  })

  it('falls back to the run\'s filter from an API without scope.request, and to nothing else', () => {
    expect(scopeFromRun({ scope: { document_count: 40, filter: { folder: 'אבטלה', language: 'he' } } }))
      .toEqual({ kind: 'filter', filter: { folder: 'אבטלה', language: 'he' }, count: 40 })
    expect(scopeFromRun({ scope: { document_count: 12, filter: null } })).toBeNull()
    expect(scopeFromRun({ scope: { document_count: 580, filter: {} } })).toBeNull()
    expect(scopeFromRun({ scope: null })).toBeNull()
    expect(scopeFromRun(null)).toBeNull()
  })
})

describe('«הורדה כ-Word לעריכה ידנית» downloads the forms the request was about', () => {
  it('takes the request\'s forms or filter, and nothing for the whole library', () => {
    expect(exportScopeFromRequest({ kind: 'answer', documentIds: ['d1', 'd2'], count: 2, messageId: 'm1' }))
      .toEqual({ kind: 'answer', count: 2, documentIds: ['d1', 'd2'] })
    expect(exportScopeFromRequest({ kind: 'selection', documentIds: ['d3'], count: 1 }))
      .toEqual({ kind: 'selected', count: 1, documentIds: ['d3'] })
    expect(exportScopeFromRequest({ kind: 'filter', filter: { folder: 'אבטלה' }, count: 40 }))
      .toEqual({ kind: 'filtered', count: 40, filter: { folder: 'אבטלה' } })
    expect(exportScopeFromRequest(null)).toBeNull()
    expect(exportScopeFromRequest({ kind: 'selection', documentIds: [], count: 0 })).toBeNull()
  })
})

describe('a reopened conversation asks again over the forms each request was asked about', () => {
  it('reads a stored message\'s scope in all its shapes, and never takes a missing one for the library', () => {
    expect(scopeFromMessage({ id: 'u1', role: 'user', text: 'x', scope: { document_ids: [11, '12'] } }))
      .toEqual({ known: true, scope: { kind: 'selection', documentIds: ['11', '12'], count: 2 } })
    expect(scopeFromMessage({ id: 'u2', role: 'user', text: 'x', scope: { filter: { folder: 'אבטלה' } } }))
      .toEqual({ known: true, scope: { kind: 'filter', filter: { folder: 'אבטלה' }, count: 0 } })
    // The whole library on purpose
    expect(scopeFromMessage({ id: 'u3', role: 'user', text: 'x', scope: null })).toEqual({ known: true, scope: null })
    // Asked before selections were kept, or with no forms named: not known
    expect(scopeFromMessage({ id: 'u4', role: 'user', text: 'x' })).toEqual({ known: false, scope: null })
    expect(scopeFromMessage({ id: 'u5', role: 'user', text: 'x', scope: { document_ids: [] } })).toEqual({ known: false, scope: null })
  })

  it('keeps the scope through the API\'s message and onto each restored turn', () => {
    const conversation = normalizeConversation({
      conversation: {
        id: 'c1',
        messages: [
          { id: 'u1', role: 'user', text: 'הסירו את הפקס', scope: { document_ids: ['d1', 'd2'] } },
          { id: 'm1', role: 'assistant', kind: 'question', answer_he: '2 טפסים', document_ids: ['d1'] },
          { id: 'u2', role: 'user', text: 'בתיקיית אבטלה', scope: { filter: { folder: 'אבטלה' } } },
          { id: 'm2', role: 'assistant', kind: 'question', answer_he: '1 טפסים', document_ids: ['d1'] },
          { id: 'u3', role: 'user', text: 'בכל הספרייה', scope: null },
          { id: 'm3', role: 'assistant', kind: 'question', answer_he: '9 טפסים', document_ids: ['d1'] },
          { id: 'u4', role: 'user', text: 'מלפני ששמרנו' },
          { id: 'm4', role: 'assistant', kind: 'question', answer_he: '3 טפסים', document_ids: ['d1'] },
        ],
      },
    })
    expect(conversation?.messages[0]).toMatchObject({ role: 'user', scope: { document_ids: ['d1', 'd2'] } })
    expect('scope' in (conversation?.messages[6] ?? {})).toBe(false)

    const turns = turnsFromMessages(conversation?.messages)
    expect(turns.map(turn => [scopeBody(turn.scope), turn.scopeUnknown])).toEqual([
      [{ document_ids: ['d1', 'd2'] }, false],
      [{ filter: { folder: 'אבטלה' } }, false],
      [null, false],
      [null, true],
    ])
  })

  it('never takes a reply with no message of its own for a request about the library', () => {
    const conversation = normalizeConversation({
      conversation: {
        id: 'c2',
        messages: [
          { id: 'm0', role: 'assistant', kind: 'question', answer_he: '3 טפסים', document_ids: ['d1'] },
          { id: 'u1', role: 'user', text: 'בכל הספרייה', scope: null },
          { id: 'm1', role: 'assistant', kind: 'question', answer_he: '9 טפסים', document_ids: ['d1'] },
          // Two replies in a row (two people in one conversation at once): the second has no message of its own
          { id: 'm2', role: 'assistant', kind: 'question', answer_he: '4 טפסים', document_ids: ['d1'] },
        ],
      },
    })
    const turns = turnsFromMessages(conversation?.messages)
    expect(turns.map(turn => [turn.id, turn.scope, turn.scopeUnknown])).toEqual([
      ['m0-turn', null, true],
      ['u1', null, false],
      ['m2-turn', null, true],
    ])
  })
})

describe('a turn still working is never said to have failed', () => {
  it('waits past the server\'s own bound on a turn before giving up (408)', () => {
    // studio.chat.budget_seconds: a turn's model calls end within 240 s, in a job allowed 290 s
    expect(THINKING_MAX_SECONDS).toBeGreaterThan(290)
    expect((THINKING_MAX_POLLS * THINKING_POLL_MS) / 1000).toBeGreaterThanOrEqual(THINKING_MAX_SECONDS)
  })
})

describe('the wordings answer said with its own count first (N-01)', () => {
  const i18n = createI18n({ legacy: false, locale: 'he', fallbackLocale: 'he', warnHtmlMessage: false, messages: { he, en } })
  const t = (key: string, params: Record<string, unknown> = {}, plural?: number) => (plural === undefined ? i18n.global.t(key, params) : i18n.global.t(key, params, plural))
  const said = (message: unknown) => String(wordingsHeadline(message, { t }) ?? '').replace(/[\u2068\u2069\u2060]/g, '')
  const wording = (text: string, documents: number) => ({ text, count: documents * 2, documents, documentIds: Array.from({ length: documents }, (_, index) => `${text}-${index}`) })
  const ids = (count: number) => Array.from({ length: count }, (_, index) => `d${index}`)
  const answer = (forms: number, wordings: unknown[], mixed: number) => ({ documentIds: ids(forms), count: forms, variants: wordings, mixed: { count: mixed, documentIds: ids(mixed) }, query: { variants_of: ['מספר זהות', "מס' זהות", 'ת.ז.'] } })

  it('leads with the forms the answer found, then its wordings and the forms that mix them', () => {
    expect(said(answer(517, [wording('מספר זהות', 371), wording("מס' זהות", 120), wording('ת.ז.', 90)], 383)))
      .toBe('517 טפסים מזכירים "מספר זהות" ב-3 ניסוחים; 383 מהם משתמשים ביותר מניסוח אחד.')
    expect(said(answer(20, [wording('מספר זהות', 12), wording('ת.ז.', 9)], 1)))
      .toBe('20 טפסים מזכירים "מספר זהות" ב-2 ניסוחים; אחד מהם משתמש ביותר מניסוח אחד.')
    expect(said(answer(20, [wording('מספר זהות', 12), wording('ת.ז.', 8)], 0)))
      .toBe('20 טפסים מזכירים "מספר זהות" ב-2 ניסוחים; אף אחד מהם לא משתמש ביותר מניסוח אחד.')
  })

  it('counts only the wordings found, and ends with them where nothing can mix', () => {
    // A wording of the family no form uses is not one of its wordings
    expect(said(answer(12, [wording('מספר זהות', 12), wording('ת.ז.', 0)], 0))).toBe('12 טפסים מזכירים "מספר זהות" בניסוח אחד.')
    expect(said(answer(1, [wording('מספר זהות', 1), wording('ת.ז.', 1)], 1))).toBe('טופס אחד מזכיר "מספר זהות" ב-2 ניסוחים.')
  })

  it('counts the forms as the API does, past the list it sends (cut at a run\'s limit)', () => {
    const many = { ...answer(2001, [wording('מספר זהות', 1800), wording('ת.ז.', 900)], 700), count: 2500 }
    expect(said(many)).toBe('2500 טפסים מזכירים "מספר זהות" ב-2 ניסוחים; 700 מהם משתמשים ביותר מניסוח אחד.')
  })

  it('leaves to the API\'s own sentence an answer with nothing to count', () => {
    expect(wordingsHeadline(answer(0, [wording('מספר זהות', 0)], 0), { t })).toBeNull()
    expect(wordingsHeadline({ documentIds: ids(3), variants: [] }, { t })).toBeNull()
    expect(wordingsHeadline(null, { t })).toBeNull()
  })

  it('names the family by the wording found first when the reading does not say it, in English too', () => {
    i18n.global.locale.value = 'en'
    expect(said({ documentIds: ids(5), variants: [wording('ID number', 5), wording('ID', 2)], mixed: { count: 2, documentIds: ids(2) } }))
      .toBe('5 forms mention "ID number" in 2 wordings; 2 of them use more than one wording.')
    i18n.global.locale.value = 'he'
  })
})
