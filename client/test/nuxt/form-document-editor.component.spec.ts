// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { ref } from 'vue'
import FormDocumentEditor from '../../components/open/forms/document/FormDocumentEditor.vue'
import FormDocumentSettings from '../../components/open/forms/document/FormDocumentSettings.vue'
import { documentFixture } from '../utils/document-template'

const api = vi.hoisted(() => ({ upload: vi.fn(), update: vi.fn(), remove: vi.fn(), refresh: vi.fn() }))
vi.mock('~/api/documentTemplates', () => ({ documentTemplatesApi: api }))
const i18n = () => ({
  t: (key: string, params: Record<string, unknown> = {}) => `${key}${Object.values(params).length ? ` ${Object.values(params).join(' ')}` : ''}`,
  locale: ref('en'),
})
vi.stubGlobal('useI18n', i18n)
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => i18n(),
}))

const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []
let fixture: Awaited<ReturnType<typeof documentFixture>>
const fields = [{ id: 'name', name: 'Full name', type: 'text' }, { id: 'signature', name: 'Signature', type: 'signature' }]
const previewStub = {
  props: ['template', 'page', 'editable'],
  emits: ['ready', 'error', 'loading', 'place', 'select-zone', 'update:page'],
  template: `<div data-preview>
    <button data-ready @click="$emit('ready')">Ready</button>
    <button data-place @click="$emit('place', { page, x: 0.2, y: 0.3 })">Place</button>
    <button data-source-error @click="$emit('error', 'hash_mismatch')">Fail source</button>
    <span v-for="zone in template.zones" :key="zone.id" data-placement>{{ zone.field_id }} {{ zone.x }}</span>
  </div>`,
}

function render(withSource = true, overrides = {}) {
  const form = { id: 12, title: 'Unrelated unsaved title', properties: fields, presentation_style: 'focused', document_template: withSource ? fixture.template : null, ...overrides }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  client.setQueryData(['forms', 'private', 'slug', 'test'], { id: 12, title: 'Saved title', properties: fields })
  const wrapper = mount(FormDocumentEditor, {
    props: { form, modelValue: true },
    global: {
      plugins: [[VueQueryPlugin, { queryClient: client }]],
      mocks: { $t: i18n().t },
      stubs: {
        UModal: { template: '<section><slot name="body" /><slot name="footer" /></section>' },
        UButton: { props: ['disabled', 'loading'], template: '<button :disabled="disabled || loading"><slot /></button>' },
        TextInput: {
          props: ['modelValue', 'name', 'label', 'disabled', 'min', 'max', 'step'],
          emits: ['update:modelValue'],
          template: '<label>{{ label }}<input type="number" :name="name" :value="modelValue" :disabled="disabled" :min="min" :max="max" :step="step" @input="$emit(\'update:modelValue\', $event.target.value)"></label>',
        },
        SelectInput: {
          props: ['modelValue', 'options', 'name', 'label', 'disabled'],
          emits: ['update:modelValue'],
          template: '<label>{{ label }}<select :name="name" :value="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.value)"><option value="">Choose</option><option v-for="option in options" :value="option.value">{{ option.name }}</option></select></label>',
        },
        CheckboxInput: {
          props: ['modelValue', 'label', 'disabled'], emits: ['update:modelValue'],
          template: '<label><input type="checkbox" :checked="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.checked)">{{ label }}</label>',
        },
        DocumentTemplatePreview: previewStub,
      },
    },
  })
  wrappers.push(wrapper)
  clients.push(client)
  return { wrapper, form, client }
}

function button(wrapper: ReturnType<typeof mount>, label: string) {
  return wrapper.findAll('button').find(button => button.text() === `document_template.${label}`)!
}

async function chooseFile(wrapper: ReturnType<typeof mount>) {
  const input = wrapper.get('input[type=file]')
  Object.defineProperty(input.element, 'files', {
    configurable: true,
    value: [new File([fixture.bytes], 'synthetic.pdf', { type: 'application/pdf' })],
  })
  await input.trigger('change')
  await flushPromises()
}

async function addPlacement(wrapper: ReturnType<typeof mount>) {
  await wrapper.get('[data-ready]').trigger('click')
  await wrapper.get('select[name=document_field]').setValue('name')
  await button(wrapper, 'add_placement').trigger('click')
}

beforeEach(async () => {
  fixture = await documentFixture()
  Object.values(api).forEach(mock => mock.mockReset())
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
  vi.restoreAllMocks()
})

describe('original-PDF authoring', () => {
  it('uses a translated button instead of browser-language file-input text', async () => {
    const { wrapper } = render(false)
    const input = wrapper.get('input[type=file]')
    const openPicker = vi.spyOn(input.element, 'click')
    const choose = button(wrapper, 'choose_source')

    expect(input.classes()).toContain('hidden')
    expect(input.attributes('aria-label')).toBe('document_template.choose_source')
    expect(choose.attributes('disabled')).toBeDefined()
    await choose.trigger('click')
    expect(openPicker).not.toHaveBeenCalled()

    await wrapper.get('input[type=checkbox]').setValue(true)
    expect(choose.attributes('disabled')).toBeUndefined()
    await choose.trigger('click')
    expect(openPicker).toHaveBeenCalledOnce()
    expect(choose.attributes('aria-controls')).toBe(input.attributes('id'))
  })

  it('explains access and requires acknowledgement before uploading', async () => {
    const { wrapper, form, client } = render(false, { pdf_settings: { enabled: false, attach_to_owner_email: true } })
    expect(wrapper.get('input[type=file]').attributes('disabled')).toBeDefined()
    await chooseFile(wrapper)
    expect(api.upload).not.toHaveBeenCalled()
    api.upload.mockResolvedValue({ document_template: fixture.template, presentation_style: 'classic', pdf_settings: { enabled: true, attach_to_owner_email: false } })
    await wrapper.get('input[type=checkbox]').setValue(true)
    await chooseFile(wrapper)
    expect(api.upload).toHaveBeenCalledWith(12, { file: expect.any(File), revision_hash: undefined })
    expect(form.title).toBe('Unrelated unsaved title')
    expect(form.properties).toBe(fields)
    expect(form.presentation_style).toBe('classic')
    expect(form.document_template).toEqual(fixture.template)
    expect(form.pdf_settings).toEqual({ enabled: true, attach_to_owner_email: true })
    expect(client.getQueryData(['forms', 'private', 'slug', 'test'])).toMatchObject({ title: 'Saved title', document_template: fixture.template })
    expect(wrapper.text()).toContain('document_template.source_saved')
  })

  it('keeps an unsaved form from uploading', async () => {
    const { wrapper } = render(false, { id: null })
    await wrapper.get('input[type=checkbox]').setValue(true)
    await chooseFile(wrapper)
    expect(api.upload).not.toHaveBeenCalled()
  })

  it.each([false, true])('blocks uploads when the PDF service is unavailable, existing source: %s', async (withSource) => {
    const { wrapper } = render(withSource, { document_templates_available: false })
    expect(wrapper.text()).toContain('document_template.unavailable')
    await wrapper.get('input[type=checkbox]').setValue(true)
    expect(wrapper.get('input[type=file]').attributes('disabled')).toBeDefined()
    await chooseFile(wrapper)
    expect(api.upload).not.toHaveBeenCalled()
  })

  it('still allows reviewing, mapping and removing an attached source while uploads are unavailable', async () => {
    const { wrapper, form } = render(true, { document_templates_available: false })
    expect(wrapper.find('[data-preview]').exists()).toBe(true)
    await addPlacement(wrapper)
    expect(button(wrapper, 'save_placements').attributes('disabled')).toBeUndefined()
    api.remove.mockResolvedValue({ document_template: null })
    await button(wrapper, 'remove_source').trigger('click')
    await flushPromises()
    expect(api.remove).toHaveBeenCalledWith(12, { revision_hash: fixture.template.revision_hash })
    expect(form.document_template).toBeNull()
  })

  it('does not offer hidden or web-only fields for PDF placement', () => {
    const { wrapper } = render(true, {
      properties: [...fields,
        { id: 'private', name: 'Private field', type: 'text', hidden: true },
        { id: 'web-only', name: 'Web only', type: 'email', web_only: true },
      ],
    })
    const options = wrapper.get('select[name=document_field]').text()
    expect(options).toContain('Full name')
    expect(options).not.toContain('Private field')
    expect(options).not.toContain('Web only')
  })

  it('requires explicit confirmation before replacing or removing the source', async () => {
    const { wrapper } = render()
    vi.mocked(window.confirm).mockReturnValue(false)
    await wrapper.get('input[type=checkbox]').setValue(true)
    await chooseFile(wrapper)
    await button(wrapper, 'remove_source').trigger('click')
    expect(window.confirm).toHaveBeenCalledTimes(2)
    expect(api.upload).not.toHaveBeenCalled()
    expect(api.remove).not.toHaveBeenCalled()
  })

  it('includes the current revision when a confirmed replacement is uploaded', async () => {
    const { wrapper, form } = render()
    expect(button(wrapper, 'replace_source').exists()).toBe(true)
    expect(wrapper.get('bdi').text()).toBe(fixture.template.file_name)
    const previous = form.document_template
    const replacement = { ...fixture.template, revision_hash: 'b'.repeat(64) }
    api.upload.mockResolvedValue({ document_template: replacement, presentation_style: 'classic', pdf_settings: { enabled: true } })
    await wrapper.get('input[type=checkbox]').setValue(true)
    await chooseFile(wrapper)
    expect(api.upload).toHaveBeenCalledWith(12, { file: expect.any(File), revision_hash: previous?.revision_hash })
    expect(form.document_template).toEqual(replacement)
    expect(previous?.revision_hash).toBe(fixture.template.revision_hash)
    expect(form.presentation_style).toBe('classic')
    expect(form.pdf_settings).toEqual({ enabled: true })
  })

  it('shows rejected-source errors instead of an empty success', async () => {
    const { wrapper, form } = render(false)
    api.upload.mockRejectedValue({ response: { status: 422 }, data: { errors: { source_pdf: ['Encrypted PDFs are not supported.'] } } })
    await wrapper.get('input[type=checkbox]').setValue(true)
    await chooseFile(wrapper)
    expect(wrapper.get('[role=alert]').text()).toContain('Encrypted PDFs are not supported.')
    expect(form.document_template).toBeNull()
    expect(wrapper.text()).not.toContain('document_template.source_saved')
    api.upload.mockResolvedValue({})
    await chooseFile(wrapper)
    expect(wrapper.get('[role=alert]').text()).toContain('document_template.save_failed')
    expect(form.document_template).toBeNull()
  })

  it('adds and resizes placements with keyboard-operable controls and saves only the mapping', async () => {
    const { wrapper, form } = render()
    await addPlacement(wrapper)
    expect(wrapper.findAll('[data-placement]')).toHaveLength(1)
    expect(wrapper.text()).toContain('document_template.keyboard_help')
    await wrapper.get('input[name=document_zone_x]').setValue('0.42')
    await wrapper.get('input[name=document_zone_width]').setValue('0.22')
    api.update.mockImplementation((_id, data) => Promise.resolve({
      document_template: { ...fixture.template, zones: data.zones, revision_hash: 'b'.repeat(64) },
    }))
    await button(wrapper, 'save_placements').trigger('click')
    await flushPromises()
    expect(api.update).toHaveBeenCalledWith(12, {
      revision_hash: fixture.template.revision_hash,
      zones: [expect.objectContaining({ field_id: 'name', x: 0.42, width: 0.22, page: 1 })],
    })
    expect(form.title).toBe('Unrelated unsaved title')
    expect(wrapper.text()).toContain('document_template.placements_saved')
    expect(button(wrapper, 'save_placements').attributes('disabled')).toBeDefined()
  })

  it('supports click placement, repeated fields, and removing a selected placement', async () => {
    const { wrapper } = render()
    await addPlacement(wrapper)
    await wrapper.get('[data-place]').trigger('click')
    expect(wrapper.findAll('[data-placement]')).toHaveLength(2)
    await button(wrapper, 'remove_placement').trigger('click')
    expect(wrapper.findAll('[data-placement]')).toHaveLength(1)
  })

  it('blocks out-of-page placements and saving when the original cannot be verified', async () => {
    const { wrapper } = render()
    await addPlacement(wrapper)
    await wrapper.get('input[name=document_zone_width]').setValue('1')
    expect(button(wrapper, 'save_placements').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('document_template.invalid_zones')
    await wrapper.get('input[name=document_zone_width]').setValue('0.2')
    await wrapper.get('[data-source-error]').trigger('click')
    expect(button(wrapper, 'save_placements').attributes('disabled')).toBeDefined()
    expect(api.update).not.toHaveBeenCalled()
  })

  it('preserves edits on stale-save errors and offers an explicit latest-version reload', async () => {
    const { wrapper, form } = render()
    await addPlacement(wrapper)
    api.update.mockRejectedValue({ response: { status: 409 } })
    await button(wrapper, 'save_placements').trigger('click')
    await flushPromises()
    expect(wrapper.get('[role=alert]').text()).toContain('document_template.stale_revision')
    expect(wrapper.findAll('[data-placement]')).toHaveLength(1)
    expect(form.document_template?.zones).toEqual([])
    expect(button(wrapper, 'load_latest').exists()).toBe(true)
    api.refresh.mockResolvedValue({ id: 12, title: 'Do not overwrite draft', document_templates_available: false, document_template: { ...fixture.template, revision_hash: 'c'.repeat(64) } })
    await button(wrapper, 'load_latest').trigger('click')
    await flushPromises()
    expect(window.confirm).toHaveBeenCalledWith('document_template.discard_changes')
    expect(form.title).toBe('Unrelated unsaved title')
    expect(form.document_templates_available).toBe(false)
    expect(wrapper.findAll('[data-placement]')).toHaveLength(0)
  })
})

describe('original-PDF availability in form settings', () => {
  it('explains unavailable uploads without preventing existing-source management', async () => {
    const form = { id: 12, document_templates_available: false, document_template: null }
    const wrapper = mount(FormDocumentSettings, {
      props: { form },
      global: {
        mocks: { $t: i18n().t },
        stubs: {
          SettingsSection: { template: '<section><slot /></section>' },
          UButton: { props: ['disabled'], template: '<button :disabled="disabled"><slot /></button>' },
          FormDocumentEditor: { template: '<div data-editor />' },
        },
      },
    })
    wrappers.push(wrapper)
    expect(wrapper.get('[role=status]').text()).toContain('document_template.unavailable')
    expect(wrapper.get('button').attributes('disabled')).toBeDefined()
    await wrapper.get('button').trigger('click')
    expect(wrapper.find('[data-editor]').exists()).toBe(false)
    await wrapper.setProps({ form: { ...form, document_template: fixture.template } })
    expect(wrapper.get('button').attributes('disabled')).toBeUndefined()
    await wrapper.get('button').trigger('click')
    expect(wrapper.find('[data-editor]').exists()).toBe(true)
  })
})
