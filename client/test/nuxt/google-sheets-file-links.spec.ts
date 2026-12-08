import { mount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick, reactive, ref } from 'vue'
import GoogleSheetsFileLinks from '../../components/open/integrations/components/GoogleSheetsFileLinks.vue'

const { state } = vi.hoisted(() => ({ state: {} as Record<string, any> }))
mockNuxtImport('useFormIntegrations', () => () => ({
  sheetsLinkOptions: () => ({
    data: state.inventory, isError: state.error, isFetching: state.fetching, refetch: state.refetch,
  }),
  sheetsColumnAction: () => ({ isPending: state.rechecking, mutateAsync: state.recheck }),
}))

const SelectStub = defineComponent({
  props: ['name', 'form', 'options', 'label', 'disabled', 'size'],
  template: `<label>{{ label }}
    <select :data-input="name" :disabled="disabled" :value="form.data[name.slice(5)]"
      @change="form.data[name.slice(5)] = $event.target.value">
      <option value="">Choose</option><option v-for="item in options" :key="item.value" :value="item.value">{{ item.name }}</option>
    </select>
  </label>`,
})
const stubs = {
  SelectInput: SelectStub,
  GoogleSheetsDeliveryProgress: { template: '<div data-test="progress-controls" />' },
  UAlert: { props: ['title', 'description'], template: '<div role="status">{{ title }} {{ description }}</div>' },
  UButton: {
    props: ['label', 'to', 'loading'],
    template: '<a v-if="to" :href="to">{{ label }}</a><button v-else :disabled="loading">{{ label }}</button>',
  },
}
const source = { id: 11, eligible: true, account_label: 'owner@example.test', folder_label: 'קבלות', folder_path: '2026' }
const form = { id: 7, slug: 'synthetic-form' }

function setup(data: Record<string, unknown> = {}, saved: Record<string, unknown> | null = null) {
  const integrationData = reactive({ data: { ...data }, logic: { untouched: true } })
  const wrapper = mount(GoogleSheetsFileLinks, {
    props: { form, integrationData, savedIntegration: saved }, global: { stubs },
  })
  return { wrapper, integrationData }
}

beforeEach(() => {
  state.inventory = ref({ available: true, sources: [source] })
  state.error = ref(false)
  state.fetching = ref(false)
  state.rechecking = ref(false)
  state.refetch = vi.fn().mockResolvedValue({})
  state.recheck = vi.fn().mockResolvedValue({ form_integration: { id: 5, data: { row_mode: 'submission' }, sheets_delivery_summary: {} } })
})

describe('Sheets owner attachment settings', () => {
  it('refreshes saved delivery status without overwriting unsaved link settings', async () => {
    const { wrapper, integrationData } = setup({
      attachment_link_mode: 'drive_folder', drive_integration_id: 11,
    }, {
      id: 5, status: 'active',
      data: { attachment_link_mode: 'drive_file', drive_integration_id: 11 },
      sheets_delivery_summary: { drive_waiting: 1 },
    })
    expect(wrapper.find('[data-test="progress-controls"]').exists()).toBe(true)
    await wrapper.setProps({ savedIntegration: {
      id: 5, status: 'active',
      data: { attachment_link_mode: 'drive_file', drive_integration_id: 11 },
      sheets_delivery_summary: {},
    } })
    expect(wrapper.find('[data-test="progress-controls"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="sheets-file-links-delivery"]').exists()).toBe(false)
    expect(integrationData.data.attachment_link_mode).toBe('drive_folder')
    expect(integrationData.logic).toEqual({ untouched: true })
    wrapper.unmount()
  })

  it('shows Formy as the default without making an unchanged draft dirty', () => {
    const { wrapper, integrationData } = setup()
    expect((wrapper.get('[data-input="data.attachment_link_mode"]').element as HTMLSelectElement).value).toBe('formy')
    expect(integrationData.data).toEqual({})
    expect(wrapper.find('[data-input="data.drive_integration_id"]').exists()).toBe(false)
  })

  it('does not advertise the capability when the deployment gate is closed', () => {
    state.inventory.value.available = false
    const { wrapper, integrationData } = setup()
    expect(wrapper.find('[data-testid="sheets-file-links"]').exists()).toBe(false)
    expect(integrationData.data).toEqual({})
  })

  it('binds the sole eligible source only after an explicit choice of Drive links', async () => {
    const { wrapper, integrationData } = setup()
    await wrapper.get('[data-input="data.attachment_link_mode"]').setValue('drive_file')
    expect(integrationData.data.drive_integration_id).toBe(11)
    expect(wrapper.text()).toContain('owner@example.test')
    expect(wrapper.text()).toContain('קבלות')
    expect(wrapper.get('[data-input="data.drive_integration_id"]').attributes('disabled')).toBeUndefined()
    expect(integrationData.logic).toEqual({ untouched: true })
  })

  it('requires an explicit choice when several sources are eligible', async () => {
    state.inventory.value.sources.push({ ...source, id: 12, folder_label: 'ארכיון' })
    const { wrapper, integrationData } = setup()
    await wrapper.get('[data-input="data.attachment_link_mode"]').setValue('drive_folder')
    expect(integrationData.data.drive_integration_id).toBeUndefined()
    expect(wrapper.find('[data-testid="sheets-drive-prerequisite"]').exists()).toBe(true)
    await wrapper.get('[data-input="data.drive_integration_id"]').setValue('12')
    expect(integrationData.data.drive_integration_id).toBe('12')
    expect(wrapper.find('[data-testid="sheets-drive-prerequisite"]').exists()).toBe(false)
  })

  it('never silently replaces a missing or copied source with the current sole source', async () => {
    const { wrapper, integrationData } = setup({ attachment_link_mode: 'drive_folder', drive_integration_id: 99 })
    await nextTick()
    expect(integrationData.data.drive_integration_id).toBe(99)
    expect(wrapper.find('[data-testid="sheets-drive-prerequisite"]').exists()).toBe(true)
    const copied = setup({ attachment_link_mode: 'drive_file', drive_integration_id: null, drive_source_needs_configuration: true })
    await nextTick()
    expect(copied.integrationData.data.drive_integration_id).toBeNull()
    expect(copied.integrationData.data.attachment_link_mode).toBe('drive_file')
  })

  it('offers actionable setup in a new tab and refreshes without discarding the draft', async () => {
    state.inventory.value.sources = []
    const { wrapper, integrationData } = setup({ attachment_link_mode: 'drive_folder' })
    const link = wrapper.get('[data-testid="sheets-manage-drive"]')
    expect(link.attributes('href')).toBe('/forms/synthetic-form/show/integrations')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.classes()).toContain('min-h-11')
    await wrapper.get('[data-testid="sheets-drive-refresh"]').trigger('click')
    expect(state.refetch).toHaveBeenCalledOnce()
    expect(integrationData.data.attachment_link_mode).toBe('drive_folder')
    expect(integrationData.logic).toEqual({ untouched: true })
  })

  it('keeps the stored mode visible while gates are closed without offering a different Drive mode', () => {
    state.inventory.value.available = false
    const { wrapper, integrationData } = setup({ attachment_link_mode: 'drive_folder', drive_integration_id: 11 })
    const modes = wrapper.findAll('[data-input="data.attachment_link_mode"] option').map(option => option.attributes('value'))
    expect(modes).toContain('drive_folder')
    expect(modes).not.toContain('drive_file')
    expect(integrationData.data.attachment_link_mode).toBe('drive_folder')
    expect(wrapper.get('[data-input="data.drive_integration_id"]').attributes('disabled')).toBeDefined()
  })

  it('does not conflate waiting with partial or failed Drive delivery', () => {
    const waiting = setup({ attachment_link_mode: 'drive_file', drive_integration_id: 11 }, { sheets_delivery_summary: { drive_waiting: 2 } })
    expect(waiting.wrapper.get('[data-testid="sheets-file-links-delivery"]').text()).toContain('file_links_waiting_title')
    const unavailable = setup({ attachment_link_mode: 'drive_file', drive_integration_id: 11 }, { sheets_delivery_summary: { drive_unavailable: 1 } })
    expect(unavailable.wrapper.get('[data-testid="sheets-file-links-delivery"]').text()).toContain('file_links_unavailable_title')
  })

  it('offers ordinary row connections a read-only receipt check without changing unsaved settings', async () => {
    const { wrapper, integrationData } = setup({ attachment_link_mode: 'drive_folder', drive_integration_id: 11 }, {
      id: 5, data: { row_mode: 'submission' }, sheets_delivery_summary: { uncertain: 1 },
    })
    await wrapper.get('[data-testid="sheets-file-links-recheck"]').trigger('click')
    await flushPromises()
    expect(state.recheck).toHaveBeenCalledWith({})
    expect(integrationData.data).toEqual({ attachment_link_mode: 'drive_folder', drive_integration_id: 11 })
    expect(wrapper.find('[data-testid="sheets-file-links-recheck"]').exists()).toBe(false)
  })

  it('retains the source and selection after an inventory failure', async () => {
    const { wrapper, integrationData } = setup({ attachment_link_mode: 'drive_file', drive_integration_id: 11 })
    state.error.value = true
    await nextTick()
    expect(wrapper.text()).toContain('file_links_load_error')
    expect(integrationData.data).toEqual({ attachment_link_mode: 'drive_file', drive_integration_id: 11 })
  })
})
