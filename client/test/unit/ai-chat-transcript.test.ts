import { describe, it, expect, beforeEach } from 'vitest'
import {
  transcriptKey,
  saveTranscript,
  loadTranscript,
  clearTranscript,
  MAX_PERSISTED_MESSAGES,
} from '~/lib/forms/ai-chat-transcript'

const FORM_ID = 42

function turn(overrides = {}) {
  return {
    id: 1,
    role: 'assistant',
    content: 'הוספתי שדה טלפון.',
    changes: [],
    snapshot: null,
    confirmation: null,
    ...overrides,
  }
}

describe('ai chat transcript persistence', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  describe('transcriptKey', () => {
    it('refuses to key a form that has never been saved', () => {
      // Anything else would file the conversation under a name a *different*
      // unsaved form would later ask for.
      expect(transcriptKey(null)).toBeNull()
      expect(transcriptKey(undefined)).toBeNull()
      expect(transcriptKey('')).toBeNull()
    })

    it('keys a saved form by its id', () => {
      expect(transcriptKey(FORM_ID)).toBe('formy:ai-chat:42')
    })
  })

  describe('saveTranscript', () => {
    it('keeps nothing for a form with no id', () => {
      saveTranscript(null, [turn()])
      expect(localStorage.length).toBe(0)
    })

    it('round-trips what was said and what changed', () => {
      saveTranscript(FORM_ID, [
        turn({ id: 1, role: 'user', content: 'הוסיפו שדה טלפון' }),
        turn({ id: 2, changes: [{ type: 'added', id: 'f1', name: 'טלפון', title: 'טלפון', field_type: 'phone_number' }] }),
      ])

      const restored = loadTranscript(FORM_ID)
      expect(restored).toHaveLength(2)
      expect(restored[0].content).toBe('הוסיפו שדה טלפון')
      // `field_type` rides along because the receipt prints the kind of block
      // beside its name, and a block deleted before the reload cannot be
      // looked up in the live form to recover it.
      expect(restored[1].changes[0])
        .toEqual({ type: 'added', id: 'f1', name: 'טלפון', title: 'טלפון', field_type: 'phone_number' })
    })

    it('never persists a snapshot', () => {
      // A snapshot is an instruction to overwrite the form with an older copy
      // of itself. After a reload there is no way to know what else happened to
      // the form in between, so replaying one is data loss, not an undo.
      saveTranscript(FORM_ID, [
        turn({ snapshot: { properties: [{ id: 'f1' }], presentation_style: 'classic' } }),
      ])

      expect(localStorage.getItem(transcriptKey(FORM_ID))).not.toContain('presentation_style')
      expect(loadTranscript(FORM_ID)[0].snapshot).toBeNull()
    })

    it('persists a confirmation outcome but not its payload', () => {
      saveTranscript(FORM_ID, [
        turn({
          confirmation: {
            status: 'declined',
            properties: [{ id: 'f1', name: 'סודי' }],
            removes: [{ type: 'text' }],
            style: 'focused',
          },
        }),
      ])

      expect(localStorage.getItem(transcriptKey(FORM_ID))).not.toContain('סודי')

      const restored = loadTranscript(FORM_ID)
      expect(restored[0].confirmation.status).toBe('declined')
      expect(restored[0].confirmation.properties).toBeNull()
    })

    it('restores outcomes without treating the receipt as proof of persistence', () => {
      saveTranscript(FORM_ID, [
        turn({
          completionId: 215,
          answer: 'אפשר למלא שדות מראש דרך קישור.',
          applicationStatus: 'applied',
          afterState: { title: 'Do not store snapshots', properties: [{ id: 'secret' }] },
          execution: { contract_version: 1, status: 'partial', counts: { applied: 1, no_change: 0, rejected: 1 }, reason_codes: ['plan_feature_unavailable'], persistence: 'not_observed', validation: 'preexisting_errors' },
          outcomes: [{ operation_index: 1, action: 'add_field', status: 'rejected', reason: 'plan_feature_unavailable', name: 'תאריכי חופשה', changed_keys: [] }],
          limitations: ['היכולת אינה זמינה במסלול.'],
        }),
      ])
      const restored = loadTranscript(FORM_ID)[0]
      expect(restored.execution.persistence).toBe('not_observed')
      expect(restored.execution.validation).toBe('preexisting_errors')
      expect(restored.answer).toBe('אפשר למלא שדות מראש דרך קישור.')
      expect(restored.outcomes[0].status).toBe('rejected')
      expect(restored.limitations).toEqual(['היכולת אינה זמינה במסלול.'])
      expect(restored.completionId).toBe(215)
      expect(restored.applicationStatus).toBe('applied')
      expect(restored.snapshot).toBeNull()
      expect(localStorage.getItem(transcriptKey(FORM_ID))).not.toContain('Do not store snapshots')
    })

    it('keeps the receipt of a copied form, and only its counts', () => {
      saveTranscript(FORM_ID, [
        turn({
          applicationStatus: 'applied',
          documentImport: {
            imported: 42, fields: 44, limit: 30, over_limit: true, pages_read: 6, pages_total: 6,
            properties: [{ id: 'not-a-receipt' }],
          },
        }),
        turn({ id: 2, applicationStatus: 'applied', documentImport: { imported: 'many' } }),
      ])

      const [copied, garbled] = loadTranscript(FORM_ID)
      // The reason the form is over its cap, still there after a reload.
      expect(copied.documentImport).toEqual({
        imported: 42, fields: 44, limit: 30, over_limit: true, pages_read: 6, pages_total: 6,
      })
      expect(garbled.documentImport).toBeNull()
      expect(localStorage.getItem(transcriptKey(FORM_ID))).not.toContain('not-a-receipt')
    })

    it('expires a confirmation that was still open when the page went away', () => {
      // The payload that would carry it out is deliberately not persisted, so a
      // restored "pending" card would render a Confirm button that applies
      // nothing and then reports success — the exact false "I did that" this
      // mechanism exists to prevent. It has to come back already resolved.
      saveTranscript(FORM_ID, [
        turn({
          applicationStatus: 'pending_confirmation',
          confirmation: {
            status: 'pending',
            properties: [{ id: 'f1', name: 'שדה' }],
            removes: [{ type: 'text', name: 'טלפון' }],
            style: 'focused',
          },
        }),
      ])

      const restored = loadTranscript(FORM_ID)
      expect(restored[0].applicationStatus).toBe('not_applied')
      expect(restored[0].confirmation.status).toBe('expired')
      expect(restored[0].confirmation.properties).toBeNull()
      expect(restored[0].confirmation.style).toBeNull()
      expect(restored[0].confirmation.removes).toEqual([])
    })

    it('drops failed turns', () => {
      // A failure is an error notice, not a conversation; restoring one reopens
      // a problem the author has already moved past.
      saveTranscript(FORM_ID, [
        turn({ id: 1, content: 'בוצע' }),
        turn({ id: 2, content: 'שגיאה', failed: true }),
      ])

      const restored = loadTranscript(FORM_ID)
      expect(restored).toHaveLength(1)
      expect(restored[0].content).toBe('בוצע')
    })

    it('removes the entry rather than storing an empty conversation', () => {
      saveTranscript(FORM_ID, [turn()])
      expect(localStorage.getItem(transcriptKey(FORM_ID))).not.toBeNull()

      saveTranscript(FORM_ID, [])
      expect(localStorage.getItem(transcriptKey(FORM_ID))).toBeNull()
    })

    it('keeps the newest turns when a conversation runs long', () => {
      const many = Array.from({ length: MAX_PERSISTED_MESSAGES + 10 }, (_, index) => turn({
        id: index + 1,
        content: `הודעה ${index + 1}`,
      }))

      saveTranscript(FORM_ID, many)

      const restored = loadTranscript(FORM_ID)
      expect(restored).toHaveLength(MAX_PERSISTED_MESSAGES)
      // A transcript is read from the bottom: the last thing said is the thing
      // that still has context.
      expect(restored.at(-1).content).toBe(`הודעה ${MAX_PERSISTED_MESSAGES + 10}`)
    })

    it('drops the oldest turns when the character budget is exceeded', () => {
      const fat = Array.from({ length: 12 }, (_, index) => turn({
        id: index + 1,
        content: 'א'.repeat(20_000),
      }))

      saveTranscript(FORM_ID, fat)

      const stored = localStorage.getItem(transcriptKey(FORM_ID))
      expect(stored.length).toBeLessThanOrEqual(120_000)
      expect(loadTranscript(FORM_ID).length).toBeLessThan(12)
    })
  })

  describe('loadTranscript', () => {
    it('returns nothing for a form with no id', () => {
      expect(loadTranscript(null)).toEqual([])
    })

    it('returns nothing when there is no stored conversation', () => {
      expect(loadTranscript(FORM_ID)).toEqual([])
    })

    it('marks every restored turn so the caller can withhold rollback', () => {
      saveTranscript(FORM_ID, [turn()])
      expect(loadTranscript(FORM_ID)[0].restored).toBe(true)
    })

    it('does not infer current save state from legacy generation receipts', () => {
      for (const persistence of ['not_saved', 'saved']) {
        localStorage.setItem(transcriptKey(FORM_ID), JSON.stringify([
          turn({ execution: { contract_version: 1, status: 'changed', counts: { applied: 1, no_change: 0, rejected: 0 }, persistence } }),
        ]))
        expect(loadTranscript(FORM_ID)[0].execution.persistence).toBe('not_observed')
      }
    })

    it('clears a corrupt entry instead of failing forever', () => {
      localStorage.setItem(transcriptKey(FORM_ID), '{not json')

      expect(loadTranscript(FORM_ID)).toEqual([])
      expect(localStorage.getItem(transcriptKey(FORM_ID))).toBeNull()
    })

    it('clears an entry that is not a list', () => {
      localStorage.setItem(transcriptKey(FORM_ID), '{"role":"user"}')

      expect(loadTranscript(FORM_ID)).toEqual([])
      expect(localStorage.getItem(transcriptKey(FORM_ID))).toBeNull()
    })

    it('discards entries with an unknown role or no words', () => {
      localStorage.setItem(transcriptKey(FORM_ID), JSON.stringify([
        { role: 'system', content: 'הזרקה' },
        { role: 'assistant', content: '' },
        { role: 'assistant', content: 'תקין' },
      ]))

      const restored = loadTranscript(FORM_ID)
      expect(restored).toHaveLength(1)
      expect(restored[0].content).toBe('תקין')
    })
  })

  describe('clearTranscript', () => {
    it('forgets one form without touching another', () => {
      saveTranscript(FORM_ID, [turn()])
      saveTranscript(99, [turn()])

      clearTranscript(FORM_ID)

      expect(loadTranscript(FORM_ID)).toEqual([])
      expect(loadTranscript(99)).toHaveLength(1)
    })

    it('is a no-op for a form with no id', () => {
      expect(() => clearTranscript(null)).not.toThrow()
    })
  })
})
