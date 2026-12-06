import { describe, expect, it } from 'vitest'
import {
  blockingAnswers,
  editableField,
  fieldMaxLength,
  explicitAnswer,
  isPolicyQuestion,
  isRenameLike,
  removedPart,
  reviewsOccurrences,
  questionAnswer,
  ruleHeadline,
  ruleLightSource,
  planReach,
  exceptionsHandledElsewhere,
  ruleTotals,
  startBlocker,
  unansweredBlocking,
} from '~/lib/studio/plan'
import {
  estimateRemaining,
  etaParts,
  itemDecision,
  itemReviewable,
  lensGrade,
  lensSummary,
  runPhase,
  runProgress,
} from '~/lib/studio/run'

describe('studio plan helpers', () => {
  const rename = {
    id: 'r1',
    type: 'rename_entity',
    enabled: true,
    find: 'המוסד לביטוח לאומי',
    replace: 'הביטוח הלאומי',
    variants: [
      { text: 'המוסד לביטוח לאומי', replace: 'הביטוח הלאומי', count: 300, documents: 280 },
      { text: 'במוסד לביטוח לאומי', replace: 'בביטוח הלאומי', count: 40, documents: 38 },
    ],
  }

  it('sums a rename rule’s replacements and reports its widest document reach', () => {
    expect(ruleTotals(rename)).toEqual({ occurrences: 340, documents: 280 })
    expect(ruleTotals({})).toEqual({ occurrences: 0, documents: 0 })
  })

  it('prefers the server’s own totals for a rule', () => {
    expect(ruleTotals({ ...rename, counts: { occurrences: 1750, documents: 511 } })).toEqual({ occurrences: 1750, documents: 511 })
  })

  it('sends every blocking answer, defaults included, when starting', () => {
    const questions = [
      { id: 'legal_contexts', blocking: true, default: 'review', answer: null },
      { id: 'q1', blocking: false, default: null, answer: null },
      { id: 'q2', blocking: true, default: null, answer: null },
    ]
    expect(blockingAnswers(questions, {})).toEqual({ legal_contexts: 'review' })
    expect(blockingAnswers(questions, { legal_contexts: 'keep', q2: 'כן' })).toEqual({ legal_contexts: 'keep', q2: 'כן' })
  })

  it('names the single field each rule type lets a person edit', () => {
    expect(editableField(rename)).toBe('replace')
    expect(editableField({ type: 'insert_line' })).toBe('text')
    // As long as the API takes it: a new wording 200, a line 300, a version date 20
    expect(fieldMaxLength('replace')).toBe(200)
    expect(fieldMaxLength('text')).toBe(300)
    expect(fieldMaxLength('value')).toBe(20)
    expect(editableField({ type: 'bump_version_label' })).toBe('value')
    expect(editableField({ type: 'replace_logo' })).toBeNull()
  })

  it('describes each rule as a sentence', () => {
    expect(ruleHeadline(rename)).toEqual({ key: 'rename', params: { find: 'המוסד לביטוח לאומי', replace: 'הביטוח הלאומי' } })
    expect(ruleHeadline({ type: 'mystery', description_he: 'משהו' })).toEqual({ key: 'unknown', params: { text: 'משהו' } })
  })

  it('recognises the legal-name policy question by topic or by its options', () => {
    expect(isPolicyQuestion({ policy: 'legal_contexts' })).toBe(true)
    expect(isPolicyQuestion({ id: 'legal_contexts', kind: 'choice', options: [] })).toBe(true)
    expect(isPolicyQuestion({ kind: 'choice', options: [{ value: 'review' }, { value: 'keep' }, { value: 'replace' }] })).toBe(true)
    expect(isPolicyQuestion({ kind: 'text', options: [] })).toBe(false)
  })

  it('answers a question from the person, then the saved answer, then its default', () => {
    const question = { id: 'q1', answer: null, default: 'review' }
    expect(questionAnswer(question, { q1: 'keep' })).toBe('keep')
    expect(questionAnswer({ ...question, answer: 'replace' }, {})).toBe('replace')
    expect(questionAnswer(question, {})).toBe('review')
  })

  it('treats a blocking question with a default as answered', () => {
    const questions = [
      { id: 'a', blocking: true, default: 'review' },
      { id: 'b', blocking: true, default: null },
      { id: 'c', blocking: false, default: null },
    ]
    expect(unansweredBlocking(questions, {}).map(question => question.id)).toEqual(['b'])
    expect(unansweredBlocking(questions, { b: '050' })).toEqual([])
  })

  it('names the first thing stopping the run, in priority order', () => {
    const plan = { rules: [rename], questions: [{ id: 'b', blocking: true }] }

    expect(startBlocker({ plan, documentCount: 10, busy: true })).toBe('busy')
    expect(startBlocker({ plan: null, documentCount: 10 })).toBe('no_plan')
    expect(startBlocker({ plan, documentCount: 0 })).toBe('no_documents')
    expect(startBlocker({ plan: { ...plan, rules: [{ ...rename, enabled: false }] }, documentCount: 10 })).toBe('no_rules')
    expect(startBlocker({ plan, documentCount: 10 })).toBe('questions')
    expect(startBlocker({ plan, documentCount: 10, answers: { b: 'yes' } })).toBeNull()
  })

  it('waits for the person\'s own legal-name choice, its default never taken for one', () => {
    const legal = { id: 'legal_contexts', blocking: true, default: 'review', answer: null }
    const plan = { rules: [rename], questions: [legal] }

    expect(explicitAnswer(legal, {})).toBeNull()
    expect(startBlocker({ plan, documentCount: 10, needsChoice: true })).toBe('legal')
    expect(startBlocker({ plan: { ...plan, rules: [{ ...rename, enabled: false }] }, documentCount: 10, needsChoice: true })).toBe('no_rules')
    expect(explicitAnswer(legal, { legal_contexts: 'keep' })).toBe('keep')
    expect(explicitAnswer({ ...legal, answer: 'review' }, {})).toBe('review')
    expect(startBlocker({ plan, documentCount: 10, answers: { legal_contexts: 'keep' } })).toBeNull()
  })
})

describe('lighting a change\'s forms on the map', () => {
  it('takes the plan\'s own ids first', () => {
    expect(ruleLightSource({ type: 'replace_text', find: 'פקס', documentIds: ['a', 'b'] })).toEqual({ ids: ['a', 'b'] })
  })

  it('lights a logo or a version date only when the plan names its forms: the studio keeps no fixed checks', () => {
    expect(ruleLightSource({ type: 'replace_logo' })).toBeNull()
    expect(ruleLightSource({ type: 'replace_image' })).toBeNull()
    expect(ruleLightSource({ type: 'bump_version_label' })).toBeNull()
    expect(ruleLightSource({ type: 'replace_logo', documentIds: ['a'] })).toEqual({ ids: ['a'] })
  })

  it('lights the whole scope for a line added to every form', () => {
    expect(ruleLightSource({ type: 'insert_text', text: 'וואטסאפ 050' })).toEqual({ scope: true })
  })

  it('asks for the forms that contain a text change\'s own wording, without the model', () => {
    const rename = ruleLightSource({ type: 'rename_entity', find: 'המוסד לביטוח לאומי', morphology: 'he_definite_np' })
    expect(rename).toEqual({
      query: { all: [], any: [{ phrase: 'המוסד לביטוח לאומי', morphology: 'he_definite_np', digits_flexible: false }], variants_of: null, filters: {} },
    })
    const pairs = ruleLightSource({ type: 'replace_text', morphology: 'clever', digitsFlexible: true, pairs: [{ find: '04-8812345' }, { find: '04-8812345' }, { find: ' 02-1234567 ' }] })
    expect(pairs?.query?.any).toEqual([
      { phrase: '04-8812345', morphology: 'none', digits_flexible: true },
      { phrase: '02-1234567', morphology: 'none', digits_flexible: true },
    ])
    expect(ruleLightSource({ type: 'delete_text', find: 'בפקס', morphology: 'he_prefixes' })?.query?.any?.[0]?.phrase).toBe('בפקס')
  })

  it('also asks for each wording the plan found, as it stands in the forms, the most common first', () => {
    const rename = ruleLightSource({
      type: 'rename_entity',
      find: 'המוסד לביטוח לאומי',
      morphology: 'he_definite_np',
      variants: [
        { text: 'המוסד לביטוח לאומי', count: 300 },
        { text: 'מל"ל', count: 12 },
        { text: 'ביטוח לאומי', count: 90 },
      ],
    })
    expect(rename?.query?.any).toEqual([
      { phrase: 'המוסד לביטוח לאומי', morphology: 'he_definite_np', digits_flexible: false },
      { phrase: 'ביטוח לאומי', morphology: 'none', digits_flexible: false },
      { phrase: 'מל"ל', morphology: 'none', digits_flexible: false },
    ])

    const commas = ruleLightSource({
      type: 'replace_text',
      pairs: [{ find: 'בדואר, בפקס או', variants: [{ text: 'בדואר,בפקס או', count: 4 }] }],
    })
    expect(commas?.query?.any?.map(term => term.phrase)).toEqual(['בדואר, בפקס או', 'בדואר,בפקס או'])

    const many = ruleLightSource({
      type: 'rename_entity',
      find: 'א',
      variants: Array.from({ length: 20 }, (_, index) => ({ text: `וריאנט ${index}`, count: index })),
    })
    expect(many?.query?.any).toHaveLength(12)
    expect(many?.query?.any?.[1]?.phrase).toBe('וריאנט 19')
  })

  it('says nothing when there is no honest way to tell', () => {
    expect(ruleLightSource({ type: 'replace_text' })).toBeNull()
    expect(ruleLightSource({ type: 'something_new', find: 'x' })).toBeNull()
  })
})

describe('how many forms a מתווה will change', () => {
  it('counts each form an included change names once, never a sum', () => {
    const rules = [
      { id: 'r1', enabled: true, documentIds: ['a', 'b', 'c'] },
      { id: 'r2', enabled: true, documentIds: ['b', 'c', 'd'] },
      { id: 'r3', enabled: false, documentIds: ['e', 'f'] },
    ]
    expect(planReach(rules)).toBe(4)
  })

  it('says nothing unless every included change names its forms', () => {
    expect(planReach([{ enabled: true, documentIds: ['a'] }, { enabled: true, documentIds: null }])).toBeNull()
    expect(planReach([{ enabled: false, documentIds: ['a'] }])).toBeNull()
    expect(planReach([])).toBeNull()
    expect(planReach([{ enabled: true, documentIds: [] }])).toBe(0)
  })
})

describe('an exception another change rewrites', () => {
  // "תמחקו את המילים 'בכתב ברור'": the deletion keeps the list's reading out,
  // and a second change rewrites that reading itself.
  const deletion = { id: 'r1', enabled: true, exceptions: ['מחיקות, בכתב ברור,', 'חוק הביטוח הלאומי'], pairs: [] }
  const rewrite = { id: 'r2', enabled: true, exceptions: [], pairs: [{ find: 'מחיקות,  בכתב ברור,', replace: 'מחיקות,' }] }

  it('is that change\'s, with its pair, while a real exception stays kept', () => {
    expect(exceptionsHandledElsewhere([deletion, rewrite])).toEqual({
      r1: { 'מחיקות, בכתב ברור,': { ruleId: 'r2', find: 'מחיקות,  בכתב ברור,', replace: 'מחיקות,' } },
    })
  })

  it('is kept as it is again once that change is left out', () => {
    expect(exceptionsHandledElsewhere([deletion, { ...rewrite, enabled: false }])).toEqual({})
    expect(exceptionsHandledElsewhere([deletion])).toEqual({})
    expect(exceptionsHandledElsewhere([])).toEqual({})
  })
})

describe('studio run helpers', () => {
  it('maps every status onto the screen the run page shows', () => {
    expect(runPhase(null)).toBe('loading')
    expect(runPhase({ status: 'planning' })).toBe('planning')
    expect(runPhase({ status: 'planned', planStatus: 'compiling' })).toBe('planning')
    expect(runPhase({ status: 'planned', planStatus: 'failed' })).toBe('plan_failed')
    expect(runPhase({ status: 'failed', started_at: null })).toBe('plan_failed')
    expect(runPhase({ status: 'ready' })).toBe('review')
    expect(runPhase({ status: 'previewing' })).toBe('review')
    expect(runPhase({ status: 'running' })).toBe('running')
    expect(runPhase({ status: 'failed', started_at: '2026-10-14T10:00:00Z' })).toBe('finished')
    expect(runPhase({ status: 'rolled_back' })).toBe('finished')
  })

  it('keeps a person’s decision apart from the QA grade', () => {
    expect(itemDecision({ status: 'approved' })).toBe('approved')
    expect(itemDecision({ status: 'skipped' })).toBe('skipped')
    expect(itemDecision({ status: 'green' })).toBeNull()
  })

  it('offers approve and reject only while the server will take them', () => {
    expect(itemReviewable({ status: 'green', grade: 'green' })).toBe(true)
    expect(itemReviewable({ status: 'yellow', grade: 'yellow' })).toBe(true)
    expect(itemReviewable({ status: 'unchanged', grade: 'unchanged' })).toBe(false)
    expect(itemReviewable({ status: 'approved', grade: 'green' })).toBe(false)
    expect(itemReviewable({ status: 'red', grade: 'red' })).toBe(false)
  })

  it('reports whole-number progress', () => {
    expect(runProgress({ total: 460, done: 115 })).toBe(25)
    expect(runProgress({ total: 0, done: 0 })).toBe(0)
  })

  describe('estimateRemaining', () => {
    const startedAt = '2026-10-14T10:00:00Z'
    const now = new Date('2026-10-14T10:01:40Z').getTime()

    it('prefers the server’s own estimate', () => {
      expect(estimateRemaining({ total: 460, done: 10, startedAt, serverEta: 240, now })).toBe(240)
    })

    it('extrapolates from the pace so far once there is enough of it', () => {
      // 100 documents in 100 seconds, 360 left.
      expect(estimateRemaining({ total: 460, done: 100, startedAt, now })).toBe(360)
    })

    it('does not guess from the first couple of documents', () => {
      expect(estimateRemaining({ total: 460, done: 2, startedAt, now })).toBeNull()
      expect(estimateRemaining({ total: 460, done: 50, startedAt: null, now })).toBeNull()
    })

    it('is zero when nothing is left', () => {
      expect(estimateRemaining({ total: 10, done: 10, startedAt, now })).toBe(0)
    })
  })

  it('rounds an estimate into words-sized parts', () => {
    expect(etaParts(null)).toBeNull()
    expect(etaParts(30)).toEqual({ unit: 'under_minute' })
    expect(etaParts(250)).toEqual({ unit: 'minutes', minutes: 4 })
    expect(etaParts(4500)).toEqual({ unit: 'hours', hours: 1, minutes: 15 })
  })
})

describe('studio v2 rule helpers', () => {
  it('treats a full-morphology text replacement as a rename', () => {
    expect(isRenameLike({ type: 'rename_entity' })).toBe(true)
    expect(isRenameLike({ type: 'replace_text', morphology: 'he_definite_np' })).toBe(true)
    expect(isRenameLike({ type: 'replace_text', morphology: 'none' })).toBe(false)
    expect(reviewsOccurrences({ type: 'replace_text', morphology: 'none', ambiguous: [{ pattern: 'המוסד' }] })).toBe(true)
    expect(reviewsOccurrences({ type: 'delete_text' })).toBe(false)
  })

  it('finds what a deletion removes from its sample line', () => {
    expect(removedPart('טלפון: 02-6709211 | פקס: 02-6709000', 'טלפון: 02-6709211')).toEqual({ head: 'טלפון: 02-6709211', removed: ' | פקס: 02-6709000', tail: '' })
    expect(removedPart('לפרטים: פקס או דואר', 'לפרטים: דואר')).toMatchObject({ removed: 'פקס או ' })
    expect(removedPart('אותו דבר', 'אותו דבר')).toMatchObject({ removed: '' })
  })
})

describe('a past request on the map', () => {
  it('paints each document by the grade it got, kept through decisions and undo', () => {
    expect(lensGrade({ status: 'approved', grade: 'green' })).toBe('green')
    expect(lensGrade({ status: 'rolled_back', grade: 'yellow' })).toBe('yellow')
    expect(lensGrade({ status: 'rejected', grade: 'red' })).toBe('red')
    expect(lensGrade({ status: 'unchanged', grade: 'unchanged' })).toBe('unchanged')
    expect(lensGrade({ status: 'processing', grade: null })).toBe('processing')
    expect(lensGrade({ status: 'skipped', grade: null })).toBeNull()
    expect(lensGrade(null)).toBeNull()
  })

  it('counts each document once, in the colour it is painted', () => {
    const { grades, counts } = lensSummary([
      { document_id: 'a', status: 'green', grade: 'green' },
      { document: { id: 'b' }, status: 'unchanged', grade: 'unchanged' },
      { document_id: 'c', status: 'rolled_back', grade: 'red' },
      { document_id: 'a', status: 'green', grade: 'yellow' },
      { document_id: 'd', status: 'skipped', grade: null },
      { status: 'green', grade: 'green' },
    ])
    expect([...grades]).toEqual([['a', 'green'], ['b', 'unchanged'], ['c', 'red']])
    expect(counts).toEqual({ green: 1, yellow: 0, red: 1, unchanged: 1 })
    expect(lensSummary(null).counts).toEqual({ green: 0, yellow: 0, red: 0, unchanged: 0 })
  })
})
