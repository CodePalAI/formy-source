// @vitest-environment nuxt
//
// Smoke test for the submissions surface: the table must render on desktop and
// the card list on mobile from the same data, and the view/edit modals must be
// mounted once for the whole page rather than once per row (each modal carries
// its own form manager, so per-row mounting scaled with the page size).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, nextTick, type PropType } from 'vue'
import { attachSubmissionVersion, reviewedOwnerSubmission } from '~/lib/forms/submission-revision.js'

enableAutoUnmount(afterEach)

const { workspace, confirm, alertError, deleteSingle, deleteMultiple, openForSelection, openForSubmission } = vi.hoisted(() => ({
  workspace: { value: { id: 1, is_readonly: false } },
  confirm: vi.fn(),
  alertError: vi.fn(),
  deleteSingle: vi.fn(),
  deleteMultiple: vi.fn(),
  openForSelection: vi.fn(),
  openForSubmission: vi.fn(),
}))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ error: alertError, success: vi.fn(), confirm }),
}))

vi.mock('~/composables/query/forms/useFormSubmissions', () => ({
  useFormSubmissions: () => ({
    deleteSubmission: () => ({ mutateAsync: deleteSingle, isPending: { value: false } }),
    deleteMultiSubmissions: () => ({ mutateAsync: deleteMultiple, isPending: { value: false } }),
  }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: workspace }),
}))

// The view/edit modals pull the whole public-form runtime (form manager →
// payment → Stripe) which the test env can't auto-import. They're stubbed
// anyway; this keeps the static import graph shallow.
vi.mock('../../components/open/components/ViewSubmissionModal.vue', () => ({
  default: { name: 'ViewSubmissionModal', template: '<div data-testid="view-modal" />' },
}))
vi.mock('../../components/open/components/EditSubmissionModal.vue', () => ({
  default: { name: 'EditSubmissionModal', template: '<div data-testid="edit-modal" />' },
}))
vi.mock('~/components/open/forms/FormExportModal.vue', () => ({
  default: { name: 'FormExportModal', template: '<div />' },
}))

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
  locale: { value: 'he' },
})
;(globalThis as unknown as Record<string, unknown>).defineShortcuts = () => {}

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import OpenTable from '../../components/open/tables/OpenTable.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import RecordOperations from '../../components/open/components/RecordOperations.vue'

const form = {
  id: 42,
  definition_revision: 1,
  slug: 'rental',
  title: 'Rental application',
  properties: [{ id: 'name', name: 'Full name', type: 'text' }],
}

const data = [
  { id: 7, created_at: '2026-07-29 10:49:00', name: 'Jane' },
  { id: 8, created_at: '2026-07-30 09:00:00', name: 'John' },
].map(row => attachSubmissionVersion(row, {
  id: row.id, form_id: 42, form_revision: 1, submission_revision: 1, etag: `"submission-42-${row.id}-v1"`,
}))
const deletion = { formId: 42, formRevision: 1, submissionIds: [7], revisions: { 7: 1 } }

type Submission = typeof data[number]

const TableStub = defineComponent({
  name: 'UTable',
  props: {
    data: { type: Array as PropType<Submission[]>, required: true },
    columns: { type: Array, default: () => [] },
    columnPinning: { type: Object },
    columnSizing: { type: Object },
    caption: { type: String },
    rowSelection: { type: Object as PropType<Record<string, boolean>>, required: true },
    getRowId: { type: Function as PropType<(row: Submission, index: number) => string> },
  },
  emits: ['update:rowSelection'],
  setup(props, { emit, expose }) {
    const rowId = (row: Submission, index: number) => props.getRowId?.(row, index) ?? String(index)
    const toggle = (row: Submission, index: number) => {
      const id = rowId(row, index)
      emit('update:rowSelection', { ...props.rowSelection, [id]: !props.rowSelection[id] })
    }
    expose({
      tableApi: {
        getFilteredSelectedRowModel: () => ({
          rows: props.data.filter((row, index) => props.rowSelection[rowId(row, index)])
            .map(original => ({ original })),
        }),
      },
    })
    return { rowId, toggle }
  },
  template: `<table data-testid="desktop-table"><tbody>
    <tr v-for="(row, index) in data" :key="rowId(row, index)">
      <td><input type="checkbox" :checked="rowSelection[rowId(row, index)]" @change="toggle(row, index)" /></td>
      <td>{{ row.name }}</td>
    </tr>
  </tbody></table>`,
})

const stubs = {
  UInput: {
    template: '<div><input type="text" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /><slot name="trailing" /></div>',
    props: ['modelValue', 'size'],
    emits: ['update:modelValue'],
  },
  USelectMenu: { template: '<div />' },
  UButton: {
    template: '<button type="button" :disabled="disabled || loading" @click="$emit(\'click\', $event)">{{ label }}</button>',
    props: ['label', 'loading', 'disabled'],
    emits: ['click'],
  },
  UTooltip: { template: '<div><slot /></div>' },
  UPagination: { template: '<nav />' },
  UCheckbox: {
    template: '<input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', !modelValue)" />',
    props: ['modelValue'],
    emits: ['update:modelValue'],
  },
  UIcon: { template: '<i />' },
  UTable: TableStub,
  UDropdownMenu: { name: 'UDropdownMenu', props: ['items'], template: '<div><slot /></div>' },
  UAlert: { template: '<div>{{ title }}{{ description }}</div>', props: ['title', 'description'] },
  USkeleton: { template: '<div />' },
  TableColumnManager: true,
  FormExportModal: defineComponent({
    name: 'FormExportModal',
    props: ['form', 'totalCount', 'filteredCount', 'selectedIds', 'search', 'status'],
    setup(_, { expose }) {
      expose({ openForSelection, openForSubmission, isOpen: false })
    },
    template: '<div />',
  }),
  ViewSubmissionModal: { name: 'ViewSubmissionModal', template: '<div data-testid="view-modal" />' },
  EditSubmissionModal: { name: 'EditSubmissionModal', template: '<div data-testid="edit-modal" />' },
}

beforeEach(() => {
  window.localStorage.clear()
  vi.clearAllMocks()
  confirm.mockReset()
  deleteSingle.mockReset().mockResolvedValue({ type: 'success', message: 'Deleted' })
  deleteMultiple.mockReset().mockResolvedValue({ type: 'success', message: 'Removed' })
})
const mountTable = (pagination = { current_page: 1, last_page: 1, per_page: 25, total: 2 }, overrides = {}) => {
  return mount(OpenTable, {
    props: { form, data, loading: false, pagination, ...overrides },
    global: { stubs, mocks: { $t: (key: string) => key } },
  })
}

describe('submissions surface', () => {
  it('starts with a compact overview rather than mounting every field in a grid', () => {
    const wrapper = mountTable()

    expect(wrapper.findComponent({ name: 'UTable' }).exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="submission-overview-row"]')).toHaveLength(2)
    expect(wrapper.findAll('[data-testid="submission-card"]')).toHaveLength(2)
  })

  it('keeps an explicit full table with pinned selection, identity and actions', async () => {
    const wideForm = { ...form, properties: Array.from({ length: 35 }, (_, index) => ({ id: `q-${index}`, name: `Question ${index}`, type: 'text' })) }
    const wrapper = mountTable(undefined, { form: wideForm })
    await wrapper.find('[data-testid="submissions-view-table"]').trigger('click')
    const table = wrapper.findComponent({ name: 'UTable' })
    expect(table.exists()).toBe(true)
    expect(table.props('columns')).toHaveLength(38)
    expect(table.props('columnPinning')).toEqual({ left: ['select', 'q-0'], right: ['actions'] })
    expect(table.props('getRowId')({ id: 7 })).toBe('7')
  })

  it('mounts exactly one view and one edit modal for the whole page', () => {
    const wrapper = mountTable()

    expect(wrapper.findAllComponents({ name: 'ViewSubmissionModal' })).toHaveLength(1)
    expect(wrapper.findAllComponents({ name: 'EditSubmissionModal' })).toHaveLength(1)
  })

  it('shows the result count so the page size is visible without scrolling', () => {
    expect(mountTable().find('[data-testid="submissions-count"]').exists()).toBe(true)
  })

  it.each([0, 1])('does not use completed-only form count %s as the total for filtered exports', async submissionsCount => {
    const wrapper = mountTable(undefined, {
      form: { ...form, submissions_count: submissionsCount, enable_partial_submissions: true },
      data: data.map(row => ({ ...row, status: 'partial' })),
    })
    const chooser = wrapper.findComponent({ name: 'FormExportModal' })
    expect(chooser.props('totalCount')).toBe(2)
    await wrapper.get('[data-testid="submissions-search"] input').setValue('J')
    expect(chooser.props('totalCount')).toBeNull()
    expect(chooser.props('filteredCount')).toBe(2)
    await vi.waitFor(() => expect(chooser.props('search')).toBe('J'))
  })

  it('puts pagination below the list, not inside the toolbar', () => {
    expect(mountTable().find('[data-testid="submissions-pagination"]').exists()).toBe(false)

    const paged = mountTable({ current_page: 1, last_page: 3, per_page: 25, total: 60 })
    expect(paged.find('[data-testid="submissions-pagination"]').exists()).toBe(true)
  })

  it('hides mutating actions on a read-only workspace', async () => {
    // `current` is a ref, so the old `!workspace.is_readonly` read undefined and
    // read-only members were offered edit and delete.
    workspace.value = { id: 1, is_readonly: true }
    try {
      const wrapper = mountTable()
      await nextTick()

      expect(wrapper.find('[data-testid="submission-more-button"]').exists()).toBe(false)
      // Read-only members still get the read-safe actions.
      expect(wrapper.find('[data-testid="submission-export-button"]').exists()).toBe(true)
      await wrapper.findAll('[data-testid="submission-card"] input[type="checkbox"]')[0].trigger('change')
      await wrapper.find('[data-testid="submissions-export-selected"]').trigger('click')
      expect(openForSelection).toHaveBeenCalledOnce()
      expect(wrapper.find('button[aria-label="forms.submissions.delete_selected"]').exists()).toBe(false)
    } finally {
      workspace.value = { id: 1, is_readonly: false }
    }
  })

  it('drops the row selection when the page changes', async () => {
    // Bulk selection is scoped explicitly to the currently loaded page.
    const wrapper = mountTable({ current_page: 1, last_page: 3, per_page: 25, total: 60 })
    await wrapper.findAll('[data-testid="submission-card"] input[type="checkbox"]')[0].trigger('change')
    await nextTick()
    expect(wrapper.find('[data-testid="submissions-selection-bar"]').exists()).toBe(true)

    await wrapper.setProps({ pagination: { current_page: 2, last_page: 3, per_page: 25, total: 60 } })
    await nextTick()

    expect(wrapper.find('[data-testid="submissions-selection-bar"]').exists()).toBe(false)
  })

  it.each(['desktop', 'mobile'])('keeps %s selection attached to the original response after refresh', async (surface) => {
    const wrapper = mountTable()
    if (surface === 'desktop') {
      await wrapper.get('[data-testid="submissions-view-table"]').trigger('click')
    }
    const selector = surface === 'mobile'
      ? '[data-testid="submission-card"] input[type="checkbox"]'
      : '[data-testid="desktop-table"] input[type="checkbox"]'
    await wrapper.findAll(selector)[0].trigger('change')
    await wrapper.setProps({
      data: [{ id: 9, created_at: '2026-08-01 09:00:00', name: 'New response' }, ...data],
    })

    const checkboxes = wrapper.findAll<HTMLInputElement>(selector)
    expect(checkboxes[0].element.checked).toBe(false)
    expect(checkboxes[1].element.checked).toBe(true)
    await wrapper.get('button[aria-label="forms.submissions.delete_selected"]').trigger('click')
    confirm.mock.calls[0][1]()
    await flushPromises()

    expect(deleteMultiple).toHaveBeenCalledExactlyOnceWith(deletion)
  })

  it('forgets selected responses that disappear instead of selecting their replacement', async () => {
    const wrapper = mountTable()
    const selector = '[data-testid="submission-card"] input[type="checkbox"]'
    await wrapper.findAll(selector)[0].trigger('change')
    await wrapper.setProps({ data: [data[1]] })
    expect(wrapper.find('[data-testid="submissions-selection-bar"]').exists()).toBe(false)

    await wrapper.setProps({ data })
    expect(wrapper.findAll<HTMLInputElement>(selector)[0].element.checked).toBe(false)
  })

  it('clears page-scoped selection when the form identity changes', async () => {
    const wrapper = mountTable()
    await wrapper.findAll('[data-testid="submission-card"] input[type="checkbox"]')[0].trigger('change')
    await wrapper.setProps({ form: { ...form, id: 43 } })

    expect(wrapper.find('[data-testid="submissions-selection-bar"]').exists()).toBe(false)
  })

  it('deletes the responses named by the confirmation, not a later selection', async () => {
    const wrapper = mountTable()
    const checkboxes = wrapper.findAll('[data-testid="submission-card"] input[type="checkbox"]')
    await checkboxes[0].trigger('change')
    await wrapper.get('button[aria-label="forms.submissions.delete_selected"]').trigger('click')
    const accept = confirm.mock.calls[0][1]
    await checkboxes[0].trigger('change')
    await checkboxes[1].trigger('change')
    accept()
    await flushPromises()

    expect(deleteMultiple).toHaveBeenCalledExactlyOnceWith(deletion)
  })

  it('preserves the selected identity when refresh inserts a row at the start', async () => {
    const wrapper = mountTable()
    await wrapper.findAll('[data-testid="submission-card"] input[type="checkbox"]')[0].trigger('change')
    await wrapper.setProps({ data: [{ id: 9, name: 'New response' }, ...data] })
    const overview = wrapper.findComponent({ name: 'SubmissionOverview' })
    expect(overview.props('selection')).toEqual({ 7: true })
  })

  it('exports the chosen response through the one shared chooser', async () => {
    const wrapper = mountTable()
    await wrapper.find('[data-testid="submission-overview-row"] [data-testid="submission-export-button"]').trigger('click')
    expect(openForSubmission).toHaveBeenCalledWith(data[0])
  })

  it('deletes the confirmed form and IDs without clearing a different form selection', async () => {
    const wrapper = mountTable()
    await wrapper.findAll('[data-testid="submission-card"] input[type="checkbox"]')[0].trigger('change')
    await wrapper.find('button[aria-label="forms.submissions.delete_selected"]').trigger('click')
    const confirmDelete = confirm.mock.calls[0][1]

    await wrapper.setProps({ form: { ...form, id: 43 }, data: [{ id: 19, name: 'Another form' }] })
    await wrapper.findAll('[data-testid="submission-card"] input[type="checkbox"]')[0].trigger('change')
    confirmDelete()
    await flushPromises()

    expect(deleteMultiple).toHaveBeenCalledWith(deletion)
    expect(wrapper.findComponent({ name: 'SubmissionOverview' }).props('selection')).toEqual({ 19: true })
  })

  it('preserves selection and reports failed deletion', async () => {
    deleteMultiple.mockRejectedValueOnce(new Error('Unavailable'))
    const wrapper = mountTable()
    await wrapper.findAll('[data-testid="submission-card"] input[type="checkbox"]')[0].trigger('change')
    await wrapper.find('button[aria-label="forms.submissions.delete_selected"]').trigger('click')
    confirm.mock.calls[0][1]()
    await flushPromises()
    expect(wrapper.findComponent({ name: 'SubmissionOverview' }).props('selection')).toEqual({ 7: true })
    expect(alertError).toHaveBeenCalledOnce()
  })

  it('lets a dialog consume Escape before handling a later fullscreen Escape', async () => {
    const wrapper = mountTable()
    await wrapper.find('button[aria-label="forms.submissions.fullscreen"]').trigger('click')
    await wrapper.find('[data-testid="submission-overview-row"] [data-testid="submission-view-button"]').trigger('click')
    document.addEventListener('keydown', () => {
      wrapper.findComponent({ name: 'ViewSubmissionModal' }).vm.$emit('close')
    }, { once: true })
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(wrapper.classes()).toContain('fixed')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(wrapper.classes()).not.toContain('fixed')
  })

  it('does not render a wide empty grid or confuse a load error with no submissions', () => {
    const empty = mountTable(undefined, { data: [] })
    expect(empty.find('[data-testid="submissions-empty"]').exists()).toBe(true)
    expect(empty.findComponent({ name: 'UTable' }).exists()).toBe(false)
    const failed = mountTable(undefined, { data: [], error: 'Retry loading' })
    expect(failed.find('[data-testid="submissions-error"]').exists()).toBe(true)
    expect(failed.find('[data-testid="submissions-empty"]').exists()).toBe(false)
  })
})

describe('single-response deletion confirmation', () => {
  it('keeps the confirmed form and response identity if the row props change', async () => {
    const wrapper = mount(RecordOperations, {
      props: { form, submissionId: 7, data, canModify: true },
      global: { stubs, mocks: { $t: (key: string) => key } },
    })
    wrapper.getComponent({ name: 'UDropdownMenu' }).props('items')[1][0].onSelect()
    const accept = confirm.mock.calls[0][1]
    await wrapper.setProps({ form: { ...form, id: 43 }, submissionId: 8 })
    accept()
    await flushPromises()

    expect(deleteSingle).toHaveBeenCalledExactlyOnceWith({
      formId: 42, submissionId: 7, version: reviewedOwnerSubmission(form, data[0]),
    })
  })

  it('does not offer deletion for a row without reviewed metadata', () => {
    const wrapper = mount(RecordOperations, {
      props: { form, submissionId: 7, data: [{ id: 7, name: 'Unreviewed' }], canModify: true },
      global: { stubs, mocks: { $t: (key: string) => key } },
    })
    wrapper.getComponent({ name: 'UDropdownMenu' }).props('items')[1][0].onSelect()
    expect(confirm).not.toHaveBeenCalled()
    expect(deleteSingle).not.toHaveBeenCalled()
    expect(alertError).toHaveBeenCalledOnce()
  })
})
