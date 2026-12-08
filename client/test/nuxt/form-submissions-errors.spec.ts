// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'

enableAutoUnmount(afterEach)

const isError = ref(false)
const requestError = ref<unknown>(null)
const isFetching = ref(false)
const submissions = ref<Array<{ id: number }>>([])
const currentUser = ref<{ id: number; submissions_tour_completed_at: string | null }>({
  id: 1,
  submissions_tour_completed_at: '2026-01-01',
})
const refetch = vi.fn()
const setSearch = vi.fn()
const startTour = vi.fn()

vi.mock('~/composables/query/forms/useFormSubmissions', () => ({
  useFormSubmissions: () => ({
    paginatedList: () => ({
      submissions,
      pagination: ref({ current_page: 1, last_page: 1, total: 0 }),
      isLoading: ref(false),
      isFetching,
      isError,
      error: requestError,
      refetch,
      setSearch,
      setPage: vi.fn(),
      setStatus: vi.fn(),
    }),
  }),
}))

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({
    user: () => ({ data: currentUser }),
    completeTour: () => ({ mutate: vi.fn() }),
  }),
}))

vi.mock('~/composables/useSubmissionsTour', () => ({
  useSubmissionsTour: () => ({ startTour }),
}))

// The table's column and export controls are plan-gated, so setup now reads the
// current workspace. These cases are about request failures, not entitlements.
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref(null) }),
}))

vi.mock('~/components/open/tables/OpenTable.vue', () => ({
  default: {
    name: 'OpenTable',
    props: ['data', 'loading'],
    emits: ['search'],
    data: () => ({ search: '' }),
    template: `<div data-testid="submissions-table">
      <input v-model="search" @input="$emit('search', $event.target.value)" />
      <span>{{ data.length }}</span>
    </div>`,
  },
}))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import FormSubmissions from '~/components/open/forms/components/FormSubmissions.vue'

const mountSubmissions = () => mount(FormSubmissions, {
  attachTo: document.body,
  props: { form: { id: 1, title: 'Feedback', properties: [] } },
  global: {
    mocks: { $t: (key: string) => key },
    stubs: {
      DashboardLoadingBlock: { template: '<div><slot /></div>' },
      USkeleton: true,
      UIcon: true,
      UButton: {
        props: ['label', 'loading'],
        emits: ['click'],
        template: '<button :disabled="loading" @click="$emit(\'click\')">{{ label }}</button>',
      },
    },
  },
})

beforeEach(() => {
  isError.value = false
  requestError.value = null
  isFetching.value = false
  submissions.value = []
  currentUser.value = { id: 1, submissions_tour_completed_at: '2026-01-01' }
  refetch.mockReset()
  setSearch.mockReset()
  startTour.mockReset()
})

describe('submission request errors', () => {
  it('offers retry instead of displaying the empty submissions table', async () => {
    isError.value = true
    const wrapper = mountSubmissions()
    const error = wrapper.get('[data-testid="submissions-load-error"]')

    expect(error.attributes('role')).toBe('alert')
    expect(error.text()).toContain('forms.submissions.load_error')
    expect(wrapper.get('[data-testid="submissions-table"]').isVisible()).toBe(false)
    await error.get('button').trigger('click')
    expect(refetch).toHaveBeenCalledOnce()

    isFetching.value = true
    await nextTick()
    expect(error.get('button').attributes('disabled')).toBeDefined()
  })

  it('keeps the table search intact while a failed request recovers', async () => {
    const wrapper = mountSubmissions()
    expect(wrapper.get('[data-testid="submissions-table"]').isVisible()).toBe(true)
    await wrapper.get('input').setValue('Jane')
    expect(setSearch).toHaveBeenCalledWith('Jane')

    isError.value = true
    await nextTick()
    expect(wrapper.get('[data-testid="submissions-table"]').isVisible()).toBe(false)

    isError.value = false
    submissions.value = [{ id: 1 }]
    await nextTick()
    expect(wrapper.get('[data-testid="submissions-table"]').isVisible()).toBe(true)
    expect(wrapper.get('input').element.value).toBe('Jane')
  })

  it('preserves the readable server explanation in the retry state', () => {
    const message = '\u05e0\u05d0 \u05dc\u05e0\u05e1\u05d5\u05ea \u05e9\u05d5\u05d1'
    isError.value = true
    requestError.value = { data: { message } }
    const wrapper = mountSubmissions()

    expect(wrapper.get('[data-testid="submissions-load-error"]').text()).toContain(message)
  })

  it('waits for error recovery before offering the first-visit tour, and starts it only when asked', async () => {
    isError.value = true
    currentUser.value = { id: 1, submissions_tour_completed_at: null }
    const wrapper = mountSubmissions()
    expect(wrapper.find('[data-testid="submissions-tour-offer"]').exists()).toBe(false)

    isError.value = false
    await nextTick()
    await nextTick()
    expect(wrapper.find('[data-testid="submissions-tour-offer"]').exists()).toBe(true)
    expect(startTour).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="submissions-tour-offer-start"]').trigger('click')
    expect(startTour).toHaveBeenCalledOnce()
    expect(startTour.mock.calls[0][0]).not.toHaveProperty('auto')
  })
})
