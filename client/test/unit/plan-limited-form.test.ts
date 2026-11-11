import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  canRestorePlanLimitedForm,
  forgetPlanLimitedForm,
  PLAN_LIMITED_FORM_KEY,
  PLAN_LIMITED_FORM_TTL_MS,
  planLimitedFormRoute,
  readPlanLimitedForm,
  rememberPlanLimitedForm,
} from '~/lib/forms/plan-limited-form.js'

/**
 * A form copied whole from a long document can have more questions than the
 * Free plan saves. The way out is an upgrade, which is a checkout somewhere
 * else - so the refused form is kept in this tab for the way back. These pin
 * that it comes back whole, and that it never comes back over anything newer.
 */
const NOW = 1_750_000_000_000

function stubForm(overrides: Record<string, unknown> = {}) {
  const properties = Array.from({ length: 45 }, (_, index) => ({ id: `q${index}`, name: `Question ${index}`, type: 'text' }))
  const base = { id: null, slug: null, workspace_id: 7, definition_revision: null, title: 'Visa application', properties, ...overrides }

  return { ...base, data: () => ({ ...base }) }
}

function createSessionStorage() {
  const values = new Map<string, string>()

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)) },
    removeItem: (key: string) => { values.delete(key) },
    clear: () => values.clear(),
  }
}

let originalSessionStorage: PropertyDescriptor | undefined

beforeEach(() => {
  originalSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { value: createSessionStorage(), configurable: true })
})

afterEach(() => {
  if (originalSessionStorage) Object.defineProperty(globalThis, 'sessionStorage', originalSessionStorage)
  else delete (globalThis as Record<string, unknown>).sessionStorage
})

describe('keeping a form the plan refused', () => {
  it('keeps every question, the AI work it owes, and what was left unread', () => {
    const stored = rememberPlanLimitedForm({
      form: stubForm(),
      code: 'fields_per_form',
      aiCompletionIds: [12, '13', -1, 'x'],
      aiNotifications: { owner: { subject: 'New application' } },
      importReport: { pages_read: 38, pages_total: 40, lines: ['Pages 39-40 were not read.'] },
      now: NOW,
    })

    expect(stored).toBe(true)

    const record = readPlanLimitedForm({ now: NOW + 1000 })
    expect(record.data.properties).toHaveLength(45)
    expect(record.form_id).toBe(null)
    expect(record.code).toBe('fields_per_form')
    expect(record.ai_completion_ids).toEqual([12, 13])
    expect(record.ai_notifications).toEqual({ owner: { subject: 'New application' } })
    expect(record.import_report.lines).toEqual(['Pages 39-40 were not read.'])
  })

  it('keeps a saved form with the revision it was built on', () => {
    rememberPlanLimitedForm({ form: stubForm({ id: 41, slug: 'visa', definition_revision: 9 }), code: 'fields_per_form', now: NOW })

    expect(readPlanLimitedForm({ now: NOW })).toMatchObject({ form_id: 41, slug: 'visa', definition_revision: 9, workspace_id: 7 })
  })

  it('refuses anything that is not a form', () => {
    expect(rememberPlanLimitedForm({ form: null })).toBe(false)
    expect(rememberPlanLimitedForm({ form: { data: () => ({ title: 'no questions' }) } })).toBe(false)
    expect(globalThis.sessionStorage.getItem(PLAN_LIMITED_FORM_KEY)).toBe(null)
  })

  it('reports a store it could not write to, rather than pretending', () => {
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: { ...createSessionStorage(), setItem: () => { throw new Error('QuotaExceededError') } },
      configurable: true,
    })

    expect(rememberPlanLimitedForm({ form: stubForm(), now: NOW })).toBe(false)
  })

  it('lets go of a copy that has outlived a checkout', () => {
    rememberPlanLimitedForm({ form: stubForm(), now: NOW })

    expect(readPlanLimitedForm({ now: NOW + PLAN_LIMITED_FORM_TTL_MS })).not.toBe(null)
    expect(readPlanLimitedForm({ now: NOW + PLAN_LIMITED_FORM_TTL_MS + 1 })).toBe(null)
    expect(globalThis.sessionStorage.getItem(PLAN_LIMITED_FORM_KEY)).toBe(null)
  })

  it('drops a record it cannot trust', () => {
    globalThis.sessionStorage.setItem(PLAN_LIMITED_FORM_KEY, '{not json')
    expect(readPlanLimitedForm({ now: NOW })).toBe(null)

    globalThis.sessionStorage.setItem(PLAN_LIMITED_FORM_KEY, JSON.stringify({ version: 1, saved_at: NOW, form_id: 41, slug: 'visa', data: { properties: [] } }))
    expect(readPlanLimitedForm({ now: NOW }), 'a saved form without its revision').toBe(null)

    globalThis.sessionStorage.setItem(PLAN_LIMITED_FORM_KEY, JSON.stringify({ version: 1, saved_at: NOW + 3_600_000, form_id: null, data: { properties: [] } }))
    expect(readPlanLimitedForm({ now: NOW }), 'from the future').toBe(null)
  })

  it('forgets', () => {
    rememberPlanLimitedForm({ form: stubForm(), now: NOW })
    forgetPlanLimitedForm()

    expect(readPlanLimitedForm({ now: NOW })).toBe(null)
  })
})

describe('bringing a saved form back', () => {
  const record = { form_id: 41, slug: 'visa', definition_revision: 9, workspace_id: 7 }

  it('only over the revision the copy was built on', () => {
    expect(canRestorePlanLimitedForm(record, { id: 41, definition_revision: 9, workspace_id: 7 })).toBe(true)
    expect(canRestorePlanLimitedForm(record, { id: 41, definition_revision: 10, workspace_id: 7 }), 'edited since').toBe(false)
    expect(canRestorePlanLimitedForm(record, { id: 42, definition_revision: 9, workspace_id: 7 }), 'another form').toBe(false)
    expect(canRestorePlanLimitedForm(record, { id: 41, definition_revision: 9, workspace_id: 8 }), 'moved workspace').toBe(false)
    expect(canRestorePlanLimitedForm({ ...record, form_id: null }, { id: 41, definition_revision: 9 })).toBe(false)
  })
})

describe('the way back', () => {
  it('asks the editor of a saved form for it, and the create page for a new one', () => {
    expect(planLimitedFormRoute({ form_id: 41, slug: 'visa' })).toEqual({
      name: 'forms-slug-edit',
      params: { slug: 'visa' },
      query: { resume: 'plan-limit' },
    })
    expect(planLimitedFormRoute({ form_id: null })).toEqual({ name: 'forms-create', query: { resume: 'plan-limit' } })
    expect(planLimitedFormRoute(stubForm({ id: 41, slug: 'visa' })), 'the form itself, from memory').toMatchObject({ params: { slug: 'visa' } })
    expect(planLimitedFormRoute(null)).toBe(null)
  })
})
