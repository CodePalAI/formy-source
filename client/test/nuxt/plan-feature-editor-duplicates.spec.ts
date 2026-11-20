// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, defineComponent, h, nextTick, ref, watch } from 'vue'
import type { PropType } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useWorkingFormStore } from '~/stores/working_form'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { translateWith } from '../support/i18n'

type EntryPoint = 'sidebar' | 'focused' | 'pdf'
type MenuItem = {
  label: string
  slot?: string
  kbds?: string[]
  disabled?: boolean
  onClick?: () => void
}

const workspaceFor = (tier: keyof typeof FALLBACK_PLAN_MATRIX.tiers, id = 1) => ({
  id,
  plan_tier: tier,
  features: { ...FALLBACK_PLAN_MATRIX.tiers[tier].features },
  limits: { ...FALLBACK_PLAN_MATRIX.tiers[tier].limits },
})
const workspace = ref(workspaceFor('free'))
const billingEnabled = ref(true)
const locale = ref<'en' | 'he'>('en')
const openUpgrade = vi.fn()
const registerShortcuts = vi.fn()
const wrappers: ReturnType<typeof mount>[] = []
const t = (key: string, params?: Record<string, unknown>) => translateWith(locale.value, key, params)
const originalScrollIntoView = Element.prototype.scrollIntoView

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (key: string, fallback = false) => (
    key === 'billing.enabled' ? billingEnabled.value : key === 'plans' ? FALLBACK_PLAN_MATRIX : fallback
  ),
  useFeatureFlagRef: (_key: string, fallback = false) => computed(() => fallback),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  openPlanLimitUpgrade: (...args: unknown[]) => openUpgrade(...args),
}))
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openSubscriptionModal: vi.fn() }),
}))
vi.mock('~/composables/useCrisp.js', () => ({
  useCrisp: () => ({ hideChat: vi.fn(), showChat: vi.fn() }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn() }),
}))
vi.mock('~/composables/useFormPdfDownload.js', () => ({
  useFormPdfDownload: () => ({ download: vi.fn() }),
}))
vi.mock('~/components/open/forms/OpenCompleteForm.vue', () => ({
  default: { name: 'OpenCompleteForm', template: '<div />' },
}))
vi.mock('~/components/open/forms/fields/components/FieldOptions.vue', () => ({
  default: { name: 'FieldOptions', template: '<div />' },
}))
vi.mock('~/components/open/forms/fields/components/BlockOptions.vue', () => ({
  default: { name: 'BlockOptions', template: '<div />' },
}))
vi.mock('~/components/open/forms/components/form-logic-components/FormBlockLogicEditor.vue', () => ({
  default: { name: 'FormBlockLogicEditor', template: '<div />' },
}))
vi.mock('~/components/open/forms/components/CustomFieldValidation.vue', () => ({
  default: { name: 'CustomFieldValidation', template: '<div />' },
}))
vi.mock('~/components/open/forms/fields/components/EmailFieldSubmissionCopySettings.vue', () => ({
  default: { name: 'EmailFieldSubmissionCopySettings', template: '<div />' },
}))
vi.mock('~/components/open/forms/components/form-components/PdfDocumentRenderer.vue', () => ({
  default: {
    name: 'PdfDocumentRenderer',
    props: ['selectedFieldId'],
    emits: ['action'],
    template: '<button type="button" data-duplicate-pdf @click="$emit(\'action\', { type: \'duplicate\', fieldId: selectedFieldId })">Duplicate</button>',
  },
}))

import FormFieldEdit from '../../components/open/forms/fields/FormFieldEdit.vue'
import FormEditorPreview from '../../components/open/forms/components/form-components/FormEditorPreview.vue'
import ProTag from '../../components/app/ProTag.vue'

const DropdownMenu = defineComponent({
  props: { items: { type: Array as PropType<MenuItem[][]>, default: () => [] } },
  setup(props, { slots }) {
    return () => h('div', [
      slots.default?.(),
      h('div', { role: 'menu' }, props.items.flat().map(item => h('button', {
        type: 'button',
        role: 'menuitem',
        'data-menu-item': item.slot,
        disabled: item.disabled,
        onClick: item.onClick,
      }, [
        slots[`${item.slot}-label`]?.({ item }) || item.label,
        item.kbds?.length ? h('kbd', item.kbds.join('+')) : null,
      ]))),
    ])
  },
})

function mountEntry(
  entry: EntryPoint,
  field: Record<string, unknown> = { id: 'original', type: 'files', name: 'Upload' },
  formValues: Record<string, unknown> = {},
) {
  const store = useWorkingFormStore()
  store.content = {
    title: 'Unsaved form',
    language: locale.value,
    presentation_style: entry === 'focused' ? 'focused' : 'classic',
    properties: [field],
    ...formValues,
  }
  store.selectedFieldIndex = 0
  store.setPreviewMode(entry === 'pdf' ? 'pdf' : 'web')
  const wrapper = mount(entry === 'sidebar' ? FormFieldEdit : FormEditorPreview, {
    attachTo: document.body,
    global: {
      mocks: { $t: t },
      stubs: {
        UDropdownMenu: DropdownMenu,
        UButton: {
          props: ['label', 'disabled'],
          template: '<button type="button" :disabled="disabled"><slot>{{ label }}</slot></button>',
        },
        UTooltip: { template: '<span><slot /></span>' },
        UModal: {
          props: ['open'],
          template: '<section v-if="open"><slot name="body" /><slot name="footer" /></section>',
        },
        UButtonGroup: { template: '<div><slot /></div>' },
        VTransition: { template: '<div><slot /></div>' },
        TrackClick: { template: '<div><slot /></div>' },
        OverlayScrollbarsComponent: { template: '<div><slot /></div>' },
        BlockTypeIcon: true,
        Icon: true,
        UIcon: true,
      },
    },
  })
  wrappers.push(wrapper)
  const change = vi.spyOn(store, 'setProperties')
  const duplicate = vi.spyOn(store, 'duplicateField')
  const openSettings = vi.spyOn(store, 'openSettingsForField')
  const activate = () => wrapper.get(entry === 'pdf'
    ? '[data-duplicate-pdf]'
    : '[data-menu-item="duplicate"]').trigger('click')
  return { wrapper, store, change, duplicate, openSettings, activate }
}

beforeEach(() => {
  setActivePinia(createPinia())
  workspace.value = workspaceFor('free')
  billingEnabled.value = true
  locale.value = 'en'
  openUpgrade.mockReset()
  registerShortcuts.mockReset()
  vi.stubGlobal('useI18n', () => ({ t, locale }))
  vi.stubGlobal('useWorkingFormStore', useWorkingFormStore)
  vi.stubGlobal('defineShortcuts', registerShortcuts)
  vi.stubGlobal('extractShortcuts', (items: MenuItem[][]) => Object.fromEntries(
    items.flat().filter(item => item.kbds?.length && item.onClick)
      .map(item => [item.kbds!.join('_'), item.onClick]),
  ))
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('matchMedia', () => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  Element.prototype.scrollIntoView = originalScrollIntoView
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe.each(['sidebar', 'focused', 'pdf'] as const)('%s duplicate workspace context', entry => {
  it.each(['missing', 'stale'] as const)('uses the live paid workspace with %s saved entitlements', async metadata => {
    workspace.value = workspaceFor('lite')
    const { store, duplicate, activate } = mountEntry(entry, undefined, metadata === 'stale'
      ? { workspace_id: 1, workspace: workspaceFor('free') }
      : {})
    const original = store.content.properties[0]
    await activate()
    expect(duplicate).toHaveBeenCalledWith(entry === 'sidebar' ? original : 0, workspace.value)
    expect(store.content.properties).toHaveLength(2)
    expect(store.content.properties[0].id).toBe('original')
    expect(store.content.properties[1]).toMatchObject({ type: 'files' })
    expect(store.content.properties[1].id).not.toBe('original')
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('reads refreshed entitlements when an already-open action is activated', async () => {
    const { wrapper, store, change, openSettings, activate } = mountEntry(entry, undefined, {
      workspace_id: 1, workspace: workspaceFor('lite'),
    })
    const initial = JSON.stringify(store.content)
    await activate()
    expect(JSON.stringify(store.content)).toBe(initial)
    expect(change).not.toHaveBeenCalled()
    expect(openSettings).not.toHaveBeenCalled()
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
      code: 'file_upload', target_plan: 'lite',
    }))
    workspace.value = workspaceFor('lite')
    openUpgrade.mockClear()
    await nextTick()
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    await activate()
    expect(store.content.properties).toHaveLength(2)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('does not borrow a different workspace plan to duplicate a locked field', async () => {
    workspace.value = workspaceFor('pro')
    const { store, change, activate } = mountEntry(entry, undefined, {
      workspace_id: 2, workspace: workspaceFor('free', 2),
    })
    await activate()
    expect(store.content.properties).toHaveLength(1)
    expect(change).not.toHaveBeenCalled()
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
      code: 'file_upload', target_plan: 'lite',
    }))
  })

  it('uses a foreign form entitlement instead of the current free workspace', async () => {
    const { store, activate } = mountEntry(entry, undefined, {
      workspace_id: 2, workspace: workspaceFor('lite', 2),
    })
    await activate()
    expect(store.content.properties).toHaveLength(2)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('keeps ordinary field duplication free', async () => {
    const { wrapper, store, activate } = mountEntry(entry, { id: 'original', type: 'text', name: 'Name' })
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    await activate()
    expect(store.content.properties).toHaveLength(2)
    expect(openUpgrade).not.toHaveBeenCalled()
  })

  it('does not impose plan gates when billing is disabled', async () => {
    billingEnabled.value = false
    const { wrapper, store, activate } = mountEntry(entry)
    expect(wrapper.findComponent(ProTag).exists()).toBe(false)
    await activate()
    expect(store.content.properties).toHaveLength(2)
    expect(openUpgrade).not.toHaveBeenCalled()
  })
})

describe.each(['sidebar', 'focused'] as const)('%s duplicate discovery', entry => {
  it.each(['en', 'he'] as const)('shows the localized minimum plan without nesting buttons in %s', async language => {
    locale.value = language
    const { wrapper, activate } = mountEntry(entry)
    const item = wrapper.get('[data-menu-item="duplicate"]')
    expect(item.text()).toContain(t('editor.field_panel.duplicate'))
    expect(item.text()).toContain(t('plan_limits.plan_labels.lite'))
    expect(item.attributes('disabled')).toBeUndefined()
    expect(item.find('button').exists()).toBe(false)
    expect(item.getComponent(ProTag).props()).toMatchObject({
      scenario: 'file_upload', plan: 'lite', allowed: false, interactive: false,
    })
    if (entry === 'sidebar') expect(item.get('kbd').text()).toBe('meta+d')
    await activate()
    expect(openUpgrade).toHaveBeenCalledOnce()
  })

  it('also badges numeric field quotas without inventing a boolean feature', async () => {
    const fields = Array.from({ length: 30 }, (_, index) => ({ id: String(index), type: 'text', name: 'Name' }))
    const { wrapper, store, activate } = mountEntry(entry, fields[0], { properties: fields })
    const tag = wrapper.get('[data-menu-item="duplicate"]').getComponent(ProTag)
    expect(tag.props('feature')).toBeNull()
    expect(tag.props('scenario')).toBe('fields_per_form')
    expect(tag.text()).toBe(t('plan_limits.plan_labels.lite'))
    await activate()
    expect(store.content.properties).toHaveLength(30)
    expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
      code: 'fields_per_form', current: 31, limit: 30, target_plan: 'lite',
    }))
  })
})

it.each(['sidebar', 'pdf'] as const)('requests pricing before duplicating a grandfathered repeater from %s', async entry => {
  const field = {
    id: 'original',
    type: 'repeater',
    name: 'Saved items',
    repeater: { fields: [{ id: 'amount', type: 'number', name: 'Amount' }] },
  }
  const { store, change, openSettings, activate } = mountEntry(entry, field, { id: 7, workspace_id: 1 })
  const initial = JSON.stringify(store.content)
  const writes: string[] = []
  const stop = watch(() => store.content, value => writes.push(JSON.stringify(value)), { deep: true, flush: 'sync' })
  await activate()
  expect(JSON.stringify(store.content)).toBe(initial)
  expect(writes).toEqual([])
  expect(change).not.toHaveBeenCalled()
  expect(openSettings).not.toHaveBeenCalled()
  expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({
    code: 'repeatable_groups', target_plan: 'basic',
  }))
  stop()
})

it('keeps the keyboard duplicate callback bound to the live workspace and selected field', async () => {
  const { store, duplicate } = mountEntry('sidebar', undefined, {
    properties: [
      { id: 'plain', type: 'text', name: 'Name' },
      { id: 'upload', type: 'files', name: 'Upload' },
    ],
  })
  const shortcut = registerShortcuts.mock.calls[0][0].meta_d
  store.selectedFieldIndex = 1
  await nextTick()
  shortcut()
  expect(store.content.properties).toHaveLength(2)
  expect(openUpgrade).toHaveBeenLastCalledWith(expect.objectContaining({ code: 'file_upload' }))
  workspace.value = workspaceFor('lite')
  const selected = store.content.properties[1]
  openUpgrade.mockClear()
  shortcut()
  expect(duplicate).toHaveBeenLastCalledWith(selected, workspace.value)
  expect(store.content.properties).toHaveLength(3)
  expect(store.content.properties[2].type).toBe('files')
  expect(openUpgrade).not.toHaveBeenCalled()
})
