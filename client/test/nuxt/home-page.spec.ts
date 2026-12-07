// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { ref, nextTick, unref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useState } from '#app'

/**
 * Phase 4 — `/home` Hebrew OpnForm-parity dashboard component contract.
 *
 * These tests stub out `useFormsList` + `useCurrentWorkspace` and assert the
 * render-time contract of `client/pages/home.vue`:
 *   - Binds search input + status tabs to reactive state (debounced reads).
 *   - Passes the active workspace id + filter state into `useFormsList`.
 *   - Renders FormCard grid / skeletons / empty state in the right branches.
 *   - Exposes a load-more button only when `hasNextPage` is true.
 *   - Counts flow into tab labels (workspace-wide, unfiltered).
 *
 * Real HTTP + TanStack Query integration is covered by the BE feature test
 * `api/tests/Feature/Forms/DashboardListFilterTest.php`.
 */

// ---- Stubs ----

const debounceMode = vi.hoisted(() => ({ real: false }))
// Most cases test query wiring; the programmatic-reset case uses the real timer.
vi.mock('@vueuse/core', async (orig) => {
  const actual = await orig<typeof import('@vueuse/core')>()
  return {
    ...actual,
    refDebounced: (...args: Parameters<typeof actual.refDebounced>) => debounceMode.real
      ? actual.refDebounced(...args)
      : args[0],
  }
})

enableAutoUnmount(afterEach)

const mockWorkspace = ref<{
  id: string | null
  is_readonly?: boolean
  features?: { ai_generation: boolean }
} | null>({ id: 'ws-1' })
const openUserSettings = vi.fn()
vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openUserSettings }),
}))
const mockWorkspaceLoading = ref(false)
const mockWorkspaceFetching = ref(false)
const mockWorkspaceError = ref(false)
const refetchWorkspace = vi.fn()
const workspaceState = () => ({
  current: mockWorkspace,
  isLoading: mockWorkspaceLoading,
  isFetching: mockWorkspaceFetching,
  isError: mockWorkspaceError,
  refetch: refetchWorkspace,
})
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => workspaceState(),
}))

// `useFormsList` stub — records every invocation so tests can assert the
// workspaceId + filters the page passes in, and returns an imperatively
// controllable response shape.
type FormsListCall = {
  workspaceId: unknown
  options: Record<string, unknown>
}
const formsListCalls: FormsListCall[] = []
const mockForms = ref<Array<Record<string, unknown>>>([])
const mockFolders = ref<Array<Record<string, unknown>>>([])
const mockCounts = ref<{ all: number; public: number; draft: number }>({ all: 0, public: 0, draft: 0 })
const mockStats = ref<{ forms: number; submissions: number; views: number; trend?: number[]; trend_dates?: string[] }>({ forms: 0, submissions: 0, views: 0 })
const mockTags = ref<string[]>([])
const mockTotal = ref(0)
const mockIsError = ref(false)
const mockNextPageError = ref(false)
const mockIsLoading = ref(false)
const mockIsFetching = ref(false)
const mockIsFetchingNextPage = ref(false)
const mockIsPlaceholderData = ref(false)
const mockHasNextPage = ref(false)
const fetchNextPage = vi.fn()
const refetchForms = vi.fn()
const invalidateQueries = vi.fn()
vi.mock('@tanstack/vue-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => ({ invalidateQueries }),
}))
const cookies = new Map<string, ReturnType<typeof ref>>()
mockNuxtImport('useCookie', () => (name: string, options?: { default?: () => unknown }) => {
  if (!cookies.has(name)) cookies.set(name, ref(options?.default?.()))
  return cookies.get(name)
})

vi.mock('~/composables/query/forms/useFormsList', () => ({
  useFormsList: (workspaceId: unknown, options: Record<string, unknown>) => {
    formsListCalls.push({ workspaceId, options })
    return {
      forms: mockForms,
      counts: mockCounts,
      stats: mockStats,
      folders: mockFolders,
      tags: mockTags,
      total: mockTotal,
      isError: mockIsError,
      isFetchNextPageError: mockNextPageError,
      isLoading: mockIsLoading,
      isFetching: mockIsFetching,
      isFetchingNextPage: mockIsFetchingNextPage,
      isPlaceholderData: mockIsPlaceholderData,
      hasNextPage: mockHasNextPage,
      fetchNextPage,
      refetch: refetchForms,
    }
  },
}))

// `useAuth().user()` powers the greeting. Return a null user (plain ref-shaped
// object) so the page falls back to the title without a real QueryClient.
// `completeTour()` is the guided-tour mutation; a null user never
// triggers the tour, but the page still creates the mutation during setup.
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({
    user: () => ({ data: { value: null } }),
    completeTour: () => ({ mutate: vi.fn() }),
  }),
}))

// The guided tour needs a real DOM to measure anchors; it is covered by
// `test/unit/guided-tours.test.ts` and stubbed out here.
vi.mock('~/composables/useDashboardTour', () => ({
  useDashboardTour: () => ({ isRunning: ref(false), startTour: vi.fn(), stopTour: vi.fn() }),
}))

// `useCurrentWorkspace` via the unauto-imported Nuxt shim (the page calls it
// as an auto-imported global, so we expose the mocked composable on
// `globalThis` to match the shape the test env expects).
;(globalThis as unknown as { useCurrentWorkspace: () => unknown }).useCurrentWorkspace =
  workspaceState
;(globalThis as unknown as { useI18n: () => unknown }).useI18n = () => ({
  // The page now consumes `locale` (via `useAppDirection`) so the dir attr
  // tracks the active i18n locale instead of being hard-coded to RTL.
  locale: ref('he'),
  t: (key: string, params?: Record<string, unknown>) => {
    if (params && 'count' in params) return `${key}::${params.count}`
    return key
  },
})
;(globalThis as unknown as { useOpnSeoMeta: (_: unknown) => void }).useOpnSeoMeta = () => {}
;(globalThis as unknown as { definePageMeta: (_: unknown) => void }).definePageMeta = () => {}

// ---- Import the page under test (after mocks are in place) ----
// @ts-expect-error — Vue SFC imports don't carry TS types here.
import HomePage from '../../pages/home.vue'

function mountHome() {
  return mount(HomePage, {
    attachTo: document.body,
    global: {
      stubs: {
        // The employee-onboarding row reads its own gate and overview query;
        // it has its own coverage and is not what this page test is about.
        EmployeesHomeEntry: true,
        // Stub Nuxt UI + NuxtLink + FormCard so we don't pull in their
        // full dependency trees in the jsdom env. We assert via props/data
        // attributes instead of concrete UI library behaviour.
        UDropdownMenu: {
          props: ['items'],
          template: '<div class="u-dropdown-stub"><slot /></div>',
        },
        UButton: {
          props: ['to', 'label', 'loading', 'disabled'],
          emits: ['click'],
          template: `<button
            class="u-button-stub"
            :data-to="JSON.stringify(to ?? null)"
            :data-loading="loading"
            :data-disabled="disabled"
            :disabled="disabled || loading"
            :data-testid="$attrs['data-testid']"
            @click="$emit('click')"
          >{{ label || 'btn' }}<slot /></button>`,
        },
        UInput: {
          inheritAttrs: false,
          props: ['modelValue', 'placeholder', 'size'],
          emits: ['update:modelValue'],
          template: `<div><input
            v-bind="$attrs"
            class="u-input-stub"
            :value="modelValue"
            :placeholder="placeholder"
            :data-testid="$attrs['data-testid']"
            @input="$emit('update:modelValue', $event.target.value)"
          /><slot name="trailing" /></div>`,
        },
        UAlert: {
          props: ['title', 'description'],
          template: '<div role="alert">{{ title }} {{ description }}<slot name="actions" /></div>',
        },
        UTabs: {
          props: ['modelValue', 'items'],
          emits: ['update:modelValue'],
          template: `<div
            class="u-tabs-stub"
            :data-testid="$attrs['data-testid']"
          ><button
            v-for="item in items"
            :key="item.value"
            class="u-tab-stub"
            :data-tab-value="item.value"
            :data-active="modelValue === item.value"
            @click="$emit('update:modelValue', item.value)"
          >{{ item.label }}</button></div>`,
        },
        UIcon: { template: '<i class="u-icon-stub" />' },
        I18nT: { template: '<span><slot name="name" /></span>' },
        UCheckbox: {
          props: ['modelValue', 'label', 'disabled'],
          emits: ['update:modelValue'],
          template: `<label><input type="checkbox" :checked="modelValue === true" :aria-checked="modelValue === 'indeterminate' ? 'mixed' : String(modelValue)" :disabled="disabled" @change="$emit('update:modelValue', $event.target.checked)">{{ label }}</label>`,
        },
        UTooltip: { template: '<span><slot /></span>' },
        USelect: {
          props: ['modelValue', 'items'],
          emits: ['update:modelValue'],
          template: `<select
            class="u-select-stub"
            :value="modelValue"
            :data-testid="$attrs['data-testid']"
            @change="$emit('update:modelValue', $event.target.value)"
          ><option v-for="item in items" :key="item.value" :value="item.value">{{ item.label }}</option></select>`,
        },
        NuxtLink: { props: ['to'], template: '<a><slot /></a>' },
        ClientOnly: { template: '<div><slot /></div>' },
        FormCard: {
          name: 'FormCard',
          props: ['form', 'selected', 'selectionDisabled', 'selectable', 'canEdit', 'folderName', 'view'],
          emits: ['update:selected'],
          template: `<div class="form-card-stub" :data-form-id="form.id" :data-testid="$attrs['data-testid']">
            <button v-if="selectable" class="select-form-stub" :disabled="selectionDisabled" @click="$emit('update:selected', !selected)">select</button>
            {{ form.title }}
          </div>`,
        },
        FormCardSkeleton: { template: '<div class="skeleton-stub" />' },
        FormImportModal: { template: '<div class="form-import-modal-stub" />' },
        // Stubbed for the same reason: it owns a TanStack Query client and an
        // upload pipeline of its own, neither of which is part of the dashboard
        // contract under test here.
        BulkDocumentImportModal: { template: '<div class="bulk-document-import-modal-stub" />' },
        // Stubbed: pulls in `useAuth` (TanStack Query) which needs a real
        // QueryClient provider; not part of the home dashboard contract here.
        EmailVerificationBanner: { template: '<div class="email-verification-banner-stub" />' },
        PlanGiftBanner: true,
        PlanUsageBanner: true,
        OnboardingSignupSourceCard: true,
        // Dashboard-redesign children — each owns its own TanStack Query
        // composable, so they're stubbed here; their behaviour is covered by
        // dedicated unit/feature tests.
        KpiCards: { name: 'KpiCards', props: ['stats', 'counts', 'weeklySeries'], template: '<div class="kpi-cards-stub" />' },
        ResponseTrend: { name: 'ResponseTrend', props: ['values', 'dates'], template: '<div class="response-trend-stub" />' },
        OnboardingChecklist: {
          name: 'OnboardingChecklist',
          emits: ['show-drafts', 'show-public'],
          template: '<div class="onboarding-stub"><button data-choose-published @click="$emit(\'show-public\')">Choose a published form</button></div>',
        },
        FolderRail: {
          name: 'FolderRail',
          props: ['folders', 'modelValue', 'canManage'],
          emits: ['update:modelValue'],
          template: `<div class="folder-rail-stub">
            <button v-for="folder in folders" :key="folder.id" @click="$emit('update:modelValue', folder.id)">{{ folder.name }}</button>
          </div>`,
        },
        TagFilter: { name: 'TagFilter', props: ['modelValue', 'tags'], emits: ['update:modelValue'], template: '<div class="tag-filter-stub" />' },
        ActivityFeed: { name: 'ActivityFeed', props: ['enabled'], template: '<div class="activity-feed-stub" />' },
        BulkActionBar: { name: 'BulkActionBar', props: ['ids'], emits: ['done', 'clear'], template: '<div class="bulk-bar-stub" />' },
        // Owns the public template catalog query; covered by
        // `dashboard-template-suggestions.spec.ts`.
        DashboardTemplateSuggestions: {
          name: 'DashboardTemplateSuggestions',
          props: ['query', 'aiAvailable'],
          emits: ['start-ai'],
          template: '<div data-testid="template-suggestions-stub" :data-query="query" :data-ai="String(aiAvailable)"><button data-start-ai @click="$emit(\'start-ai\')">ai</button></div>',
        },
      },
      mocks: {
        $t: (key: string, params?: Record<string, unknown>) => {
          if (params && 'count' in params) return `${key}::${params.count}`
          if (params && 'shown' in params) return `${key}::${params.shown}/${params.total}`
          return key
        },
      },
    },
  })
}

beforeEach(() => {
  debounceMode.real = false
  useState('featureFlags', () => ({})).value = {}
  openUserSettings.mockReset()
  formsListCalls.length = 0
  mockWorkspace.value = { id: 'ws-1' }
  mockWorkspaceLoading.value = false
  mockWorkspaceFetching.value = false
  mockWorkspaceError.value = false
  mockForms.value = []
  mockFolders.value = []
  mockCounts.value = { all: 0, public: 0, draft: 0 }
  mockStats.value = { forms: 0, submissions: 0, views: 0 }
  mockTags.value = []
  mockTotal.value = 0
  mockIsError.value = false
  mockNextPageError.value = false
  mockIsLoading.value = false
  mockIsFetching.value = false
  mockIsFetchingNextPage.value = false
  mockIsPlaceholderData.value = false
  mockHasNextPage.value = false
  fetchNextPage.mockReset()
  refetchForms.mockReset()
  invalidateQueries.mockReset()
  refetchWorkspace.mockReset()
  cookies.clear()
})

describe('/home page (Phase 4)', () => {
  it('does not advertise Lite to unlock AI when it is disabled for the workspace', async () => {
    useState('featureFlags', () => ({})).value = { ai_features: true }
    mockWorkspace.value = { id: 'ws-1', features: { ai_generation: false } }
    const wrapper = mountHome()
    const button = wrapper.get('[data-testid="dashboard-quickstart-ai"]')

    expect(button.text()).toContain('forms.create.base.ai_unavailable_badge')
    expect(button.text()).not.toContain('forms.create.base.ai_upgrade_badge')
    await button.trigger('click')
    expect(openUserSettings).toHaveBeenCalledWith('billing')
  })

  it('gives the search field an accessible name', () => {
    const wrapper = mountHome()

    expect(wrapper.get('[data-testid="dashboard-search-input"]').attributes('aria-label'))
      .toBe('dashboard.forms.search_placeholder')
  })

  it('shows a recoverable fetch error instead of claiming the workspace has no forms', async () => {
    mockIsError.value = true
    const wrapper = mountHome()
    await nextTick()

    expect(wrapper.find('[data-testid="dashboard-empty-state"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="dashboard-no-results"]').exists()).toBe(false)
    const error = wrapper.get('[data-testid="dashboard-load-error"]')
    expect(error.attributes('role')).toBe('alert')
    expect(error.text()).toContain('dashboard.forms.load_error_body')
    await error.get('button').trigger('click')
    expect(refetchForms).toHaveBeenCalledOnce()

    mockIsError.value = false
    mockForms.value = [{ id: 1, title: 'Recovered form' }]
    await nextTick()
    expect(wrapper.find('[data-testid="dashboard-load-error"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="dashboard-form-grid"]').text()).toContain('Recovered form')
  })

  it('wires the current workspace id into useFormsList', () => {
    mountHome()

    expect(formsListCalls).toHaveLength(1)
    const call = formsListCalls[0]
    // workspaceId is passed as a computed ref; unwrap to check value.
    const unwrapped = (call.workspaceId as { value?: unknown })?.value ?? call.workspaceId
    expect(unwrapped).toBe('ws-1')
    // Initial filter state.
    expect((call.options.status as { value: unknown }).value).toBe('all')
    expect((call.options.search as { value: unknown }).value).toBe('')
  })

  it('chooses published forms with a clean workspace filter instead of guessing a form from the current page', async () => {
    mockForms.value = [{ id: 'draft-only-page', title: 'Draft in filtered results' }]
    mockCounts.value = { all: 2, public: 1, draft: 1 }
    const wrapper = mountHome()
    await wrapper.get('[data-testid="dashboard-search-input"]').setValue('a narrow search')
    await wrapper.get('[data-choose-published]').trigger('click')
    await nextTick()
    const filters = formsListCalls[0].options
    expect(unref(filters.status)).toBe('public')
    expect(unref(filters.search)).toBe('')
    expect(unref(formsListCalls[0].workspaceId)).toBe('ws-1')
  })

  it('clears the actual debounced search synchronously when choosing published forms', async () => {
    debounceMode.real = true
    vi.useFakeTimers()
    try {
      mockForms.value = [{ id: 'draft-only-page', title: 'Draft in filtered results' }]
      mockCounts.value = { all: 2, public: 1, draft: 1 }
      const wrapper = mountHome()
      await wrapper.get('[data-testid="dashboard-search-input"]').setValue('narrow search')
      await vi.advanceTimersByTimeAsync(301)
      expect(unref(formsListCalls[0].options.search)).toBe('narrow search')
      await wrapper.get('[data-choose-published]').trigger('click')
      expect(unref(formsListCalls[0].options.search)).toBe('')
      expect(unref(formsListCalls[0].options.status)).toBe('public')
      wrapper.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('renders the loading skeletons while the initial query is in flight', async () => {
    mockIsLoading.value = true
    const wrapper = mountHome()
    await nextTick()

    const skeletons = wrapper.find('[data-testid="dashboard-loading-skeletons"]')
    expect(skeletons.exists()).toBe(true)
    expect(wrapper.findAll('.skeleton-stub').length).toBe(6)
    expect(wrapper.find('[data-testid="dashboard-form-grid"]').exists()).toBe(false)
  })

  it('renders the empty-state when the workspace has zero forms and no active filter', async () => {
    mockIsLoading.value = false
    mockForms.value = []
    mockCounts.value = { all: 0, public: 0, draft: 0 }

    const wrapper = mountHome()
    await nextTick()

    expect(wrapper.find('[data-testid="dashboard-empty-state"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="dashboard-form-grid"]').exists()).toBe(false)
  })

  it('renders a FormCard per returned form inside a responsive grid', async () => {
    mockIsLoading.value = false
    mockForms.value = [
      { id: 'f1', title: 'טופס ראשון' },
      { id: 'f2', title: 'טופס שני' },
      { id: 'f3', title: 'טופס שלישי' },
    ]
    mockCounts.value = { all: 3, public: 2, draft: 1 }

    const wrapper = mountHome()
    await nextTick()

    const grid = wrapper.find('[data-testid="dashboard-form-grid"]')
    expect(grid.exists()).toBe(true)
    // Phase 4.5: the dashboard renders forms as a vertical row list (one
    // wide row per form) rather than a 1/2/3-column card grid. Assert the
    // current flex-column shape so a regression to a grid would fail.
    expect(grid.classes()).toContain('flex')
    expect(grid.classes()).toContain('flex-col')

    const cards = wrapper.findAll('.form-card-stub')
    expect(cards).toHaveLength(3)
    expect(cards.map((c) => c.attributes('data-form-id'))).toEqual(['f1', 'f2', 'f3'])

    // Empty state must not render when forms are present.
    expect(wrapper.find('[data-testid="dashboard-empty-state"]').exists()).toBe(false)
  })

  it('feeds workspace-wide counts into the status tab labels', async () => {
    mockForms.value = [{ id: 'f1', title: 'טופס' }]
    mockCounts.value = { all: 7, public: 4, draft: 3 }

    const wrapper = mountHome()
    await nextTick()

    const tabs = wrapper.findAll('[data-testid="dashboard-status-tab"]')
    expect(tabs).toHaveLength(3)
    // $t mock formats as `key::count` when {count} is interpolated.
    expect(tabs[0].text()).toContain('dashboard.forms.tabs.all::7')
    expect(tabs[1].text()).toContain('dashboard.forms.tabs.published::4')
    expect(tabs[2].text()).toContain('dashboard.forms.tabs.draft::3')
  })

  it('switches the status filter when a tab is clicked', async () => {
    mockForms.value = [{ id: 'f1', title: 'טופס' }]
    const wrapper = mountHome()
    await nextTick()

    const draftTab = wrapper.find('[data-testid="dashboard-status-tab"][data-tab-value="draft"]')
    expect(draftTab.exists()).toBe(true)
    await draftTab.trigger('click')
    await nextTick()

    // The same useFormsList call's `status` ref now reflects `draft`.
    const { options } = formsListCalls[0]
    expect((options.status as { value: unknown }).value).toBe('draft')
    // Active tab attribute flipped.
    expect(wrapper.find('[data-testid="dashboard-status-tab"][data-tab-value="draft"]').attributes('data-active')).toBe('true')
  })

  it('updates the debounced search ref on input (stub is pass-through)', async () => {
    const wrapper = mountHome()
    await nextTick()

    const input = wrapper.find('[data-testid="dashboard-search-input"]')
    await input.setValue('הזמנה')
    await nextTick()

    const { options } = formsListCalls[0]
    expect((options.search as { value: unknown }).value).toBe('הזמנה')
  })

  it('shows a load-more button only when hasNextPage is true, and invokes fetchNextPage on click', async () => {
    mockForms.value = [{ id: 'f1', title: 'טופס' }]
    mockHasNextPage.value = false
    const wrapper = mountHome()
    await nextTick()
    expect(wrapper.find('[data-testid="dashboard-load-more"]').exists()).toBe(false)

    mockHasNextPage.value = true
    await nextTick()
    const btn = wrapper.find('[data-testid="dashboard-load-more"]')
    expect(btn.exists()).toBe(true)
    await btn.trigger('click')
    // The stub re-emits 'click' AND the native DOM event bubbles to the
    // page's @click listener; assert "called", not "called exactly once".
    expect(fetchNextPage).toHaveBeenCalled()
  })

  it('disables the load-more button while fetching the next page', async () => {
    mockForms.value = [{ id: 'f1', title: 'טופס' }]
    mockHasNextPage.value = true
    mockIsFetchingNextPage.value = true

    const wrapper = mountHome()
    await nextTick()

    const btn = wrapper.find('[data-testid="dashboard-load-more"]')
    expect(btn.attributes('data-loading')).toBe('true')
    expect(btn.attributes('data-disabled')).toBe('true')
  })

  it('gates the query via `enabled` when no workspace is resolved yet', async () => {
    mockWorkspace.value = null
    mountHome()
    await nextTick()

    expect(formsListCalls).toHaveLength(1)
    const enabled = (formsListCalls[0].options.enabled as { value: unknown }).value
    // `!!null && …` → falsy
    expect(Boolean(enabled)).toBe(false)
  })

  it('re-evaluates the workspaceId passed to useFormsList when the active workspace switches', async () => {
    const wrapper = mountHome()
    await nextTick()
    const wsRef = formsListCalls[0].workspaceId as { value: unknown }
    expect(wsRef.value).toBe('ws-1')

    // Flip the mocked current workspace — the page's `workspaceId` computed
    // should auto-update since it reads `.current.value?.id`.
    mockWorkspace.value = { id: 'ws-2' }
    await flushPromises()
    await nextTick()

    expect(wsRef.value).toBe('ws-2')
    wrapper.unmount()
  })

  it.each([null, { id: 'ws-2' }])('clears folder, search, and selection when workspace becomes %j', async workspace => {
    mockForms.value = [{ id: 'f1', title: 'Existing form' }]
    mockCounts.value = { all: 1, public: 1, draft: 0 }
    mockFolders.value = [{ id: 11, name: 'Original folder' }]
    const wrapper = mountHome()
    await wrapper.get('.folder-rail-stub button').trigger('click')
    await wrapper.get('[data-testid="dashboard-search-input"]').setValue('Previous workspace search')
    await wrapper.get('.select-form-stub').trigger('click')
    expect(unref(formsListCalls[0].options.folder)).toBe(11)
    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual(['f1'])

    mockWorkspace.value = workspace
    await flushPromises()

    expect(unref(formsListCalls[0].options.folder)).toBeNull()
    expect(unref(formsListCalls[0].options.search)).toBe('')
    const bulkBar = wrapper.findComponent({ name: 'BulkActionBar' })
    if (workspace) expect(bulkBar.props('ids')).toEqual([])
    else expect(bulkBar.exists()).toBe(false)
  })

  it('preserves the chosen folder when workspace metadata refreshes without changing identity', async () => {
    mockForms.value = [{ id: 'f1', title: 'Existing form' }]
    mockCounts.value = { all: 1, public: 1, draft: 0 }
    mockFolders.value = [{ id: 11, name: 'Original folder' }]
    const wrapper = mountHome()
    await wrapper.get('.folder-rail-stub button').trigger('click')

    mockWorkspace.value = { id: 'ws-1' }
    await nextTick()

    expect(unref(formsListCalls[0].options.folder)).toBe(11)
  })

  it('suppresses the empty-state while an active search filter is set (zero hits ≠ no forms)', async () => {
    mockForms.value = []
    mockCounts.value = { all: 5, public: 3, draft: 2 }

    const wrapper = mountHome()
    await nextTick()

    const input = wrapper.find('[data-testid="dashboard-search-input"]')
    await input.setValue('nothing-matches')
    await nextTick()

    // With an active search, the "brand-new-user" empty state must stay hidden.
    // The redesign surfaces a dedicated "no results" branch (clearer feedback)
    // instead of an empty grid, so assert that — never the launchpad.
    expect(wrapper.find('[data-testid="dashboard-empty-state"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="dashboard-no-results"]').exists()).toBe(true)
  })

  it('offers ready-made templates when a search finds none of the workspace forms', async () => {
    mockForms.value = []
    mockCounts.value = { all: 5, public: 3, draft: 2 }
    const wrapper = mountHome()
    await wrapper.get('[data-testid="dashboard-search-input"]').setValue('  הצהרת בריאות  ')
    await flushPromises()

    const noResults = wrapper.get('[data-testid="dashboard-no-results"]')
    expect(noResults.text()).toContain('dashboard.forms.no_results_title')
    expect(noResults.text()).toContain('dashboard.forms.no_results_hint')
    expect(noResults.get('[data-testid="dashboard-no-results-clear"]').text()).toContain('dashboard.forms.clear_filters')
    const suggestions = wrapper.get('[data-testid="template-suggestions-stub"]')
    expect(suggestions.attributes('data-query')).toBe('הצהרת בריאות')
    expect(suggestions.attributes('data-ai')).toBe('false')
  })

  it('tells a workspace with no forms that the search only covers its own forms', async () => {
    mockForms.value = []
    mockCounts.value = { all: 0, public: 0, draft: 0 }
    const wrapper = mountHome()
    await wrapper.get('[data-testid="dashboard-search-input"]').setValue('הצהרת בריאות')
    await flushPromises()

    const noResults = wrapper.get('[data-testid="dashboard-no-results"]')
    expect(noResults.text()).toContain('dashboard.forms.no_forms_yet_title')
    expect(noResults.text()).toContain('dashboard.forms.no_forms_yet_hint')
    expect(noResults.text()).not.toContain('dashboard.forms.no_results_hint')
    expect(wrapper.find('[data-testid="template-suggestions-stub"]').exists()).toBe(true)

    const clear = noResults.get('[data-testid="dashboard-no-results-clear"]')
    expect(clear.text()).toContain('dashboard.forms.clear_search')
    await clear.trigger('click')
    expect(wrapper.find('[data-testid="dashboard-empty-state"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="template-suggestions-stub"]').exists()).toBe(false)
  })

  it('loads no template suggestions for a filter without a search, or for a read-only member', async () => {
    mockForms.value = []
    mockCounts.value = { all: 5, public: 3, draft: 2 }
    mockFolders.value = [{ id: 7, name: 'לקוחות' }]
    const wrapper = mountHome()
    await wrapper.get('.folder-rail-stub button').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="dashboard-no-results"]').text()).toContain('dashboard.forms.no_results_hint')
    expect(wrapper.find('[data-testid="template-suggestions-stub"]').exists()).toBe(false)

    mockWorkspace.value = { id: 'ws-1', is_readonly: true }
    await wrapper.get('[data-testid="dashboard-search-input"]').setValue('הצהרת בריאות')
    await flushPromises()
    expect(wrapper.find('[data-testid="dashboard-no-results"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="template-suggestions-stub"]').exists()).toBe(false)
  })

  it('sends the suggestions AI option through the plan check', async () => {
    useState('featureFlags', () => ({})).value = { ai_features: true }
    mockWorkspace.value = { id: 'ws-1', features: { ai_generation: false } }
    mockForms.value = []
    mockCounts.value = { all: 0, public: 0, draft: 0 }
    const wrapper = mountHome()
    await wrapper.get('[data-testid="dashboard-search-input"]').setValue('טופס למשהו שאין')
    await flushPromises()

    const suggestions = wrapper.get('[data-testid="template-suggestions-stub"]')
    expect(suggestions.attributes('data-ai')).toBe('true')
    await suggestions.get('[data-start-ai]').trigger('click')
    expect(openUserSettings).toHaveBeenCalledWith('billing')
  })

  it('renders the #home-portals container required by FormCard > ExtraMenu dropdowns', async () => {
    const wrapper = mountHome()
    await nextTick()
    expect(wrapper.find('#home-portals').exists()).toBe(true)
  })

  it('dims the list wrapper (not the animated grid) while showing stale data during a filter refetch', async () => {
    mockForms.value = [{ id: 'f1', title: 'טופס' }]
    mockCounts.value = { all: 1, public: 1, draft: 0 }
    mockIsPlaceholderData.value = false

    const wrapper = mountHome()
    await nextTick()

    // The dim lives on the parent wrapper of the grid so it never touches the
    // grid element itself (which the layout tests target directly).
    const grid = wrapper.find('[data-testid="dashboard-form-grid"]')
    expect(grid.exists()).toBe(true)
    const dimWrapper = grid.element.parentElement as HTMLElement
    expect(dimWrapper.className).not.toContain('opacity-55')

    // While keepPreviousData serves the previous filter's rows, isPlaceholderData
    // is true → wrapper dims; the grid itself never carries the opacity class.
    mockIsPlaceholderData.value = true
    await nextTick()
    expect(dimWrapper.className).toContain('opacity-55')
    expect(dimWrapper.hasAttribute('inert')).toBe(true)
    expect(grid.classes()).not.toContain('opacity-55')

    mockIsPlaceholderData.value = false
    await nextTick()
    expect((grid.element.parentElement as HTMLElement).className).not.toContain('opacity-55')
    expect(dimWrapper.hasAttribute('inert')).toBe(false)
  })

  it('shows an actionable error instead of an empty workspace after a failed request', async () => {
    mockIsError.value = true
    const wrapper = mountHome()

    expect(wrapper.find('[data-testid="dashboard-empty-state"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="dashboard-no-results"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="dashboard-load-error"]').text()).toContain('dashboard.forms.load_error_body')
    await wrapper.get('[data-testid="dashboard-load-error"] button').trigger('click')
    expect(refetchForms).toHaveBeenCalledOnce()
  })

  it('retries the workspace query when workspace discovery fails', async () => {
    mockWorkspace.value = null
    mockWorkspaceError.value = true
    const wrapper = mountHome()

    await wrapper.get('[data-testid="dashboard-workspace-error"] button').trigger('click')
    expect(refetchWorkspace).toHaveBeenCalledOnce()
    expect(refetchForms).not.toHaveBeenCalled()

    mockWorkspaceFetching.value = true
    await nextTick()
    expect(wrapper.get('[data-testid="dashboard-workspace-error"] button').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="dashboard-workspace-error"] button').trigger('click')
    expect(refetchWorkspace).toHaveBeenCalledOnce()
  })

  it('refreshes activity as well as the form list from the shared refresh action', async () => {
    mockCounts.value = { all: 1, public: 1, draft: 0 }
    mockForms.value = [{ id: 1, title: 'Visible' }]
    const wrapper = mountHome()
    await wrapper.get('[data-testid="dashboard-refresh"]').trigger('click')

    expect(refetchForms).toHaveBeenCalledOnce()
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['workspace-activity', 'ws-1'] })
  })

  it('retains loaded forms when a later page fails and offers a page retry', async () => {
    mockForms.value = [{ id: 1, title: 'Still available' }]
    mockNextPageError.value = true
    mockIsError.value = true
    mockHasNextPage.value = true
    const wrapper = mountHome()

    expect(wrapper.findAll('.form-card-stub')).toHaveLength(1)
    expect(wrapper.find('[data-testid="dashboard-load-error"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="dashboard-load-error"]').text()).toContain('dashboard.forms.load_more_error')
    expect(wrapper.get('[data-testid="dashboard-load-more"]').text()).toContain('dashboard.forms.retry')
    await wrapper.get('[data-testid="dashboard-retry"]').trigger('click')
    expect(fetchNextPage).toHaveBeenCalledOnce()
    expect(refetchForms).not.toHaveBeenCalled()
  })

  it('keeps loaded cards on a refresh failure and retries the main query', async () => {
    mockForms.value = [{ id: 1, title: 'Still available' }]
    mockCounts.value.all = 1
    mockIsError.value = true
    const wrapper = mountHome()

    expect(wrapper.findAll('.form-card-stub')).toHaveLength(1)
    expect(wrapper.get('[data-testid="dashboard-load-error"]').text()).toContain('dashboard.forms.refresh_error')
    await wrapper.get('[data-testid="dashboard-retry"]').trigger('click')
    expect(refetchForms).toHaveBeenCalledOnce()
    expect(fetchNextPage).not.toHaveBeenCalled()
  })

  it.each(['placeholder', 'refresh'])('does not allow stale selections or pagination during a %s request', async (state) => {
    mockForms.value = [{ id: 1, title: 'Stale form' }]
    mockCounts.value.all = 2
    mockHasNextPage.value = true
    mockIsPlaceholderData.value = state === 'placeholder'
    mockIsFetching.value = state === 'refresh'
    const wrapper = mountHome()

    wrapper.findComponent({ name: 'FormCard' }).vm.$emit('update:selected', true)
    await nextTick()
    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual([])
    expect(wrapper.get('[data-testid="dashboard-select-visible"] input').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="dashboard-load-more"]').attributes('data-disabled')).toBe('true')
  })

  it('waits for workspace discovery without mistaking it for an empty account', async () => {
    mockWorkspace.value = null
    mockWorkspaceLoading.value = true
    const wrapper = mountHome()

    expect(wrapper.find('[data-testid="dashboard-loading-skeletons"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="dashboard-empty-state"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="dashboard-no-workspace"]').exists()).toBe(false)

    mockWorkspaceLoading.value = false
    await nextTick()
    expect(wrapper.find('[data-testid="dashboard-loading-skeletons"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="dashboard-no-workspace"]').exists()).toBe(true)
  })

  it('shows the API total rather than calling the loaded page the entire result set', () => {
    mockForms.value = [{ id: 1, title: 'Loaded form' }]
    mockCounts.value.all = 25
    mockTotal.value = 12
    const wrapper = mountHome()
    expect(wrapper.get('[data-testid="dashboard-results-count"]').text()).toContain('::1/12')
  })

  it('offers workspace-wide bulk actions without requiring a selection first', () => {
    // Changing one sentence across an entire archive has nothing to do with
    // which forms are ticked, so it must not hide behind the selection bar —
    // which only appears once something is selected, and whose "select
    // visible" reaches the loaded page alone.
    mockForms.value = [{ id: 1, title: 'One' }]
    const wrapper = mountHome()

    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual([])
    expect(wrapper.find('[data-testid="dashboard-workspace-actions"]').exists()).toBe(true)
  })

  it('selects only visible forms and exposes partial selection', async () => {
    mockForms.value = [{ id: 1, title: 'One' }, { id: 2, title: 'Two' }]
    mockCounts.value.all = 20
    const wrapper = mountHome()
    const selectAll = wrapper.get('[data-testid="dashboard-select-visible"] input')
    await wrapper.get('.select-form-stub').trigger('click')

    expect(selectAll.attributes('aria-checked')).toBe('mixed')
    await selectAll.setValue(true)
    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual([1, 2])
    await selectAll.setValue(false)
    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual([])
  })

  it.each(['search', 'status', 'sort', 'favorite', 'folder', 'tag', 'insights'])(
    'clears hidden selections when the %s scope changes',
    async (scope) => {
      mockForms.value = [{ id: 1, title: 'Selected form' }]
      mockCounts.value.all = 1
      const wrapper = mountHome()
      await wrapper.get('[data-testid="dashboard-select-visible"] input').setValue(true)
      expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual([1])

      if (scope === 'search') await wrapper.get('[data-testid="dashboard-search-input"]').setValue('another')
      if (scope === 'status') await wrapper.get('[data-tab-value="draft"]').trigger('click')
      if (scope === 'sort') await wrapper.get('[data-testid="dashboard-sort-select"]').setValue('created')
      if (scope === 'favorite') await wrapper.get('[data-testid="dashboard-favorites-toggle"]').trigger('click')
      if (scope === 'folder') wrapper.findComponent({ name: 'FolderRail' }).vm.$emit('update:modelValue', 7)
      if (scope === 'tag') wrapper.findComponent({ name: 'TagFilter' }).vm.$emit('update:modelValue', 'clients')
      if (scope === 'insights') await wrapper.get('[data-testid="dashboard-nav-insights"]').trigger('click')
      await nextTick()

      expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual([])
    },
  )

  it('prunes removed forms without treating an unchanged selection as a new selection', async () => {
    mockForms.value = [{ id: 1, title: 'One' }, { id: 2, title: 'Two' }]
    const wrapper = mountHome()
    await wrapper.get('[data-testid="dashboard-select-visible"] input').setValue(true)
    const selection = wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')

    mockForms.value = [{ id: 1, title: 'Renamed' }, { id: 2, title: 'Two' }]
    await nextTick()
    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toBe(selection)

    mockForms.value = [mockForms.value[1]]
    await nextTick()
    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual([2])
  })

  it('removes individual filters without clearing unrelated filters', async () => {
    mockCounts.value.all = 5
    const wrapper = mountHome()
    await wrapper.get('[data-testid="dashboard-search-input"]').setValue('query')
    await wrapper.get('[data-tab-value="draft"]').trigger('click')
    await wrapper.get('[data-testid="dashboard-remove-filter-status"]').trigger('click')

    expect((formsListCalls[0].options.status as { value: string }).value).toBe('all')
    expect((formsListCalls[0].options.search as { value: string }).value).toBe('query')
    await wrapper.get('[data-testid="dashboard-clear-search"]').trigger('click')
    expect((formsListCalls[0].options.search as { value: string }).value).toBe('')
    expect(wrapper.find('[data-testid="dashboard-active-filters"]').exists()).toBe(false)
  })

  it('drops the current selection when workspace access becomes read-only', async () => {
    mockForms.value = [{ id: 1, title: 'Selected form' }]
    const wrapper = mountHome()
    await wrapper.get('[data-testid="dashboard-select-visible"] input').setValue(true)
    mockWorkspace.value = { id: 'ws-1', is_readonly: true }
    await nextTick()

    expect(wrapper.find('[data-testid="dashboard-select-visible"]').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'BulkActionBar' }).exists()).toBe(false)
  })

  it('clears the search with Escape and discards the old selection as soon as typing starts', async () => {
    mockForms.value = [{ id: 1, title: 'Selected' }]
    const wrapper = mountHome()
    await wrapper.get('.select-form-stub').trigger('click')
    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual([1])

    const search = wrapper.get('[data-testid="dashboard-search-input"]')
    expect(search.attributes('maxlength')).toBe('200')
    expect(search.attributes('aria-label')).toBeTruthy()
    await search.setValue('new search')
    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual([])
    await search.trigger('keydown', { key: 'Escape' })
    expect((formsListCalls[0].options.search as { value: string }).value).toBe('')
  })

  it('clears hidden selections when status changes and resets filters on workspace switching', async () => {
    mockForms.value = [{ id: 1, title: 'Selected' }]
    const wrapper = mountHome()
    await wrapper.get('.select-form-stub').trigger('click')
    await wrapper.get('[data-tab-value="draft"]').trigger('click')
    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual([])

    await wrapper.get('[data-testid="dashboard-search-input"]').setValue('draft')
    mockWorkspace.value = { id: 'ws-2' }
    await nextTick()
    expect((formsListCalls[0].options.search as { value: string }).value).toBe('')
    expect((formsListCalls[0].options.status as { value: string }).value).toBe('all')
  })

  it('caps select-visible at the bulk API limit and disables further selections', async () => {
    mockForms.value = Array.from({ length: 102 }, (_, id) => ({ id: id + 1, title: `Form ${id + 1}` }))
    const wrapper = mountHome()
    await wrapper.get('[data-testid="dashboard-select-visible"] input').setValue(true)

    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toHaveLength(100)
    expect(wrapper.findAll('.select-form-stub')[100].attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('dashboard.bulk.limit::100')
  })

  it('retains failed bulk items and selections made after the request started', async () => {
    mockForms.value = [1, 2, 3].map(id => ({ id, title: `Form ${id}` }))
    const wrapper = mountHome()
    await wrapper.get('[data-testid="dashboard-select-visible"] input').setValue(true)

    wrapper.findComponent({ name: 'BulkActionBar' }).vm.$emit('done', [2], [1, 2])
    await nextTick()
    expect(wrapper.findComponent({ name: 'BulkActionBar' }).props('ids')).toEqual([2, 3])
  })

  it('does not expose mutation controls in a read-only workspace', () => {
    mockWorkspace.value = { id: 'ws-1', is_readonly: true }
    mockForms.value = [{ id: 1, title: 'Read only' }]
    mockCounts.value = { all: 1, public: 1, draft: 0 }
    const wrapper = mountHome()

    expect(wrapper.find('[data-testid="dashboard-select-visible"]').exists()).toBe(false)
    expect(wrapper.findAll('.select-form-stub')).toHaveLength(0)
    expect(wrapper.find('.bulk-bar-stub').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'FormCard' }).props('canEdit')).toBe(false)
    expect(wrapper.findComponent({ name: 'FolderRail' }).props('canManage')).toBe(false)
    expect(wrapper.find('[data-testid="dashboard-create-cta"]').exists()).toBe(false)
  })

  it('uses complete workspace tags and trends even when only one filtered form is loaded', async () => {
    mockForms.value = [{ id: 1, title: 'Only loaded form', trend: [0, 0, 0, 0, 0, 0, 0] }]
    mockCounts.value = { all: 12, public: 10, draft: 2 }
    mockStats.value = { forms: 12, submissions: 31, views: 100, trend: [1, 2, 3, 4, 5, 6, 7] }
    mockTags.value = ['feedback', 'off-page-tag']
    const wrapper = mountHome()

    expect(wrapper.findComponent({ name: 'TagFilter' }).props('tags')).toEqual(mockTags.value)
    expect(wrapper.findComponent({ name: 'KpiCards' }).props('weeklySeries')).toEqual(mockStats.value.trend)
    expect(wrapper.findComponent({ name: 'ActivityFeed' }).props('enabled')).toBe(false)
    await wrapper.get('#dashboard-tab-insights').trigger('click')
    expect(wrapper.findComponent({ name: 'ActivityFeed' }).props('enabled')).toBe(true)
    expect(wrapper.findComponent({ name: 'ResponseTrend' }).props('values')).toEqual(mockStats.value.trend)
  })

  it('falls back to usable defaults for invalid saved preferences and persists a new view', async () => {
    cookies.set('formy_dashboard_view', ref('invalid'))
    cookies.set('formy_dashboard_tab', ref('invalid'))
    mockForms.value = [{ id: 1, title: 'Visible' }]
    mockCounts.value = { all: 1, public: 1, draft: 0 }
    const wrapper = mountHome()

    expect(wrapper.get('#dashboard-tab-forms').attributes('aria-selected')).toBe('true')
    expect(wrapper.findComponent({ name: 'FormCard' }).props('view')).toBe('list')
    await wrapper.get('[data-testid="dashboard-view-grid"]').trigger('click')
    expect(cookies.get('formy_dashboard_view')?.value).toBe('grid')
    expect(wrapper.get('[data-testid="dashboard-form-grid"]').classes()).toContain('grid')
  })

  it('does not invent workspace trends from a partial or even complete page of form trends', async () => {
    mockForms.value = [{ id: 1, title: 'Only loaded form', trend: [1, 2, 3, 4, 5, 6, 7] }]
    mockCounts.value.all = 1
    const wrapper = mountHome()
    expect(wrapper.findComponent({ name: 'KpiCards' }).props('weeklySeries')).toEqual([])

    mockHasNextPage.value = true
    await wrapper.get('[data-tab-value="draft"]').trigger('click')
    expect(wrapper.findComponent({ name: 'KpiCards' }).props('weeklySeries')).toEqual([])
  })

  it('supports RTL arrow navigation and Home/End between the primary tabs', async () => {
    mockForms.value = [{ id: 1, title: 'Visible' }]
    mockCounts.value = { all: 1, public: 1, draft: 0 }
    const wrapper = mountHome()

    await wrapper.get('#dashboard-tab-forms').trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.get('#dashboard-tab-insights').attributes('aria-selected')).toBe('true')
    expect(wrapper.get('#dashboard-tab-insights').attributes('tabindex')).toBe('0')
    expect(wrapper.get('#dashboard-tab-forms').attributes('tabindex')).toBe('-1')
    expect(document.activeElement).toBe(wrapper.get('#dashboard-tab-insights').element)
    expect(wrapper.get('#dashboard-panel-insights').attributes('aria-labelledby')).toBe('dashboard-tab-insights')
    await wrapper.get('#dashboard-tab-insights').trigger('keydown', { key: 'Home' })
    expect(wrapper.get('#dashboard-tab-forms').attributes('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(wrapper.get('#dashboard-tab-forms').element)
    await wrapper.get('#dashboard-tab-forms').trigger('keydown', { key: 'End' })
    expect(wrapper.get('#dashboard-tab-insights').attributes('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(wrapper.get('#dashboard-tab-insights').element)
  })
})

/**
 * The workspace numbers moved into Insights, and this one line under the
 * greeting is what stayed behind. It is the only always-visible reading of
 * them, so it has to stay honest: the recency figure may only claim "the last
 * 7 days" when a full week actually came back from the API.
 */
describe('/home workspace digest', () => {
  it('reads the week from the workspace trend rather than the all-time total', () => {
    mockCounts.value = { all: 12, public: 10, draft: 2 }
    mockStats.value = { forms: 12, submissions: 31, views: 100, trend: [1, 0, 2, 0, 0, 1, 1] }
    const wrapper = mountHome()
    const digest = wrapper.get('[data-testid="dashboard-digest"]').text()

    expect(digest).toContain('dashboard.forms.summary::12')
    expect(digest).toContain('dashboard.kpis.published::10')
    // 1+0+2+0+0+1+1 — the week, not `submissions`.
    expect(digest).toContain('dashboard.kpis.responses_recent::5')
    expect(digest).not.toContain('dashboard.kpis.responses_total')
    expect(digest).not.toContain('::31')
  })

  it('reports the all-time total instead of passing a partial series off as a week', () => {
    mockCounts.value = { all: 12, public: 10, draft: 2 }
    mockStats.value = { forms: 12, submissions: 31, views: 100, trend: [1, 2, 3] }
    const wrapper = mountHome()
    const digest = wrapper.get('[data-testid="dashboard-digest"]').text()

    expect(digest).toContain('dashboard.kpis.responses_total::31')
    expect(digest).not.toContain('dashboard.kpis.responses_recent')
    // The three days that did come back must not be summed into a "week".
    expect(digest).not.toContain('::6')
  })

  it('falls back to the subtitle for a workspace with nothing to count yet', () => {
    mockCounts.value = { all: 0, public: 0, draft: 0 }
    const wrapper = mountHome()

    expect(wrapper.find('[data-testid="dashboard-digest"]').exists()).toBe(false)
    expect(wrapper.get('.home-intro').text()).toContain('dashboard.forms.subtitle')
  })

  it('keeps the greeting free of the metrics band and the upgrade banner', () => {
    mockForms.value = [{ id: 1, title: 'Visible' }]
    mockCounts.value = { all: 1, public: 1, draft: 0 }
    const wrapper = mountHome()

    // KpiCards still mounts — it just belongs to the Insights panel now.
    expect(wrapper.get('.home-intro').find('.kpi-cards-stub').exists()).toBe(false)
    expect(wrapper.get('#dashboard-panel-insights').find('.kpi-cards-stub').exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'UpgradeBanner' }).exists()).toBe(false)
  })
})
