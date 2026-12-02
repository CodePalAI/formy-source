// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref, toValue, type Ref } from 'vue'
import FormCard from '~/components/pages/home/FormCard.vue'
import BulkActionBar from '~/components/pages/home/BulkActionBar.vue'
import ActivityFeed from '~/components/pages/home/ActivityFeed.vue'
import ResponseTrend from '~/components/pages/home/ResponseTrend.vue'
import RenameFormModal from '~/components/dashboard/mvp/RenameFormModal.vue'

enableAutoUnmount(afterEach)

const favoritePending = ref(false)
const favoriteMutate = vi.fn()
const bulkMutate = vi.fn()
const alert = { success: vi.fn(), warning: vi.fn(), error: vi.fn(), confirm: vi.fn() }
const writeText = vi.fn()
const draftWarning = vi.fn()
const verificationWarning = vi.fn()
const planLimitWarning = vi.fn()
const activity = {
  items: ref<Array<{ id: number; form_slug: string; form_title: string; created_at: string }>>([]),
  isLoading: ref(false),
  isError: ref(false),
  isFetching: ref(false),
  isFetchNextPageError: ref(false),
  hasNextPage: ref(false),
  isFetchingNextPage: ref(false),
  fetchNextPage: vi.fn(),
  refetch: vi.fn(),
}
const activityQuery = vi.fn((_workspace: unknown, _options: { enabled: Ref<boolean> }) => activity)

vi.mock('~/composables/query/forms/useFormFavorite', () => ({
  useFormFavorite: () => ({ toggle: () => ({ mutate: favoriteMutate, isPending: favoritePending }) }),
}))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => alert }))
vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: ref({ email_verified_at: '2026-06-18' }) }) }),
}))
vi.mock('~/composables/query/forms/useBulkFormActions', () => ({
  useBulkFormActions: () => ({ run: () => ({ mutate: bulkMutate }) }),
}))
vi.mock('~/composables/query/useWorkspaceActivity', () => ({
  useWorkspaceActivity: (workspace: unknown, options: { enabled: Ref<boolean> }) => activityQuery(workspace, options),
}))
vi.mock('~/composables/useEmailVerificationRequired', () => ({
  showDraftPublishWarning: (...args: unknown[]) => draftWarning(...args),
  handleEmailVerificationWarning: (...args: unknown[]) => verificationWarning(...args),
}))
vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  handlePlanLimitWarning: (...args: unknown[]) => planLimitWarning(...args),
}))

const form = {
  id: 31, title: 'Dashboard example', slug: 'dashboard-example', workspace_id: 7,
  visibility: 'public', share_url: 'https://example.test/forms/dashboard-example',
  views_count: 12, submissions_count: 4, updated_at: '2026-06-18T12:00:00Z',
  trend: [0, 0, 0, 0, 1, 1, 2],
}
const global = {
  mocks: { $t: (key: string) => key },
  stubs: {
    UIcon: true,
    USkeleton: true,
    UBadge: { template: '<span><slot /></span>' },
    UTooltip: { template: '<span><slot /></span>' },
    NuxtLink: { props: ['to'], template: '<a><slot /></a>' },
    UButton: {
      props: ['disabled', 'loading', 'label'],
      emits: ['click'],
      template: '<button :disabled="disabled || loading" @click="$emit(\'click\')">{{ label }}<slot /></button>',
    },
    UCheckbox: true,
    UInput: {
      props: ['modelValue', 'disabled'],
      emits: ['update:modelValue'],
      template: '<input :value="modelValue" :disabled="disabled" @input="$emit(\'update:modelValue\', $event.target.value)">',
    },
    UModal: {
      name: 'UModal',
      props: ['open', 'dismissible'],
      template: '<section v-if="open"><slot name="header" /><slot name="body" /><slot name="footer" /></section>',
    },
    ExtraMenu: { template: '<span><slot :loading="false" /></span>' },
    FormStatusBadges: true,
    Sparkline: true,
    MoveToFolderModal: true,
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  favoritePending.value = false
  writeText.mockReset().mockResolvedValue(undefined)
  activity.items.value = []
  activity.isLoading.value = false
  activity.isError.value = false
  activity.isFetching.value = false
  activity.isFetchNextPageError.value = false
  activity.hasNextPage.value = false
  vi.stubGlobal('useAlert', () => alert)
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
  vi.stubGlobal('useAuth', () => ({ user: () => ({ data: ref({ email_verified_at: '2026-06-18' }) }) }))
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
})

describe('dashboard card actions', () => {
  it('only reports a copied link after the clipboard operation succeeds', async () => {
    let finish!: () => void
    writeText.mockReturnValue(new Promise<void>(resolve => { finish = resolve }))
    const wrapper = mount(FormCard, { props: { form }, global })

    await wrapper.get('[aria-label="dashboard.form_card.menu.share"]').trigger('click')
    expect(writeText).toHaveBeenCalledWith(form.share_url)
    expect(alert.success).not.toHaveBeenCalled()
    expect(wrapper.get('[aria-label="dashboard.form_card.menu.share"]').attributes('disabled')).toBeDefined()
    finish()
    await flushPromises()
    expect(alert.success).toHaveBeenCalledWith('dashboard.form_card.copied_toast')
    expect(wrapper.get('[data-testid="form-card-share"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('[data-testid="form-card-share"]').attributes('aria-label')).toBe('dashboard.form_card.copied_label')
  })

  it('surfaces denied clipboard access without a success notification', async () => {
    writeText.mockRejectedValue(new Error('Permission denied'))
    const wrapper = mount(FormCard, { props: { form, view: 'grid' }, global })
    await wrapper.get('[aria-label="dashboard.form_card.menu.share"]').trigger('click')
    await flushPromises()

    expect(alert.error).toHaveBeenCalledWith('dashboard.form_card.copy_error')
    expect(alert.success).not.toHaveBeenCalled()
  })

  it('offers publishing rather than a dead link on a draft', () => {
    const wrapper = mount(FormCard, { props: { form: { ...form, visibility: 'draft' } }, global })
    expect(wrapper.find('[aria-label="dashboard.form_card.menu.share"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="form-card-publish"]').attributes('aria-label')).toBe('dashboard.form_card.publish_label')
    expect(writeText).not.toHaveBeenCalled()
  })

  it('does not copy an unavailable draft link for a member who cannot publish', async () => {
    const wrapper = mount(FormCard, { props: { form: { ...form, visibility: 'draft' }, readonly: true }, global })
    expect(wrapper.find('[data-testid="form-card-publish"]').exists()).toBe(false)
    await wrapper.get('[aria-label="dashboard.form_card.menu.share"]').trigger('click')
    expect(draftWarning).toHaveBeenCalledOnce()
    expect(writeText).not.toHaveBeenCalled()
  })

  it('reports favorite failures and prevents toggles while the request is pending', async () => {
    const wrapper = mount(FormCard, { props: { form }, global })
    await wrapper.get('[aria-label="dashboard.favorites.add"]').trigger('click')
    expect(favoriteMutate.mock.calls[0][0]).toEqual({ id: 31, workspaceId: 7, pinnedAt: null })
    favoriteMutate.mock.calls[0][1].onError(new Error('Offline'))
    expect(alert.error).toHaveBeenCalledWith('dashboard.favorites.error')

    favoritePending.value = true
    await wrapper.get('[aria-label="dashboard.favorites.add"]').trigger('click')
    expect(favoriteMutate).toHaveBeenCalledOnce()
  })

  it('keeps titles bidi-isolated within the responses link in both layouts', async () => {
    const wrapper = mount(FormCard, { props: { form }, global })
    for (const view of ['list', 'grid']) {
      await wrapper.setProps({ view })
      expect(wrapper.get('h3 bdi').text()).toBe(form.title)
      expect(wrapper.get('[data-testid="form-card-title"]').attributes('aria-label')).toBe('dashboard.form_card.open_responses')
      expect(wrapper.text()).toContain('dashboard.forms.stats.submissions')
      expect(wrapper.text()).toContain('dashboard.forms.stats.views')
    }
  })

  it('hides edit and favorite controls for read-only viewers', () => {
    const wrapper = mount(FormCard, { props: { form, canEdit: false }, global })
    expect(wrapper.find('[aria-label="dashboard.favorites.add"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="dashboard.form_card.menu.edit"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="form-card-title"]').exists()).toBe(true)
  })
})

describe('bulk action safety', () => {
  it('requires a new confirmation after the selected forms or workspace change', async () => {
    const wrapper = mount(BulkActionBar, { props: { ids: [1, 2], workspaceId: 7 }, global })
    await wrapper.get('[aria-label="dashboard.bulk.trash"]').trigger('click')
    await wrapper.setProps({ ids: [3], workspaceId: 8 })
    alert.confirm.mock.calls[0][1]()

    expect(bulkMutate).not.toHaveBeenCalled()
    expect(alert.warning).toHaveBeenCalledWith('dashboard.bulk.selection_changed')
  })

  it('does not execute a confirmation left behind by an unmounted dashboard', async () => {
    const wrapper = mount(BulkActionBar, { props: { ids: [1, 2], workspaceId: 7 }, global })
    await wrapper.get('[aria-label="dashboard.bulk.trash"]').trigger('click')
    wrapper.unmount()
    alert.confirm.mock.calls[0][1]()

    expect(bulkMutate).not.toHaveBeenCalled()
    expect(alert.warning).toHaveBeenCalledWith('dashboard.bulk.selection_changed')
  })

  it('reports failed IDs alongside the actual request selection', async () => {
    const wrapper = mount(BulkActionBar, { props: { ids: [1, 2], workspaceId: 7 }, global })
    await wrapper.get('[aria-label="dashboard.bulk.publish"]').trigger('click')
    bulkMutate.mock.calls[0][1].onSuccess({ updated: 1, failed: [2] })
    bulkMutate.mock.calls[0][1].onSettled()

    expect(wrapper.emitted('done')).toEqual([[[2], [1, 2]]])
    expect(alert.warning).toHaveBeenCalledWith('dashboard.bulk.partial')
    expect(alert.success).not.toHaveBeenCalled()
  })

  it('says why a bulk publish kept forms as drafts', async () => {
    mount(BulkActionBar, { props: { ids: [1, 2], workspaceId: 7 }, global })
      .get('[aria-label="dashboard.bulk.publish"]').trigger('click')
    const data = {
      updated: 1,
      failed: [2],
      plan_limit_warning: { type: 'plan_limit', code: 'active_forms', limit: 5, current: 5 },
    }
    bulkMutate.mock.calls.at(-1)[1].onSuccess(data)

    expect(alert.warning).toHaveBeenCalledWith('dashboard.bulk.partial')
    expect(planLimitWarning).toHaveBeenCalledWith(data)
    expect(verificationWarning).toHaveBeenCalledWith(data)
  })

  it('reports a partial outcome without clearing a selection extended during the request', async () => {
    const wrapper = mount(BulkActionBar, { props: { ids: [1, 2], workspaceId: 7 }, global })
    await wrapper.get('[aria-label="dashboard.bulk.publish"]').trigger('click')
    await wrapper.setProps({ ids: [1, 2, 3] })
    bulkMutate.mock.calls[0][1].onSuccess({ updated: 1, failed: [2] })
    bulkMutate.mock.calls[0][1].onSettled()

    expect(wrapper.emitted('done')).toBeUndefined()
    expect(alert.warning).toHaveBeenCalledWith('dashboard.bulk.partial')
    expect(alert.success).not.toHaveBeenCalled()
  })
})

describe('dashboard insights', () => {
  it('enables activity only for the visible insights tab and a real workspace', async () => {
    const wrapper = mount(ActivityFeed, { props: { workspaceId: 7, enabled: false }, global })
    const enabled = activityQuery.mock.calls[0][1].enabled
    expect(toValue(enabled)).toBe(false)
    await wrapper.setProps({ enabled: true })
    expect(toValue(enabled)).toBe(true)
    await wrapper.setProps({ workspaceId: null })
    expect(toValue(enabled)).toBe(false)
  })

  it('retries activity failures rather than showing an empty activity feed', async () => {
    activity.isError.value = true
    const wrapper = mount(ActivityFeed, { props: { workspaceId: 7 }, global })
    expect(wrapper.text()).not.toContain('dashboard.activity.empty')
    await wrapper.get('[data-testid="dashboard-activity-error"] button').trigger('click')
    expect(activity.refetch).toHaveBeenCalledOnce()

    activity.isFetchNextPageError.value = true
    await wrapper.get('[data-testid="dashboard-activity-error"] button').trigger('click')
    expect(activity.fetchNextPage).toHaveBeenCalledOnce()
  })

  it('distinguishes unavailable data from seven days with no responses', async () => {
    const wrapper = mount(ResponseTrend, { global })
    expect(wrapper.text()).toContain('dashboard.kpis.trend_unavailable')
    const dates = Array.from({ length: 7 }, (_, i) => `2026-06-${12 + i}`)
    await wrapper.setProps({ dates, values: [0, 0, 0, 0, 0, 0, 0] })
    expect(wrapper.text()).toContain('dashboard.kpis.no_recent_responses')
    expect(wrapper.findAll('li')).toHaveLength(7)
    expect(wrapper.findAll('time').map(time => time.attributes('datetime'))).toEqual(dates)
    expect(wrapper.get('ol').attributes('dir')).toBe('ltr')
  })
})

describe('rename dialog', () => {
  it('trims the new name and prevents submission or dismissal while saving', async () => {
    const wrapper = mount(RenameFormModal, { props: { form, modelValue: true }, global })
    await wrapper.get('input').setValue('  Renamed form  ')
    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('submit')).toEqual([[{ id: 31, title: 'Renamed form' }]])

    await wrapper.setProps({ loading: true })
    await wrapper.get('input').trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('submit')).toHaveLength(1)
    expect(wrapper.findComponent({ name: 'UModal' }).props('dismissible')).toBe(false)
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(wrapper.findAll('button').every(button => button.attributes('disabled') !== undefined)).toBe(true)
  })

  it('associates server validation errors with the title input', () => {
    const wrapper = mount(RenameFormModal, {
      props: { form, modelValue: true, errorMessage: 'Choose a different name' }, global,
    })
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
    expect(wrapper.get('input').attributes('aria-describedby')).toBe(wrapper.get('[role="alert"]').attributes('id'))
    expect(wrapper.get('label').attributes('for')).toBe(wrapper.get('input').attributes('id'))
  })
})
