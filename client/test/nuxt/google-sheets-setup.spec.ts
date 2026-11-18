import { mount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, nextTick, reactive, ref, toRaw } from 'vue'
import GoogleSheetsIntegration from '../../components/open/integrations/GoogleSheetsIntegration.vue'
import GoogleSheetsIntegrationActions from '../../components/open/integrations/components/GoogleSheetsIntegrationActions.vue'

const { state, invalidate } = vi.hoisted(() => ({
  state: {} as Record<string, any>,
  invalidate: vi.fn(),
}))

vi.mock('../../composables/query/forms/useGoogleSheetsDestinations.js', () => ({
  useGoogleSheetsDestinations: () => ({
    spreadsheets: () => ({
      data: state.spreadsheets,
      isError: state.failed,
      isFetching: state.fetching,
      refetch: state.refetch,
      picker: state.picker,
    }),
    tabs: () => ({
      data: state.tabs,
      isError: state.tabsFailed,
      isFetching: state.tabsFetching,
      refetch: state.refetchTabs,
    }),
  }),
}))
mockNuxtImport('useOAuth', () => () => ({
  providers: () => ({
    data: state.providers, isError: state.providersFailed,
    isFetching: state.providersFetching, refetch: state.refetchProviders,
  }),
  connect: (...args: unknown[]) => state.connect(...args),
}))
mockNuxtImport('useFormIntegrations', () => () => ({
  list: () => ({
    data: ref([]),
    isFetching: state.setupFetching,
    isError: state.setupFailed,
    refetch: state.refreshSetup,
  }),
  invalidateIntegrations: invalidate,
  sheetsColumnAction: () => ({ isPending: ref(false), mutateAsync: vi.fn().mockResolvedValue({}) }),
  sheetsLinkOptions: () => ({
    data: ref({ available: false, sources: [] }), isError: ref(false), isFetching: ref(false), refetch: vi.fn(),
  }),
}))
mockNuxtImport('useFeatureFlagRef', () => () => ref(true))
mockNuxtImport('useGoogleSheetsPicker', () => () => ({
  choose: (...args: unknown[]) => state.chooseFile(...args),
  phase: state.pickerPhase, error: state.pickerError, dialogOpen: state.pickerOpen, cancel: vi.fn(),
}))

const SelectStub = defineComponent({
  props: ['name', 'form', 'options', 'modelValue'],
  emits: ['update:modelValue'],
  methods: {
    choose(event: Event) {
      const value = (event.target as HTMLSelectElement).value
      if (this.form && this.name.startsWith('data.')) this.form.data[this.name.slice(5)] = value
      else this.$emit('update:modelValue', value)
    },
  },
  template: `<select :data-input="name" @change="choose">
    <option v-for="option in options" :key="option.value" :value="option.value">{{ option.name }}</option>
  </select>`,
})
const ToggleStub = defineComponent({
  props: ['name', 'form'],
  template: `<input type="checkbox" :data-input="name"
    :checked="form?.data?.show_technical_columns"
    @change="form.data.show_technical_columns = $event.target.checked" />`,
})
const stubs = {
  IntegrationWrapper: { template: '<div><slot /></div>' },
  GoogleAccountPicker: { template: '<div />' },
  FlatSelectInput: SelectStub,
  SelectInput: SelectStub,
  TextInput: {
    props: ['name', 'form'],
    emits: ['input-filled'],
    template: `<div><input :data-input="name" :value="form[name]"
      @input="form[name] = $event.target.value"
      @keydown.enter.prevent="$emit('input-filled')" />
      <p v-if="form.errors.has(name)" role="alert">{{ form.errors.get(name) }}</p></div>`,
  },
  ToggleSwitchInput: ToggleStub,
  InputHelp: { template: '<div><slot /></div>' },
  UAlert: {
    props: ['title', 'description'],
    template: '<div data-test="alert">{{ title }} {{ description }}<slot name="actions" /></div>',
  },
  UButton: {
    props: ['to', 'label', 'loading'],
    template: '<a v-if="to" :href="to">{{ label }}</a><button v-else :disabled="loading">{{ label }}</button>',
  },
  USkeleton: { template: '<div />' },
  UModal: true,
  UCheckbox: true,
}
const form = {
  id: 1,
  slug: 'synthetic-form',
  properties: [
    { id: 'supplier', type: 'text', name: 'ספק' },
    { id: 'lines', type: 'repeater', name: 'רשימת פריטים', repeater: { fields: [
      { id: 'category', type: 'text', name: 'קטגוריה' },
      { id: 'amount', type: 'number', name: 'סכום' },
    ] } },
  ],
}

function mountSetup(data: Record<string, any> = {}, id: number | null = null, saved: Record<string, any> | null = null) {
  const integrationData = reactive({ oauth_id: 9, status: 'active', logic: null as Record<string, unknown> | null, data: { ...data } })
  const wrapper = mount(GoogleSheetsIntegration, {
    props: { integration: {}, form, integrationData, formIntegrationId: id, formIntegration: saved },
    global: { stubs },
  })
  return { wrapper, integrationData }
}

beforeEach(() => {
  state.spreadsheets = ref([{ spreadsheet_id: 'file', form_titles: ['Form'] }])
  state.picker = ref({ available: true })
  state.pickerPhase = ref(null)
  state.pickerError = ref(null)
  state.pickerOpen = ref(false)
  state.chooseFile = vi.fn().mockResolvedValue(null)
  state.failed = ref(false)
  state.fetching = ref(false)
  state.refetch = vi.fn()
  state.tabs = ref({ sheets: [{ id: 0, name: 'First' }, { id: 7, name: 'Selected' }] })
  state.tabsFailed = ref(false)
  state.tabsFetching = ref(false)
  state.refetchTabs = vi.fn()
  state.setupFetching = ref(false)
  state.setupFailed = ref(false)
  state.refreshSetup = vi.fn()
  state.providers = ref([{ id: 9, provider: 'google', email: 'owner@example.test' }])
  state.providersFailed = ref(false)
  state.providersFetching = ref(false)
  state.refetchProviders = vi.fn()
  state.connect = vi.fn().mockResolvedValue(undefined)
  invalidate.mockClear()
})
afterEach(() => vi.useRealTimers())

describe('Sheets setup choices', () => {
  it('keeps new-file setup usable even if the existing-file directory cannot load', () => {
    state.spreadsheets.value = undefined
    state.failed.value = true
    const { wrapper } = mountSetup()
    expect(wrapper.get('[data-input="data.mode"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="sheets-save-summary"]').text()).toContain('new_file_summary')
    expect(wrapper.vm.guardSave()).toBe(true)
    wrapper.unmount()
  })

  it('offers native browsing with no existing files and explains an unconfigured fallback', async () => {
    state.spreadsheets.value = []
    const { wrapper } = mountSetup({ mode: 'existing' })
    expect(wrapper.get('[data-testid="sheets-browse-google"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="sheets-no-files"]').text()).toContain('no_files_browse')
    expect(wrapper.vm.guardSave()).toBe(false)
    await nextTick()
    expect(wrapper.get('[role="alert"]').text()).toContain('choose_file')
    state.picker.value = { available: false, reason: 'not_configured' }
    await nextTick()
    expect(wrapper.find('[data-testid="sheets-browse-google"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('picker_unconfigured_help')
    expect(wrapper.text()).toContain('no_files_create')
    wrapper.unmount()
  })

  it('accepts a verified picker selection and preserves the previous file on cancel', async () => {
    const { wrapper, integrationData } = mountSetup({ mode: 'existing', spreadsheet_id: 'file' })
    state.spreadsheets.value.push({ spreadsheet_id: 'picked', spreadsheet_name: 'Picked file' })
    state.chooseFile.mockResolvedValueOnce('picked')
    await wrapper.get('[data-testid="sheets-browse-google"]').trigger('click')
    await flushPromises()
    expect(integrationData.data.spreadsheet_id).toBe('picked')
    expect(wrapper.vm.guardSave()).toBe(true)
    await wrapper.get('[data-testid="sheets-browse-google"]').trigger('click')
    await flushPromises()
    expect(integrationData.data.spreadsheet_id).toBe('picked')
    expect(wrapper.find('details input[data-input="url"]').exists()).toBe(true)
    expect(wrapper.get('details:has(input[data-input="url"])').attributes('open')).toBeUndefined()
    wrapper.unmount()
  })

  it('guards saving while a selection is pending or the selected tab disappeared', async () => {
    const { wrapper } = mountSetup({ mode: 'existing', spreadsheet_id: 'file', sheet_id: 7 })
    state.pickerPhase.value = 'checking'
    expect(wrapper.vm.guardSave()).toBe(false)
    await nextTick()
    expect(wrapper.get('[role="alert"]').text()).toContain('wait_for_picker')
    state.pickerPhase.value = null
    state.tabs.value = { sheets: [{ id: 0, name: 'First' }] }
    expect(wrapper.vm.guardSave()).toBe(false)
    await nextTick()
    expect(wrapper.get('[role="alert"]').text()).toContain('verify_tab')
    wrapper.unmount()
  })

  it('keeps raw setup failures in closed inert technical details', () => {
    const reason = '{"error":{"code":404,"message":"<img src=x onerror=alert(1)>"}}'
    const { wrapper } = mountSetup({ setup_status: 'failed', setup_error: reason }, 51)
    const details = wrapper.get('[data-testid="sheets-setup-error-details"]')
    expect(details.attributes('open')).toBeUndefined()
    expect(details.get('pre').text()).toBe(reason)
    expect(details.get('pre').attributes('dir')).toBe('ltr')
    expect(details.find('img').exists()).toBe(false)
    expect(wrapper.findAll('[data-test="alert"]').some(alert => alert.text().includes('setup_file_unavailable'))).toBe(true)
    wrapper.unmount()
  })

  it('selects the exact file among identical names without creating anything or adopting the link tab', async () => {
    state.spreadsheets.value = [
      { spreadsheet_id: 'older-file', spreadsheet_name: 'Invoices', form_titles: ['Invoices'] },
      { spreadsheet_id: 'exact-file', spreadsheet_name: 'Invoices', form_titles: ['Invoices'] },
    ]
    const { wrapper, integrationData } = mountSetup({
      mode: 'existing', spreadsheet_id: 'older-file', sheet_id: 7,
      row_mode: 'items', repeater_field_id: 'lines',
    })
    await wrapper.get('[data-input="url"]').setValue('https://docs.google.com/spreadsheets/d/exact-file/edit#gid=123')
    expect(integrationData.data.spreadsheet_id).toBe('older-file')
    await wrapper.get('[data-testid="sheets-select-by-link"]').trigger('click')
    expect(integrationData.data.spreadsheet_id).toBe('exact-file')
    expect(integrationData.data.sheet_id).toBeNull()
    expect(wrapper.findAll('[role="status"]').some(status => status.text().includes('spreadsheet_link_selected'))).toBe(true)
    expect(integrationData.status).toBe('active')
    expect(invalidate).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each([
    ['not a link', 'spreadsheet_link_invalid'],
    ['https://docs.google.com/spreadsheets/d/unavailable/edit', 'spreadsheet_link_unavailable'],
  ])('shows an actionable error without changing the selection for %s', async (url, error) => {
    const { wrapper, integrationData } = mountSetup({ mode: 'existing', spreadsheet_id: 'file' })
    await wrapper.get('[data-input="url"]').setValue(url)
    await wrapper.get('[data-testid="sheets-select-by-link"]').trigger('click')
    expect(wrapper.get('[role="alert"]').text()).toContain(error)
    expect(integrationData.data.spreadsheet_id).toBe('file')
    expect(wrapper.find('details:has([data-input="url"]) [role="status"]').exists()).toBe(false)
    await wrapper.get('[data-input="url"]').setValue('https://docs.google.com/spreadsheets/d/file/edit')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    await wrapper.get('[data-input="url"]').trigger('keydown.enter')
    expect(wrapper.get('details:has([data-input="url"]) [role="status"]').text()).toContain('spreadsheet_link_selected')
    wrapper.unmount()
  })

  it('clears link lookup on account changes and rechecks the refreshed directory at selection time', async () => {
    const { wrapper, integrationData } = mountSetup({ mode: 'existing' })
    await wrapper.get('[data-input="url"]').setValue('https://docs.google.com/spreadsheets/d/file/edit')
    state.spreadsheets.value = []
    await nextTick()
    await wrapper.get('[data-testid="sheets-select-by-link"]').trigger('click')
    expect(wrapper.get('[role="alert"]').text()).toContain('spreadsheet_link_unavailable')
    expect(integrationData.data.spreadsheet_id).toBeFalsy()
    integrationData.oauth_id = 11
    await nextTick()
    expect((wrapper.get('[data-input="url"]').element as HTMLInputElement).value).toBe('')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="sheets-select-by-link"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it.each(['active', 'inactive'])('links directly to a new setup without changing a %s connection or its open draft', (status) => {
    const saved = {
      id: 51, status, oauth_id: 9,
      data: { spreadsheet_id: 'old-file', sheet_id: 0, setup_status: 'ready', row_mode: 'items', repeater_field_id: 'lines' },
    }
    const { wrapper, integrationData } = mountSetup({ ...saved.data, item_header_style: 'qualified' }, 51, saved)
    const before = JSON.stringify(integrationData)
    const link = wrapper.get('[data-testid="sheets-new-connection"]')
    expect(link.attributes('href')).toBe('/forms/synthetic-form/show/integrations?integration=google_sheets')
    expect(link.attributes('href')).not.toContain('edit=')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toBe('noopener noreferrer')
    expect(wrapper.text()).toContain('integrations.google_sheets.locked_help')
    expect(wrapper.text().includes('integrations.google_sheets.new_connection_pause_help')).toBe(status === 'active')
    expect(JSON.stringify(integrationData)).toBe(before)
    expect(saved.status).toBe(status)
    wrapper.unmount()
  })

  it('allows only a server-approved unconfigured copy to choose its new destination while keeping its link mode', () => {
    const data = {
      mode: 'new', row_mode: 'items', repeater_field_id: 'lines',
      attachment_link_mode: 'drive_folder', drive_integration_id: null,
      drive_source_needs_configuration: true, setup_status: 'failed',
    }
    const { wrapper, integrationData } = mountSetup(data, 51, {
      id: 51, oauth_id: null, data,
      sheets_capabilities: { configure_copy: true, drive_links: true },
    })
    expect(wrapper.find('[data-testid="sheets-copy-setup"]').exists()).toBe(true)
    expect(wrapper.find('[data-input="data.row_mode"]').exists()).toBe(true)
    expect(integrationData.data.attachment_link_mode).toBe('drive_folder')
    expect(integrationData.data.drive_integration_id).toBeNull()
    wrapper.unmount()

    const locked = mountSetup(data, 51, { id: 51, oauth_id: 9, data })
    expect(locked.wrapper.find('[data-testid="sheets-copy-setup"]').exists()).toBe(false)
    expect(locked.wrapper.find('[data-input="data.row_mode"]').exists()).toBe(false)
  })

  it('keeps a saved removed-column preview stable and its destination action available without breakpoint hiding', () => {
    const data = {
      setup_status: 'ready', spreadsheet_id: 'synthetic-only', sheet_id: 0,
      spreadsheet_name: 'קובץ לבדיקה', sheet_name: 'פריטים לבדיקה',
      url: 'https://docs.google.com/spreadsheets/d/synthetic-only/edit',
      row_mode: 'items', repeater_field_id: 'lines', item_header_style: 'field',
      technical_columns_removed: true, show_technical_columns: true,
    }
    const { wrapper } = mountSetup(data, 51, { id: 51, oauth_id: 9, data })
    const preview = wrapper.get('[data-testid="sheets-removed-preview"]')
    expect(preview.findAll('th').map(cell => cell.text())).toContain('סכום')
    expect(preview.text()).not.toContain('integrations.google_sheets.row_preview_response_ref')
    expect(preview.text()).not.toContain('integrations.google_sheets.row_preview_item_number')
    expect(wrapper.find('[data-input="data.show_technical_columns"]').exists()).toBe(false)
    const open = wrapper.get('[data-testid="sheets-open-destination"]')
    expect(open.attributes('href')).toContain('#gid=0')
    expect(open.classes()).toContain('min-h-11')
    expect(open.classes().some(value => value.includes('hidden'))).toBe(false)
    expect(wrapper.text()).toContain(data.spreadsheet_name)
    expect(wrapper.text()).toContain(data.sheet_name)
    wrapper.unmount()
  })

  it('retries a saved account lookup without mistaking an outage for a colleague-owned account', async () => {
    state.providers.value = undefined
    state.providersFailed.value = true
    const data = { setup_status: 'failed', spreadsheet_id: 'original', sheet_id: 0 }
    const { wrapper, integrationData } = mountSetup(data, 51, {
      id: 51, oauth_id: '9', provider: { email: 'owner@example.test' }, data,
    })
    const draft = JSON.parse(JSON.stringify(integrationData))
    expect(wrapper.text()).not.toContain('integrations.google_sheets.reconnect_owner_help')
    const retry = wrapper.get('[data-testid="sheets-accounts-retry"]')
    await retry.trigger('click')
    expect(state.refetchProviders).toHaveBeenCalledOnce()
    state.providersFetching.value = true
    await nextTick()
    expect(retry.attributes('disabled')).toBeDefined()
    state.providers.value = [{ id: 9, provider: 'google', email: 'owner@example.test' }]
    state.providersFailed.value = false
    state.providersFetching.value = false
    await nextTick()
    expect(wrapper.find('[data-testid="sheets-reconnect-account"]').exists()).toBe(true)
    expect(integrationData).toEqual(draft)
    wrapper.unmount()
  })

  it('reconnects the saved account in a popup without replacing its destination or draft', async () => {
    let finish!: () => void
    state.connect.mockReturnValue(new Promise<void>(resolve => { finish = resolve }))
    const data = {
      setup_status: 'failed', spreadsheet_id: 'original', sheet_id: 0,
      url: 'https://docs.google.com/spreadsheets/d/original/edit',
      row_mode: 'items', repeater_field_id: 'lines',
      item_header_style: 'field', show_technical_columns: false,
    }
    const { wrapper, integrationData } = mountSetup(data, 51, {
      id: 51, oauth_id: '9', provider: { email: 'owner@example.test' }, data,
    })
    integrationData.status = 'inactive'
    const draft = JSON.parse(JSON.stringify(integrationData))
    const reconnect = wrapper.get('[data-testid="sheets-reconnect-account"]')
    await reconnect.trigger('click')
    expect(state.connect).toHaveBeenCalledExactlyOnceWith('google', true, true, true)
    expect(reconnect.attributes('disabled')).toBeDefined()

    state.providers.value = [{ id: 10, provider: 'google', email: 'another@example.test' }]
    finish()
    await flushPromises()
    expect(integrationData).toEqual(draft)
    expect(wrapper.find('[data-testid="sheets-reconnect-account"]').exists()).toBe(false)
    expect(wrapper.get('a').attributes('href')).toContain('/original/edit#gid=0')
    wrapper.unmount()
  })

  it.each(['77', null])('does not reconnect or replace a missing or colleague-owned account (%s)', (oauthId) => {
    const data = { setup_status: 'ready', spreadsheet_id: 'shared', sheet_id: 0, column_mapping: [] }
    const { wrapper, integrationData } = mountSetup(data, 51, {
      id: 51, oauth_id: oauthId, provider: { email: 'colleague@example.test' },
      last_event: { status: 'error' }, data,
    })
    expect(wrapper.find('[data-testid="sheets-reconnect-account"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('integrations.google_sheets.reconnect_owner_help')
    expect(integrationData.oauth_id).toBe(9)
    expect(state.connect).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('uses legacy display defaults until the owner explicitly changes them', async () => {
    const { wrapper, integrationData } = mountSetup({ row_mode: 'items', repeater_field_id: 'lines' })
    expect(integrationData.data.item_header_style).toBe('qualified')
    expect(integrationData.data.show_technical_columns).toBe(true)

    await wrapper.get('[data-input="data.item_header_style"]').setValue('field')
    await wrapper.get('[data-input="data.show_technical_columns"]').setValue(false)

    const headers = wrapper.findAll('th').map(cell => cell.text())
    expect(headers).toContain('קטגוריה')
    expect(headers).toContain('סכום')
    expect(headers).not.toContain('רשימת פריטים: סכום')
    expect(headers).not.toContain('מזהה תגובה')
    expect(headers).not.toContain('מספר פריט')
    expect(headers).not.toContain('integrations.google_sheets.row_preview_response_ref')
    expect(headers).not.toContain('integrations.google_sheets.row_preview_item_number')
    wrapper.unmount()
  })

  it('clears stale new-file IDs on mount and account changes', async () => {
    const { wrapper, integrationData } = mountSetup({ mode: 'new', spreadsheet_id: 'old', sheet_id: 7 })
    expect(integrationData.data.spreadsheet_id).toBeNull()
    integrationData.data.mode = 'existing'
    integrationData.data.spreadsheet_id = 'file'
    await nextTick()
    integrationData.oauth_id = 11
    await nextTick()
    expect(integrationData.data.mode).toBe('existing')
    expect(integrationData.data.spreadsheet_id).toBeNull()
    expect(integrationData.data.sheet_id).toBeNull()
    wrapper.unmount()
  })

  it('distinguishes actual filenames instead of labeling every destination only by its form', () => {
    state.spreadsheets.value = [
      { spreadsheet_id: 'file', spreadsheet_name: 'Accounts 2026', form_titles: ['Invoices'] },
      { spreadsheet_id: 'previous', spreadsheet_name: 'Accounts 2025', form_titles: ['Invoices'] },
    ]
    const { wrapper } = mountSetup({ mode: 'existing', spreadsheet_id: 'file' })
    const names = wrapper.get('[data-input="data.spreadsheet_id"]').findAll('option').map(option => option.text())
    expect(names[0]).toContain('Accounts 2026')
    expect(names[1]).toContain('Accounts 2025')
    wrapper.unmount()
  })

  it('lets the owner expand and collapse the preview without changing saved display preferences', async () => {
    const { wrapper, integrationData } = mountSetup({
      row_mode: 'items', repeater_field_id: 'lines', item_header_style: 'field', show_technical_columns: false,
    })
    await wrapper.setProps({ form: {
      ...form,
      properties: [
        ...Array.from({ length: 6 }, (_, index) => ({ id: `shared-${index}`, type: 'text', name: `Shared ${index}` })),
        {
          id: 'lines', type: 'repeater', name: 'Allocations',
          repeater: { fields: [{ id: 'report', type: 'computed', name: 'Reporting amount', hidden: true }] },
        },
      ],
    } })
    expect(wrapper.findAll('th').map(cell => cell.text())).not.toContain('Reporting amount')
    const expand = wrapper.get('button[aria-expanded]')
    expect(expand.attributes('aria-expanded')).toBe('false')
    await expand.trigger('click')
    expect(wrapper.findAll('th').map(cell => cell.text())).toContain('Reporting amount')
    expect(expand.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('[role="region"]').attributes('tabindex')).toBe('0')
    await expand.trigger('click')
    expect(wrapper.findAll('th').map(cell => cell.text())).not.toContain('Reporting amount')
    expect(wrapper.get('[role="region"]').attributes('tabindex')).toBeUndefined()
    expect(integrationData.data.item_header_style).toBe('field')
    expect(integrationData.data.show_technical_columns).toBe(false)
    wrapper.unmount()
  })

  it('does not silently change existing-file intent into creation after a directory refresh', async () => {
    const { wrapper, integrationData } = mountSetup({ mode: 'existing', spreadsheet_id: 'file' })
    state.spreadsheets.value = []
    await nextTick()
    expect(integrationData.data.mode).toBe('existing')
    expect(integrationData.data.spreadsheet_id).toBeNull()
    expect(wrapper.find('[data-input="data.mode"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('does not silently create a new tab when the chosen tab disappeared', async () => {
    const { wrapper, integrationData } = mountSetup({ mode: 'existing', spreadsheet_id: 'file', sheet_id: 7 })
    state.tabs.value = { sheets: [{ id: 0, name: 'First' }] }
    await nextTick()

    expect(integrationData.data.sheet_id).toBe(7)
    expect(wrapper.text()).toContain('integrations.google_sheets.selected_tab_missing')
    wrapper.unmount()
  })

  it('binds tab validation to the real error bag while keeping new-tab and gid-zero values distinct', async () => {
    const { wrapper, integrationData } = mountSetup({ mode: 'existing', spreadsheet_id: 'file', sheet_id: 7 })
    const errors = { has: vi.fn(), get: vi.fn(), clear: vi.fn() }
    await wrapper.setProps({ integrationData: { ...integrationData, errors } })
    const tab = wrapper.findAllComponents(SelectStub).find(input => input.props('name') === 'data.sheet_id')
    expect(toRaw(tab?.props('form').errors)).toBe(errors)

    await wrapper.get('[data-input="data.sheet_id"]').setValue('new')
    expect(integrationData.data.sheet_id).toBeNull()
    await wrapper.get('[data-input="data.sheet_id"]').setValue('0')
    expect(integrationData.data.sheet_id).toBe(0)
    wrapper.unmount()
  })

  it('retries a failed directory in place without discarding the setup draft', async () => {
    state.spreadsheets.value = undefined
    state.failed.value = true
    const { wrapper, integrationData } = mountSetup({
      mode: 'existing', spreadsheet_id: 'file', row_mode: 'items',
      repeater_field_id: 'lines', item_header_style: 'field', show_technical_columns: false,
    })
    integrationData.status = 'inactive'

    const retry = wrapper.get('[data-testid="sheets-destinations-retry"]')
    await retry.trigger('click')
    expect(state.refetch).toHaveBeenCalledTimes(1)
    state.fetching.value = true
    await nextTick()
    expect(retry.attributes('disabled')).toBeDefined()

    state.spreadsheets.value = [{ spreadsheet_id: 'file', form_titles: ['Recovered form'] }]
    state.failed.value = false
    state.fetching.value = false
    await nextTick()
    expect(wrapper.find('[data-input="data.spreadsheet_id"]').exists()).toBe(true)
    expect(integrationData.status).toBe('inactive')
    expect(integrationData.data).toMatchObject({
      mode: 'existing', spreadsheet_id: 'file', row_mode: 'items',
      repeater_field_id: 'lines', item_header_style: 'field', show_technical_columns: false,
    })
    wrapper.unmount()
  })

  it('retains cached destination controls when their background refresh fails', async () => {
    const { wrapper, integrationData } = mountSetup({ mode: 'existing', spreadsheet_id: 'file', sheet_id: 7 })
    state.failed.value = true
    state.tabsFailed.value = true
    await nextTick()

    expect(wrapper.find('[data-input="data.spreadsheet_id"]').exists()).toBe(true)
    expect(wrapper.find('[data-input="data.sheet_id"]').exists()).toBe(true)
    expect(integrationData.data.spreadsheet_id).toBe('file')
    expect(integrationData.data.sheet_id).toBe(7)
    await wrapper.get('[data-testid="sheets-tabs-retry"]').trigger('click')
    expect(state.refetchTabs).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('waits for a real tab list instead of offering only a new tab during a failed lookup', async () => {
    state.tabs.value = undefined
    const { wrapper, integrationData } = mountSetup({ mode: 'existing', spreadsheet_id: 'file', sheet_id: 7 })
    expect(wrapper.find('[data-input="data.sheet_id"]').exists()).toBe(false)

    state.tabsFailed.value = true
    await nextTick()
    expect(wrapper.find('[data-input="data.sheet_id"]').exists()).toBe(false)
    await wrapper.get('[data-testid="sheets-tabs-retry"]').trigger('click')
    expect(state.refetchTabs).toHaveBeenCalledTimes(1)

    state.tabs.value = { sheets: [{ id: 7, name: 'Recovered tab' }] }
    state.tabsFailed.value = false
    await nextTick()
    expect(wrapper.find('[data-input="data.sheet_id"]').exists()).toBe(true)
    expect(integrationData.data.sheet_id).toBe(7)
    wrapper.unmount()
  })

  it('does not silently change item mode or its chosen list when the form changes', async () => {
    const { wrapper, integrationData } = mountSetup({ row_mode: 'items', repeater_field_id: 'lines' })
    await wrapper.setProps({ form: { ...form, properties: [
      form.properties[0],
      { ...form.properties[1], id: 'other-list' },
    ] } })
    expect(integrationData.data.row_mode).toBe('items')
    expect(integrationData.data.repeater_field_id).toBeNull()

    await wrapper.setProps({ form: { ...form, properties: [form.properties[0]] } })
    expect(integrationData.data.row_mode).toBe('items')
    expect(wrapper.find('[data-input="data.row_mode"]').exists()).toBe(true)
    expect(wrapper.find('[data-input="data.repeater_field_id"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('shows setup failure even if a spreadsheet URL was already checkpointed', () => {
    const { wrapper } = mountSetup({
      url: 'https://docs.google.com/spreadsheets/d/file/edit#gid=0',
      spreadsheet_id: 'file',
      sheet_id: 7,
      sheet_name: 'Selected',
      spreadsheet_name: 'Company allocations',
      setup_status: 'failed',
      setup_error: 'Synthetic failure',
    }, 42)
    expect(wrapper.text()).toContain('Synthetic failure')
    expect(wrapper.text()).toContain('Company allocations')
    expect(wrapper.get('a').attributes('href')).toBe('https://docs.google.com/spreadsheets/d/file/edit#gid=7')
    wrapper.unmount()
  })
})

describe('Sheets setup refresh', () => {
  it('checks a slow setup in place and explains a failed status lookup without resetting the draft', async () => {
    const { wrapper, integrationData } = mountSetup({
      setup_status: 'pending', row_mode: 'items', repeater_field_id: 'lines',
      item_header_style: 'field', show_technical_columns: false,
    }, 42)
    integrationData.status = 'inactive'
    const refresh = wrapper.get('[data-testid="sheets-setup-refresh"]')
    await refresh.trigger('click')
    expect(state.refreshSetup).toHaveBeenCalledOnce()
    state.setupFetching.value = true
    await nextTick()
    expect(refresh.attributes('disabled')).toBeDefined()
    state.setupFetching.value = false
    state.setupFailed.value = true
    await nextTick()
    expect(wrapper.get('[role="alert"]').text()).toContain('integrations.google_sheets.setup_refresh_error')
    expect(integrationData.status).toBe('inactive')
    expect(integrationData.data.item_header_style).toBe('field')
    expect(integrationData.data.show_technical_columns).toBe(false)
    wrapper.unmount()
  })

  it('updates live destination details without overwriting unsaved settings or logic', async () => {
    const saved = {
      id: 42,
      status: 'active',
      provider: { email: 'saved@example.test' },
      data: { row_mode: 'items', repeater_field_id: 'lines', setup_status: 'pending' },
    }
    const { wrapper, integrationData } = mountSetup({
      row_mode: 'items',
      repeater_field_id: 'lines',
      url: 'https://docs.google.com/spreadsheets/d/stale/edit',
      spreadsheet_id: 'stale',
      sheet_id: 9,
      spreadsheet_name: 'Stale draft file',
      setup_status: 'pending',
    }, null, saved)
    integrationData.status = 'inactive'
    integrationData.logic = { and: [] }
    await wrapper.get('[data-input="data.item_header_style"]').setValue('field')
    await wrapper.get('[data-input="data.show_technical_columns"]').setValue(false)
    expect(wrapper.find('[data-testid="sheets-open-destination"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('integrations.google_sheets.pending_title')
    expect(wrapper.text()).not.toContain('Stale draft file')

    await wrapper.setProps({ formIntegration: {
      ...saved,
      data: {
        ...saved.data,
        setup_status: 'ready',
        url: 'https://docs.google.com/spreadsheets/d/actual/edit',
        spreadsheet_id: 'actual',
        sheet_id: 0,
        spreadsheet_name: 'Actual file',
        sheet_name: 'Actual tab',
        columns: [],
      },
    } })

    expect(wrapper.text()).toContain('saved@example.test')
    expect(wrapper.text()).toContain('Actual file')
    expect(wrapper.text()).toContain('Actual tab')
    expect(wrapper.text()).not.toContain('integrations.google_sheets.pending_title')
    expect(wrapper.get('a').attributes('href')).toBe('https://docs.google.com/spreadsheets/d/actual/edit#gid=0')
    expect(integrationData.status).toBe('inactive')
    expect(integrationData.logic).toEqual({ and: [] })
    expect(integrationData.data.item_header_style).toBe('field')
    expect(integrationData.data.show_technical_columns).toBe(false)
    expect(integrationData.data.spreadsheet_id).toBe('stale')
    expect(integrationData.data.setup_status).toBe('pending')
    wrapper.unmount()
  })

  it('uses live setup failures and does not revive a stale account or error from the draft', async () => {
    const { wrapper, integrationData } = mountSetup({
      setup_status: 'pending',
      setup_error: 'Stale draft error',
    }, 42, { id: 42, provider: null, data: { setup_status: 'pending' } })

    await wrapper.setProps({ formIntegration: {
      id: 42,
      provider: null,
      data: { setup_status: 'failed', setup_error: 'Live setup failure' },
    } })

    expect(wrapper.text()).toContain('Live setup failure')
    expect(wrapper.text()).not.toContain('Stale draft error')
    expect(wrapper.text()).not.toContain('owner@example.test')
    expect(wrapper.text()).not.toContain('integrations.google_sheets.pending_title')
    expect(integrationData.data.setup_status).toBe('pending')
    expect(integrationData.data.setup_error).toBe('Stale draft error')
    wrapper.unmount()
  })

  it('polls nonempty setup settings and cleans up immediately on success and unmount', async () => {
    vi.useFakeTimers()
    const wrapper = mount(GoogleSheetsIntegrationActions, {
      props: { form, integration: { data: { mode: 'new', row_mode: 'items', setup_status: 'pending' } } },
      global: { stubs },
    })
    vi.advanceTimersByTime(6000)
    expect(invalidate).toHaveBeenCalledTimes(2)
    await wrapper.setProps({ integration: { data: { setup_status: 'ready', spreadsheet_id: 'file', columns: [] } } })
    vi.advanceTimersByTime(9000)
    expect(invalidate).toHaveBeenCalledTimes(2)
    wrapper.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
