// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import Errors from '../../composables/lib/vForm/Errors'
import { translateHe as translate } from '../support/i18n'
import { formsApi } from '~/api/forms'
import { getFormUploadState } from '~/lib/forms/file-upload-state'

const storeFile = vi.fn()

vi.mock('~/lib/file-uploads.js', () => ({
  storeFile: (...args: unknown[]) => storeFile(...args),
}))

const FileInput = (await import('../../components/forms/heavy/FileInput.vue')).default

/**
 * A failed upload used to be swallowed whole. The catch called `clearAll()`
 * and set `loading = false`, and that was the entire error path: no message,
 * no toast, no field error — and every file that had already uploaded
 * successfully was deleted along with the one that failed.
 *
 * So the respondent attaches three documents, the fourth times out, and all
 * four disappear from a drop zone that goes back to saying "choose files".
 * Nothing tells them why. If the question is required they then get "this
 * field is required" on submit, with no way to connect the two.
 *
 * The size limit made it worse rather than better. "Up to 5MB per file" was
 * rendered under every file question and enforced nowhere, so we stated the
 * rule, let them break it, and then silently destroyed their work — the
 * failure is most likely exactly when the respondent was most careful to read
 * the instructions.
 *
 * `accept` has a matching hole: it filters the file picker, but a file dragged
 * onto the drop zone never goes near it. These tests use the drop path for
 * that reason.
 */

function fileOfSize(name: string, megabytes: number, type = 'application/pdf'): File {
  const file = new File(['seed'], name, { type })
  Object.defineProperty(file, 'size', { value: Math.round(megabytes * 1024 * 1024) })
  return file
}

// The real Errors class rather than a hand-written stand-in: the error slot
// renders HasError, which calls `all()`, and a stub written to satisfy only the
// methods this component happens to call will drift from the thing it imitates.
function createForm(name: string) {
  const errors = reactive(new Errors())
  const form = reactive({ [name]: null, errors })

  return { form, errorFor: (field: string) => errors.get(field) }
}

function mountFileInput(props: Record<string, unknown> = {}) {
  const name = 'attachment'
  const { form, errorFor } = createForm(name)

  const wrapper = mount(FileInput, {
    props: { name, form, mbLimit: 5, ...props },
    global: {
      mocks: { $t: translate },
      stubs: { UButton: { template: '<button><slot /></button>' } },
    },
  })

  return { wrapper, errorFor, name }
}

function dropFile(wrapper: ReturnType<typeof mount>, ...files: File[]) {
  return wrapper.get('[role="button"]').trigger('drop', {
    dataTransfer: {
      files: { length: files.length, item: (index: number) => files[index] },
    },
  })
}

function pendingUpload<T = { uuid: string; extension: string }>() {
  let resolve!: (value: T) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('a failed upload says so and keeps the files that worked', () => {
  beforeEach(() => {
    storeFile.mockReset()
    vi.stubGlobal('URL', Object.assign(globalThis.URL, {
      createObjectURL: () => 'blob:stub',
      revokeObjectURL: () => {},
    }))
  })

  it('does not delete the files that already uploaded', async () => {
    storeFile
      .mockResolvedValueOnce({ uuid: 'one', extension: 'pdf' })
      .mockRejectedValueOnce(new Error('network'))

    const { wrapper } = mountFileInput()

    await dropFile(wrapper, fileOfSize('contract.pdf', 1))
    await nextTick()
    expect(wrapper.vm.files).toHaveLength(1)

    await dropFile(wrapper, fileOfSize('appendix.pdf', 1))
    await nextTick()

    // The whole point: the second upload failed, the first one did not.
    expect(wrapper.vm.files.map((f: { url: string }) => f.url)).toEqual([
      expect.stringContaining('contract'),
    ])
  })

  it('tells the respondent that the upload failed', async () => {
    storeFile.mockRejectedValue(new Error('network'))

    const { wrapper, errorFor, name } = mountFileInput()

    await dropFile(wrapper, fileOfSize('contract.pdf', 1))
    await nextTick()

    expect(errorFor(name)).toBe(
      translate('forms.fileInput.uploadFailed', { name: 'contract.pdf' }),
    )
  })

  it('says the form cannot take files right now when the workspace\'s storage is full', async () => {
    // The public upload endpoints' neutral refusal: no figures, no plan.
    const neutral = 'אי אפשר להעלות קבצים לטופס הזה כרגע. נסו שוב מאוחר יותר או פנו לבעלי הטופס.'
    storeFile.mockRejectedValue(Object.assign(new Error('[POST] 403'), {
      status: 403,
      data: { type: 'plan_limit', code: 'workspace_storage', message: neutral },
    }))

    const { wrapper, errorFor, name } = mountFileInput()

    await dropFile(wrapper, fileOfSize('contract.pdf', 1))
    await nextTick()

    expect(errorFor(name)).toBe(neutral)
    expect(wrapper.vm.files).toHaveLength(0)
  })

  it('never shows the owner\'s plan figures in the field', async () => {
    storeFile.mockRejectedValue(Object.assign(new Error('[POST] 403'), {
      status: 403,
      data: {
        type: 'plan_limit', code: 'workspace_storage', limit: 500_000_000, current: 500_000_000,
        target_plan: 'basic', message: 'שטח האחסון מלא (500MB). שדרגו למסלול בייסיק.',
      },
    }))

    const { wrapper, errorFor, name } = mountFileInput()

    await dropFile(wrapper, fileOfSize('contract.pdf', 1))
    await nextTick()

    expect(errorFor(name)).toBe(translate('forms.fileInput.storageUnavailable'))
    expect(errorFor(name)).not.toMatch(/500|בייסיק/)
  })

  it('refuses an oversized file without spending an upload on it', async () => {
    const { wrapper, errorFor, name } = mountFileInput({ mbLimit: 5 })

    await dropFile(wrapper, fileOfSize('scan.pdf', 12))
    await nextTick()

    expect(storeFile).not.toHaveBeenCalled()
    expect(errorFor(name)).toBe(
      translate('forms.fileInput.tooLarge', { name: 'scan.pdf', limit: 5 }),
    )
  })

  it('refuses a type the question does not accept, even when dragged in', async () => {
    const { wrapper, errorFor, name } = mountFileInput({ accept: 'pdf,jpg' })

    await dropFile(wrapper, fileOfSize('script.exe', 1, 'application/octet-stream'))
    await nextTick()

    expect(storeFile).not.toHaveBeenCalled()
    expect(errorFor(name)).toBe(
      translate('forms.fileInput.wrongType', { name: 'script.exe', accepted: 'pdf, jpg' }),
    )
  })

  it('accepts a listed type regardless of how it was capitalised', async () => {
    storeFile.mockResolvedValue({ uuid: 'one', extension: 'PDF' })

    const { wrapper, errorFor, name } = mountFileInput({ accept: 'PDF, jpg' })

    await dropFile(wrapper, fileOfSize('Contract.PDF', 1))
    await nextTick()

    expect(errorFor(name)).toBeUndefined()
    expect(storeFile).toHaveBeenCalledTimes(1)
  })

  it('clears the message once a later upload succeeds', async () => {
    storeFile
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ uuid: 'two', extension: 'pdf' })

    const { wrapper, errorFor, name } = mountFileInput()

    await dropFile(wrapper, fileOfSize('contract.pdf', 1))
    await nextTick()
    expect(errorFor(name)).toBeTruthy()

    await dropFile(wrapper, fileOfSize('contract.pdf', 1))
    await nextTick()
    await nextTick()

    expect(errorFor(name)).toBeUndefined()
  })

  it('leaves no unresolved placeholder in any message it shows', async () => {
    const { wrapper, errorFor, name } = mountFileInput({ mbLimit: 2, accept: 'pdf' })

    await dropFile(wrapper, fileOfSize('scan.pdf', 9))
    await nextTick()
    expect(errorFor(name)).not.toMatch(/[{}]/)

    await dropFile(wrapper, fileOfSize('script.exe', 1))
    await nextTick()
    expect(errorFor(name)).not.toMatch(/[{}]/)
  })

  it('keeps the uploading status until every selected file has finished', async () => {
    const first = pendingUpload()
    const second = pendingUpload()
    storeFile.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { wrapper } = mountFileInput()

    await dropFile(wrapper, fileOfSize('first.pdf', 1), fileOfSize('second.pdf', 1))
    first.resolve({ uuid: 'first', extension: 'pdf' })
    await flushPromises()

    expect(wrapper.find('[role="status"]').exists()).toBe(true)
    second.resolve({ uuid: 'second', extension: 'pdf' })
    await flushPromises()

    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.vm.files).toHaveLength(2)
    wrapper.unmount()
  })

  it('keeps an upload failure visible when another selected file succeeds later', async () => {
    const first = pendingUpload()
    const second = pendingUpload()
    storeFile.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { wrapper, errorFor, name } = mountFileInput()

    await dropFile(wrapper, fileOfSize('failed.pdf', 1), fileOfSize('working.pdf', 1))
    first.reject(new Error('network'))
    await flushPromises()
    expect(errorFor(name)).toBe(translate('forms.fileInput.uploadFailed', { name: 'failed.pdf' }))

    second.resolve({ uuid: 'working', extension: 'pdf' })
    await flushPromises()

    expect(errorFor(name)).toBe(translate('forms.fileInput.uploadFailed', { name: 'failed.pdf' }))
    expect(wrapper.vm.files).toHaveLength(1)
    wrapper.unmount()
  })

  it('keeps a rejected file warning when the same selection contains an accepted file', async () => {
    storeFile.mockResolvedValue({ uuid: 'working', extension: 'pdf' })
    const { wrapper, errorFor, name } = mountFileInput({ accept: 'pdf' })

    await dropFile(wrapper, fileOfSize('script.exe', 1), fileOfSize('working.pdf', 1))
    await flushPromises()

    expect(errorFor(name)).toBe(translate('forms.fileInput.wrongType', {
      name: 'script.exe',
      accepted: 'pdf',
    }))
    expect(wrapper.vm.files).toHaveLength(1)
    wrapper.unmount()
  })

  it('keeps form activity pending through the permanent asset move', async () => {
    const moved = pendingUpload<{ url: string }>()
    const move = vi.spyOn(formsApi.assets, 'upload').mockReturnValue(moved.promise)
    storeFile.mockResolvedValue({ uuid: 'asset', extension: 'pdf' })
    const { wrapper } = mountFileInput({ moveToFormAssets: true })
    const state = getFormUploadState(wrapper.props('form'))
    try {
      await dropFile(wrapper, fileOfSize('asset.pdf', 1))
      await flushPromises()
      expect(state.isUploading.value).toBe(true)
      expect(wrapper.find('[role="status"]').exists()).toBe(true)

      moved.resolve({ url: 'https://example.test/asset.pdf' })
      await flushPromises()
      expect(state.isUploading.value).toBe(false)
      expect(wrapper.vm.files[0].url).toBe('https://example.test/asset.pdf')
    } finally {
      wrapper.unmount()
      move.mockRestore()
    }
  })

  it('keeps the previous single-file asset if its replacement cannot be moved', async () => {
    const move = vi.spyOn(formsApi.assets, 'upload')
      .mockResolvedValueOnce({ url: 'https://example.test/original.pdf' })
      .mockRejectedValueOnce(new Error('move failed'))
    storeFile.mockResolvedValue({ uuid: 'asset', extension: 'pdf' })
    const { wrapper, errorFor, name } = mountFileInput({ multiple: false, moveToFormAssets: true })
    try {
      await dropFile(wrapper, fileOfSize('original.pdf', 1))
      await flushPromises()
      await dropFile(wrapper, fileOfSize('replacement.pdf', 1))
      await flushPromises()

      expect(wrapper.vm.files.map((file: { url: string }) => file.url)).toEqual(['https://example.test/original.pdf'])
      expect(errorFor(name)).toBe(translate('forms.fileInput.uploadFailed', { name: 'replacement.pdf' }))
    } finally {
      wrapper.unmount()
      move.mockRestore()
    }
  })

  it('does not write a late upload back into a reset form context', async () => {
    const upload = pendingUpload()
    storeFile.mockReturnValue(upload.promise)
    const { wrapper } = mountFileInput()
    const form = wrapper.props('form')

    await dropFile(wrapper, fileOfSize('late.pdf', 1))
    getFormUploadState(form).reset()
    upload.resolve({ uuid: 'late', extension: 'pdf' })
    await flushPromises()

    expect(form.attachment).toBeNull()
    expect(wrapper.vm.files).toHaveLength(0)
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('unmounts only its own uploads without releasing another field', async () => {
    const first = pendingUpload()
    const second = pendingUpload()
    storeFile.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const firstInput = mountFileInput()
    const form = firstInput.wrapper.props('form')
    const secondInput = mountFileInput({ form, name: 'other_attachment' })
    const state = getFormUploadState(form)

    await dropFile(firstInput.wrapper, fileOfSize('first.pdf', 1))
    await dropFile(secondInput.wrapper, fileOfSize('second.pdf', 1))
    firstInput.wrapper.unmount()
    first.resolve({ uuid: 'first', extension: 'pdf' })
    await flushPromises()
    expect(state.isUploading.value).toBe(true)
    expect(form.attachment).toBeNull()

    second.resolve({ uuid: 'second', extension: 'pdf' })
    await flushPromises()
    expect(state.isUploading.value).toBe(false)
    expect(form.other_attachment).toEqual(['second_second.pdf'])
    secondInput.wrapper.unmount()
  })
})

describe('saved attachment previews retain their filenames', () => {
  it.each([
    {
      value: [{
        file_url: 'https://example.test/files/encoded-name?expires=123&signature=fixture',
        file_name: 'מסמך_12345678-1234-1234-1234-123456789012.pdf',
      }],
      url: 'https://example.test/files/encoded-name?expires=123&signature=fixture',
      name: 'מסמך_12345678-1234-1234-1234-123456789012.pdf',
    },
    {
      value: 'https://example.test/files/contract.pdf?signature=fixture/with/slashes#page=2',
      url: 'https://example.test/files/contract.pdf?signature=fixture/with/slashes#page=2',
      name: 'contract.pdf',
    },
    {
      value: [{ file_url: 'https://example.test/files/invoice.pdf?expires=123' }],
      url: 'https://example.test/files/invoice.pdf?expires=123',
      name: 'invoice.pdf',
    },
  ])('shows $name without altering its download URL', async ({ value, url, name }) => {
    const fetchFile = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('saved document', { headers: { 'Content-Type': 'application/pdf' } }),
    )
    const form = reactive({ attachment: value, errors: new Errors() })
    const { wrapper } = mountFileInput({ form })
    try {
      await flushPromises()

      expect(fetchFile).toHaveBeenCalledWith(url)
      expect(wrapper.vm.files.map((file: { file: File }) => file.file.name)).toEqual([name])
      expect(wrapper.vm.files[0].url).toBe(url)
      expect(form.attachment).toEqual([url])
    } finally {
      wrapper.unmount()
      fetchFile.mockRestore()
    }
  })
})

describe('the drop zone can be operated without a mouse or without sight', () => {
  beforeEach(() => {
    storeFile.mockReset()
  })

  it('opens the picker on Space, which role="button" promises', async () => {
    const { wrapper } = mountFileInput()
    const click = vi.fn()
    ;(wrapper.vm.$refs['actual-input'] as HTMLInputElement).click = click

    await wrapper.get('[role="button"]').trigger('keydown', { key: ' ', code: 'Space' })

    // A native button activates on both Enter and Space. Only Enter was wired,
    // so Space did nothing here but scroll the page.
    expect(click).toHaveBeenCalled()
  })

  it('still opens the picker on Enter', async () => {
    const { wrapper } = mountFileInput()
    const click = vi.fn()
    ;(wrapper.vm.$refs['actual-input'] as HTMLInputElement).click = click

    await wrapper.get('[role="button"]').trigger('keydown', { key: 'Enter' })

    expect(click).toHaveBeenCalled()
  })

  it('names the camera button, which is an icon and nothing else', () => {
    const { wrapper } = mountFileInput({ cameraUpload: true })
    const labelled = wrapper.findAll('[aria-label]').map(el => el.attributes('aria-label'))

    expect(labelled).toContain(translate('forms.fileInput.useCamera'))
  })

  it('announces that an upload is in progress', async () => {
    let settle: (value: unknown) => void = () => {}
    storeFile.mockImplementation(() => new Promise((resolve) => { settle = resolve }))

    const { wrapper } = mountFileInput()

    await dropFile(wrapper, fileOfSize('contract.pdf', 1))
    await nextTick()

    const status = wrapper.get('[role="status"]')
    expect(status.text()).toBe(translate('forms.fileInput.uploadingFile'))

    settle({ uuid: 'one', extension: 'pdf' })
  })
})
