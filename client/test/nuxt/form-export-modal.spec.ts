// @vitest-environment nuxt
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { defineComponent, h, unref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ exportDownload: vi.fn(), exportStatus: vi.fn(), downloadPdf: vi.fn() }))
vi.mock('~/api/forms', () => ({ formsApi: { submissions: api } }))
vi.mock('~/composables/usePdfExport', () => ({ usePdfExport: vi.fn() }))
vi.mock('~/composables/useSubmissionPdf', () => ({
  useSubmissionPdf: () => ({ download: api.downloadPdf }),
}))

import FormExportModal from '~/components/open/forms/FormExportModal.vue'

const form = {
  id: 3, slug: 'responses',
  properties: [
    { id: 'name', type: 'text', name: 'Name' },
    { id: 'email', type: 'email', name: 'Email' },
    { id: 'files', type: 'files', name: 'Uploads' },
  ],
}
const wrappers = []
const read = (vm, key) => unref(vm[key])

const Button = defineComponent({
  props: ['label', 'disabled'],
  emits: ['click'],
  setup: (props, { emit }) => () => h('button', {
    disabled: props.disabled, onClick: () => emit('click'),
  }, props.label),
})
const Modal = defineComponent({
  props: ['open', 'title', 'description', 'content'],
  setup: (props, { slots }) => () => props.open ? h('section', {
    role: 'dialog',
    'data-testid': props.content?.['data-testid'],
    onKeydown: event => {
      if (event.key === 'Escape') props.content?.onEscapeKeyDown?.(event)
    },
  }, [
    h('h2', props.title), h('p', props.description), slots.body?.(), slots.footer?.(),
  ]) : null,
})
const RadioGroup = defineComponent({
  props: ['modelValue', 'items', 'legend'],
  emits: ['update:modelValue'],
  setup: (props, { emit }) => () => h('fieldset', [
    h('legend', props.legend),
    ...(props.items || []).map(item => h('label', [
      h('input', {
        type: 'radio', value: item.value, checked: item.value === props.modelValue, disabled: item.disabled,
        onChange: () => emit('update:modelValue', item.value),
      }),
      item.label, item.description,
    ])),
  ]),
})
const Input = defineComponent({
  props: ['modelValue'],
  emits: ['update:modelValue'],
  setup: (props, { emit }) => () => h('input', {
    value: props.modelValue,
    onInput: (event: Event) => {
      if (event.target instanceof HTMLInputElement) emit('update:modelValue', event.target.value)
    },
  }),
})

async function mountChooser(props = {}) {
  const wrapper = await mountSuspended(FormExportModal, {
    props: { form, columns: { name: true, actions: true }, totalCount: 100, filteredCount: 9, ...props },
    global: {
      mocks: { $t: key => key },
      stubs: { UButton: Button, UModal: Modal, URadioGroup: RadioGroup, UInput: Input, UCheckboxGroup: true, UProgress: true },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  api.exportDownload.mockReset()
  api.exportStatus.mockReset()
  api.downloadPdf.mockReset().mockResolvedValue('download')
  api.exportDownload.mockRejectedValue(new Error('network'))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('unified response export chooser', () => {
  it('opens in configuration without exporting and sends XLSX/all answers, not preview columns', async () => {
    const wrapper = await mountChooser()
    await wrapper.find('button').trigger('click')
    const vm = wrapper.vm
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    expect(read(vm, 'scope')).toBe('all')
    expect(read(vm, 'format')).toBe('xlsx')
    expect(read(vm, 'scopeCount')).toBe(100)
    const columnModes = wrapper.get('[data-testid="submission-export-column-mode"]')
    expect(columnModes.get('legend').text()).toBeTruthy()
    expect(columnModes.findAll('input[type="radio"]').map(input => input.attributes('value'))).toEqual(['all', 'visible', 'custom'])
    expect(wrapper.find('details').exists()).toBe(false)
    expect(api.exportDownload).not.toHaveBeenCalled()
    await vm.startExport()
    expect(api.exportDownload.mock.calls[0][1]).toEqual({
      format: 'xlsx', columns: { created_at: true, name: true, email: true, files: true },
    })
  })

  it('does not offer unsupported status metadata in custom columns, but includes it for partial-enabled forms', async () => {
    const regular = await mountChooser({ form: { ...form, enable_partial_submissions: false } })
    await regular.get('[data-testid="submission-export-trigger"]').trigger('click')
    expect(read(regular.vm, 'fieldOptions').map(item => item.value)).not.toContain('status')
    const partial = await mountChooser({ form: { ...form, enable_partial_submissions: true } })
    await partial.get('[data-testid="submission-export-trigger"]').trigger('click')
    expect(read(partial.vm, 'fieldOptions').map(item => item.value)).toContain('status')
    await partial.vm.startExport()
    expect(api.exportDownload.mock.calls[0][1].columns.status).toBe(true)
  })

  it('searches custom fields without dropping selections outside the search', async () => {
    const wrapper = await mountChooser()
    await wrapper.get('[data-testid="submission-export-trigger"]').trigger('click')
    await wrapper.get('[data-testid="submission-export-column-mode"] input[value="custom"]').setValue()
    await wrapper.get('[data-testid="submission-export-field-search"]').setValue(' EMAIL ')
    expect(read(wrapper.vm, 'filteredFieldOptions').map(field => field.value)).toEqual(['email'])
    expect(read(wrapper.vm, 'customColumns')).toEqual(['created_at', 'name', 'email', 'files'])
    await wrapper.vm.startExport()
    expect(api.exportDownload.mock.calls[0][1].columns).toEqual({ created_at: true, name: true, email: true, files: true })
  })

  it('clears and selects all custom fields independently of the field search', async () => {
    const wrapper = await mountChooser()
    await wrapper.get('[data-testid="submission-export-trigger"]').trigger('click')
    await wrapper.get('[data-testid="submission-export-column-mode"] input[value="custom"]').setValue()
    await wrapper.get('[data-testid="submission-export-field-search"]').setValue('missing')
    expect(read(wrapper.vm, 'filteredFieldOptions')).toEqual([])
    expect(read(wrapper.vm, 'customColumns')).toHaveLength(4)
    await wrapper.get('[data-testid="submission-export-clear-fields"]').trigger('click')
    expect(read(wrapper.vm, 'customColumns')).toEqual([])
    expect(wrapper.get('[data-testid="submission-export-submit"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="submission-export-select-all-fields"]').trigger('click')
    expect(read(wrapper.vm, 'customColumns')).toEqual(['created_at', 'name', 'email', 'files'])
    expect(wrapper.get('[data-testid="submission-export-submit"]').attributes('disabled')).toBeUndefined()
    wrapper.vm.openForSubmission({ id: 15 })
    expect(read(wrapper.vm, 'fieldSearch')).toBe('')
  })

  it('includes respondent-hidden fields by default while removed fields stay opt-in', async () => {
    const wrapper = await mountChooser({
      form: {
        ...form,
        properties: [...form.properties, { id: 'prefilled_id', type: 'text', hidden: true }],
        removed_properties: [{ id: 'old', type: 'text' }],
      },
    })
    await wrapper.get('[data-testid="submission-export-trigger"]').trigger('click')
    expect(read(wrapper.vm, 'customColumns')).toContain('prefilled_id')
    await wrapper.vm.startExport()
    expect(api.exportDownload.mock.calls[0][1].columns).toMatchObject({ prefilled_id: true, old: false })
  })

  it('disables visible-fields mode in a standalone detail chooser without table-column context', async () => {
    const wrapper = await mountChooser({ submission: { id: 15 }, columns: {} })
    await wrapper.get('[data-testid="submission-export-trigger"]').trigger('click')
    await wrapper.get('input[value="xlsx"]').setValue()
    const visible = wrapper.get('[data-testid="submission-export-column-mode"] input[value="visible"]')
    expect(visible.attributes('disabled')).toBeDefined()
    expect(read(wrapper.vm, 'columnOptions').find(item => item.value === 'visible').description).toBeTruthy()
  })

  it('selected visible CSV exports omit unsupported metadata even if the table map includes it', async () => {
    const wrapper = await mountChooser({
      form: { ...form, enable_partial_submissions: false },
      selectedIds: [4],
      columns: { name: true, status: true },
    })
    wrapper.vm.openForSelection()
    await wrapper.vm.$nextTick()
    await wrapper.get('input[value="csv"]').setValue()
    await wrapper.get('[data-testid="submission-export-column-mode"] input[value="visible"]').setValue()
    await wrapper.vm.startExport()
    const sent = api.exportDownload.mock.calls[0][1]
    expect(sent.submissionIds).toEqual([4])
    expect(sent.columns).not.toHaveProperty('status')
    expect(Object.keys(sent.columns).filter(id => sent.columns[id])).toEqual(['name'])
  })

  it('offers whitelisted table attribution columns with their existing labels and exports them explicitly', async () => {
    const wrapper = await mountChooser({ columns: { 'meta.attribution.utm_source': true, 'meta.private': true } })
    await wrapper.get('[data-testid="submission-export-trigger"]').trigger('click')
    const fields = read(wrapper.vm, 'fieldOptions')
    expect(fields.find(item => item.value === 'meta.attribution.utm_source').label).toBeTruthy()
    expect(fields.some(item => item.value === 'meta.private')).toBe(false)
    expect(read(wrapper.vm, 'columnOptions').find(item => item.value === 'visible').disabled).toBe(false)
    await wrapper.get('[data-testid="submission-export-column-mode"] input[value="visible"]').setValue()
    await wrapper.vm.startExport()
    const columns = api.exportDownload.mock.calls[0][1].columns
    expect(Object.keys(columns).filter(id => columns[id])).toEqual(['meta.attribution.utm_source'])
  })

  it('uses selected by default, but a deliberate all choice clears both selection and filters', async () => {
    const wrapper = await mountChooser({ selectedIds: [4, 7], search: 'Ada', status: 'completed' })
    await wrapper.find('button').trigger('click')
    expect(read(wrapper.vm, 'scope')).toBe('selected')
    expect(read(wrapper.vm, 'scopeCount')).toBe(2)
    await wrapper.find('input[value="all"]').setValue()
    await wrapper.vm.startExport()
    expect(api.exportDownload.mock.calls[0][1]).not.toHaveProperty('submissionIds')
    expect(api.exportDownload.mock.calls[0][1]).not.toHaveProperty('search')
    expect(api.exportDownload.mock.calls[0][1]).not.toHaveProperty('status')
  })

  it('exports a filtered result across pages with an honest filtered count', async () => {
    const wrapper = await mountChooser({ search: 'Ada', status: 'partial' })
    await wrapper.find('button').trigger('click')
    expect(read(wrapper.vm, 'scope')).toBe('filtered')
    expect(read(wrapper.vm, 'scopeCount')).toBe(9)
    await wrapper.find('input[value="json"]').setValue()
    await wrapper.vm.startExport()
    expect(api.exportDownload.mock.calls[0][1]).toMatchObject({ format: 'json', search: 'Ada', status: 'partial' })
  })

  it('allows partial-only filtered exports while the all-status total is unknown', async () => {
    const wrapper = await mountChooser({
      form: { ...form, enable_partial_submissions: true, submissions_count: 0 },
      totalCount: null,
      filteredCount: 5,
      status: 'partial',
    })
    const trigger = wrapper.get('[data-testid="submission-export-trigger"]')
    expect(trigger.attributes('disabled')).toBeUndefined()
    await trigger.trigger('click')
    expect(read(wrapper.vm, 'scope')).toBe('filtered')
    expect(read(wrapper.vm, 'scopeCount')).toBe(5)
    expect(read(wrapper.vm, 'scopeOptions')[0].count).toBeNull()
    await wrapper.vm.startExport()
    expect(api.exportDownload.mock.calls[0][1]).toMatchObject({ status: 'partial', format: 'xlsx' })
  })

  it('supports exposed row targeting, then resets that override on the next toolbar open', async () => {
    const wrapper = await mountChooser({ selectedIds: [4, 7] })
    wrapper.vm.openForSubmission({ id: 15, name: 'Ada' })
    await wrapper.vm.$nextTick()
    expect(read(wrapper.vm, 'isOpen')).toBe(true)
    expect(read(wrapper.vm, 'scopeCount')).toBe(1)
    expect(read(wrapper.vm, 'format')).toBe('pdf')
    await wrapper.vm.startExport()
    expect(api.downloadPdf).toHaveBeenCalledWith(form, { id: 15, name: 'Ada' })
    expect(api.exportDownload).not.toHaveBeenCalled()
    await wrapper.find('button').trigger('click')
    expect(read(wrapper.vm, 'scope')).toBe('selected')
    expect(read(wrapper.vm, 'format')).toBe('xlsx')
  })

  it('restricts a detail-viewer chooser to one record even when the table is empty/loading', async () => {
    const wrapper = await mountChooser({ submission: { id: 15 }, totalCount: 0, loading: true })
    expect(wrapper.find('button').attributes('disabled')).toBeUndefined()
    await wrapper.find('button').trigger('click')
    expect(read(wrapper.vm, 'scopeOptions').map(item => item.value)).toEqual(['one'])
    await wrapper.find('input[value="csv"]').setValue()
    await wrapper.vm.startExport()
    expect(api.exportDownload.mock.calls[0][1]).toMatchObject({ format: 'csv', submissionIds: [15] })
  })

  it('provides an explicit selection-bar entry point that clears the row override', async () => {
    const wrapper = await mountChooser({ selectedIds: [4, 7] })
    wrapper.vm.openForSubmission({ id: 15 })
    wrapper.vm.openForSelection()
    await wrapper.vm.$nextTick()
    expect(read(wrapper.vm, 'scope')).toBe('selected')
    expect(read(wrapper.vm, 'scopeCount')).toBe(2)
    expect(read(wrapper.vm, 'format')).toBe('xlsx')
    await wrapper.vm.startExport()
    expect(api.exportDownload.mock.calls[0][1].submissionIds).toEqual([4, 7])
  })

  it.each([{ selectedIds: [] }, { selectedIds: [4], loading: true }])(
    'does not open the selection-bar chooser without a ready selection',
    async props => {
      const wrapper = await mountChooser(props)
      wrapper.vm.openForSelection()
      await wrapper.vm.$nextTick()
      expect(read(wrapper.vm, 'isOpen')).toBe(false)
      expect(api.exportDownload).not.toHaveBeenCalled()
    },
  )

  it('does not replace or reopen a busy export from the selection bar', async () => {
    let finishPdf
    api.downloadPdf.mockImplementation(() => new Promise(resolve => { finishPdf = resolve }))
    const wrapper = await mountChooser({ selectedIds: [4] })
    wrapper.vm.openForSubmission({ id: 15 })
    await wrapper.vm.$nextTick()
    const running = wrapper.vm.startExport()
    await flushPromises()
    await wrapper.get('[data-testid="submission-export-close"]').trigger('click')
    wrapper.vm.openForSelection()
    expect(read(wrapper.vm, 'isOpen')).toBe(false)
    expect(read(wrapper.vm, 'request').context.submission.id).toBe(15)
    finishPdf('download')
    await running
  })

  it('consumes Escape without bubbling into the surrounding detail/fullscreen layer', async () => {
    const wrapper = await mountChooser()
    await wrapper.get('[data-testid="submission-export-trigger"]').trigger('click')
    const ancestorEscape = vi.fn()
    wrapper.element.addEventListener('keydown', ancestorEscape)
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    wrapper.get('[data-testid="submission-export-modal"]').element.dispatchEvent(event)
    await wrapper.vm.$nextTick()
    expect(event.defaultPrevented).toBe(true)
    expect(ancestorEscape).not.toHaveBeenCalled()
    expect(read(wrapper.vm, 'isOpen')).toBe(false)
  })

  it('does not close the export dialog when Escape is finishing IME composition', async () => {
    const wrapper = await mountChooser()
    await wrapper.get('[data-testid="submission-export-trigger"]').trigger('click')
    const event = new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true })
    wrapper.get('[data-testid="submission-export-modal"]').element.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    expect(read(wrapper.vm, 'isOpen')).toBe(true)
  })

  it.each([{ totalCount: 0 }, { loading: true }])('disables the table export for an empty/loading table', async props => {
    const wrapper = await mountChooser(props)
    expect(wrapper.find('button').attributes('disabled')).toBeDefined()
  })

  it('freezes a running export, exposes progress on reopen, and surfaces a rejected download', async () => {
    let rejectDownload
    api.exportDownload.mockImplementation(() => new Promise((resolve, reject) => { rejectDownload = reject }))
    const wrapper = await mountChooser({ selectedIds: [4] })
    await wrapper.find('button').trigger('click')
    const running = wrapper.vm.startExport()
    await flushPromises()
    await wrapper.setProps({ selectedIds: [99], search: 'different page', loading: true })
    wrapper.vm.openForSubmission({ id: 88 })
    expect(read(wrapper.vm, 'request').payload.submissionIds).toEqual([4])
    expect(read(wrapper.vm, 'state')).toBe('starting')
    rejectDownload(new Error('offline'))
    await running
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    expect(read(wrapper.vm, 'busy')).toBe(false)
  })
})
