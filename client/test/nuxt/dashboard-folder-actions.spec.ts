// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref, type Component } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { translateHe as translate } from '../support/i18n'

const api = vi.hoisted(() => ({
  list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), bulk: vi.fn(),
}))
const alerts = vi.hoisted(() => ({
  success: vi.fn(), error: vi.fn(), warning: vi.fn(), confirm: vi.fn(),
}))
vi.mock('~/api/forms', () => ({
  formsApi: {
    folders: { list: api.list, create: api.create, update: api.update, delete: api.remove },
    bulk: api.bulk,
  },
}))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => alerts }))

const CreateFolderModal = (await import('~/components/pages/home/CreateFolderModal.vue')).default
const MoveToFolderModal = (await import('~/components/pages/home/MoveToFolderModal.vue')).default
const FolderRail = (await import('~/components/pages/home/FolderRail.vue')).default
const BulkActionBar = (await import('~/components/pages/home/BulkActionBar.vue')).default

const folder = { id: 11, name: 'Existing folder', color: 'brand', forms_count: 1 }
const otherFolder = { id: 22, name: 'Another folder', color: 'rose', forms_count: 1 }
const saved = { ...folder, id: 33, name: 'Saved folder' }
const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []
const releases: Array<() => void> = []

function deferred<T>(fallback: T) {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((accept, decline) => { resolve = accept; reject = decline })
  releases.push(() => resolve(fallback))
  return { promise, resolve, reject }
}

function mountSubject(component: Component, props: Record<string, unknown>) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
  })
  clients.push(client)
  const wrapper = mount(component, {
    props,
    global: {
      plugins: [[VueQueryPlugin, { queryClient: client }]],
      mocks: { $t: translate },
      stubs: {
        UIcon: true,
        UModal: {
          name: 'UModal',
          props: ['open', 'title'],
          emits: ['update:open'],
          template: `<section v-if="open" role="dialog">
            <header><slot name="header"><h2>{{ title }}</h2></slot></header>
            <button data-dismiss @click="$emit('update:open', false)">Dismiss</button>
            <slot name="body" /><slot name="footer" />
          </section>`,
        },
        UInput: {
          props: ['modelValue', 'id', 'name', 'disabled', 'ui'],
          emits: ['update:modelValue'],
          template: `<input :id="id || 'auto-input'" :name="name" :disabled="disabled"
            :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />`,
        },
        UButton: {
          props: ['disabled', 'loading'],
          emits: ['click'],
          template: '<button :disabled="disabled || loading" @click="$emit(\'click\')"><slot /></button>',
        },
        UPopover: { template: '<div><slot /><slot name="content" /></div>' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

function mountEditor(editing = false) {
  return mountSubject(CreateFolderModal, {
    modelValue: true, workspaceId: 1, folder: editing ? folder : null,
  })
}

function saveButton(wrapper: ReturnType<typeof mount>) {
  const button = wrapper.findAll('button').find(item => item.text() === translate('dashboard.folders.save'))
  if (!button) throw new Error('Folder save action is missing')
  return button
}

async function submit(wrapper: ReturnType<typeof mount>, name = 'Submitted name') {
  await wrapper.get('input').setValue(name)
  await saveButton(wrapper).trigger('click')
  await flushPromises()
}

async function reopen(wrapper: ReturnType<typeof mount>, workspaceId = 1) {
  await wrapper.get('[data-dismiss]').trigger('click')
  await wrapper.setProps({ modelValue: false })
  await wrapper.setProps({ modelValue: true, workspaceId, folder: otherFolder })
  await wrapper.get('input').setValue('New unsaved draft')
}

function bulkButton(wrapper: ReturnType<typeof mount>, action: string) {
  return wrapper.get(`button[aria-label="${translate(`dashboard.bulk.${action}`)}"]`)
}

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
  for (const mock of [...Object.values(api), ...Object.values(alerts)]) mock.mockReset()
  api.list.mockResolvedValue([folder])
  api.create.mockResolvedValue(saved)
  api.update.mockResolvedValue(saved)
  api.remove.mockResolvedValue({ deleted: true })
  api.bulk.mockResolvedValue({ updated: 1, failed: [] })
})

afterEach(async () => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  releases.splice(0).forEach(release => release())
  await flushPromises()
  clients.splice(0).forEach(client => client.clear())
  vi.unstubAllGlobals()
})

describe('folder dialog semantics', () => {
  it.each([false, true])('provides the native modal title when editing is %s', editing => {
    const wrapper = mountEditor(editing)
    expect(wrapper.getComponent({ name: 'UModal' }).props('title'))
      .toBe(translate(`dashboard.folders.${editing ? 'edit_title' : 'create_title'}`))
  })

  it('provides a native move-dialog title without changing selected folder IDs', async () => {
    const wrapper = mountSubject(MoveToFolderModal, { modelValue: true, folders: [folder] })
    expect(wrapper.getComponent({ name: 'UModal' }).props('title')).toBe(translate('dashboard.move.title'))
    await wrapper.findAll('button').find(button => button.text().includes(folder.name))!.trigger('click')
    expect(wrapper.emitted('select')).toEqual([[folder.id]])
  })

  it('associates the visible folder-name label with its input', () => {
    const wrapper = mountEditor()
    expect(wrapper.get('label').attributes('for')).toBe(wrapper.get('input').attributes('id'))
  })

  it('names all colors in Hebrew while retaining their server tokens', async () => {
    const wrapper = mountEditor()
    const colors = wrapper.findAll('button[aria-pressed]')
    expect(colors).toHaveLength(7)
    for (const color of colors) expect(color.attributes('aria-label')).toMatch(/[\u05d0-\u05ea]/)
    await colors[4].trigger('click')
    await submit(wrapper)
    expect(api.create).toHaveBeenCalledExactlyOnceWith(1, { name: 'Submitted name', color: 'rose' })
  })

  it('announces a current save failure inline and keeps the draft for retry', async () => {
    api.create.mockRejectedValue(new Error('Controlled save failure'))
    const wrapper = mountEditor()
    await submit(wrapper)
    expect(wrapper.get('[role="alert"]').text()).toBe(translate('dashboard.folders.error'))
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('Submitted name')
    expect(saveButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(alerts.error).toHaveBeenCalledOnce()
  })
})

describe('folder editor request ownership', () => {
  it.each([false, true])('preserves current-view save feedback and payload when editing is %s', async editing => {
    const wrapper = mountEditor(editing)
    await submit(wrapper, '  Trimmed name  ')
    if (editing) expect(api.update).toHaveBeenCalledExactlyOnceWith(1, folder.id, { name: 'Trimmed name', color: 'brand' })
    else expect(api.create).toHaveBeenCalledExactlyOnceWith(1, { name: 'Trimmed name', color: 'brand' })
    expect(alerts.success).toHaveBeenCalledWith(translate(`dashboard.folders.${editing ? 'updated' : 'created'}`))
    expect(wrapper.emitted('saved')).toEqual([[saved]])
    expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
  })

  it('does not submit twice while the current draft is saving', async () => {
    const pending = deferred(saved)
    api.create.mockReturnValue(pending.promise)
    const wrapper = mountEditor()
    await submit(wrapper)
    await wrapper.get('input').trigger('keyup', { key: 'Enter' })
    expect(api.create).toHaveBeenCalledOnce()
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    expect(wrapper.get('input').attributes('disabled')).toBeDefined()
    expect(wrapper.findAll('button[aria-pressed]').every(button => button.attributes('disabled') !== undefined)).toBe(true)
  })

  it('does not close or report a saved folder to a reopened editor', async () => {
    const pending = deferred(saved)
    api.create.mockReturnValue(pending.promise)
    const wrapper = mountEditor()
    await submit(wrapper)
    await reopen(wrapper)
    pending.resolve(saved)
    await flushPromises()

    expect(wrapper.emitted('update:modelValue')).toEqual([[false]])
    expect(wrapper.emitted('saved')).toBeUndefined()
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('New unsaved draft')
    expect(alerts.success).toHaveBeenCalledWith(translate('dashboard.folders.created'))
  })

  it('does not paint an earlier failure into the current draft', async () => {
    const pending = deferred(saved)
    api.create.mockReturnValue(pending.promise)
    const wrapper = mountEditor()
    await submit(wrapper)
    await reopen(wrapper)
    pending.reject(new Error('Earlier failure'))
    await flushPromises()

    expect(wrapper.text()).not.toContain(translate('dashboard.folders.error'))
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('New unsaved draft')
    expect(alerts.error).toHaveBeenCalledWith(translate('dashboard.folders.error'))
  })

  it('allows a new draft to save and does not let an older settlement clear its busy state', async () => {
    const earlier = deferred(saved)
    const current = deferred(saved)
    api.create.mockReturnValue(earlier.promise)
    api.update.mockReturnValue(current.promise)
    const wrapper = mountEditor()
    await submit(wrapper)
    await reopen(wrapper, 2)
    expect(saveButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(wrapper.get('input').attributes('disabled')).toBeUndefined()
    await saveButton(wrapper).trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledExactlyOnceWith(2, otherFolder.id, { name: 'New unsaved draft', color: 'rose' })
    earlier.resolve(saved)
    await flushPromises()
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    expect(wrapper.emitted('saved')).toBeUndefined()
    current.resolve(saved)
    await flushPromises()
    expect(wrapper.emitted('saved')).toEqual([[saved]])
  })

  it('keeps a draft across same-folder metadata refreshes', async () => {
    const wrapper = mountEditor(true)
    await wrapper.get('input').setValue('Unsaved name')
    await wrapper.setProps({ folder: { ...folder, forms_count: 2 } })
    expect((wrapper.get('input').element as HTMLInputElement).value).toBe('Unsaved name')
  })
})

describe('folder deletion feedback', () => {
  it('reports a failed deletion and leaves the active folder selected', async () => {
    api.remove.mockRejectedValue(new Error('Controlled delete failure'))
    const wrapper = mountSubject(FolderRail, { folders: [folder], modelValue: folder.id, workspaceId: 1 })
    await wrapper.get(`button[aria-label="${translate('dashboard.folders.delete')}"]`).trigger('click')
    alerts.confirm.mock.calls[0][1]()
    await flushPromises()
    expect(alerts.error).toHaveBeenCalledOnce()
    expect(alerts.success).not.toHaveBeenCalled()
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })
})

describe('bulk form selection ownership', () => {
  it('still clears the current selection after a successful operation', async () => {
    const wrapper = mountSubject(BulkActionBar, { workspaceId: 1, ids: [101] })
    await bulkButton(wrapper, 'publish').trigger('click')
    await flushPromises()
    expect(api.bulk).toHaveBeenCalledWith(1, expect.objectContaining({ action: 'publish', ids: [101] }))
    expect(wrapper.emitted('done')).toEqual([[[], [101]]])
  })

  it.each([false, true])('does not clear a newer selection when it returns to the same IDs: %s', async returnToOriginal => {
    const pending = deferred({ updated: 1, failed: [] })
    api.bulk.mockReturnValue(pending.promise)
    const wrapper = mountSubject(BulkActionBar, { workspaceId: 1, ids: [101] })
    await bulkButton(wrapper, 'publish').trigger('click')
    await flushPromises()
    await wrapper.setProps({ ids: [202] })
    if (returnToOriginal) await wrapper.setProps({ ids: [101] })
    pending.resolve({ updated: 1, failed: [] })
    await flushPromises()
    expect(wrapper.emitted('done')).toBeUndefined()
  })

  it('requires a fresh trash confirmation after its workspace and selected IDs change', async () => {
    const wrapper = mountSubject(BulkActionBar, { workspaceId: 1, ids: [101] })
    await bulkButton(wrapper, 'trash').trigger('click')
    await wrapper.setProps({ workspaceId: 2, ids: [202] })
    alerts.confirm.mock.calls[0][1]()
    await flushPromises()
    expect(api.bulk).not.toHaveBeenCalled()
    expect(alerts.warning).toHaveBeenCalledWith(translate('dashboard.bulk.selection_changed'))
    expect(wrapper.emitted('done')).toBeUndefined()
  })

  it('executes the unchanged trash confirmation with its captured workspace and IDs', async () => {
    const wrapper = mountSubject(BulkActionBar, { workspaceId: 1, ids: [101] })
    await bulkButton(wrapper, 'trash').trigger('click')
    alerts.confirm.mock.calls[0][1]()
    await flushPromises()

    expect(api.bulk).toHaveBeenCalledWith(1, expect.objectContaining({ action: 'trash', ids: [101] }))
    expect(wrapper.emitted('done')).toEqual([[[], [101]]])
  })

  it('does not clear failed selections and allows a retry', async () => {
    api.bulk.mockRejectedValue(new Error('Controlled bulk failure'))
    const wrapper = mountSubject(BulkActionBar, { workspaceId: 1, ids: [101] })
    await bulkButton(wrapper, 'publish').trigger('click')
    await flushPromises()
    expect(alerts.error).toHaveBeenCalledWith(translate('dashboard.bulk.error'))
    expect(wrapper.emitted('done')).toBeUndefined()
    expect(bulkButton(wrapper, 'publish').attributes('disabled')).toBeUndefined()
  })
})
