import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, reactive, ref } from 'vue'
import GoogleSheetsColumnRemoval from '../../components/open/integrations/components/GoogleSheetsColumnRemoval.vue'
import GoogleSheetsLayoutOptions from '../../components/open/integrations/components/GoogleSheetsLayoutOptions.vue'

const { state } = vi.hoisted(() => ({ state: { actions: {} as Record<string, any> } }))
mockNuxtImport('useFormIntegrations', () => () => ({
  sheetsColumnAction: (_formId: unknown, _integrationId: unknown, action: string) => state.actions[action],
}))

const stubs = {
  UButton: defineComponent({
    props: ['label', 'disabled', 'loading', 'to'],
    template: '<a v-if="to" :href="to">{{ label }}</a><button v-else type="button" :disabled="disabled || loading">{{ label }}</button>',
  }),
  UAlert: {
    props: ['title', 'description'],
    template: '<div role="status">{{ title }} {{ description }}<slot name="description" /></div>',
  },
  UModal: {
    props: ['open', 'title', 'description'],
    template: '<section v-if="open" role="dialog"><h2>{{ title }}</h2><p>{{ description }}</p><slot name="body" /><slot name="footer" /></section>',
  },
  UCheckbox: {
    name: 'UCheckbox',
    props: ['modelValue', 'disabled', 'label', 'ui'],
    emits: ['update:modelValue'],
    template: '<label><input type="checkbox" :checked="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.checked)" />{{ label }}</label>',
  },
  SelectInput: { props: ['disabled', 'options'], template: '<select :disabled="disabled" />' },
  ToggleSwitchInput: {
    props: ['disabled'],
    template: '<input data-testid="visibility-switch" type="checkbox" :disabled="disabled" />',
  },
}

const preflight = {
  spreadsheet_id: 'synthetic-only', sheet_id: 0, spreadsheet_name: 'קובץ לבדיקה בלבד', sheet_name: 'פריטים לבדיקה',
  technical: [{ id: 'ref', name: 'מזהה תגובה', letter: 'B' }, { id: 'item', name: 'מספר פריט', letter: 'C' }],
  confirmation: 'opaque-confirmation',
}
function saved(data: Record<string, unknown> = {}) {
  return {
    id: 51, form_id: 1, sheets_capabilities: { column_removal: true },
    data: { row_mode: 'items', item_header_style: 'field', show_technical_columns: false, ...data },
  }
}
function renderRemoval(integration = saved()) {
  return mount(GoogleSheetsColumnRemoval, { props: { formId: 1, integration }, global: { stubs } })
}

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, te: () => true }))
  for (const action of ['preflight', 'remove', 'recover', 'cancel', 'recheck']) {
    state.actions[action] = { isPending: ref(false), mutateAsync: vi.fn().mockResolvedValue({}) }
  }
  state.actions.preflight.mutateAsync.mockResolvedValue({ preflight })
  state.actions.remove.mutateAsync.mockResolvedValue({ form_integration: saved({
    technical_columns_removed: true, column_migration_state: 'completed', delivery_protocol: 2, layout_generation: 2,
  }) })
})
afterEach(() => vi.unstubAllGlobals())

describe('owner-initiated tracking-column removal', () => {
  it('separates checking from deletion and explains shared tabs with safe links to permitted connections', async () => {
    state.actions.preflight.mutateAsync.mockRejectedValue({ data: {
      code: 'shared_tab',
      sharing_connections: [{ id: 72, form_slug: 'another-form', form_title: 'Another form', status: 'inactive' }],
    } })
    const wrapper = renderRemoval()
    expect(wrapper.get('[data-testid="sheets-removal-options"]').attributes('open')).toBeUndefined()
    expect(wrapper.get('[data-testid="sheets-removal-preflight"]').text()).toBe('integrations.google_sheets.removal_check')
    await wrapper.get('[data-testid="sheets-removal-preflight"]').trigger('click')
    await flushPromises()
    const warning = wrapper.get('[data-testid="sheets-shared-tab-warning"]')
    expect(warning.text()).toContain('integrations.google_sheets.removal_shared_help')
    const link = warning.get('[data-testid="sheets-sharing-connection"]')
    expect(link.attributes('href')).toBe('/forms/another-form/show/integrations?integration=google_sheets&edit=72')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toBe('noopener noreferrer')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(state.actions.remove.mutateAsync).not.toHaveBeenCalled()
    expect(state.actions.cancel.mutateAsync).not.toHaveBeenCalled()

    state.actions.preflight.mutateAsync.mockResolvedValue({ preflight })
    await wrapper.get('[data-testid="sheets-removal-preflight"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="sheets-shared-tab-warning"]').exists()).toBe(false)
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('provides a useful private-connection fallback without inventing a management link', async () => {
    state.actions.preflight.mutateAsync.mockRejectedValue({ response: { _data: { code: 'shared_tab', sharing_connections: [] } } })
    const wrapper = renderRemoval()
    await wrapper.get('[data-testid="sheets-removal-preflight"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="sheets-shared-tab-warning"]').text()).toContain('integrations.google_sheets.removal_shared_private')
    expect(wrapper.find('[data-testid="sheets-sharing-connection"]').exists()).toBe(false)
    expect(state.actions.remove.mutateAsync).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('does not display a late sharing warning for a previously selected connection', async () => {
    let rejectPreflight: (error: unknown) => void = () => {}
    state.actions.preflight.mutateAsync.mockReturnValue(new Promise((_resolve, reject) => { rejectPreflight = reject }))
    const wrapper = renderRemoval()
    await wrapper.get('[data-testid="sheets-removal-preflight"]').trigger('click')
    await wrapper.setProps({ integration: { ...saved(), id: 52 } })
    rejectPreflight({ data: {
      code: 'shared_tab',
      sharing_connections: [{ id: 72, form_slug: 'previous-form', form_title: 'Previous form', status: 'active' }],
    } })
    await flushPromises()
    expect(wrapper.find('[data-testid="sheets-shared-tab-warning"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="sheets-sharing-connection"]').exists()).toBe(false)
    expect(state.actions.remove.mutateAsync).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('does nothing on mount and requires the actual destination, columns and formula acknowledgment', async () => {
    const wrapper = renderRemoval()
    expect(state.actions.preflight.mutateAsync).not.toHaveBeenCalled()
    expect(state.actions.remove.mutateAsync).not.toHaveBeenCalled()
    await wrapper.get('[data-testid="sheets-removal-preflight"]').trigger('click')
    await flushPromises()
    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain(preflight.spreadsheet_name)
    expect(dialog.text()).toContain(preflight.sheet_name)
    expect(dialog.text()).toContain('מזהה תגובה (B)')
    expect(dialog.text()).toContain('מספר פריט (C)')
    expect(dialog.text()).toContain('integrations.google_sheets.removal_formula_help')
    expect(wrapper.getComponent({ name: 'UCheckbox' }).props('ui')).toEqual({
      root: 'relative isolate min-h-11 items-center',
      base: 'relative z-10',
      wrapper: 'flex-1',
      label: "before:absolute before:inset-0 before:content-['']",
    })
    expect(wrapper.get('[data-testid="sheets-removal-confirm"]').attributes('disabled')).toBeDefined()
    expect(state.actions.remove.mutateAsync).not.toHaveBeenCalled()

    await dialog.get('input[type="checkbox"]').setValue(true)
    await wrapper.get('[data-testid="sheets-removal-confirm"]').trigger('click')
    await flushPromises()
    expect(state.actions.remove.mutateAsync).toHaveBeenCalledExactlyOnceWith({
      spreadsheet_id: 'synthetic-only', sheet_id: 0, confirmation: preflight.confirmation, acknowledge_formulas: true,
    })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('integrations.google_sheets.columns_removed')
    expect(wrapper.emitted('canonical')).toHaveLength(1)
    wrapper.unmount()
  })

  it('offers read-only recovery, never another delete button, after a lost HTTP response', async () => {
    state.actions.remove.mutateAsync.mockRejectedValue(new Error('Synthetic lost HTTP response'))
    const wrapper = renderRemoval()
    await wrapper.get('[data-testid="sheets-removal-preflight"]').trigger('click')
    await flushPromises()
    await wrapper.get('[role="dialog"] input').setValue(true)
    await wrapper.get('[data-testid="sheets-removal-confirm"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="sheets-removal-preflight"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="sheets-removal-confirm"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="sheets-removal-recover"]').exists()).toBe(true)
    state.actions.recover.mutateAsync.mockResolvedValue({ form_integration: saved({
      technical_columns_removed: true, column_migration_state: 'completed',
    }) })
    await wrapper.get('[data-testid="sheets-removal-recover"]').trigger('click')
    await flushPromises()
    expect(state.actions.remove.mutateAsync).toHaveBeenCalledOnce()
    expect(state.actions.recover.mutateAsync).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain('integrations.google_sheets.columns_removed')
    wrapper.unmount()
  })

  it('does not expose cancellation or a new deletion while the remote outcome is uncertain', () => {
    const wrapper = renderRemoval(saved({ column_migration_state: 'uncertain', column_migration_error: 'migration_marker_absent' }))
    expect(wrapper.find('[data-testid="sheets-removal-preflight"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('integrations.google_sheets.removal_cancel')
    expect(wrapper.text()).not.toContain('integrations.google_sheets.removal_prepare_again')
    expect(wrapper.text()).toContain('integrations.google_sheets.column_errors.migration_marker_absent')
    expect(wrapper.find('[data-testid="sheets-removal-recover"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('lets an owner cancel a deferred migration or explicitly preflight again, without automatic deletion', async () => {
    const wrapper = renderRemoval(saved({ column_migration_state: 'deferred', column_migration_error: 'legacy_delivery_unsettled' }))
    expect(wrapper.text()).toContain('integrations.google_sheets.removal_prepare_again')
    expect(wrapper.text()).toContain('integrations.google_sheets.deliveries_recheck')
    const cancel = wrapper.findAll('button').find(button => button.text() === 'integrations.google_sheets.removal_cancel')!
    state.actions.cancel.mutateAsync.mockResolvedValue({ form_integration: saved({ column_migration_state: null }) })
    await cancel.trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="sheets-removal-preflight"]').exists()).toBe(true)
    expect(state.actions.remove.mutateAsync).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('does not expose the destructive action before the server capability gate is enabled', () => {
    const wrapper = renderRemoval({ ...saved(), sheets_capabilities: { column_removal: false } })
    expect(wrapper.find('[data-testid="sheets-removal-preflight"]').exists()).toBe(false)
    expect(state.actions.preflight.mutateAsync).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('keeps a visibility switch for hidden columns, removes it only on canonical removal, and preserves unrelated drafts', async () => {
    const integrationData = reactive({
      status: 'inactive', logic: { or: [] },
      data: { row_mode: 'items', item_header_style: 'qualified', show_technical_columns: true },
    })
    const wrapper = mount(GoogleSheetsLayoutOptions, {
      props: { formId: 1, savedIntegration: saved(), integrationData },
      global: { stubs },
    })
    expect(wrapper.find('[data-testid="visibility-switch"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('integrations.google_sheets.columns_hidden')
    expect(state.actions.remove.mutateAsync).not.toHaveBeenCalled()
    await wrapper.get('[data-testid="sheets-removal-preflight"]').trigger('click')
    await flushPromises()
    await wrapper.get('[role="dialog"] input').setValue(true)
    await wrapper.get('[data-testid="sheets-removal-confirm"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="visibility-switch"]').exists()).toBe(false)
    expect(integrationData.status).toBe('inactive')
    expect(integrationData.logic).toEqual({ or: [] })
    expect(integrationData.data.item_header_style).toBe('qualified')
    expect(integrationData.data.show_technical_columns).toBe(true)
    expect(integrationData.data).toMatchObject({ technical_columns_removed: true, delivery_protocol: 2 })
    wrapper.unmount()
  })
})
