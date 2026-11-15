import { describe, expect, it } from 'vitest'
import { changedForms } from '~/lib/studio/plan'
import { keepDash } from '~/lib/studio/format'
import { reviewCount } from '~/lib/studio/run'

/** Helpers of the run's screens, run for real. */

describe('the run button: the forms the change applies to', () => {
  const ids = (count: number, from = 0) => Array.from({ length: count }, (_, index) => `d${from + index}`)

  it('counts the forms the included changes name, once each, when fewer than the scope', () => {
    const rules = [
      { id: 'r1', enabled: true, documentIds: ids(300) },
      { id: 'r2', enabled: true, documentIds: ids(100, 254) },
      { id: 'r3', enabled: false, documentIds: ids(50, 500) },
    ]
    // 0..299 and 254..353: 354 forms, not 400
    expect(changedForms(rules, 580)).toBe(354)
  })

  it('takes a lone change\'s own count when it does not name its forms', () => {
    const rename = { id: 'r1', type: 'rename_entity', enabled: true, documentIds: null, counts: { occurrences: 786, documents: 346 } }
    expect(changedForms([rename], 580)).toBe(346)
    const logo = { id: 'r2', type: 'replace_logo', enabled: true, documentIds: null, documentCount: 12 }
    expect(changedForms([logo, { ...rename, enabled: false }], 580)).toBe(12)
  })

  it('says nothing it cannot tell, nor what the scope already says', () => {
    const named = { id: 'r1', enabled: true, documentIds: ids(40) }
    const unnamed = { id: 'r2', type: 'replace_logo', enabled: true, documentIds: null, documentCount: 12 }
    // Two changes, one without its forms: they may share forms
    expect(changedForms([named, unnamed], 580)).toBeNull()
    // A lone change with no count of its own
    expect(changedForms([{ id: 'r3', type: 'insert_line', enabled: true, documentIds: null, documentCount: null }], 580)).toBeNull()
    expect(changedForms([], 580)).toBeNull()
    expect(changedForms(null, 580)).toBeNull()
    // Every form in scope: the scope says it already
    expect(changedForms([{ id: 'r4', enabled: true, documentIds: ids(580) }], 580)).toBeNull()
    expect(changedForms([named], 0)).toBeNull()
  })
})

describe('a form title\'s dash', () => {
  it('stays with the words on both its sides', () => {
    expect(keepDash('בקשה להכרה בילד נכה — מורחב')).toBe('בקשה להכרה בילד נכה\u00A0—\u00A0מורחב')
    expect(keepDash('טופס 101 – כרטיס עובד')).toBe('טופס 101\u00A0–\u00A0כרטיס עובד')
    expect(keepDash('דמי לידה - עובדת')).toBe('דמי לידה\u00A0-\u00A0עובדת')
  })

  it('leaves a title with no spaced dash as it is', () => {
    expect(keepDash('הגשה ב-PDF')).toBe('הגשה ב-PDF')
    expect(keepDash('t602.pdf')).toBe('t602.pdf')
    expect(keepDash(null)).toBe('')
  })
})

describe('a past change\'s «לבדיקה» count', () => {
  it('is its forms to check, and none once it was undone', () => {
    expect(reviewCount({ status: 'completed_with_issues', counts: { yellow: 2 } })).toBe(2)
    expect(reviewCount({ status: 'completed', counts: { yellow: 0 } })).toBe(0)
    expect(reviewCount({ status: 'rolled_back', counts: { yellow: 1 } })).toBe(0)
    expect(reviewCount({ status: 'completed' })).toBe(0)
  })
})
