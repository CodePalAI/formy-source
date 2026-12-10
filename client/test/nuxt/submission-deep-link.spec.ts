// @vitest-environment nuxt
//
// The owner's response email links to `/forms/{slug}/show/submissions?view=<id>`.
// That link must open the one response it names: from the loaded page when it
// is there, fetched on its own when it is not, and never anything at all when
// the id is foreign or malformed (the list just shows).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { attachSubmissionVersion } from '~/lib/forms/submission-revision.js'

enableAutoUnmount(afterEach)

const { routeState, fetchSubmission } = vi.hoisted(() => ({
  routeState: { value: { query: {} as Record<string, string> } },
  fetchSubmission: vi.fn(),
}))

mockNuxtImport('useRoute', () => () => routeState.value)

vi.mock('~/api/forms', () => ({
  formsApi: { submissions: { fetch: fetchSubmission } },
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ error: vi.fn(), success: vi.fn(), confirm: vi.fn() }),
}))
vi.mock('~/composables/query/forms/useFormSubmissions', () => ({
  useFormSubmissions: () => ({
    deleteSubmission: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
    deleteMultiSubmissions: () => ({ mutateAsync: vi.fn(), isPending: { value: false } }),
  }),
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: { value: { id: 1, is_readonly: false } } }),
}))
vi.mock('../../components/open/components/ViewSubmissionModal.vue', () => ({
  default: {
    name: 'ViewSubmissionModal',
    props: ['show', 'data', 'submissionId', 'form', 'canManage'],
    template: '<div data-testid="view-modal" />',
  },
}))
vi.mock('../../components/open/components/EditSubmissionModal.vue', () => ({
  default: { name: 'EditSubmissionModal', template: '<div />' },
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

const form = {
  id: 42,
  definition_revision: 1,
  slug: 'rental',
  title: 'Rental application',
  properties: [{ id: 'name', name: 'Full name', type: 'text' }],
}

const version = (id: number) => ({
  id, form_id: 42, form_revision: 1, submission_revision: 1, etag: `"submission-42-${id}-v1"`,
})
const data = [7, 8].map(id => attachSubmissionVersion({ id, created_at: '2026-07-29 10:49:00', name: `Person ${id}` }, version(id)))

const stubs = {
  UInput: { template: '<div />' },
  USelectMenu: { template: '<div />' },
  UButton: { template: '<button type="button">{{ label }}</button>', props: ['label'] },
  UTooltip: { template: '<div><slot /></div>' },
  UPagination: { template: '<nav />' },
  UCheckbox: { template: '<input type="checkbox" />' },
  UIcon: { template: '<i />' },
  UTable: { template: '<table />' },
  UDropdownMenu: { template: '<div><slot /></div>' },
  UAlert: { template: '<div />' },
  USkeleton: { template: '<div />' },
  TableColumnManager: true,
}

const mountTable = (props = {}) => mount(OpenTable, {
  props: { form, data, loading: false, pagination: { current_page: 1, last_page: 3, per_page: 100, total: 250 }, ...props },
  global: { stubs, mocks: { $t: (key: string) => key } },
})

const modal = (wrapper: ReturnType<typeof mountTable>) => wrapper.findComponent({ name: 'ViewSubmissionModal' })

beforeEach(() => {
  window.localStorage.clear()
  fetchSubmission.mockReset()
  routeState.value = { query: {} }
})

describe('opening a response from a link', () => {
  it('opens the response when it is on the loaded page', async () => {
    routeState.value = { query: { view: '8' } }
    const wrapper = mountTable()
    await flushPromises()

    expect(modal(wrapper).props('show')).toBe(true)
    expect(modal(wrapper).props('submissionId')).toBe(8)
    expect(fetchSubmission).not.toHaveBeenCalled()
  })

  it('waits for the list, then fetches a response that is on another page', async () => {
    routeState.value = { query: { view: '301' } }
    fetchSubmission.mockResolvedValue({
      type: 'success',
      data: { ...version(301), data: { id: 301, created_at: '2026-01-02 09:00:00', name: 'Idit' } },
    })
    const wrapper = mountTable({ data: [], loading: true })
    await flushPromises()
    expect(fetchSubmission).not.toHaveBeenCalled()

    await wrapper.setProps({ data, loading: false })
    await flushPromises()

    expect(fetchSubmission).toHaveBeenCalledTimes(1)
    expect(fetchSubmission).toHaveBeenCalledWith(42, 301)
    expect(modal(wrapper).props('show')).toBe(true)
    expect(modal(wrapper).props('submissionId')).toBe(301)
    // Shown on its own, so previous/next cannot jump into rows around it.
    expect(modal(wrapper).props('data').map((row: { id: number }) => row.id)).toEqual([301])
  })

  it('just shows the list for a response it cannot open', async () => {
    routeState.value = { query: { view: '999' } }
    fetchSubmission.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }))
    const wrapper = mountTable()
    await flushPromises()

    expect(fetchSubmission).toHaveBeenCalledTimes(1)
    expect(modal(wrapper).props('show')).toBe(false)
    expect(wrapper.find('[data-testid="submission-overview-row"]').exists()).toBe(true)
  })

  it('ignores an id that is not a positive whole number', async () => {
    for (const view of ['abc', '-3', '1.5', '0']) {
      routeState.value = { query: { view } }
      const wrapper = mountTable()
      await flushPromises()
      expect(modal(wrapper).props('show')).toBe(false)
      wrapper.unmount()
    }
    expect(fetchSubmission).not.toHaveBeenCalled()
  })
})
