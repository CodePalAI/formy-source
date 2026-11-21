// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const { importForm } = vi.hoisted(() => ({
  importForm: vi.fn(),
}))

vi.mock('~/api/forms', () => ({
  formsApi: {
    import: importForm,
  },
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: { value: { id: 7 } } }),
}))

;(globalThis as unknown as Record<string, unknown>).useCurrentWorkspace = () => ({
  current: { value: { id: 7 } },
})
;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
})

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import FormImportModal from '../../components/pages/forms/create/FormImportModal.vue'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve
  })
  return { promise, resolve }
}

function mountModal(props: Record<string, unknown> = {}) {
  return mount(FormImportModal, {
    props: { modelValue: true, showTrigger: false, ...props },
    global: {
      stubs: {
        UModal: { template: '<section><slot /><slot name="body" /><slot name="footer" /></section>' },
        UFormField: { template: '<div><slot /></div>' },
        USelect: {
          props: ['modelValue', 'disabled'],
          template: '<select :disabled="disabled" :value="modelValue"><option :value="modelValue">{{ modelValue }}</option></select>',
        },
        UButton: {
          props: ['label', 'disabled', 'type'],
          template: '<button :type="type || \'button\'" :disabled="disabled">{{ label }}<slot /></button>',
        },
        UIcon: { template: '<i />' },
      },
    },
  })
}

async function chooseFile(wrapper: ReturnType<typeof mountModal>, text = '{"title":"Imported form"}') {
  const input = wrapper.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', {
    configurable: true,
    value: [{ name: 'form.json', size: text.length, text: () => Promise.resolve(text) }],
  })
  await input.trigger('change')
  await flushPromises()
}

describe('FormImportModal', () => {
  beforeEach(() => {
    importForm.mockReset()
    importForm.mockReturnValue(new Promise(() => {}))
  })

  it('submits the newest file when an older read resolves last', async () => {
    const oldRead = deferred<string>()
    const newRead = deferred<string>()
    const oldFile = { name: 'old.json', size: 10, text: () => oldRead.promise }
    const newFile = { name: 'new.json', size: 10, text: () => newRead.promise }
    const wrapper = mountModal()
    const input = wrapper.get('input[type="file"]')

    Object.defineProperty(input.element, 'files', { configurable: true, value: [oldFile] })
    await input.trigger('change')
    Object.defineProperty(input.element, 'files', { configurable: true, value: [newFile] })
    await input.trigger('change')

    newRead.resolve('{"version":"new"}')
    await flushPromises()
    oldRead.resolve('{"version":"old"}')
    await flushPromises()
    await wrapper.get('#form-import-form').trigger('submit')

    expect(importForm).toHaveBeenCalledOnce()
    expect(importForm).toHaveBeenCalledWith({
      workspace_id: 7,
      provider: 'typeform',
      payload: { version: 'new' },
    })
  })

  it.each(['tally', 'google_forms', 'fillout'])('honors a %s deep link when initially open', async (defaultSource) => {
    const wrapper = mountModal({ defaultSource })
    await chooseFile(wrapper)
    await wrapper.get('form').trigger('submit')

    expect(importForm).toHaveBeenCalledWith(expect.objectContaining({ provider: defaultSource }))
  })

  it('locks the source, file, and dismissal controls while creating the imported draft', async () => {
    const wrapper = mountModal()
    await chooseFile(wrapper)
    await wrapper.get('form').trigger('submit')
    await wrapper.get('form').trigger('submit')

    expect(importForm).toHaveBeenCalledTimes(1)
    expect(wrapper.get('input[type="file"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('select').attributes('disabled')).toBeDefined()
    expect(wrapper.get('button[aria-label="forms.create.import.remove_file"]').attributes('disabled')).toBeDefined()
  })

  it('does not resurrect a file whose read finishes after the dialog is closed', async () => {
    const read = deferred<string>()
    const wrapper = mountModal()
    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', {
      configurable: true,
      value: [{ name: 'late.json', size: 12, text: () => read.promise }],
    })
    await input.trigger('change')
    expect(wrapper.get('[role="status"]').text()).toBe('forms.create.import.reading')
    await wrapper.setProps({ modelValue: false })
    read.resolve('{"title":"Late"}')
    await flushPromises()
    await wrapper.setProps({ modelValue: true })
    await wrapper.get('form').trigger('submit')

    expect(importForm).not.toHaveBeenCalled()
    expect(wrapper.find('[role="status"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('late.json')
  })

  it.each(['null', '[]', 'invalid json'])('explains an unusable file without creating a form: %s', async (text) => {
    const wrapper = mountModal()
    await chooseFile(wrapper, text)
    await wrapper.get('form').trigger('submit')

    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
    expect(importForm).not.toHaveBeenCalled()
  })

  it('refuses a multi-file drop instead of silently importing only the first file', async () => {
    const wrapper = mountModal()
    await wrapper.get('label').trigger('drop', {
      dataTransfer: { files: [new File(['{}'], 'one.json'), new File(['{}'], 'two.json')] },
    })

    expect(wrapper.get('[role="alert"]').text()).toBe('forms.create.import.multiple_files')
    expect(importForm).not.toHaveBeenCalled()
  })

  it('does not report success for a response with no imported form', async () => {
    importForm.mockResolvedValue({})
    const wrapper = mountModal()
    await chooseFile(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toBe('forms.create.import.failed')
    expect(wrapper.emitted('imported')).toBeUndefined()
    expect(wrapper.emitted('close')).toBeUndefined()
  })
})