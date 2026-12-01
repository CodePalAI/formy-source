// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, watch } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { PiniaHistory } from '~/plugins/pinia-history.js'
import { useForm } from '~/composables/useForm.js'
import { useWorkingFormStore } from '~/stores/working_form.js'
import { useFormFieldSelection } from '~/composables/forms/useFormFieldSelection.js'
import { validateRepeaterDependencies } from '~/lib/forms/repeater-conditions.js'

const properties = [
  { id: 'source', type: 'text', name: 'Source', max_char_limit: 100 },
  { id: 'items', type: 'repeater', name: 'Items', repeater: { fields: [{ id: 'existing', type: 'text', name: 'Existing' }] } },
  { id: 'last', type: 'number', name: 'Last' },
]

let store: ReturnType<typeof useWorkingFormStore>
let stopSelection: () => void
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  const pinia = createPinia()
  pinia.use(PiniaHistory)
  createApp({}).use(pinia)
  setActivePinia(pinia)
  store = useWorkingFormStore()
  store.set(useForm({ title: 'Move test', properties: structuredClone(properties) }))
  stopSelection = useFormFieldSelection(store)
})
afterEach(() => {
  stopSelection()
  store.$dispose()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('atomic repeater store moves', () => {
  it('duplicates scoped conditions without retaining the original list identity', async () => {
    const group = {
      id: 'items', type: 'repeater', name: 'Items', repeater: {
        version: 2,
        fields: [
          { id: 'category', type: 'text', name: 'Category' },
          { id: 'amount', type: 'number', name: 'Amount' },
          { id: 'limit', type: 'number', name: 'Limit' },
          { id: 'report', type: 'computed', hidden: true, formula: '-{amount}' },
          {
            id: 'details', type: 'text', name: 'Details', show_when: {
              version: 1, conditions: {
                operatorIdentifier: 'and', children: [
                  {
                    identifier: 'category', value: {
                      property_meta: { id: 'category', type: 'text', scope: 'item', repeater_id: 'items' },
                      operator: 'equals', value: 'items',
                    },
                  },
                  {
                    operatorIdentifier: 'or', children: [
                      {
                        identifier: 'amount', value: {
                          property_meta: { id: 'amount', type: 'number', scope: 'item', repeater_id: 'items' },
                          operator: 'greater_than',
                          value: { field_ref: { id: 'limit', type: 'number', scope: 'item', repeater_id: 'items' } },
                        },
                      },
                      {
                        identifier: 'last', value: {
                          property_meta: { id: 'last', type: 'number', scope: 'form' },
                          operator: 'greater_than', value: 0,
                        },
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    }
    store.set(useForm({ title: 'Duplicate', properties: [group, properties[2]] }))
    expect(validateRepeaterDependencies(store.content.properties)).toEqual([])
    store.duplicateField(0)
    const duplicate = store.content.properties[1]
    expect(duplicate.id).not.toBe(group.id)
    expect(validateRepeaterDependencies(store.content.properties)).toEqual([])
    const conditions = duplicate.repeater.fields[4].show_when.conditions.children
    expect(conditions[0].value.property_meta.repeater_id).toBe(duplicate.id)
    expect(conditions[0].value.value).toBe('items')
    expect(conditions[1].children[0].value.property_meta.repeater_id).toBe(duplicate.id)
    expect(conditions[1].children[0].value.value.field_ref.repeater_id).toBe(duplicate.id)
    expect(conditions[1].children[1].value.property_meta).toEqual({ id: 'last', type: 'number', scope: 'form' })
    expect(duplicate.repeater.fields[3]).toEqual(group.repeater.fields[3])
    expect(store.content.properties[0]).toEqual(group)
    await vi.advanceTimersByTimeAsync(301)
    store.undo()
    await nextTick()
    expect(store.content.properties).toEqual([group, properties[2]])
    store.redo()
    await nextTick()
    expect(validateRepeaterDependencies(store.content.properties)).toEqual([])
    expect(store.content.properties[1].id).toBe(duplicate.id)
  })

  it('publishes one complete schema and one undo step including nested selection', async () => {
    store.openSettingsForField(0)
    const snapshots: number[] = []
    const stop = watch(() => store.content.properties, (fields) => {
      snapshots.push(fields.reduce((count, field) => count + (field.id === 'source' ? 1 : 0)
        + (field.repeater?.fields?.filter(child => child.id === 'source').length || 0), 0))
    }, { flush: 'sync' })
    const revision = store.contentRevision

    expect(store.moveFieldToRepeater('source', 'items').ok).toBe(true)
    expect(snapshots).toEqual([1])
    expect(store.contentRevision).toBe(revision + 1)
    expect(store.selectedFieldIndex).toBe(0)
    expect(store.selectedRepeaterChild).toEqual({ repeaterId: 'items', fieldId: 'source' })

    store.undo()
    await nextTick()
    expect(store.content.properties).toEqual(properties)
    expect(store.selectedFieldIndex).toBe(0)
    expect(store.selectedRepeaterChild).toBeNull()
    expect(store.showEditFieldSidebar).toBe(true)
    expect(store.canUndo).toBe(false)

    store.redo()
    await nextTick()
    expect(store.content.properties.map(field => field.id)).toEqual(['items', 'last'])
    expect(store.selectedRepeaterChild).toEqual({ repeaterId: 'items', fieldId: 'source' })
    expect(store.repeaterMoveNotice.kind).toBe('redone')
    stop()
  })

  it('does not fold an earlier edit or a subsequent edit into the move', async () => {
    store.content.title = 'Earlier edit'
    store.openSettingsForField(2)
    store.moveFieldToRepeater('source', 'items')
    store.content.title = 'Later edit'
    store.undo()
    await nextTick()
    expect(store.content.title).toBe('Earlier edit')
    expect(store.selectedRepeaterChild?.fieldId).toBe('source')
    store.undo()
    await nextTick()
    expect(store.content.title).toBe('Earlier edit')
    expect(store.content.properties).toEqual(properties)
    expect(store.selectedFieldIndex).toBe(2)
    expect(store.selectedRepeaterChild).toBeNull()
  })

  it('restores a closed inspector after undoing a drag-origin move', async () => {
    store.closeAllSidebars()
    store.moveFieldToRepeater('source', 'items')
    store.undo()
    await nextTick()
    expect(store.selectedFieldIndex).toBeNull()
    expect(store.showEditFieldSidebar).toBe(false)
    expect(store.selectedRepeaterChild).toBeNull()
  })

  it('rejects a failed or stale drop without changing data, selection, or history', () => {
    store.openSettingsForField(2)
    const before = JSON.parse(JSON.stringify(store.content.data()))
    expect(store.moveFieldToRepeater('missing', 'items').ok).toBe(false)
    expect(store.content.data()).toEqual(before)
    expect(store.selectedFieldIndex).toBe(2)
    expect(store.canUndo).toBe(false)

    store.beginExistingFieldDrag('source')
    store.endExistingFieldDrag()
    expect(store.content.data()).toEqual(before)
    expect(store.canUndo).toBe(false)
  })

  it('does not add a second copy for rapid repeated drops', () => {
    expect(store.moveFieldToRepeater('source', 'items').ok).toBe(true)
    expect(store.moveFieldToRepeater('source', 'items').ok).toBe(false)
    expect(store.content.properties[0].repeater.fields.filter(field => field.id === 'source')).toHaveLength(1)
    expect(store.content.properties.some(field => field.id === 'source')).toBe(false)
  })

  it('retains the attempted move on save failure and lets one undo restore it', async () => {
    store.openSettingsForField(0)
    store.moveFieldToRepeater('source', 'items')
    store.markSaveStarted()
    store.markSaveFailed('offline')
    expect(store.content.properties[0].repeater.fields.at(-1).id).toBe('source')
    store.undo()
    await nextTick()
    expect(store.content.properties).toEqual(properties)
    expect(store.saveError).toBe('offline')
    expect(store.isSaving).toBe(false)
  })

  it('can redo after saved undo added a historical child archive', async () => {
    store.moveFieldToRepeater('source', 'items')
    store.undo()
    await nextTick()
    store.content.properties[1].repeater.removed_fields = [structuredClone(properties[0])]
    store.syncHistory()
    store.redo()
    await nextTick()
    expect(store.content.properties.map(field => field.id)).toEqual(['items', 'last'])
    expect(store.content.properties[0].repeater.fields.at(-1).id).toBe('source')
    expect(store.selectedRepeaterChild?.fieldId).toBe('source')
  })

  it.each(['isSaving', 'publishInFlight', 'aiChatBusy'])('does not race %s', (flag) => {
    store[flag] = true
    const result = store.moveFieldToRepeater('source', 'items')
    expect(result.blockers[0].code).toBe('busy')
    expect(store.content.properties).toEqual(properties)
    expect(store.canUndo).toBe(false)
  })

  it('does not record opening nested settings or dragging as a form edit', async () => {
    store.openSettingsForRepeaterChild('items', 'existing')
    store.beginExistingFieldDrag('source')
    store.endExistingFieldDrag()
    await vi.advanceTimersByTimeAsync(301)
    expect(store.canUndo).toBe(false)
    expect(store.selectedRepeaterChild).toEqual({ repeaterId: 'items', fieldId: 'existing' })
  })
})
