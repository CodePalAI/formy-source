// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import Errors from '../../composables/lib/vForm/Errors'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

const previewRequests = vi.hoisted(() => ({
  fetch: vi.fn(),
  upload: vi.fn(),
  createUrl: vi.fn(),
  revokeUrl: vi.fn(),
}))
vi.mock('~/lib/file-uploads.js', () => ({ storeFile: previewRequests.upload }))

const FileInput = (await import('~/components/forms/heavy/FileInput.vue')).default
const first = { file_url: 'https://example.test/first.svg?signature=fixture', file_name: 'ראשון.svg' }
const second = { file_url: 'https://example.test/second.svg?signature=fixture', file_name: 'שני.svg' }
const image = () => new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', {
  headers: { 'Content-Type': 'image/svg+xml' },
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => { resolve = res })
  return { promise, resolve }
}

function mountInput(value: unknown = null) {
  const form = reactive({ attachment: value, errors: new Errors() })
  const wrapper = mount(FileInput, {
    props: { form, name: 'attachment' },
    global: {
      mocks: { $t: translate },
      stubs: {
        UButton: {
          props: ['label', 'loading', 'disabled'],
          emits: ['click'],
          template: '<button :disabled="loading || disabled" @click="$emit(\'click\', $event)">{{ label }}<slot /></button>',
        },
      },
    },
  })
  return { wrapper, form }
}

const filenames = (wrapper: ReturnType<typeof mount>) =>
  wrapper.vm.files.map((entry: { file: File }) => entry.file.name)

beforeEach(() => {
  for (const request of Object.values(previewRequests)) request.mockReset()
  previewRequests.fetch.mockImplementation(() => Promise.resolve(image()))
  previewRequests.createUrl.mockImplementation(file => `blob:${file.name}`)
  vi.stubGlobal('fetch', previewRequests.fetch)
  vi.stubGlobal('URL', Object.assign(globalThis.URL, {
    createObjectURL: previewRequests.createUrl,
    revokeObjectURL: previewRequests.revokeUrl,
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe('existing file preview ownership', () => {
  it('does not replace a newer response with a late file from the previous one', async () => {
    const old = deferred<Response>()
    previewRequests.fetch.mockImplementation(url => url === first.file_url
      ? old.promise.then(response => response.clone())
      : Promise.resolve(image()))
    const { wrapper, form } = mountInput([first])
    await flushPromises()
    form.attachment = [second]
    await flushPromises()
    old.resolve(image())
    await flushPromises()

    expect(filenames(wrapper)).toEqual([second.file_name])
    expect(form.attachment).toEqual([second.file_url])
  })

  it.each([{ empty: [] }, { empty: null }])('does not resurrect files after the value is cleared to $empty', async ({ empty }) => {
    const old = deferred<Response>()
    previewRequests.fetch.mockReturnValue(old.promise)
    const { wrapper, form } = mountInput([first])
    await flushPromises()
    form.attachment = empty
    await flushPromises()
    const loadingWhileCleared = wrapper.find('[role="status"]').exists()
    old.resolve(image())
    await flushPromises()

    expect(loadingWhileCleared).toBe(false)
    expect(filenames(wrapper)).toEqual([])
    expect(form.attachment).toEqual(empty)
    expect(previewRequests.createUrl).not.toHaveBeenCalled()
  })

  it('keeps the new preview busy when the obsolete load finishes first', async () => {
    const old = deferred<Response>()
    const current = deferred<Response>()
    previewRequests.fetch.mockImplementation(url => url === first.file_url ? old.promise : current.promise)
    const { wrapper, form } = mountInput([first])
    await flushPromises()
    form.attachment = [second]
    await flushPromises()
    old.resolve(image())
    await flushPromises()
    const stillLoading = wrapper.find('[role="status"]').exists()
    current.resolve(image())
    await flushPromises()

    expect(stillLoading).toBe(true)
    expect(filenames(wrapper)).toEqual([second.file_name])
  })

  it('does not create an object URL after unmounting', async () => {
    const old = deferred<Response>()
    previewRequests.fetch.mockReturnValue(old.promise)
    const { wrapper, form } = mountInput([first])
    await flushPromises()
    const beforeUnmount = form.attachment
    wrapper.unmount()
    old.resolve(image())
    await flushPromises()

    expect(previewRequests.createUrl).not.toHaveBeenCalled()
    expect(form.attachment).toEqual(beforeUnmount)
  })

  it('keeps the replacement form and field when the old context finishes late', async () => {
    const old = deferred<Response>()
    previewRequests.fetch.mockImplementation(url => url === first.file_url
      ? old.promise.then(response => response.clone())
      : Promise.resolve(image()))
    const { wrapper } = mountInput([first])
    await flushPromises()
    const replacement = reactive({ other: [second], errors: new Errors() })
    await wrapper.setProps({ form: replacement, name: 'other' })
    await flushPromises()
    old.resolve(image())
    await flushPromises()

    expect(filenames(wrapper)).toEqual([second.file_name])
    expect(replacement.other).toEqual([second.file_url])
  })
})

describe('existing file preview failures and lifecycle', () => {
  it.each(['network', 'http'])('shows a retry after a %s failure without removing the reference', async (kind) => {
    if (kind === 'network') previewRequests.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    else previewRequests.fetch.mockResolvedValueOnce(new Response('Forbidden', { status: 403 }))
    const { wrapper, form } = mountInput([first])
    await flushPromises()

    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    expect(form.attachment).toEqual([first.file_url])
    expect(filenames(wrapper)).toEqual([first.file_name])
    await wrapper.get('[role="alert"] button').trigger('click')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(filenames(wrapper)).toEqual([first.file_name])
    expect(wrapper.vm.files[0].src).toBe(`blob:${first.file_name}`)
    expect(form.attachment).toEqual([first.file_url])
  })

  it('keeps successful previews and retries only the files that failed', async () => {
    let failing = true
    previewRequests.fetch.mockImplementation(url => url === second.file_url && failing
      ? Promise.reject(new TypeError('Failed to fetch'))
      : Promise.resolve(image()))
    const { wrapper, form } = mountInput([first, second])
    await flushPromises()

    expect(form.attachment).toEqual([first.file_url, second.file_url])
    expect(wrapper.vm.files[0].src).toBe(`blob:${first.file_name}`)
    expect(wrapper.vm.files[1].src).toBeNull()
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    failing = false
    await wrapper.get('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(previewRequests.fetch.mock.calls.map(([url]) => url))
      .toEqual([first.file_url, second.file_url, second.file_url])
    expect(wrapper.vm.files[1].src).toBe(`blob:${second.file_name}`)
  })

  it('describes an existing file as loading rather than uploading', async () => {
    const response = deferred<Response>()
    previewRequests.fetch.mockReturnValue(response.promise)
    const { wrapper } = mountInput([first])
    await flushPromises()
    const status = wrapper.get('[role="status"]').text()
    response.resolve(image())
    await flushPromises()
    expect(status).toBe(translate('forms.fileInput.loadingFiles'))
  })

  it('revokes object URLs when files are replaced and the component closes', async () => {
    const { wrapper, form } = mountInput([first])
    await flushPromises()
    form.attachment = [second]
    await flushPromises()
    wrapper.unmount()
    expect(previewRequests.revokeUrl.mock.calls.map(([url]) => url))
      .toEqual([`blob:${first.file_name}`, `blob:${second.file_name}`])
  })

  it('preserves a newly uploaded file while an existing preview is loading', async () => {
    const response = deferred<Response>()
    previewRequests.fetch.mockImplementation(() => response.promise.then(value => value.clone()))
    previewRequests.upload.mockResolvedValue({ uuid: 'new-upload', extension: 'txt' })
    const { wrapper, form } = mountInput([first])
    await flushPromises()
    const added = new File(['new document'], 'added.txt', { type: 'text/plain' })
    await wrapper.get('[role="button"]').trigger('drop', {
      dataTransfer: { files: { length: 1, item: () => added } },
    })
    await flushPromises()
    response.resolve(image())
    await flushPromises()

    expect(form.attachment).toEqual([first.file_url, 'added_new-upload.txt'])
    expect(filenames(wrapper)).toEqual([first.file_name, added.name])
  })

  it('does not cancel another selected upload when a sibling finishes during preview loading', async () => {
    const preview = deferred<Response>()
    const firstUpload = deferred<{ uuid: string; extension: string }>()
    const secondUpload = deferred<{ uuid: string; extension: string }>()
    previewRequests.fetch.mockImplementation(() => preview.promise.then(value => value.clone()))
    previewRequests.upload.mockReturnValueOnce(firstUpload.promise).mockReturnValueOnce(secondUpload.promise)
    const { wrapper, form } = mountInput([first])
    await flushPromises()
    const selected = [
      new File(['one'], 'one.txt', { type: 'text/plain' }),
      new File(['two'], 'two.txt', { type: 'text/plain' }),
    ]
    await wrapper.get('[role="button"]').trigger('drop', {
      dataTransfer: { files: { length: selected.length, item: (index: number) => selected[index] } },
    })
    firstUpload.resolve({ uuid: 'first-upload', extension: 'txt' })
    await flushPromises()
    secondUpload.resolve({ uuid: 'second-upload', extension: 'txt' })
    preview.resolve(image())
    await flushPromises()

    expect(form.attachment).toEqual([first.file_url, 'one_first-upload.txt', 'two_second-upload.txt'])
    expect(filenames(wrapper)).toEqual([first.file_name, 'one.txt', 'two.txt'])
  })

  it('can remove a pending preview without keeping the field busy or restoring it later', async () => {
    const preview = deferred<Response>()
    previewRequests.fetch.mockReturnValue(preview.promise)
    const { wrapper, form } = mountInput([first])
    await flushPromises()
    wrapper.vm.clearFile(0)
    await flushPromises()
    const pendingAfterRemoval = wrapper.find('[role="status"]').exists()
    preview.resolve(image())
    await flushPromises()

    expect(pendingAfterRemoval).toBe(false)
    expect(form.attachment).toEqual([])
    expect(filenames(wrapper)).toEqual([])
  })
})
