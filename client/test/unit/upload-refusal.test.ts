import { describe, expect, it } from 'vitest'
import { storageRefusalMessage } from '../../lib/forms/upload-refusal.js'

const t = (key: string) => `t:${key}`
const NEUTRAL = 'אי אפשר להעלות קבצים לטופס הזה כרגע. נסו שוב מאוחר יותר או פנו לבעלי הטופס.'

// What `$fetch` throws for the public upload endpoints' neutral 403.
const refusal = (data: Record<string, unknown>) => Object.assign(new Error('[POST] 403'), { status: 403, data })

describe('the message an upload field shows when storage refuses a file', () => {
  it('shows the server\'s neutral words on a Hebrew form', () => {
    const error = refusal({ type: 'plan_limit', code: 'workspace_storage', message: NEUTRAL })

    expect(storageRefusalMessage(error, { t, locale: 'he' })).toBe(NEUTRAL)
  })

  it('uses the app\'s own copy on a form in another language', () => {
    const error = refusal({ type: 'plan_limit', code: 'workspace_storage', message: NEUTRAL })

    expect(storageRefusalMessage(error, { t, locale: 'en' })).toBe('t:forms.fileInput.storageUnavailable')
  })

  it('never shows a message that came with the owner\'s plan figures', () => {
    const error = refusal({
      type: 'plan_limit', code: 'workspace_storage', limit: 500_000_000, current: 500_000_000,
      target_plan: 'basic', message: 'שטח האחסון מלא. שדרגו למסלול בייסיק.',
    })

    expect(storageRefusalMessage(error, { t, locale: 'he' })).toBe('t:forms.fileInput.storageUnavailable')
  })

  it('falls back to the app\'s copy when the server sends no readable words', () => {
    const error = refusal({ type: 'plan_limit', code: 'workspace_storage', message: 'Forbidden' })

    expect(storageRefusalMessage(error, { t, locale: 'he' })).toBe('t:forms.fileInput.storageUnavailable')
  })

  it('leaves every other failure to the field\'s own message', () => {
    expect(storageRefusalMessage(new Error('network'), { t })).toBeNull()
    expect(storageRefusalMessage(refusal({ type: 'plan_limit', code: 'signed_submissions', message: NEUTRAL }), { t })).toBeNull()
    expect(storageRefusalMessage(refusal({ message: 'The file is too large.' }), { t })).toBeNull()
  })
})
