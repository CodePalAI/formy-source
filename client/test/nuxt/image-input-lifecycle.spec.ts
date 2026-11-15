// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import ImageInput from '../../components/forms/heavy/ImageInput.vue'
import { translateWith } from '../support/i18n'

enableAutoUnmount(afterEach)
const actions = vi.hoisted(() => ({ store: vi.fn(), move: vi.fn(), error: vi.fn() }))
vi.mock('~/lib/file-uploads.js', () => ({ storeFile: actions.store }))
vi.mock('~/api/forms', () => ({ formsApi: { assets: { upload: actions.move } } }))
vi.mock('~/composables/useAlert.js', () => ({ useAlert: () => ({ error: actions.error }) }))
vi.mock('~/composables/query/useCurrentWorkspace.js', () => ({
  useCurrentWorkspace: () => ({ current: ref({ max_file_size: 5 }) }),
}))
vi.mock('~/composables/usePlanMatrix.js', () => ({
  usePlanMatrix: () => ({ free: ref({ uploadMb: 5 }) }),
}))
vi.mock('~/composables/useFeatureFlag.js', () => ({ useFeatureFlag: () => false }))
const t = (key: string, params?: Record<string, unknown>) => translateWith('en', key, params)
const file = (name = 'image.png') => new File(['image'], name, { type: 'image/png' })
const stored = { uuid: 'uploaded', extension: 'png' }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(finish => { resolve = finish })
  return { promise, resolve }
}

async function render() {
  const draft = reactive({ cover: '/saved.png' })
  const wrapper = mount(ImageInput, {
    props: { name: 'cover', form: draft },
    global: {
      mocks: { $t: t },
      stubs: {
        InputWrapper: { template: '<div><slot /><slot name="label" /><slot name="help" /><slot name="error" /></div>' },
        UModal: { props: ['open'], template: '<section v-if="open"><slot name="body" /></section>' },
        UButton: { template: '<button><slot /></button>' },
        Icon: true, Loader: true, UTabs: true, TextInput: true, UnsplashImages: true,
      },
    },
  })
  await wrapper.get('button[aria-haspopup="dialog"]').trigger('click')
  return { wrapper, draft }
}

beforeEach(() => {
  vi.clearAllMocks()
  actions.store.mockResolvedValue(stored)
  actions.move.mockResolvedValue({ url: '/new.png' })
})

describe('image picker lifecycle under plan and permission changes', () => {
  it('removes the document paste handler on unmount and ignores orphaned callbacks', async () => {
    const add = vi.spyOn(document, 'addEventListener')
    const remove = vi.spyOn(document, 'removeEventListener')
    const { wrapper, draft } = await render()
    const handler = add.mock.calls.find(([name]) => name === 'paste')?.[1]
    const paste = wrapper.vm.onUploadPasteEvent
    expect(handler).toBeTypeOf('function')
    wrapper.unmount()
    expect(remove).toHaveBeenCalledWith('paste', handler)
    paste({ clipboardData: { files: [file()] } })
    expect(actions.store).not.toHaveBeenCalled()
    expect(draft.cover).toBe('/saved.png')
    add.mockRestore()
    remove.mockRestore()
  })

  it('aborts a removed picker before stored bytes can be promoted into a form asset', async () => {
    const pending = deferred<typeof stored>()
    actions.store.mockReturnValue(pending.promise)
    const { wrapper, draft } = await render()
    wrapper.vm.droppedFiles([file()])
    const signal = actions.store.mock.calls[0][1].options.signal as AbortSignal
    wrapper.unmount()
    expect(signal.aborted).toBe(true)
    pending.resolve(stored)
    await flushPromises()
    expect(actions.move).not.toHaveBeenCalled()
    expect(draft.cover).toBe('/saved.png')
    expect(actions.error).not.toHaveBeenCalled()
  })

  it('does not apply a late asset response after the picker is removed', async () => {
    const pending = deferred<{ url: string }>()
    actions.move.mockReturnValue(pending.promise)
    const { wrapper, draft } = await render()
    wrapper.vm.droppedFiles([file()])
    await flushPromises()
    const signal = actions.move.mock.calls[0][1].signal as AbortSignal
    expect(wrapper.vm.loading).toBe(true)
    wrapper.unmount()
    pending.resolve({ url: '/stale.png' })
    await flushPromises()
    expect(signal.aborted).toBe(true)
    expect(draft.cover).toBe('/saved.png')
  })

  it.each(['close', 'disable'])('cancels an upload when the picker is %sd without clearing the prior image', async action => {
    const pending = deferred<typeof stored>()
    actions.store.mockReturnValue(pending.promise)
    const { wrapper, draft } = await render()
    wrapper.vm.droppedFiles([file()])
    const signal = actions.store.mock.calls[0][1].options.signal as AbortSignal
    if (action === 'disable') await wrapper.setProps({ disabled: true })
    else await wrapper.setData({ showUploadModal: false })
    expect(signal.aborted).toBe(true)
    expect(wrapper.vm.showUploadModal).toBe(false)
    pending.resolve(stored)
    await flushPromises()
    expect(actions.move).not.toHaveBeenCalled()
    expect(draft.cover).toBe('/saved.png')
    expect(actions.error).not.toHaveBeenCalled()
  })

  it('keeps the newest selection and its original filename when uploads finish out of order', async () => {
    const first = deferred<typeof stored>()
    const second = deferred<typeof stored>()
    actions.store.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { wrapper, draft } = await render()
    wrapper.vm.droppedFiles([file('old.png')])
    wrapper.vm.droppedFiles([file('new.png')])
    second.resolve(stored)
    await flushPromises()
    first.resolve({ uuid: 'obsolete', extension: 'png' })
    await flushPromises()
    expect(actions.move).toHaveBeenCalledOnce()
    expect(actions.move).toHaveBeenCalledWith({ url: 'new_uploaded.png' }, expect.any(Object))
    expect(draft.cover).toBe('/new.png')
  })

  it.each(['store', 'move'] as const)('surfaces a current %s failure and keeps the old image and picker', async stage => {
    actions[stage].mockRejectedValueOnce({})
    const { wrapper, draft } = await render()
    wrapper.vm.droppedFiles([file()])
    await flushPromises()
    expect(draft.cover).toBe('/saved.png')
    expect(actions.error).toHaveBeenCalledWith(t('image_input.upload_failed'))
    expect(wrapper.vm.loading).toBe(false)
    expect(wrapper.vm.showUploadModal).toBe(true)
  })

  it('waits for asset promotion before finishing a successful upload', async () => {
    const pending = deferred<{ url: string }>()
    actions.move.mockReturnValue(pending.promise)
    const { wrapper, draft } = await render()
    wrapper.vm.droppedFiles([file()])
    await flushPromises()
    expect(wrapper.vm.loading).toBe(true)
    expect(wrapper.vm.showUploadModal).toBe(true)
    expect(draft.cover).toBe('/saved.png')
    pending.resolve({ url: '/finished.png' })
    await flushPromises()
    expect(draft.cover).toBe('/finished.png')
    expect(wrapper.vm.loading).toBe(false)
    expect(wrapper.vm.showUploadModal).toBe(false)
  })
})
