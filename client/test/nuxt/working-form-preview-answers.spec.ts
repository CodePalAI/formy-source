// @vitest-environment nuxt
import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkingFormStore } from '~/stores/working_form.js'

/**
 * `previewAnswers` — the bridge between the builder's אינטרנט preview and its
 * PDF preview.
 *
 * The web preview's form manager owns the values the author types; this store
 * slot is the only thing the PDF document is built from, so its rules matter:
 * it must ignore no-op writes (the mirror runs on every keystroke and the PDF
 * document is a computed over it), count only fields that are genuinely filled
 * in (the notice bar quotes that number), and survive the in-place rehydration
 * the editor performs after a silent save.
 */
describe('working_form preview answers', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('starts empty', () => {
    const store = useWorkingFormStore()
    expect(store.previewAnswers).toEqual({})
    expect(store.previewAnswerCount).toBe(0)
    expect(store.hasPreviewAnswers).toBe(false)
  })

  it('stores a detached copy of the manager data', () => {
    const store = useWorkingFormStore()
    const live = { name: 'ישראל ישראלי', tags: ['דיור'] }
    store.setPreviewAnswers(live)

    expect(store.previewAnswers).toEqual(live)
    // The source object is the live form manager's reactive data. Keeping a
    // reference would let later keystrokes mutate the document underneath the
    // computed without ever notifying it.
    expect(store.previewAnswers).not.toBe(live)
    expect(store.previewAnswers.tags).not.toBe(live.tags)
  })

  it('ignores a write that changes nothing', () => {
    const store = useWorkingFormStore()
    store.setPreviewAnswers({ name: 'ישראל', tags: ['דיור'] })
    const first = store.previewAnswers

    store.setPreviewAnswers({ name: 'ישראל', tags: ['דיור'] })

    // Same object identity ⇒ the PDF document computed never re-ran, so a
    // keystroke in an unrelated field cannot repaginate the whole form.
    expect(store.previewAnswers).toBe(first)
  })

  it('notices a real change', () => {
    const store = useWorkingFormStore()
    store.setPreviewAnswers({ name: 'ישראל' })
    const first = store.previewAnswers

    store.setPreviewAnswers({ name: 'ישראלי' })

    expect(store.previewAnswers).not.toBe(first)
    expect(store.previewAnswers.name).toBe('ישראלי')
  })

  it('notices a removed field even when the value is unchanged', () => {
    const store = useWorkingFormStore()
    store.setPreviewAnswers({ name: 'ישראל', city: 'חיפה' })

    store.setPreviewAnswers({ name: 'ישראל' })

    expect(store.previewAnswers).toEqual({ name: 'ישראל' })
  })

  it('notices a nested change inside a matrix answer', () => {
    const store = useWorkingFormStore()
    store.setPreviewAnswers({ grid: { 'שורה א': 'כן' } })

    store.setPreviewAnswers({ grid: { 'שורה א': 'לא' } })

    expect(store.previewAnswers.grid).toEqual({ 'שורה א': 'לא' })
  })

  it('counts only fields that are actually filled in', () => {
    const store = useWorkingFormStore()
    store.setPreviewAnswers({
      filled: 'ישראל',
      zero: 0,
      no: false,
      empty: '',
      nothing: null,
      undef: undefined,
      emptyList: [],
      list: ['דיור'],
      emptyMap: {},
      map: { 'שורה א': 'כן' },
    })

    // `0` and `false` are answers; blank strings, nulls and empty
    // collections are the respondent simply not having answered yet.
    expect(store.previewAnswerCount).toBe(5)
    expect(store.hasPreviewAnswers).toBe(true)
  })

  it('treats a non-object payload as no answers', () => {
    const store = useWorkingFormStore()
    store.setPreviewAnswers({ name: 'ישראל' })

    store.setPreviewAnswers(null)

    expect(store.previewAnswers).toEqual({})
    expect(store.hasPreviewAnswers).toBe(false)
  })

  it('survives an answer it cannot deep-clone', () => {
    // A self-referencing value used to overflow the stack in the cloner. It is
    // now cloned into a self-referencing copy; either way one pathological
    // field must not take the editor down mid-authoring.
    const store = useWorkingFormStore()
    const cyclic = { label: 'ישראל' }
    cyclic.self = cyclic

    expect(() => store.setPreviewAnswers({ ok: 'חיפה', weird: cyclic })).not.toThrow()
    expect(store.previewAnswers.ok).toBe('חיפה')
    expect(store.previewAnswers.weird.label).toBe('ישראל')
    expect(store.previewAnswers.weird.self).toBe(store.previewAnswers.weird)
  })

  it('clears on demand and is idempotent', () => {
    const store = useWorkingFormStore()
    store.setPreviewAnswers({ name: 'ישראל' })

    store.clearPreviewAnswers()
    expect(store.previewAnswers).toEqual({})

    const cleared = store.previewAnswers
    store.clearPreviewAnswers()
    expect(store.previewAnswers).toBe(cleared)
  })

  it('drops the fill when a different form is loaded', () => {
    const store = useWorkingFormStore()
    store.setPreviewAnswers({ name: 'ישראל' })

    store.set({ id: 9, title: 'טופס אחר', properties: [] })

    expect(store.previewAnswers).toEqual({})
  })

  it('keeps the fill across the in-place rehydration after a save', () => {
    // `FormEditor` re-sets the form with `preserveHistory: true` once a silent
    // save returns the server copy. That is the same form the author is looking
    // at, so blanking the PDF page underneath them would be a bug — and it
    // would happen in the middle of a download.
    const store = useWorkingFormStore()
    store.set({ id: 9, title: 'טופס', properties: [] })
    store.setPreviewAnswers({ name: 'ישראל' })

    store.set({ id: 9, title: 'טופס', properties: [], updated_at: '2026-08-03' }, { preserveHistory: true })

    expect(store.previewAnswers).toEqual({ name: 'ישראל' })
  })

  it('drops the fill on reset', () => {
    const store = useWorkingFormStore()
    store.setPreviewAnswers({ name: 'ישראל' })

    store.reset()

    expect(store.previewAnswers).toEqual({})
  })
})
