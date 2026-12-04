// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import Errors from '../../composables/lib/vForm/Errors'
import { translateHe } from '../support/i18n'
import BlockRenderer from '~/components/open/forms/BlockRenderer.vue'
import { createFormModeStrategy, FormMode } from '~/lib/forms/FormModeStrategy'

/**
 * A template or the AI can put an upload question on a Free form, and every
 * upload there is refused. Respondents were shown a working drop zone and then
 * told "the file is invalid"; a required upload made the form unsendable.
 */

const openPlanLimitUpgrade = vi.hoisted(() => vi.fn())
vi.mock('~/composables/usePlanLimitUpgrade', () => ({ openPlanLimitUpgrade }))
const FileInput = (await import('../../components/forms/heavy/FileInput.vue')).default

const FileInputStub = {
  name: 'FileInput',
  props: ['uploadContext', 'unavailable', 'unavailableAction'],
  template: '<div class="upload-stub" />',
}

beforeEach(() => {
  openPlanLimitUpgrade.mockReset()
  vi.stubGlobal('useWorkingFormStore', () => ({ openSettingsForField: () => {} }))
  vi.stubGlobal('useI18n', () => ({ t: translateHe, locale: ref('he') }))
})

function renderUpload({ features, mode = FormMode.LIVE, answer = null }) {
  const block = { id: 'photos', name: 'Photos', type: 'files', required: true }
  const form = reactive({ photos: answer })
  return mount(BlockRenderer, {
    props: {
      block,
      formManager: {
        config: ref({ slug: 'work-log', properties: [block], features, workspace: { max_file_size: 5 } }),
        form,
        displayData: computed(() => form),
        darkMode: ref(false),
        strategy: ref(createFormModeStrategy(mode)),
      },
    },
    global: { stubs: { USkeleton: true, FileInput: FileInputStub } },
  })
}

describe('an upload question the plan refuses', () => {
  it('tells the respondent instead of offering a drop zone that refuses everything', async () => {
    const wrapper = renderUpload({ features: { file_upload: false } })
    await flushPromises()
    const input = wrapper.findComponent({ name: 'FileInput' })
    expect(input.props('unavailable')).toBe(translateHe('forms.fileInput.unavailable'))
    expect(input.props('unavailableAction')).toBeFalsy()
    expect(input.props('uploadContext')).toBeNull()
    wrapper.unmount()
  })

  it('shows the owner why, with the plan that lifts it, in the editor preview', async () => {
    const wrapper = renderUpload({ features: { file_upload: false }, mode: FormMode.PREVIEW })
    await flushPromises()
    const input = wrapper.findComponent({ name: 'FileInput' })
    expect(input.props('unavailable')).toBe(translateHe('forms.fileInput.unavailableOwner', { plan: 'לייט' }))
    input.props('unavailableAction').onClick()
    expect(openPlanLimitUpgrade).toHaveBeenCalledWith(expect.objectContaining({ type: 'plan_limit', code: 'file_upload' }))
    wrapper.unmount()
  })

  it.each([
    ['the plan accepts uploads', { features: { file_upload: true } }],
    ['the form carries no feature map yet', { features: undefined }],
    ['a submission is being reviewed', { features: { file_upload: false }, mode: FormMode.READ_ONLY }],
    ['files are already attached', { features: { file_upload: false }, answer: ['photo_1.jpg'] }],
  ])('leaves the uploader alone when %s', async (_label, options) => {
    const wrapper = renderUpload(options)
    await flushPromises()
    expect(wrapper.findComponent({ name: 'FileInput' }).props('unavailable')).toBeFalsy()
    wrapper.unmount()
  })
})

describe('a signature question the plan refuses uploads for', () => {
  function renderSignature(features: Record<string, unknown> | undefined) {
    const block = { id: 'signature', name: 'Signature', type: 'signature' }
    const form = reactive({ signature: null })
    return mount(BlockRenderer, {
      props: {
        block,
        formManager: {
          config: ref({ slug: 'work-log', properties: [block], features, workspace: { max_file_size: 5 } }),
          form,
          displayData: computed(() => form),
          darkMode: ref(false),
          strategy: ref(createFormModeStrategy(FormMode.LIVE)),
        },
      },
      global: { stubs: { USkeleton: true, SignatureInput: { name: 'SignatureInput', props: ['allowUpload'], template: '<div />' } } },
    })
  }

  it.each([
    ['refuses uploads', { file_upload: false }, false],
    ['accepts uploads', { file_upload: true }, true],
    ['has no feature map yet', undefined, true],
  ])('offers the signature upload only when the plan %s', async (_label, features, allowed) => {
    const wrapper = renderSignature(features)
    // The field component is loaded on demand, so it appears a few ticks late.
    await vi.waitFor(() => expect(wrapper.findComponent({ name: 'SignatureInput' }).exists()).toBe(true))
    expect(wrapper.findComponent({ name: 'SignatureInput' }).props('allowUpload')).toBe(allowed)
    wrapper.unmount()
  })
})

describe('FileInput unavailable state', () => {
  it('renders the note and action instead of a file picker', async () => {
    const onClick = vi.fn()
    const wrapper = mount(FileInput, {
      props: {
        name: 'photos',
        form: reactive({ photos: null, errors: new Errors() }),
        unavailable: 'No uploads here',
        unavailableAction: { label: 'Upgrade', onClick },
      },
      global: {
        mocks: { $t: translateHe },
        stubs: { UButton: { props: ['label'], emits: ['click'], template: '<button type="button" @click="$emit(\'click\', $event)">{{ label }}</button>' } },
      },
    })
    const note = wrapper.get('[data-upload-unavailable]')
    expect(note.attributes('role')).toBe('note')
    expect(note.text()).toContain('No uploads here')
    expect(wrapper.find('input[type="file"]').exists()).toBe(false)
    await note.get('button').trigger('click')
    expect(onClick).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })
})
