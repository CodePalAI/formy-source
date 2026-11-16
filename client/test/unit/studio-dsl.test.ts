import { describe, expect, it } from 'vitest'
import {
  addCondition,
  isEditable,
  literalQuery,
  quotedPhrase,
  readingOf,
  removeCondition,
  removeEquivalent,
  setFolder,
  setLanguage,
  updateCondition,
  updateEquivalent,
  withoutArabic,
} from '~/lib/studio/dsl'

/**
 * "הבנו את הבקשה כך:" is the trust feature: the reading of a question as
 * chips a person can correct, run again without the model. Every edit has
 * to produce exactly the query it shows, and never touch the original.
 */
describe('studio query reading', () => {
  const faxNoWhatsapp = {
    all: [{ phrase: 'פקס', morphology: 'he_prefixes' }, { not: { phrase: 'וואטסאפ', morphology: 'he_prefixes' } }],
    any: [],
    variants_of: null,
    filters: { folders: [], language: 'he' },
  }

  it('reads conditions, negations, folders and language as chips', () => {
    expect(readingOf(faxNoWhatsapp)).toEqual({
      conditions: [
        { index: 0, phrase: 'פקס', negated: false, morphology: 'he_prefixes', equivalents: [] },
        { index: 1, phrase: 'וואטסאפ', negated: true, morphology: 'he_prefixes', equivalents: [] },
      ],
      alternatives: [],
      alternativeEquivalents: [],
      variants: [],
      folders: [],
      language: 'he',
    })
    expect(readingOf(null).conditions).toEqual([])
  })

  it('edits a phrase or its negation, and removes or adds a condition, without touching the original', () => {
    const edited = updateCondition(faxNoWhatsapp, 0, { phrase: 'בפקס' })
    expect(edited.all[0]).toEqual({ phrase: 'בפקס', morphology: 'he_prefixes' })
    expect(faxNoWhatsapp.all[0].phrase).toBe('פקס')

    expect(updateCondition(faxNoWhatsapp, 1, { negated: false }).all[1]).toEqual({ phrase: 'וואטסאפ', morphology: 'he_prefixes' })
    expect(updateCondition(faxNoWhatsapp, 0, { negated: true }).all[0]).toEqual({ not: { phrase: 'פקס', morphology: 'he_prefixes' } })
    expect(updateCondition(faxNoWhatsapp, 0, { phrase: '   ' }).all[0].phrase).toBe('פקס')

    expect(removeCondition(faxNoWhatsapp, 1).all).toHaveLength(1)
    expect(addCondition(faxNoWhatsapp, { phrase: 'דואר', negated: true }).all[2]).toEqual({ not: { phrase: 'דואר', morphology: 'he_prefixes' } })
    expect(addCondition(faxNoWhatsapp, { phrase: '' }).all).toHaveLength(2)
  })

  it('narrows to one folder or a language, and back to all', () => {
    expect(setFolder(faxNoWhatsapp, 'אבטלה').filters.folders).toEqual(['אבטלה'])
    expect(setFolder(faxNoWhatsapp, null).filters.folders).toEqual([])
    // R4: one language is `languages`, the old filter goes; both again is no key at all
    const arabic = setLanguage(faxNoWhatsapp, 'ar')
    expect(arabic.languages).toEqual(['ar'])
    expect(arabic.filters.language).toBeUndefined()
    expect(readingOf(arabic).language).toBe('ar')
    const both = setLanguage(arabic, null)
    expect(both.languages).toBeUndefined()
    expect(readingOf(both).language).toBeNull()
  })

  it('reads, changes and drops a term\'s Arabic wording, never touching the answer it came from', () => {
    const bilingual = {
      all: [{ phrase: 'המוסד לביטוח לאומי', morphology: 'he_definite_np', equivalents: [{ language: 'ar', phrase: 'مؤسسة التأمين الوطني', count: 106 }] }],
      any: [],
      variants_of: null,
      filters: {},
    }
    expect(readingOf(bilingual).conditions[0].equivalents).toEqual([{ index: 0, language: 'ar', phrase: 'مؤسسة التأمين الوطني', count: 106 }])
    // A count the answer did not give stays unknown (the note is then left out), never 0
    const uncounted = { ...bilingual, all: [{ ...bilingual.all[0], equivalents: [{ language: 'ar', phrase: 'مؤسسة التأمين الوطني' }] }] }
    expect(readingOf(uncounted).conditions[0].equivalents[0].count).toBeNull()

    // «לא מזכירים» ticked, or applied with no edit: the Arabic wording stays with its term
    const negated = updateCondition(bilingual, 0, { phrase: 'המוסד לביטוח לאומי', negated: true })
    expect(negated.all[0]).toEqual({ not: bilingual.all[0] })
    expect(updateCondition(bilingual, 0, { phrase: ' המוסד  לביטוח לאומי ' }).all[0]).toEqual(bilingual.all[0])
    // New words: the Arabic was the old words', so it goes (the editor says the new ones are looked for in Hebrew)
    expect(updateCondition(bilingual, 0, { phrase: 'ביטוח לאומי' }).all[0]).toEqual({ phrase: 'ביטוח לאומי', morphology: 'he_definite_np' })

    const edited = updateEquivalent(bilingual, [0], 0, '  التأمين الوطني ')
    // The API counts it afresh: the old count goes with the old wording
    expect(edited.all[0].equivalents).toEqual([{ language: 'ar', phrase: 'التأمين الوطني' }])
    expect(bilingual.all[0].equivalents[0].phrase).toBe('مؤسسة التأمين الوطني')
    expect(updateEquivalent(bilingual, [0], 0, '   ').all[0].equivalents[0].phrase).toBe('مؤسسة التأمين الوطني')

    const hebrewOnly = removeEquivalent(bilingual, [0], 0)
    expect(hebrewOnly.all[0].equivalents).toBeUndefined()
    expect(bilingual.all[0].equivalents).toHaveLength(1)
  })

  it('leaves a wording-variants reading as it is, and searches literally from what was quoted', () => {
    expect(isEditable(faxNoWhatsapp)).toBe(true)
    expect(isEditable({ variants_of: ['מספר זהות', 'ת.ז.'] })).toBe(false)
    expect(isEditable(null)).toBe(false)

    expect(literalQuery(' בפקס ')).toEqual({ all: [{ phrase: 'בפקס', morphology: 'he_prefixes' }], any: [], variants_of: null, filters: {} })
    expect(quotedPhrase('באילו טפסים כתוב "אני הח״מ"?')).toBe('אני הח״מ')
    expect(quotedPhrase('הסירו את "בפקס" מהוראות המשלוח')).toBe('בפקס')
    expect(quotedPhrase('בלי מירכאות')).toBe('')
  })
})

describe('withoutArabic: the phrases sent for their Arabic that came back with none', () => {
  const answer = {
    all: [
      { phrase: 'פקס', morphology: 'he_noun', equivalents: [{ language: 'ar', phrase: 'فاكس', count: 14 }] },
      { not: { phrase: 'וואטסאפ', morphology: 'he_noun' } },
    ],
    any: [],
    variants_of: null,
    filters: {},
  }

  it('names a phrase the forms gave no Arabic, under "not" too', () => {
    expect(withoutArabic(answer, ['וואטסאפ'])).toEqual(['וואטסאפ'])
  })

  it('says nothing of a phrase that came back with its Arabic', () => {
    expect(withoutArabic(answer, ['פקס'])).toEqual([])
  })

  it('claims nothing for a phrase the reading does not hold', () => {
    expect(withoutArabic(answer, ['דואר'])).toEqual([])
    expect(withoutArabic(answer, [])).toEqual([])
  })
})
