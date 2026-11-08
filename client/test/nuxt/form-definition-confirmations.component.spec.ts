// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { nextTick, ref } from 'vue'
import FormWorkspaceModal from '../../components/open/forms/components/FormWorkspaceModal.vue'
import FormVersionHistory from '../../components/open/forms/components/FormVersionHistory.vue'
import RegenerateFormLink from '../../components/pages/forms/show/RegenerateFormLink.vue'
import ExtraMenu from '../../components/pages/forms/show/ExtraMenu.vue'
import { translateWith } from '../support/i18n'

const effects = vi.hoisted(() => ({
  move: vi.fn(), regenerate: vi.fn(), remove: vi.fn(), restore: vi.fn(), invalidate: vi.fn(),
  switchTo: vi.fn(), push: vi.fn(), success: vi.fn(), error: vi.fn(), deleted: vi.fn(),
}))
mockNuxtImport('useForms', () => () => ({
  updateWorkspace: () => ({ mutateAsync: effects.move, isPending: ref(false) }),
  regenerateLink: () => ({ mutateAsync: effects.regenerate, isPending: ref(false) }),
  remove: () => ({ mutateAsync: effects.remove, isPending: ref(false) }),
  duplicate: () => ({ mutateAsync: vi.fn(), isPending: ref(false) }),
  rename: () => ({ mutate: vi.fn(), isPending: ref(false) }),
  togglePublish: () => ({ mutate: vi.fn(), isPending: ref(false) }),
}))
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref({ id: 1 }) }) }))
mockNuxtImport('useCurrentWorkspace', () => () => ({ current: ref({ id: 7 }), switchTo: effects.switchTo }))
mockNuxtImport('useWorkspaces', () => () => ({
  list: () => ({
    data: ref([
      ...[7, 8, 9].map(id => ({ id, name: `Workspace ${id}` })),
      { id: 10, name: 'Workspace 10', is_readonly: true },
    ]),
  }),
}))
mockNuxtImport('useCrisp', () => () => ({ isEnabled: false }))
mockNuxtImport('useFeatureFlagRef', () => () => ref(true))
mockNuxtImport('useEditorEmbedBridge', () => () => ({ emitFormDeleted: effects.deleted }))
mockNuxtImport('useRouter', () => () => ({ push: effects.push }))
mockNuxtImport('useRoute', () => () => ({ name: 'forms-slug-show' }))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: effects.success, error: effects.error }),
}))
vi.mock('~/composables/query/forms/useFormVersions', () => ({
  useFormVersions: () => ({
    list: () => ({ data: ref([{ id: 91, title: 'Prior version' }]), isFetching: ref(false) }),
    restore: effects.restore, invalidate: effects.invalidate,
  }),
}))
const t = (key: string, params?: Record<string, unknown>) => translateWith('en', key, params)
vi.stubGlobal('useI18n', () => ({ t, locale: ref('en') }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t, locale: ref('en') }),
}))

const form = (id = 43, revision = 1) => ({
  id, workspace_id: 7, title: `Form ${id}`, slug: `form-${id}`, properties: [],
  definition_revision: revision, etag: `"form-${id}-v${revision}"`,
})
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
const stubs = {
  UModal: {
    props: ['open'], emits: ['update:open'],
    template: '<div><slot /><section v-if="open"><slot name="header" /><slot name="body" /><slot name="footer" /></section></div>',
  },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    template: '<button type="button" :disabled="disabled || loading"><slot>{{ label }}</slot></button>',
  },
  UDropdownMenu: { template: '<div><slot /></div>' },
  TrackClick: { template: '<div><slot /></div>' },
  SelectInput: true,
  WorkspaceIcon: true,
  USkeleton: true,
}
const global = { stubs, mocks: { $t: t } }
const mounted: ReturnType<typeof mount>[] = []
function keep<T extends ReturnType<typeof mount>>(wrapper: T): T {
  mounted.push(wrapper)
  return wrapper
}
beforeEach(() => {
  Object.values(effects).forEach(effect => effect.mockReset())
  effects.push.mockResolvedValue(undefined)
})
afterEach(() => mounted.splice(0).forEach(wrapper => wrapper.unmount()))

describe('workspace move review', () => {
  it('offers only other workspaces the user may add forms to', () => {
    const wrapper = keep(mount(FormWorkspaceModal, { props: { form: form(), show: true }, global }))
    expect(wrapper.vm.workspacesSelectOptions).toEqual([
      { name: 'Workspace 8', value: 8 },
      { name: 'Workspace 9', value: 9 },
    ])
  })

  it('freezes the target revision and submitted destination and prevents double submission', async () => {
    const pending = deferred<object>()
    effects.move.mockReturnValue(pending.promise)
    const wrapper = keep(mount(FormWorkspaceModal, { props: { form: form(), show: true }, global }))
    wrapper.props('form').definition_revision = 2
    wrapper.vm.selectedWorkspace = 8
    wrapper.vm.onSubmit()
    wrapper.vm.onSubmit()
    wrapper.vm.selectedWorkspace = 9
    expect(effects.move).toHaveBeenCalledExactlyOnceWith({
      id: 43, workspaceId: 8, data: { expected_revision: 1 },
    })
    pending.resolve({ form: form(43, 2) })
    await flushPromises()
    expect(effects.switchTo).toHaveBeenCalledExactlyOnceWith(8)
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it.each([43, 44])('does not switch workspaces or close a new review of form %i after an old move', async (id) => {
    const pending = deferred<object>()
    effects.move.mockReturnValue(pending.promise)
    const wrapper = keep(mount(FormWorkspaceModal, { props: { form: form(), show: true }, global }))
    wrapper.vm.selectedWorkspace = 8
    wrapper.vm.onSubmit()
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ form: form(id) })
    await wrapper.setProps({ show: true })
    const closes = wrapper.emitted('close')?.length ?? 0
    pending.resolve({ form: form(43, 2) })
    await flushPromises()
    expect(wrapper.emitted('close')?.length ?? 0).toBe(closes)
    expect(effects.switchTo).not.toHaveBeenCalled()
    expect(effects.push).not.toHaveBeenCalled()
    expect(effects.success).not.toHaveBeenCalled()
  })
})

describe('history restore review', () => {
  it('submits the observed revision and invalidates the actual saved target', async () => {
    effects.restore.mockResolvedValue({ form: form(43, 2) })
    const wrapper = keep(mount(FormVersionHistory, { props: { form: form() }, global }))
    wrapper.vm.open = true
    await nextTick()
    wrapper.props('form').definition_revision = 2
    await wrapper.vm.onRestore(91)
    expect(effects.restore).toHaveBeenCalledExactlyOnceWith(7, 43, 91, 1)
    expect(effects.invalidate).toHaveBeenCalledExactlyOnceWith(43)
    expect(wrapper.emitted('restored')).toEqual([[form(43, 2)]])
  })

  it('does not replace a newer form with a late older restore acknowledgement', async () => {
    const pending = deferred<object>()
    effects.restore.mockReturnValue(pending.promise)
    const wrapper = keep(mount(FormVersionHistory, { props: { form: form() }, global }))
    wrapper.vm.open = true
    await nextTick()
    const restoring = wrapper.vm.onRestore(91)
    await wrapper.setProps({ form: form(43, 3) })
    pending.resolve({ form: form(43, 2) })
    await restoring
    expect(wrapper.emitted('restored')).toBeUndefined()
    expect(wrapper.props('form').definition_revision).toBe(3)
    expect(effects.error).toHaveBeenCalledWith(t('editor.save_errors.failure_conflict'))
  })

  it.each([43, 44])('does not emit a late restore into a new review of form %i', async (id) => {
    const pending = deferred<object>()
    effects.restore.mockReturnValue(pending.promise)
    const wrapper = keep(mount(FormVersionHistory, { props: { form: form() }, global }))
    wrapper.vm.open = true
    await nextTick()
    const saving = wrapper.vm.onRestore(91)
    await wrapper.vm.onRestore(92)
    wrapper.vm.open = false
    await nextTick()
    await wrapper.setProps({ form: form(id) })
    wrapper.vm.open = true
    await nextTick()
    pending.resolve({ form: form(43, 2) })
    await saving
    expect(effects.restore).toHaveBeenCalledOnce()
    expect(effects.invalidate).toHaveBeenCalledExactlyOnceWith(43)
    expect(wrapper.emitted('restored')).toBeUndefined()
    expect(wrapper.vm.open).toBe(true)
    expect(effects.success).not.toHaveBeenCalled()
  })
})

describe('regenerate-link review', () => {
  it('retains the approved revision and cannot issue the two alternative formats concurrently', async () => {
    const pending = deferred<object>()
    effects.regenerate.mockReturnValue(pending.promise)
    const wrapper = keep(mount(RegenerateFormLink, { props: { form: form() }, global }))
    wrapper.vm.showGenerateFormLinkModal = true
    await nextTick()
    wrapper.props('form').definition_revision = 2
    wrapper.vm.regenerateLink('slug')
    wrapper.vm.regenerateLink('uuid')
    expect(effects.regenerate).toHaveBeenCalledExactlyOnceWith({ id: 43, expectedRevision: 1, option: 'slug' })
    pending.resolve({ form: form(43, 2) })
    await flushPromises()
    expect(effects.push).toHaveBeenCalledWith({ name: 'forms-slug-show-share', params: { slug: 'form-43' } })
  })

  it('does not navigate away from a replacement form after a late regeneration', async () => {
    const pending = deferred<object>()
    effects.regenerate.mockReturnValue(pending.promise)
    const wrapper = keep(mount(RegenerateFormLink, { props: { form: form() }, global }))
    wrapper.vm.showGenerateFormLinkModal = true
    await nextTick()
    wrapper.vm.regenerateLink('uuid')
    await wrapper.setProps({ form: form(44) })
    wrapper.vm.showGenerateFormLinkModal = true
    await nextTick()
    pending.resolve({ form: form(43, 2) })
    await flushPromises()
    expect(wrapper.vm.showGenerateFormLinkModal).toBe(true)
    expect(effects.push).not.toHaveBeenCalled()
    expect(effects.success).not.toHaveBeenCalled()
  })
})

describe('delete review', () => {
  it('binds deletion and the embed notification to the reviewed identity', async () => {
    effects.remove.mockResolvedValue({ message: 'Deleted' })
    const wrapper = keep(mount(ExtraMenu, { props: { form: form() }, global }))
    wrapper.vm.showDeleteFormModal = true
    await nextTick()
    wrapper.props('form').definition_revision = 2
    wrapper.vm.deleteForm()
    wrapper.vm.deleteForm()
    await flushPromises()
    expect(effects.remove).toHaveBeenCalledExactlyOnceWith({ id: 43, expectedRevision: 1 })
    expect(effects.deleted).toHaveBeenCalledWith(expect.objectContaining({ id: 43, definition_revision: 1 }))
  })

  it('does not emit or navigate when an earlier dialog completes after reopening', async () => {
    const pending = deferred<object>()
    effects.remove.mockReturnValue(pending.promise)
    const wrapper = keep(mount(ExtraMenu, { props: { form: form() }, global }))
    wrapper.vm.showDeleteFormModal = true
    await nextTick()
    wrapper.vm.deleteForm()
    wrapper.vm.showDeleteFormModal = false
    await nextTick()
    wrapper.vm.showDeleteFormModal = true
    await nextTick()
    pending.resolve({ message: 'Deleted' })
    await flushPromises()
    expect(effects.deleted).not.toHaveBeenCalled()
    expect(effects.push).not.toHaveBeenCalled()
    expect(wrapper.vm.showDeleteFormModal).toBe(true)
  })
})
