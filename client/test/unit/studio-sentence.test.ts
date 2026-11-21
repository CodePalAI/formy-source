import { describe, expect, it } from 'vitest'
import { recentRequests, sentenceOf, shortQuestionName } from '~/lib/studio/sentence'
import { removeConditions, updateConditions } from '~/lib/studio/dsl'

/**
 * An answer says its reading once, as one sentence whose phrases are the
 * tokens to change; the request bar offers the latest questions again.
 */
describe('the reading as one sentence', () => {
  // As production sent it: each phrase twice.
  const doubled = {
    all: [
      { phrase: 'ביטוח לאומי', morphology: 'he_prefixes' },
      { phrase: 'ביטוח  לאומי ', morphology: 'he_prefixes' },
      { not: { phrase: 'הביטוח הלאומי' } },
      { not: { phrase: 'הביטוח הלאומי' } },
    ],
    any: [],
    filters: { folders: [], language: null },
  }

  it('says each phrase once, the found ones first, folder and language only when set', () => {
    const sentence = sentenceOf(doubled)
    expect(sentence.has.map(token => token.phrase)).toEqual(['ביטוח לאומי'])
    expect(sentence.not.map(token => token.phrase)).toEqual(['הביטוח הלאומי'])
    expect(sentence.has[0].indices).toEqual([0, 1])
    expect(sentence.not[0].indices).toEqual([2, 3])
    expect(sentence.folder).toBeNull()
    expect(sentence.language).toBeNull()
    expect(sentence.removable).toBe(true)

    const narrowed = sentenceOf({ ...doubled, filters: { folders: ['אבטלה'], language: 'ar' } })
    expect(narrowed.folder).toBe('אבטלה')
    expect(narrowed.language).toBe('ar')
  })

  it('changes or removes every copy of a phrase said once', () => {
    const [found] = sentenceOf(doubled).has
    const changed = updateConditions(doubled, found.indices, { phrase: 'המוסד לביטוח לאומי' })
    expect(sentenceOf(changed).has.map(token => token.phrase)).toEqual(['המוסד לביטוח לאומי'])
    expect(changed.all).toHaveLength(3)

    const [missing] = sentenceOf(doubled).not
    const removed = removeConditions(doubled, missing.indices)
    expect(sentenceOf(removed).not).toEqual([])
    expect(removed.all).toHaveLength(2)
  })

  it('keeps the last phrase: a reading always looks for something', () => {
    expect(sentenceOf({ all: [{ phrase: 'פקס' }] }).removable).toBe(false)
  })
})

describe('the latest questions in the request bar', () => {
  const turns = [
    { id: 't1', text: 'אילו טפסים מזכירים פקס?', phase: 'answered', message: { count: 157 } },
    { id: 't2', text: 'הסירו את "בפקס" מהוראות המשלוח', phase: 'plan', message: {} },
    { id: 't3', text: 'אילו טפסים מזכירים פקס?', phase: 'answered', message: { count: 157 } },
  ]
  const conversations = [
    { id: 'c1', title: 'תסכם לי את טופס 8003' },
    { id: 'c2', title: 'הסירו את "בפקס" מהוראות המשלוח' },
  ]

  it('offers this conversation first, newest first, then earlier ones, each once', () => {
    const recent = recentRequests(turns, conversations)
    expect(recent.map(item => item.text)).toEqual([
      'אילו טפסים מזכירים פקס?',
      'הסירו את "בפקס" מהוראות המשלוח',
      'תסכם לי את טופס 8003',
    ])
    expect(recent[0]).toMatchObject({ turnId: 't3', count: 157, conversationId: null })
    expect(recent[1]).toMatchObject({ turnId: 't2', count: null })
    expect(recent[2]).toMatchObject({ conversationId: 'c1', turnId: null })
  })

  it('stops at five', () => {
    const many = Array.from({ length: 8 }, (_, index) => ({ id: `t${index}`, text: `שאלה ${index}`, phase: 'answered', message: { count: index } }))
    expect(recentRequests(many, [])).toHaveLength(5)
    expect(recentRequests(many, [])[0].text).toBe('שאלה 7')
  })
})

describe('a saved question named by what sets it apart', () => {
  it('keeps its phrases and folder, without the words every question shares', () => {
    expect(shortQuestionName('מזכירים «בפקס» · בתיקיית אבטלה')).toBe('«בפקס» · אבטלה')
    // The folder as the sentence now says it, its name quoted (P3-c)
    expect(shortQuestionName('מזכירים "בפקס" · בתיקיית "אבטלה"')).toBe('"בפקס" · "אבטלה"')
    expect(shortQuestionName('מזכירים «המוסד לביטוח לאומי»')).toBe('«המוסד לביטוח לאומי»')
    expect(shortQuestionName('טפסים שמזכירים «פקס» ולא «וואטסאפ»')).toBe('«פקס» ולא «וואטסאפ»')
    expect(shortQuestionName('לא מזכירים «וואטסאפ»')).toBe('בלי «וואטסאפ»')
    expect(shortQuestionName('טפסים עם הלוגו הישן')).toBe('טפסים עם הלוגו הישן')
  })
})
