import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { publishBlockedFeedback } from '../../lib/forms/publish-blocked.js'

const hebrew = JSON.parse(readFileSync(new URL('../../i18n/lang/he.json', import.meta.url), 'utf8'))
const english = JSON.parse(readFileSync(new URL('../../i18n/lang/en.json', import.meta.url), 'utf8'))

const lookup = (messages: Record<string, unknown>, key: string) =>
  key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], messages)

describe('what an author hears when a publish stays a draft', () => {
  it('sends an unverified author to the code step', () => {
    expect(publishBlockedFeedback({
      email_verification_warning: { type: 'email_verification_required', code: 'publish_forms' },
      plan_limit_warning: { code: 'active_forms_soft' },
    })).toEqual({ reason: 'email_verification', action: 'verify_email' })
  })

  it('opens the plan dialog with the active-form limit that kept it a draft', () => {
    const warning = { type: 'plan_limit', code: 'active_forms_soft', limit: 5, current: 5 }

    expect(publishBlockedFeedback({ form: { visibility: 'draft' }, plan_limit_warning: warning }))
      .toEqual({ reason: 'active_form_limit', action: 'plan_limit', warning })
  })

  it('still uses the plan dialog for any other plan limit', () => {
    const warning = { type: 'plan_limit', code: 'fields_per_form', limit: 10, current: 12 }

    expect(publishBlockedFeedback({ plan_limit_warning: warning }))
      .toEqual({ reason: 'other', action: 'plan_limit', warning })
  })

  it('says plainly that the form was saved but not published when no cause came back', () => {
    for (const response of [{ form: { visibility: 'draft' } }, null, { plan_limit_warning: {} }]) {
      const feedback = publishBlockedFeedback(response)

      expect(feedback).toMatchObject({ reason: 'other', action: 'notice' })
      expect(lookup(hebrew, feedback.titleKey!)).toContain('טיוטה')
      expect(lookup(hebrew, feedback.descriptionKey!)).toContain('פרסום טופס')
      expect(lookup(english, feedback.titleKey!)).toEqual(expect.any(String))
      expect(lookup(english, feedback.descriptionKey!)).toEqual(expect.any(String))
    }
  })

  it('names the active-form limit and both ways past it', () => {
    const copy = hebrew.plan_limits.scenarios.active_forms_soft

    expect(copy.quota_description).toContain('{limit}')
    expect(copy.quota_description).toContain('לטיוטה')
    expect(copy.quota_description).toContain('שדרגו')
  })
})
