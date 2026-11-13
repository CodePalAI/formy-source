// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { ref, nextTick, computed } from 'vue'

enableAutoUnmount(afterEach)

/**
 * Phase 5d — `/trash` Hebrew dashboard contract.
 *
 * The page reads `useCurrentWorkspace` for the active workspace id, hands it
 * to `useTrashedForms`, and wires per-card restore / force-delete actions
 * through `useRestoreFormMutation` + `useForceDeleteFormMutation`.
 * Force-delete is gated behind a confirmation modal that calls the mutation
 * only after the user confirms.
 */

// ---- Reactive fakes the tests can flip ----
const mockWorkspace = ref<{ id: string | null } | null>({ id: 'ws-1' })
const mockForms = ref<Array<Record<string, unknown>>>([])
const mockIsLoading = ref(false)
const mockIsFetching = ref(false)
const mockIsError = ref(false)
const mockTotal = ref<number | null>(null)
const mockIsFetchingNextPage = ref(false)
const mockHasNextPage = ref(false)
const fetchNextPage = vi.fn()
const refetch = vi.fn()
const readSelection = vi.fn()
vi.mock('~/api/forms', () => ({ formsApi: { trashed: (...args: unknown[]) => readSelection(...args) } }))

const restoreMutate = vi.fn().mockResolvedValue({ data: { title: 'ok' } })
const forceDeleteMutate = vi.fn().mockResolvedValue(undefined)
const bulkRestoreMutate = vi.fn().mockResolvedValue({ restored: 1 })
const bulkForceDeleteMutate = vi.fn().mockResolvedValue({ deleted: 1 })
const alertSuccess = vi.fn()
const alertError = vi.fn()

type TrashedFormsCall = { workspaceId: unknown }
const trashedCalls: TrashedFormsCall[] = []

// Shared factory so every mock surface returns the same reactive shape,
// including the `data` infinite-query payload the page reads `meta.total` from.
function trashedReturn(workspaceId: unknown) {
  trashedCalls.push({ workspaceId })
  return {
    forms: mockForms,
    data: computed(() => ({ pages: [{ meta: { total: mockTotal.value ?? mockForms.value.length } }] })),
    isLoading: mockIsLoading,
    isFetching: mockIsFetching,
    isError: mockIsError,
    refetch,
    isFetchingNextPage: mockIsFetchingNextPage,
    hasNextPage: mockHasNextPage,
    fetchNextPage,
  }
}

// ---- Nuxt auto-import shims ----
// Explicit imports and Nuxt auto-imports resolve to the same defining modules.
vi.mock('~/composables/query/forms/useTrashedForms', () => ({
  useTrashedForms: (workspaceId: unknown) => trashedReturn(workspaceId),
  useRestoreFormMutation: () => ({ mutateAsync: restoreMutate, isPending: ref(false) }),
  useForceDeleteFormMutation: () => ({ mutateAsync: forceDeleteMutate, isPending: ref(false) }),
  useBulkRestoreFormsMutation: () => ({ mutateAsync: bulkRestoreMutate, isPending: ref(false) }),
  useBulkForceDeleteFormsMutation: () => ({ mutateAsync: bulkForceDeleteMutate, isPending: ref(false) }),
  useTrashedFormsCache: () => ({ invalidateAll: vi.fn(), removeFormFromCache: vi.fn(), removeFormsFromCache: vi.fn() }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: mockWorkspace }),
}))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: alertSuccess, error: alertError }),
}))

const announceSignedAllowance = vi.fn()
vi.mock('~/composables/useSignedAllowance', () => ({
  useSignedAllowanceToasts: () => ({ announce: announceSignedAllowance }),
}))

// Global shims for Nuxt auto-imports used inside the SFC.
;(globalThis as unknown as { useCurrentWorkspace: () => unknown }).useCurrentWorkspace =
  () => ({ current: mockWorkspace })
;(globalThis as unknown as { useAlert: () => unknown }).useAlert = () =>
  ({ success: alertSuccess, error: alertError })
;(globalThis as unknown as { useI18n: () => unknown }).useI18n = () => ({
  t: (key: string, second?: unknown, third?: unknown) => {
    const params = (third && typeof third === 'object' ? third : (second && typeof second === 'object' ? second : null)) as Record<string, unknown> | null
    if (params && 'title' in params) return `${key}::${params.title}`
    return key
  },
  locale: ref('he'),
})
;(globalThis as unknown as { useTrashedForms: (w: unknown) => unknown }).useTrashedForms =
  (workspaceId: unknown) => trashedReturn(workspaceId)
;(globalThis as unknown as { useRestoreFormMutation: () => unknown }).useRestoreFormMutation =
  () => ({ mutateAsync: restoreMutate, isPending: ref(false) })
;(globalThis as unknown as { useForceDeleteFormMutation: () => unknown }).useForceDeleteFormMutation =
  () => ({ mutateAsync: forceDeleteMutate, isPending: ref(false) })
;(globalThis as unknown as { useBulkRestoreFormsMutation: () => unknown }).useBulkRestoreFormsMutation =
  () => ({ mutateAsync: bulkRestoreMutate, isPending: ref(false) })
;(globalThis as unknown as { useBulkForceDeleteFormsMutation: () => unknown }).useBulkForceDeleteFormsMutation =
  () => ({ mutateAsync: bulkForceDeleteMutate, isPending: ref(false) })
;(globalThis as unknown as { useOpnSeoMeta: (_: unknown) => void }).useOpnSeoMeta = () => {}
;(globalThis as unknown as { definePageMeta: (_: unknown) => void }).definePageMeta = () => {}

// @ts-expect-error — SFC import without TS types
import TrashPage from '../../pages/trash.vue'

function mountTrash() {
  return mount(TrashPage, {
    global: {
      stubs: {
        UButton: {
          props: ['to', 'label', 'loading', 'disabled'],
          emits: ['click'],
          template: `<button
            class="u-button-stub"
            :data-loading="loading"
            :data-disabled="disabled"
            :data-testid="$attrs['data-testid']"
            :disabled="disabled || loading"
            @click="$emit('click')"
          >{{ label || 'btn' }}<slot /></button>`,
        },
        UIcon: { template: '<i class="u-icon-stub" />' },
        ClientOnly: { template: '<div><slot /></div>' },
        FormCardSkeleton: { template: '<div class="skeleton-stub" />' },
        UInput: {
          props: ['modelValue', 'size'],
          emits: ['update:modelValue'],
          template: `<input
            class="u-input-stub"
            :data-testid="$attrs['data-testid']"
            :value="modelValue"
            @input="$emit('update:modelValue', $event.target.value)"
          />`,
        },
        USelect: {
          props: ['modelValue', 'items'],
          emits: ['update:modelValue'],
          template: `<select class="u-select-stub" :data-testid="$attrs['data-testid']" />`,
        },
        UCheckbox: {
          props: ['modelValue', 'label'],
          emits: ['update:modelValue'],
          template: `<label
            class="u-checkbox-stub"
            :data-testid="$attrs['data-testid']"
            :data-checked="modelValue"
          ><input
            type="checkbox"
            :checked="modelValue === true"
            :aria-checked="modelValue === 'indeterminate' ? 'mixed' : String(modelValue === true)"
            @change="$emit('update:modelValue', $event.target.checked)"
          />{{ label }}</label>`,
        },
        TrashedFormCard: {
          props: ['form', 'selected'],
          emits: ['force-delete-requested', 'restored', 'force-deleted', 'update:selected'],
          template: `<div
            class="trashed-form-card-stub"
            :data-form-id="form.id"
            :data-selected="selected"
            @click="$emit('force-delete-requested', form)"
          ><button class="card-select" @click.stop="$emit('update:selected', !selected)">sel</button>{{ form.title }}</div>`,
        },
        UModal: {
          props: ['open', 'title'],
          emits: ['update:open'],
          template: `<div
            class="u-modal-stub"
            role="dialog"
            :aria-label="title"
            :data-open="open"
            :data-testid="$attrs['data-testid']"
          ><slot name="content" /></div>`,
        },
      },
      mocks: {
        $t: (key: string, second?: unknown, third?: unknown) => {
          const params = (third && typeof third === 'object' ? third : (second && typeof second === 'object' ? second : null)) as Record<string, unknown> | null
          if (params && 'title' in params) return `${key}::${params.title}`
          return key
        },
      },
    },
  })
}

beforeEach(() => {
  trashedCalls.length = 0
  mockWorkspace.value = { id: 'ws-1' }
  mockForms.value = []
  mockIsLoading.value = false
  mockIsFetching.value = false
  mockIsError.value = false
  mockTotal.value = null
  mockIsFetchingNextPage.value = false
  mockHasNextPage.value = false
  fetchNextPage.mockReset()
  refetch.mockReset()
  readSelection.mockReset().mockImplementation(() => Promise.resolve({
    total: mockForms.value.length,
    expected_revisions: Object.fromEntries(mockForms.value.map(form => [form.id, form.definition_revision])),
  }))
  restoreMutate.mockReset().mockResolvedValue({ data: { title: 'ok' } })
  forceDeleteMutate.mockReset().mockResolvedValue(undefined)
  bulkRestoreMutate.mockReset().mockResolvedValue({ restored: 1 })
  bulkForceDeleteMutate.mockReset().mockResolvedValue({ deleted: 1 })
  alertSuccess.mockReset()
  alertError.mockReset()
  announceSignedAllowance.mockReset()
})

describe('/trash page (Phase 5d)', () => {
  it('offers retry on a failed load without claiming the trash is empty', async () => {
    mockIsError.value = true
    const wrapper = mountTrash()
    await nextTick()

    expect(wrapper.find('[data-testid="trash-empty-state"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="trash-no-results"]').exists()).toBe(false)
    const error = wrapper.get('[data-testid="trash-load-error"]')
    expect(error.attributes('role')).toBe('alert')
    expect(error.text()).toContain('dashboard.trash.load_error')
    await error.get('button').trigger('click')
    expect(refetch).toHaveBeenCalledOnce()

    mockIsFetching.value = true
    await nextTick()
    expect(error.get('button').attributes('disabled')).toBeDefined()

    mockIsError.value = false
    mockIsFetching.value = false
    mockForms.value = [{ id: 't1', title: 'Recovered', slug: 'recovered' }]
    await nextTick()
    expect(wrapper.find('[data-testid="trash-load-error"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="trash-list"]').text()).toContain('Recovered')
  })

  it('hides stale counts and destructive actions while a cached query has failed', async () => {
    mockForms.value = [{ id: 't1', title: 'Cached', slug: 'cached' }]
    mockIsError.value = true
    mockHasNextPage.value = true
    const wrapper = mountTrash()
    await nextTick()

    expect(wrapper.find('[data-testid="trash-load-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="trash-list"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="trash-selection-bar"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="trash-empty"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="trash-restore-all"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="trash-load-more"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('dashboard.trash.count_summary')
  })

  it('keeps the same search field during loading and after a search returns no results', async () => {
    mockForms.value = [{ id: 't1', title: 'Original', slug: 'original' }]
    const wrapper = mountTrash()
    const input = wrapper.get('[data-testid="trash-search-input"]')
    await input.setValue('missing')

    mockIsLoading.value = true
    mockForms.value = []
    await nextTick()
    expect(wrapper.get('[data-testid="trash-search-input"]').element).toBe(input.element)

    mockIsLoading.value = false
    await nextTick()
    expect(wrapper.find('[data-testid="trash-no-results"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="trash-search-input"]').element).toBe(input.element)
    expect(wrapper.get<HTMLInputElement>('[data-testid="trash-search-input"]').element.value).toBe('missing')

    await input.setValue('')
    mockForms.value = [{ id: 't1', title: 'Original', slug: 'original' }]
    await nextTick()
    expect(wrapper.find('[data-testid="trash-no-results"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="trash-list"]').exists()).toBe(true)
  })

  it('passes the current workspace id into useTrashedForms', () => {
    mountTrash()

    expect(trashedCalls.length).toBeGreaterThanOrEqual(1)
    const call = trashedCalls[0]
    const unwrapped = (call.workspaceId as { value?: unknown })?.value ?? call.workspaceId
    expect(unwrapped).toBe('ws-1')
  })

  it('renders the empty state when there are no trashed forms', async () => {
    const wrapper = mountTrash()
    await nextTick()

    expect(wrapper.find('[data-testid="trash-empty-state"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="trash-list"]').exists()).toBe(false)
  })

  it('renders the loading skeletons while the initial query is in flight', async () => {
    mockIsLoading.value = true
    const wrapper = mountTrash()
    await nextTick()

    expect(wrapper.find('[data-testid="trash-loading-skeletons"]').exists()).toBe(true)
    expect(wrapper.findAll('.skeleton-stub').length).toBe(4)
  })

  it('renders one TrashedFormCard per trashed form', async () => {
    mockForms.value = [
      { id: 't1', title: 'טיוטה מחוקה', slug: 's1', deleted_at: '2025-04-01T00:00:00Z' },
      { id: 't2', title: 'טופס ארכיון', slug: 's2', deleted_at: '2025-04-10T00:00:00Z' },
    ]

    const wrapper = mountTrash()
    await nextTick()

    const cards = wrapper.findAll('.trashed-form-card-stub')
    expect(cards).toHaveLength(2)
    expect(cards.map((c) => c.attributes('data-form-id'))).toEqual(['t1', 't2'])
    expect(wrapper.find('[data-testid="trash-empty-state"]').exists()).toBe(false)
  })

  it('opens the confirmation modal when a card requests force-delete', async () => {
    mockForms.value = [{ id: 't1', title: 'רגיש', slug: 's1' }]
    const wrapper = mountTrash()
    await nextTick()

    // Modal starts closed.
    expect(wrapper.find('[data-testid="trash-confirm-modal"]').attributes('data-open')).toBe('false')

    await wrapper.find('.trashed-form-card-stub').trigger('click')
    await nextTick()

    expect(wrapper.find('[data-testid="trash-confirm-modal"]').attributes('data-open')).toBe('true')
    expect(wrapper.find('[data-testid="trash-confirm-modal"]').attributes('aria-label')).toBe('dashboard.trash.confirm_title')
    // Force-delete mutation must NOT run until the user confirms.
    expect(forceDeleteMutate).not.toHaveBeenCalled()
  })

  it('invokes the force-delete mutation only after confirm, then closes the modal', async () => {
    mockForms.value = [{ id: 1, title: 'רגיש', slug: 'slug-t1', definition_revision: 7 }]
    const wrapper = mountTrash()
    await nextTick()

    await wrapper.find('.trashed-form-card-stub').trigger('click')
    await nextTick()

    const confirmBtn = wrapper.find('[data-testid="trash-confirm-delete"]')
    expect(confirmBtn.exists()).toBe(true)
    await confirmBtn.trigger('click')
    await flushPromises()

    expect(forceDeleteMutate).toHaveBeenCalledWith({ slug: 'slug-t1', expectedRevision: 7 })
    expect(alertSuccess).toHaveBeenCalled()
    expect(wrapper.find('[data-testid="trash-confirm-modal"]').attributes('data-open')).toBe('false')
  })

  it('cancel button closes the modal without running the mutation', async () => {
    mockForms.value = [{ id: 't1', title: 'רגיש', slug: 'slug-t1' }]
    const wrapper = mountTrash()
    await nextTick()

    await wrapper.find('.trashed-form-card-stub').trigger('click')
    await nextTick()

    await wrapper.find('[data-testid="trash-confirm-cancel"]').trigger('click')
    await flushPromises()

    expect(forceDeleteMutate).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="trash-confirm-modal"]').attributes('data-open')).toBe('false')
  })

  it('shows a load-more button when more pages are available', async () => {
    mockForms.value = [{ id: 't1', title: 'A', slug: 's1' }]
    mockHasNextPage.value = true
    const wrapper = mountTrash()
    await nextTick()

    const loadMore = wrapper.find('[data-testid="trash-load-more"]')
    expect(loadMore.exists()).toBe(true)
    await loadMore.trigger('click')
    expect(fetchNextPage).toHaveBeenCalled()
  })
})

describe('/trash selection + bulk actions', () => {
  it('shows a mixed checkbox for a partial selection and selects the rest when checked', async () => {
    mockForms.value = [
      { id: 't1', title: 'A', slug: 's1' },
      { id: 't2', title: 'B', slug: 's2' },
    ]
    const wrapper = mountTrash()
    await wrapper.findAll('.card-select')[0].trigger('click')
    await nextTick()

    const checkbox = wrapper.get('[data-testid="trash-select-all"] input')
    expect(checkbox.attributes('aria-checked')).toBe('mixed')
    await checkbox.setValue(true)
    await nextTick()
    expect(checkbox.attributes('aria-checked')).toBe('true')
    expect(wrapper.findAll('.trashed-form-card-stub').every(card => card.attributes('data-selected') === 'true')).toBe(true)

    await checkbox.setValue(false)
    await nextTick()
    expect(checkbox.attributes('aria-checked')).toBe('false')
    expect(wrapper.find('[data-testid="trash-selected-count"]').exists()).toBe(false)
  })

  it('makes global action scope explicit when a search filters the visible trash', async () => {
    mockForms.value = [
      { id: 't1', title: 'Copy A', slug: 's1' },
      { id: 't2', title: 'Copy B', slug: 's2' },
    ]
    const wrapper = mountTrash()
    await wrapper.get('[data-testid="trash-search-input"]').setValue('Copy')
    await wrapper.get('[data-testid="trash-empty"]').trigger('click')
    await flushPromises()

    const modal = wrapper.get('[data-testid="trash-bulk-confirm-modal"]')
    expect(modal.text()).toContain('dashboard.trash.confirm_empty_filtered_body')
    await modal.get('[data-testid="trash-bulk-cancel"]').trigger('click')
    expect(bulkForceDeleteMutate).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="trash-restore-all"]').trigger('click')
    await flushPromises()
    expect(modal.text()).toContain('dashboard.trash.confirm_restore_all_filtered_body')
    await modal.get('[data-testid="trash-bulk-cancel"]').trigger('click')
    expect(bulkRestoreMutate).not.toHaveBeenCalled()
  })

  it('selects every loaded form via select-all and surfaces bulk actions', async () => {
    mockForms.value = [
      { id: 't1', title: 'A', slug: 's1' },
      { id: 't2', title: 'B', slug: 's2' },
    ]
    const wrapper = mountTrash()
    await nextTick()

    expect(wrapper.find('[data-testid="trash-restore-selected"]').exists()).toBe(false)

    const selectAll = wrapper.find('[data-testid="trash-select-all"] input')
    await selectAll.setValue(true)
    await nextTick()

    expect(wrapper.find('[data-testid="trash-selected-count"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="trash-restore-selected"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="trash-delete-selected"]').exists()).toBe(true)
  })

  it('restores the selected forms with their slugs', async () => {
    mockForms.value = [
      { id: 1, title: 'A', slug: 's1', definition_revision: 7 },
      { id: 2, title: 'B', slug: 's2', definition_revision: 8 },
    ]
    const wrapper = mountTrash()
    await nextTick()

    // Select the first card only.
    await wrapper.findAll('.card-select')[0].trigger('click')
    await nextTick()

    await wrapper.find('[data-testid="trash-restore-selected"]').trigger('click')
    await flushPromises()

    expect(bulkRestoreMutate).toHaveBeenCalledWith({ workspaceId: 'ws-1', slugs: ['s1'], expectedRevisions: { 1: 7 } })
    expect(alertSuccess).toHaveBeenCalled()
    expect(announceSignedAllowance).not.toHaveBeenCalled()
  })

  it('says once what the account\'s signed documents mean for restored live signature forms', async () => {
    mockForms.value = [
      { id: 1, title: 'A', slug: 's1', definition_revision: 7 },
      { id: 2, title: 'B', slug: 's2', definition_revision: 8 },
      { id: 3, title: 'C', slug: 's3', definition_revision: 9 },
    ]
    const allowance = { limit: 5, used: 2, state: 'ok' }
    bulkRestoreMutate.mockResolvedValue({ restored: 3, skipped: 0, signature_form_ids: [1, 3], signed_allowance: allowance })
    const wrapper = mountTrash()
    await nextTick()

    for (const select of wrapper.findAll('.card-select')) await select.trigger('click')
    await nextTick()
    await wrapper.find('[data-testid="trash-restore-selected"]').trigger('click')
    await flushPromises()

    expect(alertSuccess).toHaveBeenCalled()
    expect(announceSignedAllowance).toHaveBeenCalledExactlyOnceWith({
      payload: allowance,
      workspace: mockWorkspace.value,
      publishedCount: 3,
      signatureCount: 2,
      surface: 'trash_bulk_restore',
      action: 'restore',
    })
  })

  it('deletes the selected forms only after confirming the bulk modal', async () => {
    mockForms.value = [{ id: 1, title: 'A', slug: 's1', definition_revision: 7 }]
    const wrapper = mountTrash()
    await nextTick()

    await wrapper.find('.card-select').trigger('click')
    await nextTick()

    await wrapper.find('[data-testid="trash-delete-selected"]').trigger('click')
    await nextTick()
    // Not run until confirm.
    expect(bulkForceDeleteMutate).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="trash-bulk-confirm-modal"]').attributes('data-open')).toBe('true')
    expect(wrapper.find('[data-testid="trash-bulk-confirm-modal"]').attributes('aria-label')).toBe('dashboard.trash.confirm_bulk_delete_title')

    await wrapper.find('[data-testid="trash-bulk-confirm"]').trigger('click')
    await flushPromises()

    expect(bulkForceDeleteMutate).toHaveBeenCalledWith({ workspaceId: 'ws-1', slugs: ['s1'], expectedRevisions: { 1: 7 } })
  })

  it('empties the entire trash with the all sentinel after confirm', async () => {
    mockForms.value = [{ id: 1, title: 'A', slug: 's1', definition_revision: 7 }]
    readSelection.mockResolvedValue({ total: 2, expected_revisions: { 1: 7, 77: 4 } })
    const wrapper = mountTrash()
    await nextTick()

    await wrapper.find('[data-testid="trash-empty"]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="trash-bulk-confirm"]').trigger('click')
    await flushPromises()

    expect(readSelection).toHaveBeenCalledWith('ws-1', { query: { selection: true } })
    expect(bulkForceDeleteMutate).toHaveBeenCalledWith({ workspaceId: 'ws-1', slugs: 'all', expectedRevisions: { 1: 7, 77: 4 } })
  })

  it('restores the entire trash with the all sentinel after confirm', async () => {
    mockForms.value = [{ id: 1, title: 'A', slug: 's1', definition_revision: 7 }]
    readSelection.mockResolvedValue({ total: 2, expected_revisions: { 1: 7, 77: 4 } })
    const wrapper = mountTrash()
    await nextTick()

    await wrapper.find('[data-testid="trash-restore-all"]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid="trash-bulk-confirm"]').trigger('click')
    await flushPromises()

    expect(readSelection).toHaveBeenCalledWith('ws-1', { query: { selection: true } })
    expect(bulkRestoreMutate).toHaveBeenCalledWith({ workspaceId: 'ws-1', slugs: 'all', expectedRevisions: { 1: 7, 77: 4 } })
  })

  it('does not rebase the selected revisions when a list refresh arrives before confirmation', async () => {
    mockForms.value = [{ id: 1, title: 'A', slug: 's1', definition_revision: 7 }]
    const wrapper = mountTrash()
    await wrapper.get('.card-select').trigger('click')
    await wrapper.get('[data-testid="trash-delete-selected"]').trigger('click')
    mockForms.value = [{ id: 1, title: 'Changed elsewhere', slug: 's1', definition_revision: 8 }]
    await nextTick()
    await wrapper.get('[data-testid="trash-bulk-confirm"]').trigger('click')
    await flushPromises()
    expect(bulkForceDeleteMutate).toHaveBeenCalledWith({
      workspaceId: 'ws-1', slugs: ['s1'], expectedRevisions: { 1: 7 },
    })
  })

  it('does not clear a new selection when an older restore completes', async () => {
    let finish!: (value: object) => void
    bulkRestoreMutate.mockReturnValue(new Promise(resolve => { finish = resolve }))
    mockForms.value = [
      { id: 1, title: 'A', slug: 's1', definition_revision: 7 },
      { id: 2, title: 'B', slug: 's2', definition_revision: 4 },
    ]
    const wrapper = mountTrash()
    await wrapper.findAll('.card-select')[0].trigger('click')
    await wrapper.get('[data-testid="trash-restore-selected"]').trigger('click')
    await wrapper.findAll('.card-select')[0].trigger('click')
    await wrapper.findAll('.card-select')[1].trigger('click')
    finish({ restored: 1 })
    await flushPromises()
    expect(wrapper.findAll('.trashed-form-card-stub')[1].attributes('data-selected')).toBe('true')
    expect(alertSuccess).not.toHaveBeenCalled()
  })

  it('ignores a global-selection response after switching workspaces away and back', async () => {
    let finish!: (value: object) => void
    readSelection.mockReturnValue(new Promise(resolve => { finish = resolve }))
    mockForms.value = [{ id: 1, title: 'A', slug: 's1', definition_revision: 7 }]
    const wrapper = mountTrash()
    await wrapper.get('[data-testid="trash-empty"]').trigger('click')
    mockWorkspace.value = { id: 'ws-2' }
    await nextTick()
    mockWorkspace.value = { id: 'ws-1' }
    await nextTick()
    finish({ total: 1, expected_revisions: { 1: 7 } })
    await flushPromises()
    expect(wrapper.get('[data-testid="trash-bulk-confirm-modal"]').attributes('data-open')).toBe('false')
    expect(bulkForceDeleteMutate).not.toHaveBeenCalled()
  })
})
