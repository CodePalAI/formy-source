// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { defineComponent, reactive } from 'vue'
import Errors from '~/composables/lib/vForm/Errors'
import { translateHe as translate } from '../support/i18n'

enableAutoUnmount(afterEach)

const requests = vi.hoisted(() => ({
  upload: vi.fn(), fetch: vi.fn(), cameraClosed: vi.fn(),
}))
vi.mock('~/lib/file-uploads.js', () => ({ storeFile: requests.upload }))
const FileInput = (await import('~/components/forms/heavy/FileInput.vue')).default
const attachment = { file_url: 'https://example.test/fixture.pdf', file_name: 'fixture.pdf' }
const CameraStub = defineComponent({
  beforeUnmount: requests.cameraClosed,
  template: '<div data-testid="camera-surface" />',
})

function mountInput(props: Record<string, unknown> = {}, value: unknown = null) {
  const form = reactive({ attachment: value, errors: new Errors() })
  const wrapper = mount(FileInput, {
    props: { form, name: 'attachment', label: 'Attachment question', ...props },
    global: {
      mocks: { $t: translate },
      stubs: {
        CameraUpload: CameraStub,
        ClientOnly: { template: '<slot />' },
        UButton: {
          props: ['label', 'disabled', 'loading'],
          emits: ['click'],
          template: '<button type="button" :disabled="disabled || loading" @click="$emit(\'click\', $event)">{{ label }}<slot /></button>',
        },
      },
    },
  })
  return { wrapper, form }
}

function press(element: Element, key: 'Enter' | ' ') {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  element.dispatchEvent(event)
  return event
}

const cameraButton = (wrapper: ReturnType<typeof mount>) =>
  wrapper.find(`button[aria-label="${translate('forms.fileInput.useCamera')}"]`)

beforeEach(() => {
  for (const request of Object.values(requests)) request.mockReset()
  requests.fetch.mockImplementation(() => Promise.resolve(new Response('fixture PDF', {
    headers: { 'Content-Type': 'application/pdf' },
  })))
  vi.stubGlobal('fetch', requests.fetch)
})
afterEach(() => vi.unstubAllGlobals())

describe('read-only attachment semantics', () => {
  it('does not expose an empty read-only field as an enabled upload button or picker', async () => {
    const { wrapper } = mountInput({ disabled: true })
    await flushPromises()

    expect(wrapper.find('[role="button"]').exists()).toBe(false)
    expect(wrapper.get('#attachment').attributes('role')).toBe('group')
    expect(wrapper.get('#attachment').attributes('tabindex')).not.toBe('0')
    expect((wrapper.get('input[type="file"]').element as HTMLInputElement).disabled).toBe(true)
    expect(wrapper.text()).not.toContain(translate('forms.fileInput.chooseFiles', { n: 1 }))
    expect(wrapper.get('#attachment').attributes('aria-label')).not.toContain(translate('forms.fileInput.chooseFilesAria'))
    expect(wrapper.get('#attachment').attributes('aria-label')).toBe(`Attachment question, ${translate('forms.fileInput.attachedFiles')}`)
    expect(wrapper.get('#attachment').text()).toContain(translate('forms.fileInput.noFiles'))
  })

  it('does not offer a camera action in a read-only field', async () => {
    const { wrapper } = mountInput({ disabled: true, cameraUpload: true })
    await flushPromises()
    expect(cameraButton(wrapper).exists()).toBe(false)
  })

  it('cannot open the camera through a stale action after the field becomes read-only', async () => {
    const { wrapper } = mountInput({ disabled: true, cameraUpload: true })
    wrapper.vm.openWebcam()
    await flushPromises()

    expect(wrapper.find('[data-testid="camera-surface"]').exists()).toBe(false)
    expect(wrapper.vm.isInWebcam).toBe(false)
  })

  it('still renders saved files without presenting a replacement or removal action', async () => {
    const { wrapper, form } = mountInput({ disabled: true }, [attachment])
    await flushPromises()

    expect(wrapper.get(`[title="${attachment.file_name}"]`).text()).toContain(attachment.file_name)
    expect(form.attachment).toEqual([attachment.file_url])
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.find('[role="button"]').exists()).toBe(false)
  })

  it('continues to ignore dropped or selected files when disabled', async () => {
    const { wrapper, form } = mountInput({ disabled: true })
    const file = new File(['fixture'], 'fixture.txt', { type: 'text/plain' })
    wrapper.vm.droppedFiles({ length: 1, item: () => file })
    wrapper.vm.manualFileUpload({ target: { files: { length: 1, item: () => file } } })
    await flushPromises()

    expect(requests.upload).not.toHaveBeenCalled()
    expect(form.attachment).toBeNull()
  })
})

describe('camera capability changes', () => {
  it.each(['disabled', 'cameraUpload'] as const)('closes an active camera when %s changes and does not reopen it automatically', async property => {
    const { wrapper } = mountInput({ cameraUpload: true })
    await cameraButton(wrapper).trigger('click')
    expect(wrapper.find('[data-testid="camera-surface"]').exists()).toBe(true)

    await wrapper.setProps(property === 'disabled' ? { disabled: true } : { cameraUpload: false })
    await flushPromises()
    expect(wrapper.find('[data-testid="camera-surface"]').exists()).toBe(false)
    expect(requests.cameraClosed).toHaveBeenCalledOnce()
    await wrapper.setProps(property === 'disabled' ? { disabled: false } : { cameraUpload: true })
    await flushPromises()

    expect(wrapper.find('[data-testid="camera-surface"]').exists()).toBe(false)
    await cameraButton(wrapper).trigger('click')
    expect(wrapper.find('[data-testid="camera-surface"]').exists()).toBe(true)
  })
})

describe('upload-container keyboard ownership', () => {
  it.each(['Enter', ' '] as const)('retains %s activation on the upload container itself', async key => {
    const { wrapper } = mountInput()
    await flushPromises()
    const picker = vi.spyOn(wrapper.get('input[type="file"]').element as HTMLInputElement, 'click')
      .mockImplementation(() => {})
    const event = press(wrapper.get('#attachment').element, key)

    expect(event.defaultPrevented).toBe(true)
    expect(picker).toHaveBeenCalledOnce()
  })

  it('retains the explicit option to let Enter pass through the outer container', async () => {
    const { wrapper } = mountInput({ preventEnter: false })
    await flushPromises()
    const picker = vi.spyOn(wrapper.get('input[type="file"]').element as HTMLInputElement, 'click')
      .mockImplementation(() => {})
    const event = press(wrapper.get('#attachment').element, 'Enter')

    expect(event.defaultPrevented).toBe(false)
    expect(picker).not.toHaveBeenCalled()
  })

  it.each(['Enter', ' '] as const)('does not steal %s from an attached-file remove button', async key => {
    const { wrapper } = mountInput({}, [attachment])
    await flushPromises()
    const remove = wrapper.get(`button[aria-label="${translate('forms.fileInput.removeNamedFile', { name: attachment.file_name })}"]`)
    const picker = vi.spyOn(wrapper.get('input[type="file"]').element as HTMLInputElement, 'click')
      .mockImplementation(() => {})
    const event = press(remove.element, key)

    expect(event.defaultPrevented).toBe(false)
    expect(picker).not.toHaveBeenCalled()
  })

  it.each(['Enter', ' '] as const)('does not steal %s from the camera button', async key => {
    const { wrapper } = mountInput({ cameraUpload: true })
    await flushPromises()
    const picker = vi.spyOn(wrapper.get('input[type="file"]').element as HTMLInputElement, 'click')
      .mockImplementation(() => {})
    const event = press(cameraButton(wrapper).element, key)

    expect(event.defaultPrevented).toBe(false)
    expect(picker).not.toHaveBeenCalled()
  })
})
