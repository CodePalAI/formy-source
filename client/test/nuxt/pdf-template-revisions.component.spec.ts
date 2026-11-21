// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import PdfTemplateEditor from '../../components/open/forms/components/PdfTemplateEditor.vue'
import hebrew from '../../i18n/lang/he.json'
import english from '../../i18n/lang/en.json'

const api = vi.hoisted(() => ({
  refetch: vi.fn(), create: vi.fn(), update: vi.fn(), invalidate: vi.fn(),
}))
const alerts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
const cached = ref()
vi.mock('~/composables/query/forms/usePdfTemplates', () => ({
  usePdfTemplates: () => ({
    ...api, list: () => ({ data: cached, refetch: api.refetch }),
  }),
}))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => alerts }))
const locale = ref<'he' | 'en'>('he')
const translate = (key: string) => {
  const bundle = locale.value === 'he' ? hebrew : english
  const value = key.split('.').reduce<unknown>((node, part) =>
    node && typeof node === 'object' ? Reflect.get(node, part) : undefined, bundle)
  if (typeof value !== 'string') throw new Error(`Missing ${locale.value} translation: ${key}`)
  return value
}
vi.stubGlobal('useI18n', () => ({ t: translate, locale }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale }),
}))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  return { promise, resolve, reject }
}
const form = (id = 43, revision = 1) => ({
  id, workspace_id: 7, slug: `form-${id}`, definition_revision: revision, etag: `"form-${id}-v${revision}"`,
  properties: [{ id: 'name', name: 'Name', type: 'text' }],
})
const configuration = (id = 43, revision = 1) => ({
  definition_revision: revision, etag: `"form-${id}-v${revision}"`,
  templates: [{
    id: 9, name: 'Existing PDF',
    zones: [{ field_id: 'name', x: 25, y: 30, width: 70, page: 2, font_size: 14 }],
  }],
})
type ReadResult = { data: ReturnType<typeof configuration> }
const stubs = {
  UModal: {
    props: ['open'], emits: ['update:open'],
    template: '<div><div data-trigger @click="$emit(\'update:open\', true)"><slot /></div><section v-if="open"><slot name="body" /></section></div>',
  },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    template: '<button type="button" :disabled="disabled || loading"><slot>{{ label }}</slot></button>',
  },
  UFormField: { template: '<div><slot /></div>' },
  UInput: {
    props: ['modelValue', 'disabled'], emits: ['update:modelValue'],
    template: '<input :value="modelValue" :disabled="disabled" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  UCheckbox: {
    props: ['modelValue', 'disabled'], emits: ['update:modelValue'],
    template: '<input type="checkbox" :checked="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.checked)" />',
  },
}
const mounted: ReturnType<typeof mount>[] = []
function mountEditor() {
  const wrapper = mount(PdfTemplateEditor, { props: { form: form() }, global: { stubs, mocks: { $t: translate } } })
  mounted.push(wrapper)
  return wrapper
}
type Editor = ReturnType<typeof mountEditor>
async function openEditor(wrapper: Editor) {
  await wrapper.get('[data-trigger] button').trigger('click')
  await flushPromises()
}
const saveButton = (wrapper: Editor) => wrapper.findAll('button').find(button => button.text() === 'שמירה')!

beforeEach(() => {
  vi.clearAllMocks()
  locale.value = 'he'
  cached.value = configuration()
  api.refetch.mockReset().mockResolvedValue({ data: configuration() })
  api.update.mockReset().mockImplementation((workspace, id, template, payload) => Promise.resolve({
    definition_revision: payload.expected_revision + 1, etag: `"form-${id}-v${payload.expected_revision + 1}"`,
  }))
  api.create.mockReset().mockImplementation((workspace, id, payload) => Promise.resolve({
    definition_revision: payload.expected_revision + 1, etag: `"form-${id}-v${payload.expected_revision + 1}"`,
  }))
})
afterEach(() => mounted.splice(0).forEach(wrapper => wrapper.unmount()))

describe('PDF configuration revision readiness', () => {
  it('waits for an actual coherent read instead of promoting cached data on open', async () => {
    const pending = deferred<ReadResult>()
    api.refetch.mockReturnValue(pending.promise)
    const wrapper = mountEditor()
    await openEditor(wrapper)
    expect(api.refetch).toHaveBeenCalledWith({ throwOnError: true })
    expect(wrapper.vm.configurationRevision).toBeNull()
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    await wrapper.vm.save()
    expect(api.create).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
    pending.resolve({ data: configuration() })
    await flushPromises()
    expect(wrapper.vm.name).toBe('Existing PDF')
    expect(wrapper.vm.configurationRevision).toBe(1)
    expect(saveButton(wrapper).attributes('disabled')).toBeUndefined()
  })

  it.each([
    undefined, null, {}, [],
    { ...configuration(), definition_revision: undefined },
    { ...configuration(), etag: '"form-44-v1"' },
    { ...configuration(), templates: undefined },
    { ...configuration(), templates: {} },
    { ...configuration(), templates: [null] },
    { ...configuration(), templates: [{ id: 9, name: 'PDF', zones: [null] }] },
  ])('never enables an empty replacement for malformed configuration %#', async (value) => {
    api.refetch.mockResolvedValue({ data: value })
    const wrapper = mountEditor()
    await openEditor(wrapper)
    expect(wrapper.vm.configurationRevision).toBeNull()
    expect(wrapper.get('[role="alert"]').text()).toBe(translate('editor.pdf_template_load_failed'))
    await wrapper.vm.save()
    expect(api.create).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
  })

  it('retains the reviewed fields, base and edits when a cache refetch or parent draft changes', async () => {
    const wrapper = mountEditor()
    await openEditor(wrapper)
    wrapper.vm.name = 'My PDF'
    wrapper.vm.coords.name.x = 55
    cached.value = { ...configuration(43, 2), templates: [] }
    wrapper.props('form').properties.push({ id: 'other', name: 'Unsaved field', type: 'text' })
    await nextTick()
    expect(wrapper.vm.name).toBe('My PDF')
    expect(wrapper.vm.inputFields.map(field => field.id)).toEqual(['name'])
    await wrapper.vm.save()
    expect(api.update).toHaveBeenCalledWith(7, 43, 9, {
      expected_revision: 1, name: 'My PDF',
      zones: [{ field_id: 'name', x: 55, y: 30, width: 70, page: 2, font_size: 14 }],
    })
    expect(wrapper.props('form').definition_revision).toBe(2)
    expect(wrapper.props('form').properties.map(field => field.id)).toEqual(['name', 'other'])
    expect(api.invalidate).toHaveBeenCalledWith(43)
  })

  it('resets layout defaults and uses a fresh canonical read on each new review', async () => {
    const wrapper = mountEditor()
    await openEditor(wrapper)
    wrapper.vm.coords.name.x = 150
    wrapper.vm.open = false
    await nextTick()
    api.refetch.mockResolvedValueOnce({ data: { ...configuration(), templates: [] } })
    await openEditor(wrapper)
    expect(wrapper.vm.coords.name).toEqual({ x: 20, y: 20, width: 60, page: 1, font_size: 12 })
    expect(wrapper.vm.enabled.name).toBe(false)
    expect(wrapper.vm.existingId).toBeNull()
    expect(wrapper.vm.name).toBe('')
    await wrapper.vm.save()
    expect(api.create).toHaveBeenCalledWith(7, 43, { expected_revision: 1, name: 'תבנית', zones: [] })
  })
})

describe('PDF review identity and conflicts', () => {
  it('does not retry a creation whose successful response cannot establish its canonical revision', async () => {
    api.refetch.mockResolvedValue({ data: { ...configuration(), templates: [] } })
    api.create.mockResolvedValue({})
    const wrapper = mountEditor()
    await openEditor(wrapper)
    wrapper.vm.name = 'Keep my layout'
    await wrapper.vm.save()
    expect(wrapper.vm.name).toBe('Keep my layout')
    expect(wrapper.get('[role="alert"]').text()).toBe(translate('editor.save_errors.failure_unconfirmed'))
    expect(wrapper.props('form').definition_revision).toBe(1)
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    await wrapper.vm.save()
    expect(api.create).toHaveBeenCalledOnce()
    expect(alerts.success).not.toHaveBeenCalled()
  })

  it.each(['he', 'en'] as const)('retains the local layout and blocks blind retries after a %s conflict', async (language) => {
    locale.value = language
    api.update.mockRejectedValue({
      status: 412, data: { code: 'form_revision_conflict', definition_revision: 3, etag: '"form-43-v3"' },
    })
    const wrapper = mountEditor()
    await openEditor(wrapper)
    wrapper.vm.name = 'My unsaved PDF'
    wrapper.vm.coords.name.x = 80
    await wrapper.vm.save()
    expect(wrapper.vm.name).toBe('My unsaved PDF')
    expect(wrapper.vm.coords.name.x).toBe(80)
    expect(wrapper.vm.configurationRevision).toBe(1)
    expect(wrapper.props('form').definition_revision).toBe(1)
    expect(wrapper.get('[role="alert"]').text()).toBe(translate('editor.save_errors.failure_conflict'))
    expect(wrapper.findAll('button').some(button => button.text() === translate('editor.save_errors.review_latest'))).toBe(true)
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    await wrapper.vm.save()
    expect(api.update).toHaveBeenCalledOnce()
    expect(api.refetch).toHaveBeenCalledOnce()
    expect(alerts.success).not.toHaveBeenCalled()
  })

  it('ignores a delayed read after closing and reopening the same form', async () => {
    const old = deferred<ReadResult>()
    api.refetch.mockReturnValueOnce(old.promise)
    const wrapper = mountEditor()
    await openEditor(wrapper)
    wrapper.vm.open = false
    await nextTick()
    api.refetch.mockResolvedValueOnce({ data: { ...configuration(), templates: [{ ...configuration().templates[0], name: 'Fresh' }] } })
    await openEditor(wrapper)
    old.resolve({ data: configuration() })
    await flushPromises()
    expect(wrapper.vm.name).toBe('Fresh')
  })

  it.each(['same', 'different'] as const)('does not close a new %s-form review when an old save finishes', async (target) => {
    const pending = deferred<{ definition_revision: number; etag: string }>()
    api.update.mockReturnValueOnce(pending.promise)
    const wrapper = mountEditor()
    await openEditor(wrapper)
    const saving = wrapper.vm.save()
    if (target === 'different') await wrapper.setProps({ form: form(44) })
    else {
      wrapper.vm.open = false
      await nextTick()
    }
    const id = target === 'different' ? 44 : 43
    api.refetch.mockResolvedValueOnce({ data: configuration(id) })
    await openEditor(wrapper)
    wrapper.vm.name = 'New review'
    pending.resolve({ definition_revision: 2, etag: '"form-43-v2"' })
    await saving
    expect(wrapper.vm.open).toBe(true)
    expect(wrapper.vm.name).toBe('New review')
    expect(wrapper.props('form').definition_revision).toBe(1)
    expect(api.invalidate).toHaveBeenCalledWith(43)
    expect(alerts.success).not.toHaveBeenCalled()
  })

  it('does not rebase a parent draft that already has a newer revision', async () => {
    const pending = deferred<{ definition_revision: number; etag: string }>()
    api.update.mockReturnValueOnce(pending.promise)
    const wrapper = mountEditor()
    await openEditor(wrapper)
    const saving = wrapper.vm.save()
    wrapper.props('form').definition_revision = 3
    wrapper.props('form').etag = '"form-43-v3"'
    pending.resolve({ definition_revision: 2, etag: '"form-43-v2"' })
    await saving
    expect(wrapper.props('form').definition_revision).toBe(3)
    expect(wrapper.props('form').etag).toBe('"form-43-v3"')
  })
})
