// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { useWorkingFormStore } from '~/stores/working_form'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { AUTO_NUMBER_TYPE, autoNumberBlockPreset } from '~/lib/forms/auto-number-block.js'

const openUpgrade = vi.fn()
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string) => key === 'billing.enabled'
    ? true
    : key === 'plans' ? FALLBACK_PLAN_MATRIX : false,
}))
vi.mock('~/composables/useAuthFlow', () => ({
  useIsAuthenticated: () => ({ isAuthenticated: ref(true) }),
}))

const workspace = (tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers) => ({
  id: 1, plan_tier: tier, ...FALLBACK_PLAN_MATRIX.tiers[tier],
})

beforeEach(() => {
  setActivePinia(createPinia())
  openUpgrade.mockReset()
})

describe('store-backed field plan enforcement', () => {
  it.each([
    ['files', 'lite'], ['password', 'lite'], ['repeater', 'basic'],
  ])('does not mutate editor state while upselling %s', (type, tier) => {
    const store = useWorkingFormStore()
    store.content = { title: 'Unsaved form', properties: [] }
    const reset = vi.spyOn(store, 'resetBlockForm')
    const change = vi.spyOn(store, 'setProperties')

    store.addBlock(type, null, true, workspace('free'))

    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ target_plan: tier }))
    expect(store.content.properties).toEqual([])
    expect(reset).not.toHaveBeenCalled()
    expect(change).not.toHaveBeenCalled()
  })

  it('uses the current paid workspace for a new draft with no saved entitlement metadata', () => {
    const store = useWorkingFormStore()
    store.content = { title: 'Unsaved form', properties: [] }
    const added = store.addBlock('files', null, false, workspace('lite'))
    expect(added.type).toBe('files')
    expect(store.content.properties).toHaveLength(1)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('prevents duplicate paid fields on downgrade without discarding the saved original', () => {
    const store = useWorkingFormStore()
    const field = { id: 'original', type: 'repeater', name: 'Line items', repeater: { fields: [] } }
    store.content = { title: 'Existing form', properties: [field] }
    const change = vi.spyOn(store, 'setProperties')
    store.duplicateField(0, workspace('free'))
    expect(store.content.properties).toEqual([field])
    expect(change).not.toHaveBeenCalled()
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'repeatable_groups' }))
  })

  it('allows paid field duplication with explicit workspace context', () => {
    const store = useWorkingFormStore()
    store.content = { title: 'Unsaved form', properties: [{ id: 'original', type: 'files', name: 'Upload' }] }
    vi.spyOn(store, 'openSettingsForField').mockImplementation(() => {})
    store.duplicateField(0, workspace('lite'))
    expect(store.content.properties).toHaveLength(2)
    expect(store.content.properties[1].id).not.toBe('original')
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('guards click, drag and duplicate insertion at the field quota while allowing layout', () => {
    const store = useWorkingFormStore()
    store.content = {
      title: 'Full form',
      properties: Array.from({ length: 30 }, (_, index) => ({ id: String(index), type: 'text' })),
    }
    store.addBlock('text', 2, false, workspace('free'))
    store.duplicateField(0, workspace('free'))
    expect(store.content.properties).toHaveLength(30)
    expect(openUpgrade).toHaveBeenCalledTimes(2)
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({ code: 'fields_per_form', target_plan: 'lite' }))

    store.addBlock('nf-divider', null, false, workspace('free'))
    expect(store.content.properties).toHaveLength(31)
    expect(openUpgrade).toHaveBeenCalledTimes(2)
  })

  it.each(['append', 'replace'])('rejects an entire AI %s before any paid field or editor-state mutation', operation => {
    const store = useWorkingFormStore()
    const original = { id: 'original', type: 'text', name: 'Keep me' }
    store.content = { title: 'Unsaved form', properties: [original] }
    const change = vi.spyOn(store, 'setProperties')
    const close = vi.spyOn(store, 'closeAllSidebars')
    const generated = [
      { id: 'free', type: 'email', name: 'Email' },
      { id: 'paid', type: 'files', name: 'Upload' },
    ]
    const result = operation === 'append'
      ? store.addGeneratedFields(generated, workspace('free'))
      : store.applyAiChatProperties(generated, workspace('free'))
    expect(result).toBe(false)
    expect(store.content.properties).toEqual([original])
    expect(change).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    expect(openUpgrade).toHaveBeenCalledOnce()
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'file_upload', target_plan: 'lite' }))
  })

  it.each(['append', 'replace'])('checks the aggregate AI %s field count rather than one field at a time', operation => {
    const store = useWorkingFormStore()
    const original = Array.from({ length: 29 }, (_, index) => ({ id: String(index), type: 'text' }))
    const generated = [{ id: 'new-1', type: 'text' }, { id: 'new-2', type: 'email' }]
    store.content = { title: 'Almost full', properties: original }
    const result = operation === 'append'
      ? store.addGeneratedFields(generated, workspace('free'))
      : store.applyAiChatProperties([...original, ...generated], workspace('free'))
    expect(result).toBe(false)
    expect(store.content.properties).toEqual(original)
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({
      code: 'fields_per_form', current: 31, limit: 30, target_plan: 'lite',
    }))
  })

  it('preserves AI edits to existing repeater IDs after downgrade but does not allow new ones', () => {
    const store = useWorkingFormStore()
    const field = { id: 'saved-group', type: 'repeater', name: 'Saved items', repeater: { fields: [] } }
    store.content = { id: 7, workspace_id: 1, properties: [field] }
    const previous = store.applyAiChatProperties([{ ...field, name: 'Renamed items' }], workspace('free'))
    expect(previous).toEqual([field])
    expect(store.content.properties[0].name).toBe('Renamed items')
    expect(openUpgrade).not.toHaveBeenCalled()
    expect(store.applyAiChatProperties([{ ...field, id: 'new-group' }], workspace('free'))).toBe(false)
    expect(store.content.properties[0].id).toBe('saved-group')
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'repeatable_groups' }))
  })

  it('gates a newly enabled paid capability on an existing free field', () => {
    const store = useWorkingFormStore()
    const field = { id: 'existing', type: 'text', name: 'Reference' }
    store.content = { properties: [field] }
    expect(store.applyAiChatProperties([{ ...field, generates_uuid: true }], workspace('free'))).toBe(false)
    expect(store.content.properties).toEqual([field])
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'generated_ids' }))
  })

  it('does not let an allowed base field mask a denied generated-ID capability', () => {
    const store = useWorkingFormStore()
    store.content = { properties: [] }
    const uploadOnly = {
      ...workspace('free'), features: { ...workspace('free').features, file_upload: true },
    }
    expect(store.addGeneratedFields([{ id: 'file', type: 'files', generates_uuid: true }], uploadOnly)).toBe(false)
    expect(store.content.properties).toEqual([])
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'generated_ids' }))
  })

  it('guards AI changes between paid ID modes while allowing removal after downgrade', () => {
    const store = useWorkingFormStore()
    const original = { id: 'reference', type: 'text', generates_uuid: true }
    store.content = { properties: [original] }
    expect(store.applyAiChatProperties([{
      ...original, generates_uuid: false, generates_auto_increment_id: true,
    }], workspace('free'))).toBe(false)
    expect(store.content.properties).toEqual([original])
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ code: 'generated_ids' }))
    openUpgrade.mockClear()
    expect(store.applyAiChatProperties([{ ...original, generates_uuid: false }], workspace('free'))).toEqual([original])
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('guards new option images without blocking free option edits or image-mode removal', () => {
    const store = useWorkingFormStore()
    const original = {
      id: 'choice', type: 'select', option_display_mode: 'images_only',
      select: { options: [{ name: 'Old label', image: '/saved.png' }] },
    }
    store.content = { properties: [original] }
    expect(store.applyAiChatProperties([{
      ...original, select: { options: [{ name: 'Old label', image: '/new.png' }] },
    }], workspace('free'))).toBe(false)
    expect(store.content.properties).toEqual([original])
    openUpgrade.mockClear()
    expect(store.applyAiChatProperties([{
      ...original, option_display_mode: 'text_only',
      select: { options: [{ name: 'New label', image: '/saved.png' }] },
    }], workspace('free'))).toEqual([original])
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('allows entitled AI batches and retains the previous-block undo contract', () => {
    const store = useWorkingFormStore()
    const original = { id: 'original', type: 'text' }
    const generated = { id: 'generated', type: 'files' }
    store.content = { title: 'Unsaved paid draft', properties: [original] }
    expect(store.addGeneratedFields([generated], workspace('lite'))).not.toBe(false)
    expect(store.content.properties).toContainEqual(generated)
    const before = JSON.parse(JSON.stringify(store.content.properties))
    expect(store.applyAiChatProperties([generated], workspace('lite'))).toEqual(before)
    expect(store.content.properties).toEqual([generated])
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})

describe('the palette\'s "מספר רץ" entry', () => {
  beforeEach(() => {
    useWorkingFormStore().registerBlockPreset(AUTO_NUMBER_TYPE, autoNumberBlockPreset)
  })

  it('has no preset for a real block type', () => {
    expect(useWorkingFormStore().blockPreset('text')).toBeNull()
    expect(useWorkingFormStore().blockPreset({ type: 'text' })).toBeNull()
  })

  it('upsells a plan without generated ids and adds nothing', () => {
    const store = useWorkingFormStore()
    store.content = { title: 'Unsaved form', properties: [] }
    store.addBlock('auto_number', null, true, workspace('free'))
    expect(openUpgrade).toHaveBeenCalledWith(expect.objectContaining({ feature: 'generated_ids', target_plan: 'lite' }))
    expect(store.content.properties).toEqual([])
    expect(store.settingsReveal).toBeNull()
  })

  it('adds the hidden numbered text field and asks for its numbering panel', () => {
    const store = useWorkingFormStore()
    store.content = { title: 'Unsaved form', properties: [{ id: 'name', type: 'text', name: 'שם' }] }
    const open = vi.spyOn(store, 'openSettingsForField').mockImplementation(() => {})
    const added = store.addBlock('auto_number', null, true, workspace('lite'))
    expect(added).toMatchObject({
      type: 'text',
      name: 'מספר רץ',
      hidden: true,
      generates_auto_increment_id: true,
      generates_uuid: false,
    })
    expect(store.content.properties).toHaveLength(2)
    expect(store.settingsReveal).toEqual({ fieldId: added.id, group: 'advanced' })
    expect(open).toHaveBeenCalled()
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})
