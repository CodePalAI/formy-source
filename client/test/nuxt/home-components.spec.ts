// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import FormCard from '~/components/pages/home/FormCard.vue'
import BulkActionBar from '~/components/pages/home/BulkActionBar.vue'
import KpiCards from '~/components/pages/home/KpiCards.vue'
import ActivityFeed from '~/components/pages/home/ActivityFeed.vue'
import FolderRail from '~/components/pages/home/FolderRail.vue'

enableAutoUnmount(afterEach)

const alerts = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  confirm: vi.fn(),
}))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => alerts }))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: ref(null) }) }),
}))
const draftWarning = vi.hoisted(() => vi.fn())
vi.mock('~/composables/useEmailVerificationRequired', () => ({
  showDraftPublishWarning: draftWarning,
}))

const favoritePending = ref(false)
const favoriteMutate = vi.fn()
vi.mock('~/composables/query/forms/useFormFavorite', () => ({
  useFormFavorite: () => ({
    toggle: () => ({ isPending: favoritePending, mutate: favoriteMutate }),
  }),
}))

const bulkMutate = vi.fn()
vi.mock('~/composables/query/forms/useBulkFormActions', () => ({
  useBulkFormActions: () => ({ run: () => ({ mutate: bulkMutate }) }),
}))

const removeFolder = vi.fn()
vi.mock('~/composables/query/useFolders', () => ({
  useFolders: () => ({ remove: () => ({ mutate: removeFolder, isPending: ref(false) }) }),
}))

const activityItems = ref<Array<Record<string, unknown>>>([])
const activityLoading = ref(false)
const activityError = ref(false)
const activityFetching = ref(false)
const activityNextError = ref(false)
const activityHasNext = ref(false)
const activityRefetch = vi.fn()
const activityNextPage = vi.fn()
vi.mock('~/composables/query/useWorkspaceActivity', () => ({
  useWorkspaceActivity: () => ({
    items: activityItems,
    isLoading: activityLoading,
    isError: activityError,
    isFetching: activityFetching,
    isFetchNextPageError: activityNextError,
    isFetchingNextPage: ref(false),
    hasNextPage: activityHasNext,
    refetch: activityRefetch,
    fetchNextPage: activityNextPage,
  }),
}))

const global = {
  stubs: {
    UButton: {
      props: ['to', 'label', 'loading', 'disabled', 'icon'],
      emits: ['click'],
      template: '<button :disabled="disabled || loading" :data-icon="icon" :data-to="JSON.stringify(to)" @click="$emit(\'click\')"><slot>{{ label }}</slot></button>',
    },
    UCheckbox: {
      props: ['modelValue'],
      emits: ['update:modelValue'],
      template: '<input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)">',
    },
    UTooltip: { template: '<span><slot /></span>' },
    UBadge: { template: '<span><slot /></span>' },
    UIcon: true,
    USkeleton: { template: '<span class="skeleton" />' },
    UAlert: {
      props: ['title', 'description'],
      template: '<div role="alert">{{ title }} {{ description }}<slot name="actions" /></div>',
    },
    UPopover: { template: '<div><slot /><slot name="content" /></div>' },
    NuxtLink: {
      props: ['to'],
      template: '<a :data-to="JSON.stringify(to)"><slot /></a>',
    },
    ExtraMenu: { template: '<div><slot :loading="false" /></div>' },
    FormStatusBadges: true,
    Sparkline: { name: 'Sparkline', props: ['values'], template: '<span class="sparkline" />' },
    MoveToFolderModal: true,
    CreateFolderModal: true,
  },
  mocks: { $t: (key: string) => key },
}

const form = {
  id: 7,
  workspace_id: 1,
  title: 'טופס משוב מהלקוחות',
  slug: 'customer-feedback',
  visibility: 'public',
  share_url: 'https://forms.example.test/customer-feedback',
  views_count: 120,
  submissions_count: 24,
  pinned_at: null,
  trend: [0, 1, 0, 2, 0, 1, 3],
}

const copy = vi.fn()
const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

beforeEach(() => {
  vi.clearAllMocks()
  favoritePending.value = false
  favoriteMutate.mockReset()
  bulkMutate.mockReset()
  removeFolder.mockReset()
  copy.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } })
  activityItems.value = []
  activityLoading.value = false
  activityError.value = false
  activityFetching.value = false
  activityNextError.value = false
  activityHasNext.value = false
})

afterEach(() => {
  if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor)
  else Reflect.deleteProperty(navigator, 'clipboard')
})

describe('home form cards', () => {
  it.each(['list', 'grid'])('provides a real title link and labelled metrics in %s view', (view) => {
    const wrapper = mount(FormCard, { props: { form, view }, global })
    const title = wrapper.get('[data-testid="form-card-title"]')
    expect(title.element.tagName).toBe('A')
    expect(title.text()).toBe(form.title)
    expect(JSON.parse(title.attributes('data-to'))).toEqual({
      name: 'forms-slug-show-submissions',
      params: { slug: form.slug },
    })
    expect(wrapper.text()).toContain('dashboard.forms.stats.submissions')
    expect(wrapper.text()).toContain('dashboard.forms.stats.views')
    expect(wrapper.text()).toContain('24')
  })

  it('prevents overlapping favorite requests and reports a failed toggle', async () => {
    const wrapper = mount(FormCard, { props: { form }, global })
    const favorite = wrapper.get('[data-testid="form-card-favorite"]')
    favoritePending.value = true
    await favorite.trigger('click')
    expect(favoriteMutate).not.toHaveBeenCalled()

    favoritePending.value = false
    await nextTick()
    favoriteMutate.mockImplementation((_variables, callbacks) => callbacks.onError())
    await favorite.trigger('click')
    expect(favoriteMutate).toHaveBeenCalledWith(
      { id: 7, workspaceId: 1, pinnedAt: null },
      expect.objectContaining({ onError: expect.any(Function) }),
    )
    expect(alerts.error).toHaveBeenCalledWith('dashboard.favorites.error')
  })

  it('copies a public link and acknowledges success on the button', async () => {
    const wrapper = mount(FormCard, { props: { form }, global })
    await wrapper.get('[data-testid="form-card-share"]').trigger('click')
    await flushPromises()
    expect(copy).toHaveBeenCalledWith(form.share_url)
    expect(alerts.success).toHaveBeenCalledWith('dashboard.form_card.copied_toast')
    expect(wrapper.get('[data-testid="form-card-share"]').attributes('data-icon')).toBe('i-heroicons-check')
  })

  it('reports denied clipboard access without claiming the link was copied', async () => {
    copy.mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'))
    const wrapper = mount(FormCard, { props: { form }, global })
    await wrapper.get('[data-testid="form-card-share"]').trigger('click')
    await flushPromises()
    expect(alerts.error).toHaveBeenCalledWith('dashboard.form_card.copy_error')
    expect(alerts.success).not.toHaveBeenCalled()
  })

  it('reports unavailable clipboard support instead of throwing', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    const wrapper = mount(FormCard, { props: { form }, global })
    await wrapper.get('[data-testid="form-card-share"]').trigger('click')
    expect(alerts.error).toHaveBeenCalledWith('dashboard.form_card.copy_error')
    expect(copy).not.toHaveBeenCalled()
  })

  it('keeps draft sharing behind the existing publication warning when the member cannot publish', async () => {
    const wrapper = mount(FormCard, { props: { form: { ...form, visibility: 'draft' }, readonly: true }, global })
    await wrapper.get('[data-testid="form-card-share"]').trigger('click')
    expect(draftWarning).toHaveBeenCalled()
    expect(copy).not.toHaveBeenCalled()
  })

  describe('on a draft', () => {
    const publishDraft = vi.fn()
    const publishing = ref(false)
    // The card's menu owns the publish flow; the card's button only asks it.
    const ExtraMenuWithPublish = {
      setup(_props: unknown, { expose }: { expose: (exposed: Record<string, unknown>) => void }) {
        expose({ publishDraft, publishing })
      },
      template: '<div><slot :loading="false" /></div>',
    }
    const withMenu = { ...global, stubs: { ...global.stubs, ExtraMenu: ExtraMenuWithPublish } }
    const draft = { ...form, visibility: 'draft' }

    beforeEach(() => {
      publishDraft.mockReset().mockResolvedValue(undefined)
      publishing.value = false
    })

    it.each(['list', 'grid'])('offers publishing in place of copying the link in %s view', async (view) => {
      const wrapper = mount(FormCard, { props: { form: draft, view }, global: withMenu })
      expect(wrapper.find('[data-testid="form-card-share"]').exists()).toBe(false)
      const publish = wrapper.get('[data-testid="form-card-publish"]')
      expect(publish.text()).toBe('dashboard.form_card.publish_short')
      expect(publish.attributes('data-icon')).toBe('i-heroicons-rocket-launch')

      await publish.trigger('click')
      await flushPromises()
      expect(publishDraft).toHaveBeenCalledOnce()
      expect(draftWarning).not.toHaveBeenCalled()
      expect(copy).not.toHaveBeenCalled()
    })

    it('does not start a second publish while one is running', async () => {
      publishing.value = true
      const wrapper = mount(FormCard, { props: { form: draft }, global: withMenu })
      await nextTick()
      const publish = wrapper.get('[data-testid="form-card-publish"]')
      expect(publish.attributes('disabled')).toBeDefined()
      await publish.trigger('click')
      expect(publishDraft).not.toHaveBeenCalled()
    })

    it('keeps the copy button on a published form', () => {
      const wrapper = mount(FormCard, { props: { form }, global: withMenu })
      expect(wrapper.find('[data-testid="form-card-publish"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="form-card-share"]').exists()).toBe(true)
    })
  })

  it('does not show edit or favorite actions to a read-only member', () => {
    const wrapper = mount(FormCard, { props: { form, readonly: true }, global })
    expect(wrapper.find('[data-testid="form-card-edit"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="form-card-favorite"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="form-card-share"]').exists()).toBe(true)
  })
})

describe('home bulk actions', () => {
  it('sends a snapshot of the visible selection to the mutation', async () => {
    const expectedRevisions = { 1: 4, 2: 7 }
    const wrapper = mount(BulkActionBar, { props: { ids: [1, 2], expectedRevisions, workspaceId: 10 }, global })
    await wrapper.get('[aria-label="dashboard.bulk.publish"]').trigger('click')
    expect(bulkMutate).toHaveBeenCalledWith(
      { action: 'publish', ids: [1, 2], expectedRevisions, workspaceId: 10 },
      expect.any(Object),
    )
  })

  it.each([
    { ids: [3], workspaceId: 10 },
    { ids: [1, 2], workspaceId: 11 },
  ])('does not confirm deletion against a changed selection: %j', async (nextProps) => {
    const wrapper = mount(BulkActionBar, { props: { ids: [1, 2], workspaceId: 10 }, global })
    await wrapper.get('[aria-label="dashboard.bulk.trash"]').trigger('click')
    const confirm = alerts.confirm.mock.lastCall?.[1]
    expect(confirm).toBeTypeOf('function')
    await wrapper.setProps(nextProps)
    confirm()
    expect(bulkMutate).not.toHaveBeenCalled()
    expect(alerts.warning).toHaveBeenCalledWith('dashboard.bulk.selection_changed')
  })

  it('does not clear a new selection when an older request finishes', async () => {
    const wrapper = mount(BulkActionBar, { props: { ids: [1], workspaceId: 10 }, global })
    await wrapper.get('[aria-label="dashboard.bulk.pin"]').trigger('click')
    const callbacks = bulkMutate.mock.lastCall?.[1]
    await wrapper.setProps({ ids: [2] })
    callbacks.onSuccess({ updated: 1, failed: [] })
    expect(wrapper.emitted('done')).toBeUndefined()
    expect(alerts.success).toHaveBeenCalled()
  })
})

describe('home workspace overview', () => {
  it('shows workspace totals without inventing a weekly trend for an incomplete list', async () => {
    const wrapper = mount(KpiCards, {
      props: { stats: { forms: 8, submissions: 24, views: 120 }, weeklySeries: [] },
      global,
    })
    expect(wrapper.get('[data-testid="dashboard-kpi-forms"]').text()).toContain('8')
    expect(wrapper.get('[data-testid="dashboard-kpi-submissions"]').text()).toContain('24')
    expect(wrapper.text()).not.toContain('dashboard.kpis.this_week')
    await wrapper.setProps({ weeklySeries: form.trend })
    expect(wrapper.text()).toContain('dashboard.kpis.this_week')
  })

  // The stat row sits above the day-by-day chart in Insights now, so a second
  // miniature of the same week inside it was redundant decoration.
  it('leaves the weekly shape to the response trend chart beside it', async () => {
    const wrapper = mount(KpiCards, {
      props: { stats: { forms: 8, submissions: 24, views: 120 }, weeklySeries: form.trend },
      global,
    })
    expect(wrapper.find('.sparkline').exists()).toBe(false)
  })
})

describe('home activity recovery', () => {
  it('offers a retry rather than an empty feed after a failed request', async () => {
    activityError.value = true
    const wrapper = mount(ActivityFeed, { props: { workspaceId: 1 }, global })
    expect(wrapper.text()).not.toContain('dashboard.activity.empty')
    await wrapper.get('[data-testid="dashboard-activity-error"] button').trigger('click')
    expect(activityRefetch).toHaveBeenCalledOnce()
  })

  it('preserves existing activity and retries only the failed next page', async () => {
    activityItems.value = [{ id: 1, form_slug: form.slug, form_title: form.title, created_human: 'Now' }]
    activityError.value = true
    activityNextError.value = true
    activityHasNext.value = true
    const wrapper = mount(ActivityFeed, { props: { workspaceId: 1 }, global })
    expect(wrapper.findAll('li')).toHaveLength(1)
    await wrapper.get('[data-testid="dashboard-activity-error"] button').trigger('click')
    expect(activityNextPage).toHaveBeenCalledOnce()
    expect(activityRefetch).not.toHaveBeenCalled()
  })

  it('does not issue overlapping activity retries', async () => {
    activityError.value = true
    activityFetching.value = true
    const wrapper = mount(ActivityFeed, { props: { workspaceId: 1 }, global })
    const retry = wrapper.get('[data-testid="dashboard-activity-error"] button')
    expect(retry.attributes('disabled')).toBeDefined()
    await retry.trigger('click')
    expect(activityRefetch).not.toHaveBeenCalled()
    expect(activityNextPage).not.toHaveBeenCalled()
  })
})

describe('home folder management', () => {
  it('surfaces a failed folder deletion', async () => {
    const wrapper = mount(FolderRail, {
      props: { workspaceId: 1, folders: [{ id: 5, name: 'לקוחות' }] },
      global,
    })
    removeFolder.mockImplementation((_variables, callbacks) => callbacks.onError())
    await wrapper.get('[aria-label="dashboard.folders.delete"]').trigger('click')
    alerts.confirm.mock.lastCall?.[1]()
    expect(alerts.error).toHaveBeenCalledWith('dashboard.folders.delete_error')
  })

  it('keeps filtering available but hides management from read-only members', () => {
    const wrapper = mount(FolderRail, {
      props: { workspaceId: 1, readonly: true, folders: [{ id: 5, name: 'לקוחות' }] },
      global,
    })
    expect(wrapper.text()).toContain('לקוחות')
    expect(wrapper.find('[aria-label="dashboard.folders.delete"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="dashboard.folders.rename"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('dashboard.folders.new')
  })

  it.each(['workspace', 'readonly', 'unmount'])('does not delete through a stale folder confirmation after %s changes', async (change) => {
    const wrapper = mount(FolderRail, {
      props: { workspaceId: 1, folders: [{ id: 5, name: 'לקוחות' }] },
      global,
    })
    await wrapper.get('[aria-label="dashboard.folders.delete"]').trigger('click')
    if (change === 'workspace') await wrapper.setProps({ workspaceId: 2 })
    if (change === 'readonly') await wrapper.setProps({ readonly: true })
    if (change === 'unmount') wrapper.unmount()
    alerts.confirm.mock.lastCall?.[1]()

    expect(removeFolder).not.toHaveBeenCalled()
    expect(alerts.error).toHaveBeenCalledWith('dashboard.folders.delete_error')
  })
})
