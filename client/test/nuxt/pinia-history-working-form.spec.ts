// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { PiniaHistory } from '~/plugins/pinia-history.js'
import { useForm } from '~/composables/useForm.js'
import { useWorkingFormStore } from '~/stores/working_form.js'
import { reconcileSavedFormData } from '~/lib/forms/createFlow.js'
import { reconcileAutoNumbering } from '~/lib/forms/auto-number-apply.js'

const settleHistory = async () => {
  await nextTick()
  await vi.advanceTimersByTimeAsync(301)
  await nextTick()
}

describe('working_form history', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    const pinia = createPinia()
    pinia.use(PiniaHistory)
    createApp({}).use(pinia)
    setActivePinia(pinia)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('restores business data into the existing vForm', async () => {
    const store = useWorkingFormStore()
    const form = useForm({ id: 98, slug: 'ewzwys', title: 'Original', properties: [] })
    store.set(form)

    form.title = 'Changed'
    await settleHistory()
    form.busy = true
    store.undo()
    await nextTick()

    expect(store.content).toBe(form)
    expect(typeof store.content.data).toBe('function')
    expect(store.content.title).toBe('Original')
    expect(store.content.busy).toBe(true)

    store.redo()
    await nextTick()

    expect(store.content).toBe(form)
    expect(store.content.title).toBe('Changed')
    expect(store.content.busy).toBe(true)
  })

  it('does not record vForm request state', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Original', properties: [] }))

    store.content.busy = true
    await settleHistory()

    expect(store.canUndo).toBe(false)
  })

  it('does not make server revisions undoable and keeps the latest revision through undo and redo', async () => {
    const store = useWorkingFormStore()
    const form = useForm({ id: 98, title: 'Original', properties: [], definition_revision: 1, etag: '"form-98-v1"' })
    store.set(form)
    form.definition_revision = 2
    form.etag = '"form-98-v2"'
    await settleHistory()
    expect(store.canUndo).toBe(false)
    expect(store.contentRevision).toBe(0)

    form.title = 'Local edit'
    await settleHistory()
    form.definition_revision = 3
    form.etag = '"form-98-v3"'
    await settleHistory()
    store.undo()
    await nextTick()
    expect(form.title).toBe('Original')
    expect(form.definition_revision).toBe(3)
    expect(form.etag).toBe('"form-98-v3"')
    store.redo()
    await nextTick()
    expect(form.title).toBe('Local edit')
    expect(form.definition_revision).toBe(3)
  })

  it('reconciles saved normalization without changing session, field focus references, or undo history', async () => {
    const store = useWorkingFormStore()
    const form = useForm({
      id: 98,
      title: 'Original',
      no_branding: false,
      properties: [{ id: 'name', type: 'text', name: 'Name' }],
    })
    store.set(form)
    form.no_branding = true
    await settleHistory()
    const submittedData = JSON.parse(JSON.stringify(form.data()))
    const sessionId = store.historySessionId
    const field = form.properties[0]
    const revision = store.contentRevision

    const reconciled = reconcileSavedFormData({
      submittedData,
      serverForm: { ...submittedData, no_branding: false },
      currentData: form.data(),
    })
    store.flushHistory()
    form.update(reconciled.updates)
    store.syncHistory()
    await settleHistory()

    expect(store.content).toBe(form)
    expect(store.historySessionId).toBe(sessionId)
    expect(form.properties[0]).toBe(field)
    expect(form.no_branding).toBe(false)
    expect(store.contentRevision).toBe(revision)
    store.undo()
    await nextTick()
    expect(form.no_branding).toBe(false)
  })

  it('keeps saved running-number formats through undo and redo of other edits', async () => {
    const store = useWorkingFormStore()
    const form = useForm({
      id: 98,
      title: 'Original',
      definition_revision: 1,
      etag: '"form-98-v1"',
      properties: [{ id: 'receipt', type: 'text', name: 'Receipt', generates_auto_increment_id: true, auto_increment_prefix: 'R-' }],
    })
    store.set(form)

    form.title = 'Edited before numbering'
    await settleHistory()
    reconcileAutoNumbering(form, 1, {
      form: { id: 98, definition_revision: 2, etag: '"form-98-v2"' },
      numbering: { fields: [{ id: 'receipt', prefix: '2027-', min_digits: 4 }] },
    }, store)
    await settleHistory()

    store.undo()
    await nextTick()
    expect(form.title).toBe('Original')
    expect(form.properties[0]).toMatchObject({ auto_increment_prefix: '2027-', auto_increment_min_digits: 4 })
    expect(form.definition_revision).toBe(2)

    store.redo()
    await nextTick()
    expect(form.title).toBe('Edited before numbering')
    expect(form.properties[0]).toMatchObject({ auto_increment_prefix: '2027-', auto_increment_min_digits: 4 })
  })

  it('undoes running-number formats normally before the form is first saved', async () => {
    const store = useWorkingFormStore()
    const form = useForm({ title: 'New', properties: [{ id: 'receipt', type: 'text', name: 'Receipt', generates_auto_increment_id: true }] })
    store.set(form)

    form.properties[0].auto_increment_prefix = '2027-'
    await settleHistory()
    store.undo()
    await nextTick()

    expect(Object.hasOwn(form.properties[0], 'auto_increment_prefix')).toBe(false)
  })

  it('clears a pending debounced snapshot', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Original', properties: [] }))
    store.content.title = 'Changed'
    await nextTick()

    store.clearHistory()
    await settleHistory()

    expect(store.canUndo).toBe(false)
  })

  it('flushes the latest pending edit before undo', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ id: 98, slug: 'ewzwys', title: 'A', properties: [] }))
    store.content.title = 'B'
    await settleHistory()
    store.content.title = 'C'
    await nextTick()

    expect(store.canUndo).toBe(true)
    store.undo()
    await nextTick()

    expect(store.content.title).toBe('B')
    store.redo()
    await nextTick()
    expect(store.content.title).toBe('C')
  })

  it('does not serialize or deep-traverse the form on the mutation path', async () => {
    let distantValueReads = 0
    const distantField = {
      id: 'distant',
      name: 'Distant',
      type: 'text',
    }
    Object.defineProperty(distantField, 'tracked_value', {
      enumerable: true,
      get() {
        distantValueReads += 1
        return 'unchanged'
      },
    })

    const store = useWorkingFormStore()
    const form = useForm({
      id: 98,
      slug: 'ewzwys',
      title: 'Original',
      properties: [distantField],
    })
    const dataSpy = vi.spyOn(form, 'data')
    store.set(form)
    dataSpy.mockClear()
    const readsBeforeEdit = distantValueReads

    form.title = 'Changed'
    expect(store.canUndo).toBe(true)
    await nextTick()

    expect(dataSpy).not.toHaveBeenCalled()
    expect(distantValueReads).toBe(readsBeforeEdit)
  })

  it('invalidates redo when a new edit is still pending', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ id: 98, slug: 'ewzwys', title: 'A', properties: [] }))
    store.content.title = 'B'
    await settleHistory()
    store.undo()
    await nextTick()
    expect(store.canRedo).toBe(true)

    store.content.title = 'C'
    await nextTick()
    expect(store.canRedo).toBe(false)
    store.redo()
    await nextTick()

    expect(store.content.title).toBe('C')
    expect(store.canRedo).toBe(false)
  })

  it('preserves pre-create undo history when the server assigns identity', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({
      slug: 'source-template',
      share_url: '/forms/source-template',
      title: 'Original',
      visibility: 'draft',
      properties: [],
    }))
    store.content.title = 'Changed before save'
    await nextTick()

    store.set(useForm({
      ...store.content.data(),
      id: 98,
      slug: 'ewzwys',
      share_url: '/forms/ewzwys',
    }), { preserveHistory: true })
    store.undo()
    await nextTick()

    expect(store.content.id).toBe(98)
    expect(store.content.slug).toBe('ewzwys')
    expect(store.content.share_url).toBe('/forms/ewzwys')
    expect(store.content.title).toBe('Original')
    expect(typeof store.content.data).toBe('function')
  })

  it('can undo an optional key added before first persistence', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ title: 'Original', properties: [] }))
    store.content.pdf_settings = { enabled: true }
    await settleHistory()

    store.set(useForm({
      ...store.content.data(),
      id: 98,
      slug: 'ewzwys',
    }), { preserveHistory: true })
    store.undo()
    await nextTick()

    expect(store.content.id).toBe(98)
    expect(store.content.slug).toBe('ewzwys')
    expect(store.content.pdf_settings).toBeUndefined()
  })

  it('preserves redo across first persistence', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ title: 'A', properties: [] }))
    store.content.title = 'B'
    await settleHistory()
    store.undo()
    await nextTick()
    expect(store.canRedo).toBe(true)

    store.set(useForm({
      ...store.content.data(),
      id: 98,
      slug: 'ewzwys',
    }), { preserveHistory: true })
    expect(store.canRedo).toBe(true)
    store.redo()
    await nextTick()

    expect(store.content.id).toBe(98)
    expect(store.content.slug).toBe('ewzwys')
    expect(store.content.title).toBe('B')
  })

  it('undoes and redoes added top-level fields', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Original', properties: [] }))
    store.content.pdf_settings = { enabled: true }
    await settleHistory()

    store.undo()
    await nextTick()
    expect(store.content.pdf_settings).toBeUndefined()

    store.redo()
    await nextTick()
    expect(store.content.pdf_settings).toEqual({ enabled: true })
  })

  it('undoes and redoes persisted slug edits without changing form identity', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ id: 98, slug: 'original', share_url: '/forms/original', properties: [] }))
    store.content.slug = 'changed'
    await settleHistory()

    store.undo()
    await nextTick()
    expect(store.content.id).toBe(98)
    expect(store.content.slug).toBe('original')

    store.redo()
    await nextTick()
    expect(store.content.id).toBe(98)
    expect(store.content.slug).toBe('changed')
  })

  it('changes the session id only for replacement sessions', () => {
    const store = useWorkingFormStore()
    store.set(useForm({ title: 'Draft A', properties: [] }))
    const createSessionId = store.historySessionId

    store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Draft A', properties: [] }), {
      preserveHistory: true,
    })
    expect(store.historySessionId).toBe(createSessionId)

    store.set(useForm({ id: 99, slug: 'other', title: 'Form B', properties: [] }))
    expect(store.historySessionId).not.toBe(createSessionId)
  })

  // `contentRevision` is what the editor autosave watches instead of running its
  // own `deep: true` watcher over `form.data()`. It must move for real content
  // edits (including undo/redo) and stay still for save-lifecycle churn,
  // otherwise saving would retrigger autosave in a loop.
  describe('contentRevision', () => {
    it('advances when tracked content actually changes', async () => {
      const store = useWorkingFormStore()
      store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Original', properties: [] }))
      const before = store.contentRevision

      store.content.title = 'Changed'
      await settleHistory()

      expect(store.contentRevision).toBeGreaterThan(before)
    })

    // The contract autosave relies on: a change anywhere in the form, however
    // deeply nested, must be observed. This is what the old `deep: true`
    // watcher guaranteed structurally.
    it('advances for deeply nested block edits', async () => {
      const store = useWorkingFormStore()
      store.set(useForm({
        id: 98,
        slug: 'ewzwys',
        title: 'Original',
        properties: [
          { id: 'a', name: 'First', type: 'text' },
          { id: 'b', name: 'Second', type: 'select', selectOptions: { options: [{ id: 1, name: 'One' }] } },
        ],
      }))

      const beforeName = store.contentRevision
      store.content.properties[1].name = 'Renamed'
      await settleHistory()
      expect(store.contentRevision).toBeGreaterThan(beforeName)

      const beforeOption = store.contentRevision
      store.content.properties[1].selectOptions.options[0].name = 'Uno'
      await settleHistory()
      expect(store.contentRevision).toBeGreaterThan(beforeOption)

      const beforePush = store.contentRevision
      store.content.properties.push({ id: 'c', name: 'Third', type: 'text' })
      await settleHistory()
      expect(store.contentRevision).toBeGreaterThan(beforePush)
    })

    it('captures a new nested object before and after dependency retracking', async () => {
      const store = useWorkingFormStore()
      store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Original', properties: [] }))
      const beforeAdd = store.contentRevision

      const block = { id: 'new', type: 'select', settings: { label: 'Initial' } }
      store.content.properties.push(block)
      const mutationRevisionAfterAdd = store.mutationRevision
      store.content.properties[0].settings.label = 'Before retrack'
      // The effect has not retracked the inserted object yet, so this nested
      // change is only guaranteed by the later confirmed content revision.
      expect(store.mutationRevision).toBe(mutationRevisionAfterAdd)
      await settleHistory()

      expect(store.contentRevision).toBeGreaterThan(beforeAdd)
      const afterFirstSnapshot = store.contentRevision

      store.content.properties[0].settings.label = 'After retrack'
      await settleHistory()

      expect(store.contentRevision).toBeGreaterThan(afterFirstSnapshot)
    })

    it('exposes an immediate mutation revision without tracking save state', async () => {
      const store = useWorkingFormStore()
      store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Original', properties: [] }))
      const beforeEdit = store.mutationRevision

      store.content.title = 'Changed'
      expect(store.mutationRevision).toBeGreaterThan(beforeEdit)

      const afterEdit = store.mutationRevision
      store.content.title = 'Changed again'
      expect(store.mutationRevision).toBeGreaterThan(afterEdit)

      const afterSecondEdit = store.mutationRevision
      store.isSaving = true
      await nextTick()
      expect(store.mutationRevision).toBe(afterSecondEdit)
    })

    it('does not advance for save-lifecycle state', async () => {
      const store = useWorkingFormStore()
      store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Original', properties: [] }))
      const before = store.contentRevision

      store.isSaving = true
      store.saveError = 'nope'
      store.lastSavedAt = Date.now()
      store.content.busy = true
      await settleHistory()

      expect(store.contentRevision).toBe(before)
    })

    it('does not advance when an edit is reverted before it commits', async () => {
      const store = useWorkingFormStore()
      store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Original', properties: [] }))
      const before = store.contentRevision

      store.content.title = 'Typo'
      await nextTick()
      store.content.title = 'Original'
      await settleHistory()

      expect(store.contentRevision).toBe(before)
    })

    it('advances for undo and redo so autosave persists the restored form', async () => {
      const store = useWorkingFormStore()
      store.set(useForm({ id: 98, slug: 'ewzwys', title: 'A', properties: [] }))
      store.content.title = 'B'
      await settleHistory()

      const afterEdit = store.contentRevision
      store.undo()
      await nextTick()
      expect(store.content.title).toBe('A')
      const afterUndo = store.contentRevision
      expect(afterUndo).toBeGreaterThan(afterEdit)

      store.redo()
      await nextTick()
      expect(store.content.title).toBe('B')
      expect(store.contentRevision).toBeGreaterThan(afterUndo)
    })

    it('does not advance when a different form is loaded', async () => {
      const store = useWorkingFormStore()
      store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Form A', properties: [] }))
      const before = store.contentRevision

      store.set(useForm({ id: 99, slug: 'other', title: 'Form B', properties: [] }))
      await settleHistory()

      expect(store.contentRevision).toBe(before)
    })
  })

  it('cannot restore history from another form', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Form A', properties: [] }))
    store.content.title = 'Changed A'
    await settleHistory()
    expect(store.canUndo).toBe(true)

    store.content = useForm({ id: 99, slug: 'other', title: 'Form B', properties: [] })
    store.undo()
    await nextTick()

    expect(store.content.id).toBe(99)
    expect(store.content.title).toBe('Form B')
    expect(typeof store.content.data).toBe('function')
    expect(store.canUndo).toBe(false)
  })

  it('cannot restore a plain form while content is empty', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Original', properties: [] }))
    store.content.title = 'Changed'
    await settleHistory()
    expect(store.canUndo).toBe(true)

    store.content = null
    store.undo()
    await nextTick()

    expect(store.content).toBe(null)
    expect(store.canUndo).toBe(false)
  })

  it('reset cancels pending history and keeps content empty', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Original', properties: [] }))
    store.content.title = 'Changed'
    await nextTick()

    store.reset()
    await settleHistory()

    expect(store.content).toBe(null)
    expect(store.canUndo).toBe(false)
    expect(store.canRedo).toBe(false)
  })

  it('cannot let an in-flight undo overwrite a replacement baseline', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Form A', properties: [] }))
    store.content.title = 'Changed A'
    await settleHistory()

    store.undo()
    store.set(useForm({ id: 99, slug: 'other', title: 'Form B', properties: [] }))
    await nextTick()
    store.content.title = 'Changed B'
    await settleHistory()
    store.undo()
    await nextTick()

    expect(store.content.id).toBe(99)
    expect(store.content.title).toBe('Form B')
    expect(typeof store.content.data).toBe('function')
  })

  it('starts a replacement form with empty history', async () => {
    const store = useWorkingFormStore()
    store.set(useForm({ id: 98, slug: 'ewzwys', title: 'Form A', properties: [] }))
    store.content.title = 'Changed A'
    await settleHistory()
    expect(store.canUndo).toBe(true)

    store.set(useForm({ id: 99, slug: 'other', title: 'Form B', properties: [] }))
    await settleHistory()

    expect(store.canUndo).toBe(false)
    expect(store.content.title).toBe('Form B')
  })
})