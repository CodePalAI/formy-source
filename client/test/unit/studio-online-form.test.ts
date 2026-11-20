import { describe, expect, it } from 'vitest'
import { importOutcome, importRefusal, joinPrefix } from '~/lib/studio/online-form'

describe('a library form imported as an online form', () => {
  it('stops every import for a refusal that concerns the person, and only that', () => {
    expect(importRefusal({ status: 403, data: { type: 'plan_limit', code: 'ai_generations', message: 'x' } })).toBe('plan_limit')
    expect(importRefusal({ statusCode: 424, data: { code: 'ai_unavailable', message: 'x' } })).toBe('unavailable')
    expect(importRefusal({ status: 422, data: { message: 'הקובץ לא נקרא' } })).toBeNull()
    expect(importRefusal({ status: 403, data: { message: 'This action is unauthorized.' } })).toBeNull()
    expect(importRefusal(new Error('offline'))).toBeNull()
  })

  it('reads a status entry as reading, a draft to open, or a failure', () => {
    expect(importOutcome({ completion_id: 1, status: 'pending' })).toEqual({ status: 'reading' })
    expect(importOutcome({ completion_id: 1, status: 'processing' })).toEqual({ status: 'reading' })
    expect(importOutcome(undefined)).toEqual({ status: 'reading' })
    expect(importOutcome({ completion_id: 1, status: 'completed', form: { id: 4242, slug: 'bkshh-lkzbh', title: 'בקשה לקצבה' } }))
      .toEqual({ status: 'done', form: { id: 4242, slug: 'bkshh-lkzbh', title: 'בקשה לקצבה' }, report: null })
    expect(importOutcome({ completion_id: 1, status: 'completed', form: null, import_refusal: { code: 'fields' } })).toEqual({ status: 'failed', reason: 'no_form' })
    expect(importOutcome({ completion_id: 1, status: 'failed', error: 'הקריאה נכשלה' })).toEqual({ status: 'failed', reason: 'failed', error: 'הקריאה נכשלה' })
  })

  it('preserves a partial import report instead of presenting the draft as a complete conversion', () => {
    const report = { pages_read: 7, pages_total: 12, missing: [{ kind: 'text', from: 8, to: 12 }] }
    expect(importOutcome({
      status: 'completed',
      form: { id: 2, slug: 'partial-word' },
      import_report: report,
    })).toMatchObject({ status: 'done', report })
  })

  it('keeps a one-letter prefix on its word\'s line', () => {
    expect(joinPrefix('אפשר לייבא את טופס 972 ל-Formy כטופס מקוון')).toBe('אפשר לייבא את טופס 972 ל-\u2060Formy כטופס מקוון')
    expect(joinPrefix('ב-PDF ו-Word')).toBe('ב-\u2060PDF ו-\u2060Word')
    expect(joinPrefix('טפסים 20 ו-22')).toBe('טפסים 20 ו-\u206022')
    // Nothing the page's font lacks is drawn: the joiner is never shown.
    expect(joinPrefix('ל-Formy')).not.toContain('\u2011')
    expect(joinPrefix('בין-משרדי')).toBe('בין-משרדי')
    expect(joinPrefix('02-6709000')).toBe('02-6709000')
    expect(joinPrefix(null)).toBe('')
  })
})
