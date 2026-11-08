// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import Errors from '../../composables/lib/vForm/Errors'
import { translateHe } from '../support/i18n'
import BlockRenderer from '~/components/open/forms/BlockRenderer.vue'

const storeFile = vi.hoisted(() => vi.fn())
vi.mock('~/lib/file-uploads.js', () => ({ storeFile }))
const FileInput = (await import('../../components/forms/heavy/FileInput.vue')).default

beforeEach(() => {
  storeFile.mockReset().mockRejectedValue(new Error('stop after observing request context'))
  vi.stubGlobal('useWorkingFormStore', () => ({ openSettingsForField: () => {} }))
  vi.stubGlobal('useI18n', () => ({ t: translateHe, locale: ref('he') }))
})

describe('FileInput request-only context wiring', () => {
  it.each([false, true])('forwards context only when the upload is not a form asset (asset=%s)', async (asset) => {
    const context = { formSlug: 'form', fieldId: 'attachment', answers: { region: 'north' } }
    const form = reactive({ attachment: null, errors: new Errors() })
    const wrapper = mount(FileInput, {
      props: { name: 'attachment', form, uploadContext: context, moveToFormAssets: asset },
      global: { mocks: { $t: translateHe }, stubs: { UButton: true } },
    })
    const upload = new File(['%PDF-1.4'], 'document.pdf', { type: 'application/pdf' })
    wrapper.vm.uploadFileToServer(upload)
    await flushPromises()
    expect(storeFile).toHaveBeenCalledWith(upload, { context: asset ? null : context })
    wrapper.unmount()
  })

  it.each([
    ['files', true, 'form'],
    ['url', true, 'form'],
    ['files', false, 'form'],
    ['url', false, 'form'],
    ['files', true, null],
    ['files', true, 'form', 42],
  ])('wires %s context only for persisted live forms (submission=%s, slug=%s)', async (type, actualSubmission, slug, submissionId) => {
    const block = { id: 'attachment', name: 'Attachment', type, file_upload: true }
    const form = reactive({ attachment: null, region: 'north' })
    const wrapper = mount(BlockRenderer, {
      props: {
        block,
        formManager: {
          config: ref({ slug, properties: [block], workspace: { max_file_size: 25 } }),
          form,
          displayData: computed(() => form),
          darkMode: ref(false),
          strategy: ref({ validation: { performActualSubmission: actualSubmission } }),
          ...(submissionId === undefined ? {} : { uploadSubmissionId: ref(submissionId) }),
        },
      },
      global: {
        stubs: { USkeleton: true, FileInput: { name: 'FileInput', props: ['uploadContext'], template: '<div class="upload-stub" />' } },
      },
    })
    await flushPromises()
    expect(wrapper.findComponent({ name: 'FileInput' }).props('uploadContext')).toEqual(
      actualSubmission && slug ? {
        formSlug: slug, fieldId: 'attachment', answers: form,
        ...(submissionId === undefined ? {} : { submissionId }),
      } : null,
    )
    wrapper.unmount()
  })
})
