import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, h, nextTick, ref } from 'vue'
import TemplateEditor from '../../pages/admin/emails/templates/[uuid].vue'
import he from '../../i18n/lang/he.json'

type TemplateRecord = {
  uuid: string
  key: string
  name: string
  category: string
  advertising_label_enabled?: boolean
  reply_to?: string | null
  body_format: string
  default_locale: string
  status: string
  is_system: boolean
  version: number
  content: Record<string, { subject: string, blocks: { type: string, text: string }[] }>
}

const calls = vi.hoisted(() => ({
  preview: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  rollback: vi.fn(),
}))

const state = {
  record: ref<TemplateRecord | null>(null),
  options: ref({
    categories: ['marketing', 'lifecycle', 'transactional', 'operational'],
    advertising_label: { text: 'פרסומת', categories: ['marketing', 'lifecycle'] },
    triggers: [],
    formats: ['blocks', 'html'],
  }),
}

vi.mock('~/api/backoffice', () => ({
  backofficeApi: { previewEmailTemplate: calls.preview },
}))

vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeEmailTemplate: () => ({ data: state.record, isLoading: ref(false), error: ref(null) }),
  useBackofficeEmailTemplateOptions: () => ({ data: state.options }),
  useBackofficeEmailTemplateVersions: () => ({ data: ref({ versions: [{ version: 1 }] }) }),
  useBackofficeEmailTemplateMutations: () => ({
    create: { isPending: ref(false), mutateAsync: calls.create },
    update: { isPending: ref(false), mutateAsync: calls.update },
    rollback: { isPending: ref(false), mutateAsync: calls.rollback },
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

mockNuxtImport('useRoute', () => () => ({ params: { uuid: 'template-one' } }))
mockNuxtImport('useRouter', () => () => ({ replace: () => {}, push: () => {} }))
mockNuxtImport('useAlert', () => () => ({ success: () => {}, error: () => {}, warning: () => {} }))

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

const Switch = defineComponent({
  props: ['modelValue', 'label', 'description'],
  emits: ['update:modelValue'],
  setup: (props, { emit }) => () => h('button', {
    role: 'switch',
    'aria-checked': String(props.modelValue),
    onClick: () => emit('update:modelValue', !props.modelValue),
  }, props.label),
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
  USwitch: Switch,
  USelect: Select,
  USkeleton: true,
  UIcon: true,
  UFormField: { template: '<div><slot /></div>' },
  UBadge: { template: '<span><slot /></span>' },
  UButton: { template: '<button type="button"><slot /></button>' },
  UAlert: { props: ['title'], template: '<div>{{ title }}<slot name="description" /></div>' },
  UModal: { props: ['open'], template: '<div v-if="open"><slot name="body" /><slot name="footer" /></div>' },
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

async function previewSettled() {
  await nextTick()
  await vi.advanceTimersByTimeAsync(450)
  await flushPromises()
}

async function editor(overrides: Partial<TemplateRecord> = {}) {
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
    ...overrides,
  }
  const wrapper = mount(TemplateEditor, { global: { stubs } })
  wrappers.push(wrapper)
  await previewSettled()
  return wrapper
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.clearAllMocks()
  state.options.value.advertising_label = { text: 'פרסומת', categories: ['marketing', 'lifecycle'] }
  calls.preview.mockImplementation((payload) => Promise.resolve({
    subject: `${payload.advertising_label_enabled && state.options.value.advertising_label.text && state.options.value.advertising_label.categories.includes(payload.category) ? `${state.options.value.advertising_label.text}: ` : ''}${payload.subject}`,
    html: '<p>Preview</p>',
  }))
  calls.update.mockImplementation((payload) => Promise.resolve({ ...state.record.value, ...payload }))
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, params: Record<string, string> = {}) => {
      const label = key.slice('admin.backoffice.email_templates.'.length)
      const messages: Record<string, string | object> = he.admin.backoffice.email_templates
      const message = messages[label]
      return typeof message === 'string'
        ? message.replace(/\{(\w+)\}/g, (_match, name) => params[name] ?? '')
        : key
    },
  }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('per-template advertising label', () => {
  it('defaults an older record to enabled and includes category and flag in preview requests', async () => {
    const wrapper = await editor()
    expect(wrapper.get('[data-testid="template-advertising-label"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.get('[data-testid="template-advertising-label"]').text()).toContain('פרסומת:')
    expect(calls.preview).toHaveBeenLastCalledWith(expect.objectContaining({
      category: 'marketing',
      advertising_label_enabled: true,
    }))
    expect(wrapper.get('[data-testid="preview-subject"]').text()).toBe('פרסומת: עדכון חדש')
    expect(wrapper.find('[data-testid="template-dirty"]').exists()).toBe(false)
  })

  describe('template reply routing in the preview', () => {
    it('previews saved, unsaved, and cleared reply addresses without saving first', async () => {
      const wrapper = await editor({ reply_to: 'billing@example.test' })
      expect(calls.preview).toHaveBeenLastCalledWith(expect.objectContaining({ reply_to: 'billing@example.test' }))

      await wrapper.get('[data-testid="template-reply-to"]').setValue('team@example.test')
      await previewSettled()
      expect(calls.preview).toHaveBeenLastCalledWith(expect.objectContaining({ reply_to: 'team@example.test' }))
      expect(calls.update).not.toHaveBeenCalled()

      await wrapper.get('[data-testid="template-reply-to"]').setValue('')
      await previewSettled()
      expect(calls.preview).toHaveBeenLastCalledWith(expect.objectContaining({ reply_to: null }))
    })
  })

  it('updates preview, preserves authored subject, and saves the opt-out without changing category', async () => {
    const wrapper = await editor()
    await wrapper.get('[data-testid="template-advertising-label"]').trigger('click')
    await previewSettled()

    expect(wrapper.get('[data-testid="preview-subject"]').text()).toBe('עדכון חדש')
    expect(wrapper.get('[data-testid="template-subject"]').element).toHaveProperty('value', 'עדכון חדש')
    expect(wrapper.get('[data-testid="template-advertising-label-warning"]').text()).toBe(
      he.admin.backoffice.email_templates.advertising_label_warning,
    )
    expect(wrapper.find('[data-testid="template-dirty"]').exists()).toBe(true)

    await wrapper.get('[data-testid="template-save"]').trigger('click')
    await flushPromises()
    expect(calls.update).toHaveBeenCalledWith(expect.objectContaining({
      uuid: 'template-one',
      advertising_label_enabled: false,
      category: 'marketing',
    }))
    expect(wrapper.find('[data-testid="template-dirty"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="template-advertising-label"]').attributes('aria-checked')).toBe('false')
  })

  it('loads a saved opt-out and restores the prefix when re-enabled', async () => {
    const wrapper = await editor({ advertising_label_enabled: false })
    expect(wrapper.get('[data-testid="template-advertising-label"]').attributes('aria-checked')).toBe('false')
    expect(wrapper.get('[data-testid="preview-subject"]').text()).toBe('עדכון חדש')
    expect(wrapper.find('[data-testid="template-dirty"]').exists()).toBe(false)

    await wrapper.get('[data-testid="template-advertising-label"]').trigger('click')
    await previewSettled()
    expect(wrapper.get('[data-testid="preview-subject"]').text()).toBe('פרסומת: עדכון חדש')
    expect(wrapper.find('[data-testid="template-advertising-label-warning"]').exists()).toBe(false)
  })

  it('keeps an unsaved opt-out when query data refreshes or saving fails', async () => {
    const wrapper = await editor()
    await wrapper.get('[data-testid="template-advertising-label"]').trigger('click')
    state.record.value = { ...state.record.value!, name: 'Refreshed name' }
    await nextTick()
    calls.update.mockRejectedValueOnce({ data: { message: 'Save failed' } })
    await wrapper.get('[data-testid="template-save"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="template-advertising-label"]').attributes('aria-checked')).toBe('false')
    expect(wrapper.find('[data-testid="template-dirty"]').exists()).toBe(true)
  })

  it('keeps the choice when moving between a labelled and unlabelled category', async () => {
    const wrapper = await editor({ advertising_label_enabled: false })
    const category = wrapper.get('[data-testid="template-category"]')
    await category.setValue('transactional')
    await previewSettled()
    expect(wrapper.find('[data-testid="template-advertising-label"]').exists()).toBe(false)
    expect(calls.preview).toHaveBeenLastCalledWith(expect.objectContaining({
      category: 'transactional', advertising_label_enabled: false,
    }))

    await category.setValue('lifecycle')
    await previewSettled()
    expect(wrapper.get('[data-testid="template-advertising-label"]').attributes('aria-checked')).toBe('false')
  })

  it('does not expose an effective-on control when the deployment has no label', async () => {
    state.options.value.advertising_label.text = ''
    const wrapper = await editor()
    expect(wrapper.find('[data-testid="template-advertising-label"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="preview-subject"]').text()).toBe('עדכון חדש')
  })

  it('restores the saved choice through version rollback', async () => {
    const wrapper = await editor({ advertising_label_enabled: false })
    calls.rollback.mockResolvedValueOnce({ ...state.record.value, advertising_label_enabled: true, version: 3 })
    await wrapper.get('[data-testid="template-history"]').trigger('click')
    await wrapper.get('[data-testid="rollback-1"]').trigger('click')
    await previewSettled()

    expect(calls.rollback).toHaveBeenCalledWith({ uuid: 'template-one', version: 1 })
    expect(wrapper.get('[data-testid="template-advertising-label"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.get('[data-testid="preview-subject"]').text()).toBe('פרסומת: עדכון חדש')
    expect(wrapper.find('[data-testid="template-dirty"]').exists()).toBe(false)
  })
})
