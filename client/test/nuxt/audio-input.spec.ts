// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import AudioInput from '../../components/forms/heavy/AudioInput.vue'

/**
 * `AudioInput` is the editor-side control behind the `nf-audio` block. Upstream
 * ships it with hardcoded English copy; Formy routes every string through
 * `audio_input.*`. These tests pin that, plus the two behaviours that are easy
 * to regress silently: the 5MB cap the backend actually enforces
 * (`UploadAssetRequest::FORM_ASSET_MAX_SIZE`), and the fact that a filled block
 * previews through the real player rather than a bare filename.
 */

const alertError = vi.fn()
vi.mock('~/composables/useAlert.js', () => ({
  useAlert: () => ({ error: alertError, warning: vi.fn(), success: vi.fn() }),
}))

const storeFileMock = vi.fn()
vi.mock('~/lib/file-uploads.js', () => ({
  storeFile: (...args: unknown[]) => storeFileMock(...args),
}))

const translate = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${Object.values(params).join('/')}` : key

function mountInput(modelValue: string | null = null) {
  return mount(AudioInput, {
    props: { name: 'audio_block', modelValue },
    global: {
      mocks: { $t: translate },
      stubs: {
        InputWrapper: { template: '<div><slot /></div>' },
        UModal: { template: '<div><slot name="body" /></div>' },
        UTabs: true,
        UButton: true,
        TextInput: true,
        Icon: true,
      },
    },
  })
}

describe('AudioInput', () => {
  it('mounts and labels the empty state through i18n', () => {
    const wrapper = mountInput()

    expect(wrapper.text()).toContain('audio_input.upload_audio')
    expect(wrapper.text()).not.toMatch(/Upload an audio file/i)
  })

  it('interpolates the 5MB form-asset cap the backend enforces', () => {
    const wrapper = mountInput()

    expect(wrapper.text()).toContain('audio_input.file_types:5')
  })

  it('accepts only the documented audio containers', () => {
    const accept = mountInput().get('input[type="file"]').attributes('accept') || ''

    for (const ext of ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.webm']) {
      expect(accept, ext).toContain(ext)
    }
    expect(accept).not.toContain('image/')
  })

  it('previews a configured block through the native player, not a filename', () => {
    const wrapper = mountInput('https://example.test/lesson.mp3')

    expect(wrapper.find('audio').exists()).toBe(true)
    expect(wrapper.get('button[aria-label="audio_input.remove_audio"]').exists()).toBe(true)
  })

  it('rejects a malformed URL with a Hebrew-localized alert instead of failing silently', () => {
    alertError.mockClear()
    const wrapper = mountInput()
    const vm = wrapper.vm as unknown as { urlInput: string, compVal: unknown, insertUrl: () => void }

    vm.urlInput = 'example.test/lesson.mp3'
    vm.insertUrl()

    expect(alertError).toHaveBeenCalledWith('audio_input.invalid_url')
    expect(vm.compVal).toBeFalsy()
  })

  /**
   * ImageInput reopens its picker when the author clicks the existing preview.
   * The audio preview can't do that — clicking it plays the clip — so a filled
   * block needs its own replace affordance, otherwise the only way to swap a
   * file is to delete it first and blank the block in the live preview.
   */
  it('lets the author replace an existing audio without deleting it first', async () => {
    const wrapper = mountInput('https://example.test/lesson.mp3')

    const replace = wrapper.get('button[aria-label="audio_input.replace_audio"]')
    expect(wrapper.find('button[aria-label="audio_input.remove_audio"]').exists()).toBe(true)

    await replace.trigger('click')

    expect((wrapper.vm as unknown as { showUploadModal: boolean }).showUploadModal).toBe(true)
    expect((wrapper.vm as unknown as { compVal: string }).compVal).toBe('https://example.test/lesson.mp3')
  })

  /**
   * The upload error path is reachable from a *filled* block now that a clip
   * can be replaced, so blanking the value on failure would silently destroy
   * the author's working audio over a transient network error.
   */
  it('keeps the existing audio when a replacement upload fails', async () => {
    storeFileMock.mockRejectedValueOnce(new Error('network down'))
    const wrapper = mountInput('https://example.test/original.mp3')
    const vm = wrapper.vm as unknown as {
      file: unknown
      compVal: string | null
      uploadFileToServer: () => void
    }

    vm.file = new File(['x'], 'replacement.mp3', { type: 'audio/mpeg' })
    vm.uploadFileToServer()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(alertError).toHaveBeenCalled()
    expect(vm.compVal).toBe('https://example.test/original.mp3')
  })
})
