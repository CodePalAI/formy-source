import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  canApplyChatResult,
  captureChatFormState,
  chatOutcomeHistory,
  chatOutcomeReasonKey,
  normalizeChatAnswer,
  normalizeChatDocumentImport,
  normalizeChatExecution,
  normalizeChatLimitations,
  normalizeChatOutcomes,
  sameChatFormState,
} from '~/lib/forms/ai-chat-result'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

const EXECUTION = {
  contract_version: 1,
  status: 'changed',
  counts: { applied: 1, no_change: 0, rejected: 0 },
}

describe('AI chat execution contract', () => {
  it('takes an independent snapshot and ignores first-save identity promotion', () => {
    const form = { title: 'Vacation', properties: [{ id: 'month', select: { options: [{ name: 'July' }] } }], presentation_style: 'classic' }
    const snapshot = captureChatFormState(form)
    expect(sameChatFormState({ ...form, id: 42, slug: 'vacation' }, snapshot)).toBe(true)
    form.properties[0].select.options[0].name = 'August'
    expect(snapshot.properties[0].select.options[0].name).toBe('July')
    expect(sameChatFormState(form, snapshot)).toBe(false)
  })

  it('does not treat object key order as an edit but detects title, style and settings edits', () => {
    const snapshot = captureChatFormState({ title: 'Vacation', properties: [{ id: 'a', type: 'date' }], settings: { navigation_arrows: true } })
    expect(sameChatFormState({ ...snapshot, properties: [{ type: 'date', id: 'a' }] }, snapshot)).toBe(true)
    for (const patch of [{ title: 'New' }, { presentation_style: 'focused' }, { settings: { navigation_arrows: false } }]) {
      expect(sameChatFormState({ ...snapshot, ...patch }, snapshot)).toBe(false)
    }
  })

  it.each(['blocked', 'no_change', 'answer', 'plan'])('does not apply a %s execution', status => {
    expect(canApplyChatResult({ execution: { ...EXECUTION, status } })).toBe(false)
  })

  it.each(['changed', 'partial', 'pending_confirmation'])('allows locally validating a %s execution', status => {
    expect(canApplyChatResult({ execution: { ...EXECUTION, status } })).toBe(true)
  })

  it('never upgrades a generation receipt into a save confirmation', () => {
    expect(normalizeChatExecution({ ...EXECUTION, persistence: 'saved' }))
      .toMatchObject({ status: 'changed', counts: { applied: 1, no_change: 0, rejected: 0 }, persistence: 'not_observed' })
    expect(normalizeChatExecution({ ...EXECUTION, persistence: 'not_observed' })?.persistence).toBe('not_observed')
    expect(normalizeChatExecution({ ...EXECUTION, persistence: 'not_saved' })?.persistence).toBe('not_observed')
    expect(normalizeChatExecution({ ...EXECUTION, status: 'unknown' })).toBeNull()
  })

  it('normalizes only nonblank informational answer strings', () => {
    expect(normalizeChatAnswer('  אפשר למלא מראש דרך קישור.\n')).toBe('אפשר למלא מראש דרך קישור.')
    for (const answer of [null, undefined, {}, [], 42, '   ']) {
      expect(normalizeChatAnswer(answer)).toBeNull()
    }
  })

  it.each(['passed', 'preexisting_errors', 'rejected'])('preserves optional %s validation without asserting a save', validation => {
    const result = normalizeChatExecution({ ...EXECUTION, status: 'partial', validation })
    expect(result?.validation).toBe(validation)
    expect(result?.persistence).toBe('not_observed')
    expect(normalizeChatExecution({ ...EXECUTION, validation: 'saved' })).toBeNull()
  })

  it('rejects unsupported or incomplete execution contracts rather than fabricating zero counts', () => {
    expect(normalizeChatExecution({ ...EXECUTION, contract_version: 2 })).toBeNull()
    expect(normalizeChatExecution({ status: 'changed', counts: EXECUTION.counts })).toBeNull()
    expect(normalizeChatExecution({ ...EXECUTION, counts: { applied: 1 } })).toBeNull()
    expect(normalizeChatExecution({ ...EXECUTION, counts: { applied: -1, no_change: 0, rejected: 0 } })).toBeNull()
    expect(normalizeChatExecution({ ...EXECUTION, validation: null })).toBeNull()
    expect(normalizeChatExecution({ ...EXECUTION, counts: { applied: 0, no_change: 0, rejected: 0 } })?.counts)
      .toEqual({ applied: 0, no_change: 0, rejected: 0 })
  })

  it('allowlists outcome fields and rejects malformed statuses', () => {
    const outcomes = normalizeChatOutcomes([
      { status: 'rejected', action: 'add_field', reason: 'plan_feature_unavailable', changed_keys: ['required', null], properties: ['must not persist'] },
      { status: 'saved' },
      null,
    ])
    expect(outcomes).toHaveLength(1)
    expect(outcomes[0].changed_keys).toEqual(['required'])
    expect(outcomes[0]).not.toHaveProperty('properties')
    expect(normalizeChatLimitations(['  Not available  ', null, 'Not available', ''])).toEqual(['Not available'])
  })

  it('localizes known reasons and provides a translated fallback for new reason codes', () => {
    const reasons = [
      { status: 'rejected', reason: 'plan_feature_unavailable' },
      { status: 'no_change', reason: 'no_effective_change' },
      { status: 'rejected', reason: 'a_future_reason' },
      { status: 'rejected', reason: '__proto__' },
    ]
    expect(chatOutcomeReasonKey(reasons[0])).toBe('plan')
    expect(chatOutcomeReasonKey(reasons[1])).toBe('no_change')
    for (const language of [he, en]) {
      for (const reason of reasons) {
        expect(language.editor.ai_chat.outcomes.reasons[chatOutcomeReasonKey(reason)]).toBeTruthy()
      }
    }
  })

  it.each([
    ['locked', 'locked'],
    ['unknown_action', 'unsupported'],
    ['unknown_ref', 'missing_field'],
    ['invalid_anchor', 'missing_field'],
    ['invalid_block', 'invalid'],
    ['invalid_operation', 'invalid'],
    ['conflicting_operations', 'conflict'],
    ['unsupported_type', 'unsupported'],
    ['invalid_setting', 'invalid'],
    ['capability_unavailable', 'plan'],
    ['setting_not_applied', 'no_change'],
    ['invalid_formula', 'invalid_formula'],
    ['field_limit', 'field_limit'],
    ['protected_value', 'protected_value'],
    ['conditional_logic_failed', 'conditional_logic'],
    ['conditional_logic_not_applied', 'conditional_logic'],
    ['invalid_logic', 'conditional_logic'],
    ['intent_conflict', 'conflict'],
    ['rename_too_long', 'title_too_long'],
    ['invalid_form', 'invalid_form'],
    ['unsupported_nested_edit', 'nested_edit'],
    ['invalid_selection_limits', 'selection_limits'],
  ])('localizes the canonical %s reason', (reason, key) => {
    expect(chatOutcomeReasonKey({ status: 'rejected', reason })).toBe(key)
    expect(he.editor.ai_chat.outcomes.reasons[key]).toBeTruthy()
    expect(en.editor.ai_chat.outcomes.reasons[key]).toBeTruthy()
  })

  it('keeps localized reason mappings in parity with the backend registry', () => {
    const source = readFileSync(resolve(__dirname, '../../../api/app/Service/AI/FormChat/FormChatResult.php'), 'utf8')
    const registry = source.match(/public const REASON_CODES = \[([\s\S]*?)\];/)
    expect(registry).not.toBeNull()
    const reasons = [...registry![1].matchAll(/'([^']+)'/g)].map(match => match[1])
    expect(reasons).toContain('invalid_selection_limits')

    for (const reason of reasons) {
      const key = chatOutcomeReasonKey({ status: 'rejected', reason })
      expect(key, `Missing mapping for ${reason}`).not.toBe('rejected')
      for (const language of [he, en]) {
        const text = language.editor.ai_chat.outcomes.reasons[key]
        expect(text, `Missing translation for ${reason}`).toEqual(expect.any(String))
        expect(text.trim()).not.toBe('')
      }
    }
  })

  it('keeps partial local application distinct from a declined proposal and an unverified save', () => {
    const history = chatOutcomeHistory({
      content: 'Prepared changes.',
      applicationStatus: 'applied',
      execution: { ...EXECUTION, status: 'partial', counts: { applied: 1, no_change: 0, rejected: 1 }, validation: 'preexisting_errors' },
      confirmation: { status: 'declined' },
      outcomes: [{ operation_index: 1, action: 'add_field', status: 'rejected', reason: 'plan_feature_unavailable', name: 'Vacation dates' }],
      restored: true,
    })
    expect(history).toContain('Generation: partial; editor application: applied; confirmation: declined; save: unverified')
    expect(history).toContain('generated=rejected')
    expect(history).toContain('plan_feature_unavailable')
    expect(history).toContain('Field validation: preexisting_errors')
    expect(history).toContain('current form is authoritative')
  })
})

describe('a form copied whole from a file', () => {
  it('reads the receipt the server sends, and nothing that merely looks like one', () => {
    expect(normalizeChatDocumentImport({
      imported: 42, fields: 44, limit: 30, over_limit: true, pages_read: 6, pages_total: 6, extra: 'x',
    })).toEqual({ imported: 42, fields: 44, limit: 30, over_limit: true, pages_read: 6, pages_total: 6 })

    expect(normalizeChatDocumentImport(null)).toBeNull()
    expect(normalizeChatDocumentImport([])).toBeNull()
    expect(normalizeChatDocumentImport({ imported: -1 })).toBeNull()
    expect(normalizeChatDocumentImport({ imported: '42' })).toBeNull()
    // A claim of being over the cap is only believed when the numbers say so.
    expect(normalizeChatDocumentImport({ imported: 5, fields: 20, limit: 30, over_limit: true }))
      .toMatchObject({ over_limit: false, pages_read: null, pages_total: null })
    expect(normalizeChatDocumentImport({ imported: 5, fields: 40, limit: null, over_limit: true }))
      .toMatchObject({ over_limit: false })
  })

  it('tells the next turn what was copied before the list of operations that could be cut', () => {
    const outcomes = Array.from({ length: 60 }, (_, index) => ({
      operation_index: index, action: 'add', status: 'applied', name: `שאלה מספר ${index} מתוך הטופס המקורי`, changed_keys: [],
    }))
    const history = chatOutcomeHistory({
      applicationStatus: 'applied',
      execution: { ...EXECUTION, counts: { applied: 60, no_change: 0, rejected: 0 } },
      outcomes,
      documentImport: { imported: 60, fields: 62, limit: 30, over_limit: true, pages_read: 40, pages_total: 55 },
      limitations: ['עמודים 41–55 בקובץ intake.pdf לא נקראו.'],
    })

    expect(history.length).toBeLessThanOrEqual(1500)
    expect(history).toContain('Document import: questions=60; form fields=62; plan field cap=30 (over the cap')
    expect(history).toContain('pages read=40 of 55')
    expect(history).toContain('Limitation: עמודים 41–55')
  })
})
