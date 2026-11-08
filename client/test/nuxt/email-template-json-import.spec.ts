import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, h, nextTick, ref } from 'vue'
import TemplateEditor from '../../pages/admin/emails/templates/[uuid].vue'
import he from '../../i18n/lang/he.json'

// The file Tomer pastes for the October 2026 legal notice, read as text the way
// "Copy raw file" hands it over.
const shippedText = readFileSync(
  resolve(__dirname, '../../../api/database/email-templates/transactional.legal-update-2026-10.json'),
  'utf8',
)
const shipped = JSON.parse(shippedText)
const messages = he.admin.backoffice.email_templates

const calls = vi.hoisted(() => ({
  preview: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  success: vi.fn(),
}))

const state = {
  uuid: 'new',
  record: ref<Record<string, unknown> | null>(null),
  options: ref({
    categories: ['marketing', 'lifecycle', 'transactional', 'operational'],
    advertising_label: { text: 'פרסומת', categories: ['marketing', 'lifecycle'] },
    triggers: [],
    formats: ['blocks', 'html'],
    block_types: ['heading', 'paragraph', 'button', 'list'],
  }),
}

vi.mock('~/api/backoffice', () => ({
  backofficeApi: { previewEmailTemplate: calls.preview },
}))

vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeEmailTemplate: () => ({ data: state.record, isLoading: ref(false), error: ref(null) }),
  useBackofficeEmailTemplateOptions: () => ({ data: state.options }),
  useBackofficeEmailTemplateVersions: () => ({ data: ref({ versions: [] }) }),
  useBackofficeEmailTemplateMutations: () => ({
    create: { isPending: ref(false), mutateAsync: calls.create },
    update: { isPending: ref(false), mutateAsync: calls.update },
    rollback: { isPending: ref(false), mutateAsync: vi.fn() },
    updateStatus: { isPending: ref(false), mutateAsync: vi.fn() },
    sendTest: { isPending: ref(false), mutateAsync: vi.fn() },
    remove: { isPending: ref(false), mutateAsync: vi.fn() },
  }),
}))

vi.mock('vue-router', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-router')>(),
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
}))

mockNuxtImport('useRoute', () => () => ({ params: { uuid: state.uuid } }))
mockNuxtImport('useRouter', () => () => ({ replace: () => {}, push: () => {} }))
mockNuxtImport('useAlert', () => () => ({ success: calls.success, error: () => {}, warning: () => {} }))

const Input = defineComponent({
  props: ['modelValue'],
  emits: ['update:modelValue'],
  setup: (props, { emit }) => () => h('input', {
    value: props.modelValue,
    onInput: (event: Event) => {
      if (event.target instanceof HTMLInputElement) emit('update:modelValue', event.target.value)
    },
  }),
})

const Select = defineComponent({
  props: ['modelValue', 'items'],
  emits: ['update:modelValue'],
  setup: (props, { emit }) => () => h('select', {
    value: props.modelValue,
    onChange: (event: Event) => {
      if (event.target instanceof HTMLSelectElement) emit('update:modelValue', event.target.value)
    },
  }, props.items.map((item: { label: string, value: string }) => h('option', { value: item.value }, item.label))),
})

const stubs = {
  UInput: Input,
  UTextarea: Input,
  USelect: Select,
  USwitch: true,
  USkeleton: true,
  UIcon: true,
  UFormField: { template: '<div><slot /></div>' },
  UBadge: { template: '<span><slot /></span>' },
  UButton: { template: '<button type="button"><slot /></button>' },
  UAlert: { props: ['title'], template: '<div>{{ title }}<slot name="description" /></div>' },
  UModal: { props: ['open'], template: '<div v-if="open" data-testid="modal"><slot name="body" /><slot name="footer" /></div>' },
  UTabs: {
    template: '<div><slot name="content" :item="{ value: \'content\' }" /><slot name="content" :item="{ value: \'settings\' }" /></div>',
  },
  EmailTemplatePreview: {
    props: ['subject'],
    template: '<p data-testid="preview-subject">{{ subject }}</p>',
  },
  EmailBlockEditor: true,
  BackofficeTimeAgo: true,
}

const wrappers: VueWrapper[] = []

async function settled() {
  await nextTick()
  await vi.advanceTimersByTimeAsync(450)
  await flushPromises()
}

async function editor() {
  const wrapper = mount(TemplateEditor, { global: { stubs } })
  wrappers.push(wrapper)
  await settled()
  return wrapper
}

async function importText(wrapper: VueWrapper, text: string) {
  await wrapper.get('[data-testid="template-import-open"]').trigger('click')
  await wrapper.get('[data-testid="template-import-text"]').setValue(text)
  await wrapper.get('[data-testid="template-import-apply"]').trigger('click')
  await settled()
}

const value = (wrapper: VueWrapper, testid: string) =>
  (wrapper.get(`[data-testid="${testid}"]`).element as HTMLInputElement).value

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.clearAllMocks()
  state.uuid = 'new'
  state.record.value = null
  calls.preview.mockImplementation((payload) => Promise.resolve({ subject: payload.subject, html: '<p>Preview</p>' }))
  calls.create.mockImplementation((payload) => Promise.resolve({ uuid: 'created-one', status: 'draft', version: 1, ...payload }))
  vi.stubGlobal('useI18n', () => ({
    t: (key: string) => {
      const message = (messages as Record<string, unknown>)[key.slice('admin.backoffice.email_templates.'.length)]
      return typeof message === 'string' ? message : key
    },
  }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('importing a template file on the new-template screen', () => {
  it('fills the form from the shipped file and saves nothing until שמירה', async () => {
    const wrapper = await editor()
    await importText(wrapper, shippedText)

    expect(wrapper.find('[data-testid="modal"]').exists()).toBe(false)
    expect(value(wrapper, 'template-subject')).toBe(shipped.content.he.subject)
    expect(value(wrapper, 'template-preheader')).toBe(shipped.content.he.preheader)
    expect(value(wrapper, 'template-name')).toBe(shipped.name)
    expect(value(wrapper, 'template-key')).toBe(shipped.key)
    expect(value(wrapper, 'template-reply-to')).toBe('privacy@formy.co.il')
    expect(calls.preview).toHaveBeenLastCalledWith(expect.objectContaining({
      category: 'transactional',
      trigger_key: null,
      subject: shipped.content.he.subject,
      blocks: shipped.content.he.blocks,
    }))
    expect(wrapper.get('[data-testid="preview-subject"]').text()).toBe(shipped.content.he.subject)
    expect(calls.success).toHaveBeenCalledWith(messages.import_done)
    expect(calls.create).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="template-save"]').trigger('click')
    await flushPromises()

    expect(calls.create).toHaveBeenCalledTimes(1)
    const payload = calls.create.mock.calls[0][0]
    expect(payload).toEqual({
      key: shipped.key,
      name: shipped.name,
      description: shipped.description,
      category: shipped.category,
      advertising_label_enabled: true,
      trigger_key: null,
      body_format: shipped.body_format,
      default_locale: shipped.default_locale,
      from_name: null,
      reply_to: shipped.reply_to,
      content: shipped.content,
    })
    expect(payload.content.he.blocks).toHaveLength(11)
    expect(calls.update).not.toHaveBeenCalled()
  })

  it('shows what is wrong with a bad paste and leaves the form untouched', async () => {
    const wrapper = await editor()

    await importText(wrapper, shippedText.slice(0, 200))
    expect(wrapper.get('[data-testid="template-import-error"]').text()).toBe(messages.import_error_invalid_json)
    expect(wrapper.find('[data-testid="template-import-text"]').exists()).toBe(true)

    await wrapper.get('[data-testid="template-import-text"]').setValue(JSON.stringify({ name: shipped.name }))
    await wrapper.get('[data-testid="template-import-apply"]').trigger('click')
    await settled()
    expect(wrapper.get('[data-testid="template-import-error"]').text()).toBe(messages.import_error_not_template)

    expect(value(wrapper, 'template-subject')).toBe('')
    expect(value(wrapper, 'template-name')).toBe('')
    expect(value(wrapper, 'template-key')).toBe('')
    expect(calls.preview).toHaveBeenLastCalledWith(expect.objectContaining({ subject: '', blocks: [] }))
    expect(calls.success).not.toHaveBeenCalled()
    expect(calls.create).not.toHaveBeenCalled()
  })

  it('keeps what the admin typed unless they agree to replace it', async () => {
    const wrapper = await editor()
    await wrapper.get('[data-testid="template-subject"]').setValue('טיוטה שלי')
    await settled()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false)

    await importText(wrapper, shippedText)
    expect(confirm).toHaveBeenCalledWith(messages.import_replace_confirm)
    expect(value(wrapper, 'template-subject')).toBe('טיוטה שלי')

    confirm.mockReturnValueOnce(true)
    await wrapper.get('[data-testid="template-import-apply"]').trigger('click')
    await settled()
    expect(value(wrapper, 'template-subject')).toBe(shipped.content.he.subject)
  })

  it('offers the import only on a new template, never over a saved one', async () => {
    state.uuid = 'template-one'
    state.record.value = {
      uuid: 'template-one',
      key: 'marketing.example',
      name: 'עדכון',
      category: 'marketing',
      body_format: 'blocks',
      default_locale: 'he',
      status: 'draft',
      is_system: false,
      version: 1,
      content: { he: { subject: 'עדכון חדש', blocks: [] } },
    }
    const wrapper = await editor()

    expect(wrapper.find('[data-testid="template-import-open"]').exists()).toBe(false)
  })
})
