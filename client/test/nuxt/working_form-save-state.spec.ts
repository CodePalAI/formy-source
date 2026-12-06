// @vitest-environment nuxt
import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkingFormStore } from '~/stores/working_form.js'

/**
 * Phase 5 — working_form store save-state machine.
 *
 * The dual-CTA editor (autosave + manual save + save-and-close + publish)
 * drives its UI entirely from `isSaving` / `saveError` / `lastSavedAt` /
 * `publishInFlight` transitions. These tests pin the state transitions so
 * the indicator cannot regress into an inconsistent state (e.g. stuck
 * `isSaving` after an error, or `saveError` surviving a retry success).
 */
describe('working_form save-state (Phase 5)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('has sane initial state', () => {
    const store = useWorkingFormStore()
    expect(store.isSaving).toBe(false)
    expect(store.saveError).toBe(null)
    expect(store.lastSavedAt).toBe(null)
    expect(store.publishInFlight).toBe(false)
    expect(store.pendingAiCompletionIds).toEqual([])
  })

  it('deduplicates deferred AI completion ids and clears them with the editor session', () => {
    const store = useWorkingFormStore()

    store.trackAiCompletion('7')
    store.trackAiCompletion(7)
    store.trackAiCompletion(-1)
    store.trackAiCompletion('not-an-id')

    expect(store.pendingAiCompletionIds).toEqual([7])

    store.trackAiCompletion(8)
    store.forgetAiCompletions([7])
    expect(store.pendingAiCompletionIds).toEqual([8])

    store.reset()
    expect(store.pendingAiCompletionIds).toEqual([])
  })

  describe('markSaveStarted', () => {
    it('flips isSaving on and clears any prior error', () => {
      const store = useWorkingFormStore()
      store.saveError = 'previous failure'
      store.markSaveStarted()
      expect(store.isSaving).toBe(true)
      expect(store.saveError).toBe(null)
    })

    it('does not clear lastSavedAt when a new save starts', () => {
      const store = useWorkingFormStore()
      const prior = new Date('2025-01-01T10:00:00Z')
      store.lastSavedAt = prior
      store.markSaveStarted()
      expect(store.lastSavedAt).toBe(prior)
    })
  })

  describe('markSaveSucceeded', () => {
    it('flips isSaving off, clears error, and stamps lastSavedAt', () => {
      const store = useWorkingFormStore()
      store.markSaveStarted()
      const before = Date.now()
      store.markSaveSucceeded()
      const after = Date.now()

      expect(store.isSaving).toBe(false)
      expect(store.saveError).toBe(null)
      expect(store.lastSavedAt).toBeInstanceOf(Date)
      expect(store.lastSavedAt.getTime()).toBeGreaterThanOrEqual(before)
      expect(store.lastSavedAt.getTime()).toBeLessThanOrEqual(after)
    })

    it('clears a prior error even when called without a preceding markSaveStarted', () => {
      const store = useWorkingFormStore()
      store.saveError = 'stale error'
      store.markSaveSucceeded()
      expect(store.saveError).toBe(null)
      expect(store.lastSavedAt).toBeInstanceOf(Date)
    })
  })

  describe('markSaveFailed', () => {
    it('flips isSaving off and records the provided message', () => {
      const store = useWorkingFormStore()
      store.markSaveStarted()
      store.markSaveFailed('network unreachable')
      expect(store.isSaving).toBe(false)
      expect(store.saveError).toBe('network unreachable')
    })

    it('falls back to the i18n sentinel key when no message is given', () => {
      const store = useWorkingFormStore()
      store.markSaveFailed()
      expect(store.saveError).toBe('save_error')
    })

    it('falls back to the i18n sentinel key for empty / null / undefined messages', () => {
      const store = useWorkingFormStore()
      store.markSaveFailed('')
      expect(store.saveError).toBe('save_error')
      store.markSaveFailed(null)
      expect(store.saveError).toBe('save_error')
      store.markSaveFailed(undefined)
      expect(store.saveError).toBe('save_error')
    })

    it('does not overwrite lastSavedAt on failure (UI shows "last saved at X + error")', () => {
      const store = useWorkingFormStore()
      const prior = new Date('2025-01-01T10:00:00Z')
      store.lastSavedAt = prior
      store.markSaveFailed('boom')
      expect(store.lastSavedAt).toBe(prior)
    })
  })

  describe('retry flow', () => {
    it('a failed save followed by a successful one clears the error', () => {
      const store = useWorkingFormStore()
      store.markSaveStarted()
      store.markSaveFailed('boom')
      expect(store.saveError).toBe('boom')

      store.markSaveStarted()
      expect(store.saveError).toBe(null)
      store.markSaveSucceeded()
      expect(store.saveError).toBe(null)
      expect(store.isSaving).toBe(false)
    })
  })

  describe('setPublishInFlight', () => {
    it('coerces truthy/falsy values to boolean', () => {
      const store = useWorkingFormStore()

      store.setPublishInFlight(true)
      expect(store.publishInFlight).toBe(true)

      store.setPublishInFlight(false)
      expect(store.publishInFlight).toBe(false)

      store.setPublishInFlight(1)
      expect(store.publishInFlight).toBe(true)

      store.setPublishInFlight(0)
      expect(store.publishInFlight).toBe(false)

      store.setPublishInFlight(null)
      expect(store.publishInFlight).toBe(false)

      store.setPublishInFlight(undefined)
      expect(store.publishInFlight).toBe(false)

      store.setPublishInFlight('yes')
      expect(store.publishInFlight).toBe(true)
    })

    it('is independent of the save-state slice', () => {
      const store = useWorkingFormStore()
      store.markSaveStarted()
      store.setPublishInFlight(true)
      expect(store.isSaving).toBe(true)
      expect(store.publishInFlight).toBe(true)

      store.markSaveSucceeded()
      expect(store.isSaving).toBe(false)
      expect(store.publishInFlight).toBe(true)

      store.setPublishInFlight(false)
      expect(store.publishInFlight).toBe(false)
      expect(store.isSaving).toBe(false)
    })
  })

  describe('a save the plan refused', () => {
    it('remembers which limit refused it, and only for a plan refusal', () => {
      const store = useWorkingFormStore()

      store.markSaveFailed('plan_limit', { planLimitCode: 'fields_per_form' })
      expect(store.saveError).toBe('plan_limit')
      expect(store.planLimitCode).toBe('fields_per_form')

      store.markSaveFailed('network unreachable', { planLimitCode: 'fields_per_form' })
      expect(store.planLimitCode).toBe(null)
    })

    it('lets go of the limit once a save starts, succeeds, or the editor resets', () => {
      const store = useWorkingFormStore()

      store.markSaveFailed('plan_limit', { planLimitCode: 'fields_per_form' })
      store.markSaveStarted()
      expect(store.planLimitCode).toBe(null)

      store.markSaveFailed('plan_limit', { planLimitCode: 'fields_per_form' })
      store.markSaveSucceeded()
      expect(store.planLimitCode).toBe(null)

      store.markSaveFailed('plan_limit', { planLimitCode: 'fields_per_form' })
      store.reset()
      expect(store.planLimitCode).toBe(null)
    })
  })

  describe('the pages generation could not read', () => {
    it('keeps a report that has something to say', () => {
      const store = useWorkingFormStore()

      store.setAiImportReport({
        pages_total: 40,
        pages_read: 38,
        missing: [{ attachment: 'visa.pdf', from: 39, to: 40, of: 40, reason: 'failed' }],
        lines: ['Pages 39-40 of visa.pdf could not be read.'],
      })

      expect(store.aiImportReport).toEqual({
        pages_read: 38,
        pages_total: 40,
        lines: ['Pages 39-40 of visa.pdf could not be read.'],
      })
    })

    it('drops one with nothing missing, and clears', () => {
      const store = useWorkingFormStore()

      store.setAiImportReport({ pages_total: 3, pages_read: 3, missing: [], lines: [] })
      expect(store.aiImportReport).toBe(null)

      store.setAiImportReport(null)
      expect(store.aiImportReport).toBe(null)

      store.setAiImportReport({ pages_total: 4, pages_read: 3, missing: [{ from: 4, to: 4 }], lines: ['Page 4 was not read.'] })
      store.clearAiImportReport()
      expect(store.aiImportReport).toBe(null)

      store.setAiImportReport({ pages_total: 4, pages_read: 3, missing: [{ from: 4, to: 4 }], lines: ['Page 4 was not read.'] })
      store.reset()
      expect(store.aiImportReport).toBe(null)
    })
  })

  describe('reset', () => {
    it('zeroes the entire save-state slice', () => {
      const store = useWorkingFormStore()
      store.markSaveStarted()
      store.lastSavedAt = new Date()
      store.saveError = 'x'
      store.publishInFlight = true

      store.reset()

      expect(store.isSaving).toBe(false)
      expect(store.saveError).toBe(null)
      expect(store.lastSavedAt).toBe(null)
      expect(store.publishInFlight).toBe(false)
    })
  })
})
