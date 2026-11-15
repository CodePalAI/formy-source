// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, shallowMount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'

enableAutoUnmount(afterEach)

const templateMocks = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  replace: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  route: { name: 'templates-slug', params: { slug: 'my-template' }, query: {}, hash: '' },
}))
mockNuxtImport('useRouter', () => () => ({ replace: templateMocks.replace, push: vi.fn() }))
mockNuxtImport('useRoute', () => () => templateMocks.route)

vi.mock('~/composables/query/useAuth', () => ({
  useAuth: () => ({ user: () => ({ data: ref({ id: 7, admin: true }) }) }),
}))
vi.mock('~/composables/query/useTemplates', () => ({
  useTemplates: () => ({
    list: () => ({ data: ref([]), refetch: vi.fn() }),
    create: () => ({ mutateAsync: templateMocks.create, isPending: ref(false) }),
    update: () => ({ mutateAsync: templateMocks.update, isPending: ref(false) }),
    remove: () => ({ mutateAsync: templateMocks.remove, isPending: ref(false) }),
  }),
}))
vi.mock('~/composables/data/useTemplateMeta', () => ({
  useTemplateMeta: () => ({ industries: ref(new Map()), types: ref(new Map()) }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: templateMocks.success, error: templateMocks.error }),
}))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import FormTemplateModal from '~/components/open/forms/components/templates/FormTemplateModal.vue'

const source = { title: 'Reusable form', properties: [] }
const template = { id: 42, creator_id: 7, slug: 'my-template', name: 'My template', questions: [] }
const globals = {
  mocks: { $t: (key: string) => key },
  stubs: {
    UModal: {
      name: 'UModal',
      props: ['open', 'title', 'close'],
      template: `<section v-if="open" role="dialog">
        <header><slot name="header"><h2>{{ title }}</h2><slot name="actions" /></slot></header>
        <slot name="body" /><slot name="footer" />
      </section>`,
    },
    UButton: {
      props: ['label', 'to', 'loading'],
      emits: ['click'],
      template: '<button :disabled="loading" :data-to="to" @click="$emit(\'click\')">{{ label }}<slot /></button>',
    },
    VForm: { template: '<form><slot /></form>' },
    TextInput: {
      props: ['form', 'name'],
      template: '<input :name="name" v-model="form[name]" />',
    },
    ToggleSwitchInput: true,
    TextAreaInput: true,
    RichTextAreaInput: true,
    SelectInput: true,
    QuestionsEditor: true,
  },
}

async function mountModal(editing = true) {
  const wrapper = shallowMount(FormTemplateModal, {
    props: { form: source, show: true, ...(editing ? { template } : {}) },
    global: globals,
  })
  await flushPromises()
  return wrapper
}

async function update(wrapper: Awaited<ReturnType<typeof mountModal>>) {
  const button = wrapper.findAll('button').find(button => button.text() === 'editor.template_modal.action_update')
  if (!button) throw new Error('The template update action was not rendered')
  await button.trigger('click')
  await flushPromises()
}

beforeEach(() => {
  vi.stubGlobal('useRouter', () => ({ replace: templateMocks.replace, push: vi.fn() }))
  vi.stubGlobal('useRoute', () => templateMocks.route)
  templateMocks.route.name = 'templates-slug'
  templateMocks.route.params.slug = 'my-template'
  templateMocks.route.query = {}
  templateMocks.route.hash = ''
  templateMocks.create.mockReset().mockResolvedValue({ data: template })
  templateMocks.update.mockReset().mockResolvedValue({ data: { ...template, slug: 'renamed-template' } })
  templateMocks.remove.mockReset()
  templateMocks.replace.mockReset().mockResolvedValue(undefined)
  templateMocks.success.mockReset()
  templateMocks.error.mockReset()
})

afterEach(() => vi.unstubAllGlobals())

describe('template management dialog feedback', () => {
  it('shows a fact-check reminder without blocking public template saves', async () => {
    const wrapper = shallowMount(FormTemplateModal, {
      props: { form: source, show: true, template: { ...template, publicly_listed: true } },
      global: globals,
    })
    await flushPromises()
    expect(wrapper.text()).toContain('editor.template_modal.review_help')
    expect(wrapper.find('input[name="editorial_review_confirmed"]').exists()).toBe(false)
    await wrapper.get('input[name="name"]').setValue('New factual claim')
    await wrapper.setProps({ form: { ...source, title: 'New form revision' } })
    await wrapper.setProps({ show: false })
    await wrapper.setProps({ show: true })
    await update(wrapper)
    expect(templateMocks.update).toHaveBeenCalledWith({
      id: 42, data: expect.objectContaining({ name: 'New factual claim', publicly_listed: true }),
    })
  })

  it.each([false, true])('uses a native title and retains the help action when editing is %s', async (editing) => {
    const wrapper = await mountModal(editing)
    const title = editing ? 'editor.template_modal.header_edit' : 'editor.template_modal.header_create'

    expect(wrapper.getComponent({ name: 'UModal' }).props('title')).toBe(title)
    expect(wrapper.getComponent({ name: 'UModal' }).props('close')).toBe(false)
    expect(wrapper.get('h2').text()).toBe(title)
    expect(wrapper.get('header [data-to="/blog/how-to-create-a-form"]').text()).toBe('editor.template_modal.help')
  })

  it('moves a renamed preview to the saved slug without dropping query or fragment state', async () => {
    templateMocks.route.query = { source: 'shelf' }
    templateMocks.route.hash = '#preview'
    const wrapper = await mountModal()
    await wrapper.get('input[name="slug"]').setValue('renamed-template')
    expect(wrapper.props('template').slug).toBe('my-template')
    await update(wrapper)

    expect(templateMocks.update).toHaveBeenCalledWith({
      id: 42,
      data: expect.objectContaining({ form: source, slug: 'renamed-template' }),
    })
    expect(templateMocks.replace).toHaveBeenCalledWith({
      name: 'templates-slug',
      params: { slug: 'renamed-template' },
      query: { source: 'shelf' },
      hash: '#preview',
    })
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  it('stays on the personal shelf when its editor renames a template', async () => {
    templateMocks.route.name = 'templates-my-templates'
    const wrapper = await mountModal()
    await wrapper.get('input[name="slug"]').setValue('renamed-template')
    await update(wrapper)

    expect(templateMocks.replace).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toHaveLength(1)
  })

  // Sentry FORMY-PHP-40: the form called vform's `onKeydown`, which this Form
  // class never had, so every keystroke in the dialog threw.
  it('clears only the typed field\'s error on keydown', async () => {
    const errors: unknown[] = []
    const wrapper = shallowMount(FormTemplateModal, {
      props: { form: source, show: true, template },
      global: { ...globals, config: { errorHandler: error => errors.push(error) } },
    })
    await flushPromises()
    const templateForm = (wrapper.vm as unknown as { templateForm: { errors: { set: (e: object) => void, has: (f: string) => boolean } } }).templateForm
    templateForm.errors.set({ slug: ['taken'], name: ['required'] })

    await wrapper.get('input[name="slug"]').trigger('keydown', { key: 'a' })

    expect(errors).toEqual([])
    expect(templateForm.errors.has('slug')).toBe(false)
    expect(templateForm.errors.has('name')).toBe(true)
  })
})
