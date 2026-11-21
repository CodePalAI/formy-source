// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { defineComponent, h, reactive } from 'vue'
import { FormMode } from '../../lib/forms/FormModeStrategy'
import { getFormUploadState } from '../../lib/forms/file-upload-state'
import { useFormManager } from '../../lib/forms/composables/useFormManager'

enableAutoUnmount(afterEach)

const uploadManagerMocks = vi.hoisted(() => ({
  submit: vi.fn(),
  validate: vi.fn(),
  validationFailure: vi.fn(),
}))

vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))
vi.mock('~/lib/forms/composables/useFormValidation', () => ({
  useFormValidation: () => ({
    filterValidatableFields: () => [],
    validateCurrentPage: uploadManagerMocks.validate,
    onValidationFailure: uploadManagerMocks.validationFailure,
  }),
}))
vi.mock('~/lib/forms/composables/useFormSubmission', () => ({
  useFormSubmission: () => ({ submit: uploadManagerMocks.submit }),
}))

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
  uploadManagerMocks.submit.mockReset().mockResolvedValue({ submission_id: 'saved' })
  uploadManagerMocks.validate.mockReset()
  uploadManagerMocks.validationFailure.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

async function mountManager() {
  const config = reactive({
    id: 42,
    workspace_id: 1,
    slug: 'upload-readiness',
    presentation_style: 'classic',
    properties: [
      { id: 'upload', type: 'files', name: 'Upload' },
      { id: 'page', type: 'nf-page-break', name: 'Page break' },
      { id: 'name', type: 'text', name: 'Name' },
    ],
  })
  let manager: ReturnType<typeof useFormManager> | undefined
  const wrapper = mount(defineComponent({
    setup() {
      manager = useFormManager(config, FormMode.PREVIEW)
      return () => h('div')
    },
  }))
  if (!manager) throw new Error('The form manager did not initialize')
  await manager.initialize({ eagerStructure: true })
  return { manager, wrapper }
}

describe('form navigation and submission during uploads', () => {
  it('blocks forward/back navigation until all selected uploads finish', async () => {
    const { manager } = await mountManager()
    const state = getFormUploadState(manager.form)
    const first = state.beginUpload()
    const second = state.beginUpload()

    expect(manager.state.isUploading).toBe(true)
    expect(await manager.nextPage()).toBe(false)
    manager.state.currentPage = 1
    manager.previousPage()
    expect(manager.state.currentPage).toBe(1)
    first.finish()
    expect(await manager.nextPage()).toBe(false)
    expect(uploadManagerMocks.validate).not.toHaveBeenCalled()

    second.finish()
    manager.previousPage()
    expect(manager.state.currentPage).toBe(0)
    expect(await manager.nextPage()).toBe(true)
    expect(manager.state.currentPage).toBe(1)
  })

  it('rejects a programmatic premature submit without taking a payload snapshot', async () => {
    const { manager } = await mountManager()
    const upload = getFormUploadState(manager.form).beginUpload()

    await expect(manager.submit()).rejects.toThrow('forms.fileInput.waitForUploads')
    expect(uploadManagerMocks.submit).not.toHaveBeenCalled()
    expect(manager.state.isSubmitting).toBe(false)
    expect(manager.state.isProcessing).toBe(false)

    upload.finish()
    await expect(manager.submit()).resolves.toEqual({ submission_id: 'saved' })
    expect(uploadManagerMocks.submit).toHaveBeenCalledTimes(1)
  })

  it('invalidates prior upload ownership when the form is reinitialized', async () => {
    const { manager } = await mountManager()
    const state = getFormUploadState(manager.form)
    const stale = state.beginUpload()

    await manager.initialize({ eagerStructure: true })
    expect(manager.state.isUploading).toBe(false)
    expect(stale.isCurrent()).toBe(false)
    const current = state.beginUpload()
    stale.finish()
    expect(manager.state.isUploading).toBe(true)
    current.finish()
  })

  it('releases upload state when its form is unmounted', async () => {
    const { manager, wrapper } = await mountManager()
    const upload = getFormUploadState(manager.form).beginUpload()

    wrapper.unmount()
    expect(upload.isCurrent()).toBe(false)
    expect(manager.state.isUploading).toBe(false)
  })
})
