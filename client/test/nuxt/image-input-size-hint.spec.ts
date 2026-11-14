// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ImageInput from '../../components/forms/heavy/ImageInput.vue'

/**
 * `workspace.max_file_size` crosses the wire in **megabytes**: every server
 * resource divides the model's byte value by 1e6 before serializing
 * (`WorkspaceResource.php:51,69`, `FormResource.php:81`), and
 * `BlockRenderer.vue` reads it straight into `mbLimit`.
 *
 * `ImageInput` divided by 1e6 a second time, so 5 / 50 / 100 all rounded to 0
 * and the upload hint read "עד 0MB" on every hydrated workspace.
 */

const currentWorkspace = { value: null as Record<string, unknown> | null }

vi.mock('~/composables/query/useCurrentWorkspace.js', () => ({
  useCurrentWorkspace: () => ({ current: currentWorkspace }),
}))
vi.mock('~/composables/usePlanMatrix.js', () => ({
  usePlanMatrix: () => ({ free: { value: { uploadMb: 5 } } }),
}))
vi.mock('~/composables/useFeatureFlag.js', () => ({
  useFeatureFlag: () => ({ value: false }),
}))

function sizeHint(workspace: Record<string, unknown> | null) {
  currentWorkspace.value = workspace
  const wrapper = mount(ImageInput, {
    props: { name: 'cover', modelValue: null },
    global: { stubs: { InputWrapper: true, UModal: true, UButton: true, TextInput: true, UnsplashImages: true } },
  })
  const value = (wrapper.vm as unknown as { workspaceMaxFileSizeMb: number }).workspaceMaxFileSizeMb
  wrapper.unmount()
  return value
}

describe('ImageInput upload-size hint', () => {
  it('shows the real 5MB asset cap for every tier instead of 0MB', () => {
    // Form assets are capped at 5MB server-side by
    // UploadAssetRequest::FORM_ASSET_MAX_SIZE regardless of tier, so the hint
    // clamps there — but it must never collapse to 0.
    for (const tierMb of [5, 50, 100]) {
      expect(sizeHint({ max_file_size: tierMb }), `tier ${tierMb}MB`).toBe(5)
    }
  })

  it('falls back to the free-tier value before the workspace hydrates', () => {
    expect(sizeHint(null)).toBe(5)
  })
})
