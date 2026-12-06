// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { nextTick, reactive, ref } from 'vue'
import { useForm } from '~/composables/useForm'
import { attachSubmissionVersion } from '~/lib/forms/submission-revision.js'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  validationError: vi.fn(),
  remove: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  focusInvalid: vi.fn(),
}))
const { replaceRoute } = vi.hoisted(() => ({ replaceRoute: vi.fn() }))
const pending = ref(false)
const managerStates: Array<{ isProcessing: boolean; isUploading: boolean }> = []
const notifications = new Set<string>()

// The viewer mirrors the open response into ?view=. A real navigation runs the
// app's route middleware and loads the page, which can outlast this file under
// load; it then finishes after teardown ("history is not defined" in
// vue-router's finalizeNavigation) and fails the run after every test passed.
// The stand-in is not `mocks.replaceRoute`: the code mockNuxtImport generates
// declares its own `mocks`, which shadows this file's inside the factory, so
// the router's `replace` came out undefined.
mockNuxtImport('useRouter', () => () => ({ replace: replaceRoute }))
vi.mock('~/composables/query/forms/useFormSubmissions', () => ({
  useFormSubmissions: () => ({
    updateSubmission: () => ({ mutateAsync: mocks.update, isPending: pending }),
  }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({
    formValidationError: mocks.validationError,
    remove: mocks.remove,
    success: mocks.success,
    error: mocks.error,
  }),
}))
vi.mock('~/composables/useSubmissionPdf', () => ({
  useSubmissionPdf: () => ({ download: vi.fn(), isPending: () => false }),
}))
// The modal's export and edit affordances are plan-gated, so setup now reads
// the current workspace. These cases are about validation feedback, not plans.
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref(null) }),
}))
vi.mock('~/lib/forms/focusFirstInvalidField.js', () => ({
  focusFirstInvalidField: mocks.focusInvalid,
}))
vi.mock('~/lib/forms/composables/useFormManager', () => ({
  useFormManager: () => {
    const form = reactive(useForm({ name: 'Original name' }))
    const state = reactive({ isProcessing: false, isUploading: false })
    managerStates.push(state)
    return {
      form,
      state,
      config: ref(null),
      initialize: vi.fn().mockImplementation(({ defaultData }) => {
        form.update(defaultData)
        return Promise.resolve()
      }),
    }
  },
}))
vi.mock('~/components/open/forms/OpenForm.vue', () => ({
  default: {
    name: 'OpenForm',
    props: ['formManager'],
    emits: ['submit'],
    template: `<div class="form-group">
      <input v-model="formManager.form.name" :aria-invalid="formManager.form.errors.has('name') || undefined" />
      <slot name="submit-btn" :loading="formManager.state.isProcessing || formManager.state.isUploading" />
    </div>`,
  },
}))
vi.mock('~/components/signing/SigningTimeline.vue', () => ({
  default: { template: '<div />' },
}))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import EditSubmissionModal from '~/components/open/components/EditSubmissionModal.vue'
// @ts-expect-error SFC imports do not carry TypeScript declarations.
import ViewSubmissionModal from '~/components/open/components/ViewSubmissionModal.vue'

const form = {
  id: 42,
  definition_revision: 1,
  slug: 'feedback',
  properties: [{ id: 'name', name: 'Name', type: 'text', required: true }],
  editable_submissions: true,
  share_url: 'https://example.test/forms/feedback',
}
const submission = attachSubmissionVersion({ id: 7, name: 'Original name', submission_id: 'public-response' }, {
  id: 7, form_id: 42, form_revision: 1, submission_revision: 1, etag: '"submission-42-7-v1"',
})
const validationFailure = {
  response: { status: 422 },
  data: { errors: { name: ['Name is required'] } },
}
const dialogStub = {
  props: ['title', 'description', 'open', 'close'],
  emits: ['update:open'],
  template: `<section v-if="open" role="dialog">
    <header><slot name="header">
      <h2>{{ title }}</h2><slot name="description">{{ description }}</slot><slot name="actions" />
    </slot></header>
    <slot name="body" />
    <slot name="footer" />
  </section>`,
}
const stubs = {
  UModal: {
    ...dialogStub,
    name: 'UModal',
  },
  USlideover: {
    ...dialogStub,
    name: 'USlideover',
  },
  FormExportModal: {
    name: 'FormExportModal',
    props: ['form', 'submission', 'totalCount', 'filteredCount'],
    template: '<button data-testid="submission-export-chooser">Export</button>',
  },
  UFormField: {
    props: ['label'],
    template: '<label>{{ label }}<slot /></label>',
  },
  UInput: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<div><input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /><slot name="trailing" /></div>',
  },
  UButton: {
    props: ['label', 'loading', 'disabled'],
    emits: ['click'],
    template: `<button :disabled="disabled || loading" @click="$emit('click', $event)">
      {{ label }}<slot />
    </button>`,
  },
}
const globals = {
  stubs,
  mocks: { $t: (key: string) => key },
}

async function mountEditor() {
  const wrapper = mount(EditSubmissionModal, {
    attachTo: document.body,
    props: { form, submission, show: false },
    global: globals,
  })
  await wrapper.setProps({ show: true })
  await flushPromises()
  return wrapper
}

async function save(wrapper: Awaited<ReturnType<typeof mountEditor>>) {
  const button = wrapper.findAll('button').find(button => button.text() === 'forms.edit_submission_modal.submit')
  if (!button) throw new Error('The edit modal did not render its save button')
  await button.trigger('click')
  await flushPromises()
}

beforeEach(() => {
  vi.stubGlobal('useClipboard', () => ({ copy: vi.fn() }))
  vi.stubGlobal('defineShortcuts', () => {})
  pending.value = false
  managerStates.splice(0)
  notifications.clear()
  notifications.add('unrelated')
  mocks.update.mockReset().mockRejectedValue(validationFailure)
  let nextId = 0
  mocks.validationError.mockReset().mockImplementation(() => {
    const id = `validation-${++nextId}`
    notifications.add(id)
    return { id }
  })
  mocks.remove.mockReset().mockImplementation((id: string) => notifications.delete(id))
  mocks.success.mockReset()
  mocks.error.mockReset()
  mocks.focusInvalid.mockReset()
  replaceRoute.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('response modal titles', () => {
  it('uses the native edit dialog title without replacing its accessible header', async () => {
    const wrapper = await mountEditor()
    expect(wrapper.getComponent({ name: 'UModal' }).props('title')).toBe('forms.edit_submission_modal.title')
    expect(wrapper.get('h2').text()).toBe('forms.edit_submission_modal.title')
    const copy = wrapper.findAll('button').find(button => button.text().includes('forms.edit_submission_modal.copy_link'))
    expect(copy?.attributes('aria-label')).toBe('forms.edit_submission_modal.copy_link')
  })

  it('keeps the viewer title, timestamp and response export action in the native header slots', async () => {
    const wrapper = mount(ViewSubmissionModal, {
      props: {
        form,
        show: false,
        submissionId: 7,
        data: [{ ...submission, created_at: '2026-09-01 09:00:00' }],
      },
      global: globals,
    })
    await wrapper.setProps({ show: true })
    await nextTick()
    expect(wrapper.getComponent({ name: 'USlideover' }).props('title')).toBe('forms.submissions.view_title')
    expect(wrapper.get('h2').text()).toBe('forms.submissions.view_title')
    expect(wrapper.get('span[dir="auto"]').text()).not.toBe('')
    const exportChooser = wrapper.getComponent({ name: 'FormExportModal' })
    expect(exportChooser.props('submission')).toMatchObject({ id: 7 })
    expect(exportChooser.props('totalCount')).toBe(1)
    expect(exportChooser.props('filteredCount')).toBe(1)
    expect(wrapper.get('header [data-testid="submission-export-chooser"]').exists()).toBe(true)
    expect(replaceRoute).toHaveBeenCalledExactlyOnceWith({ query: expect.objectContaining({ view: 7 }) })
  })
})

describe('response edit validation feedback', () => {
  it.each(['isProcessing', 'isUploading'] as const)('blocks saves while the renderer reports %s', async (key) => {
    const wrapper = await mountEditor()
    managerStates[0][key] = true
    await nextTick()
    const button = wrapper.findAll('button').find(button => button.text() === 'forms.edit_submission_modal.submit')
    expect(button?.attributes('disabled')).toBeDefined()

    wrapper.getComponent({ name: 'OpenForm' }).vm.$emit('submit')
    await flushPromises()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('does not start a second save while the mutation is pending', async () => {
    const wrapper = await mountEditor()
    pending.value = true
    wrapper.getComponent({ name: 'OpenForm' }).vm.$emit('submit')
    await flushPromises()

    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('dismisses only its old validation notification on a corrected save', async () => {
    const wrapper = await mountEditor()
    await save(wrapper)
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
    expect(notifications.has('validation-1')).toBe(true)
    mocks.update.mockResolvedValueOnce({ message: 'Updated' })
    await save(wrapper)

    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(wrapper.get('input').attributes('aria-invalid')).toBeUndefined()
    expect([...notifications]).toEqual(['unrelated'])
    expect(mocks.success).toHaveBeenCalledExactlyOnceWith('Updated')
  })

  it('replaces validation feedback between failed attempts', async () => {
    const wrapper = await mountEditor()
    await save(wrapper)
    await save(wrapper)

    expect([...notifications]).toEqual(['unrelated', 'validation-2'])
  })

  it('dismisses the notification when the modal closes', async () => {
    const wrapper = await mountEditor()
    await save(wrapper)
    await wrapper.setProps({ show: false })

    expect([...notifications]).toEqual(['unrelated'])
  })

  it('dismisses the notification when the edited response changes', async () => {
    const wrapper = await mountEditor()
    await save(wrapper)
    await wrapper.setProps({ submission: { ...submission, name: 'Refreshed name' } })
    expect(notifications.has('validation-1')).toBe(true)
    await wrapper.setProps({ submission: { ...submission, id: 8 } })

    expect([...notifications]).toEqual(['unrelated'])
  })

  it('dismisses the notification when its component is unmounted', async () => {
    const wrapper = await mountEditor()
    await save(wrapper)
    wrapper.unmount()

    expect([...notifications]).toEqual(['unrelated'])
  })

  it.each([412, 500])('preserves local work and blocks retry after status %s', async status => {
    mocks.update.mockRejectedValueOnce({ response: { status } })
    const wrapper = await mountEditor()
    await wrapper.get('input').setValue('Keep this local answer')
    await save(wrapper)
    await save(wrapper)
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('Keep this local answer')
    expect(wrapper.emitted('close')).toBeUndefined()
  })
})
