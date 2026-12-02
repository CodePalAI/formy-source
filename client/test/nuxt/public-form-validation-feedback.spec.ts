// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, reactive, ref, Suspense } from 'vue'
import { SubmissionVersionError } from '~/lib/forms/submission-revision.js'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  submit: vi.fn(),
  restart: vi.fn(),
  validationError: vi.fn(),
  remove: vi.fn(),
  reviewAsNewResponse: vi.fn(),
  confirm: vi.fn(),
  alertError: vi.fn(),
  managerOptions: null as null | { validationToast?: { show: (data: unknown) => unknown } },
  renderer: {
    props: ['formManager', 'submissionError', 'submissionErrorAction'],
    emits: ['submit', 'submission-error-action'],
    template: `<div>
      <button @click="$emit('submit')">Submit</button>
      <div v-if="submissionError" data-submission-error>
        <p>{{ submissionError }}</p>
        <button
          v-if="submissionErrorAction"
          data-testid="submission-error-recovery"
          @click="$emit('submission-error-action')"
        >{{ submissionErrorAction }}</button>
      </div>
    </div>`,
  },
}))

const state = reactive({ isProcessing: false })
const pendingSubmission = { versionIssue: ref(null as string | null) }
const canReviewAsNewResponse = computed(() => pendingSubmission.versionIssue.value === 'unconfirmed')
const notifications = new Map<string, string>()

vi.mock('~/lib/forms/composables/useFormManager', () => ({
  useFormManager: (_form: unknown, _mode: unknown, options: typeof mocks.managerOptions) => {
    mocks.managerOptions = options
    return {
      state,
      strategy: ref({ display: {}, admin: {} }),
      structure: ref(null),
      initialize: vi.fn().mockResolvedValue(undefined),
      updateConfig: vi.fn().mockResolvedValue(undefined),
      form: { data: () => ({ name: 'A respondent' }) },
      submittedAnswers: () => ({ name: 'A respondent' }),
      config: ref({
        id: 1,
        definition_revision: 'revision-1',
      }),
      pendingSubmission,
      canReviewAsNewResponse,
      submit: mocks.submit,
      restart: mocks.restart,
      reviewAsNewResponse: mocks.reviewAsNewResponse,
    }
  },
}))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({
    formValidationError: mocks.validationError,
    remove: mocks.remove,
    confirm: mocks.confirm,
    error: mocks.alertError,
  }),
}))

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: ref('he') }),
}))

vi.mock('~/components/open/forms/OpenForm.vue', () => ({
  default: { ...mocks.renderer, name: 'OpenForm' },
}))
vi.mock('~/components/open/forms/OpenFormFocused.vue', () => ({
  default: { ...mocks.renderer, name: 'OpenFormFocused' },
}))

mockNuxtImport('useRoute', () => () => ({
  name: 'forms-slug',
  path: '/forms/validation-feedback',
  fullPath: '/forms/validation-feedback',
  query: {},
}))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: { value: null } }) }))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import OpenCompleteForm from '~/components/open/forms/OpenCompleteForm.vue'

const form = {
  id: 1,
  slug: 'validation-feedback',
  title: 'Validation feedback',
  properties: [],
  presentation_style: 'classic',
}
const validationFailure = {
  response: { status: 422 },
  data: { errors: { name: ['Name is required'] } },
}

const formStubs = {
  VTransition: { template: '<div><slot /></div>' },
  FirstSubmissionModal: true,
  FormSuccessPage: true,
  FormCleanings: true,
  UAlert: true,
}

const mountForm = (presentationStyle = 'classic') => mountSuspended(OpenCompleteForm, {
  attachTo: document.body,
  props: { form: { ...form, presentation_style: presentationStyle } },
  global: { stubs: formStubs },
})

async function submit(wrapper: Awaited<ReturnType<typeof mountForm>>) {
  await wrapper.get('button').trigger('click')
  await flushPromises()
}

beforeEach(() => {
  vi.stubGlobal('useWorkingFormStore', () => ({ setStructureService: () => {} }))
  state.isProcessing = false
  pendingSubmission.versionIssue.value = null
  notifications.clear()
  notifications.set('unrelated', 'An unrelated notification')
  mocks.submit.mockReset().mockRejectedValue(validationFailure)
  mocks.restart.mockReset().mockResolvedValue(undefined)
  mocks.reviewAsNewResponse.mockReset()
  mocks.confirm.mockReset().mockImplementation((_message, callback) => callback())
  mocks.alertError.mockReset()
  let nextId = 0
  mocks.validationError.mockReset().mockImplementation(() => {
    const id = `validation-${++nextId}`
    notifications.set(id, 'Name is required')
    return { id }
  })
  mocks.remove.mockReset().mockImplementation((id: string) => notifications.delete(id))
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('public form validation notifications', () => {
  it('exposes the manager and restart to parent refs during async initialization', async () => {
    const formRef = ref<{
      formManager: { state: typeof state }
      restart: () => Promise<void>
    } | null>(null)
    const host = defineComponent({
      setup: () => () => h(Suspense, null, {
        default: () => h(OpenCompleteForm, { form, ref: formRef }),
      }),
    })
    mount(host, { global: { stubs: formStubs } })
    await flushPromises()

    expect(formRef.value?.formManager.state).toBe(state)
    expect(formRef.value?.restart).toBeTypeOf('function')
  })

  it.each(['classic', 'focused'])('removes stale errors when a %s form is resubmitted successfully', async (style) => {
    const wrapper = await mountForm(style)
    await submit(wrapper)
    expect(mocks.validationError).toHaveBeenCalledWith(validationFailure.data)
    expect(notifications.has('validation-1')).toBe(true)

    mocks.submit.mockResolvedValueOnce({ submission_id: 'saved-response' })
    await submit(wrapper)

    expect(wrapper.emitted('submitted')).toEqual([[true]])
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith('validation-1')
    expect([...notifications.keys()]).toEqual(['unrelated'])
  })

  it('replaces the previous notification instead of stacking every invalid attempt', async () => {
    const wrapper = await mountForm()
    await submit(wrapper)
    await submit(wrapper)
    await submit(wrapper)

    expect([...notifications.keys()]).toEqual(['unrelated', 'validation-3'])
    expect(mocks.remove.mock.calls).toEqual([['validation-1'], ['validation-2']])
  })

  // The manager's page check showed its own toasts, so a failed "next" and a
  // refused submit stacked; on a phone they covered the fields and buttons.
  it('hands its notification slot to the form manager, so a failed step and a refused submit show one', async () => {
    const wrapper = await mountForm()
    mocks.managerOptions?.validationToast?.show({ errors: { name: ['Name is required'] } })
    expect([...notifications.keys()]).toEqual(['unrelated', 'validation-1'])

    await submit(wrapper)

    expect([...notifications.keys()]).toEqual(['unrelated', 'validation-2'])
  })

  it('does not dismiss useful feedback for an attempt rejected by the processing guard', async () => {
    const wrapper = await mountForm()
    await submit(wrapper)
    state.isProcessing = true
    await submit(wrapper)

    expect(mocks.submit).toHaveBeenCalledOnce()
    expect(mocks.remove).not.toHaveBeenCalled()
    expect(notifications.has('validation-1')).toBe(true)
  })

  it.each(['classic', 'focused'])('keeps the pending-response recovery beside the submit error in a %s form', async (style) => {
    pendingSubmission.versionIssue.value = 'unconfirmed'
    mocks.submit.mockRejectedValueOnce(new SubmissionVersionError('submission_save_unconfirmed'))
    const wrapper = await mountForm(style)

    await submit(wrapper)

    expect(wrapper.get('[data-submission-error] p').text()).toBe('forms.response_revision.unconfirmed')
    expect(wrapper.get('[data-testid="submission-error-recovery"]').text())
      .toBe('forms.response_revision.review_new')
    await wrapper.get('[data-testid="submission-error-recovery"]').trigger('click')
    expect(mocks.confirm).toHaveBeenCalledOnce()
    expect(mocks.reviewAsNewResponse).toHaveBeenCalledOnce()
    expect(wrapper.find('[data-submission-error]').exists()).toBe(false)
    expect(mocks.validationError).not.toHaveBeenCalled()
  })

  it('clears only its own notification when the form is unmounted', async () => {
    const wrapper = await mountForm()
    await submit(wrapper)
    wrapper.unmount()

    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith('validation-1')
    expect([...notifications.keys()]).toEqual(['unrelated'])
  })

  it('clears the notification when restarting the form', async () => {
    const wrapper = await mountForm()
    await submit(wrapper)
    await wrapper.vm.restart()

    expect(mocks.restart).toHaveBeenCalledOnce()
    expect([...notifications.keys()]).toEqual(['unrelated'])
  })

  it('clears errors from another form but retains them for a same-form metadata refresh', async () => {
    const wrapper = await mountForm()
    await submit(wrapper)
    await wrapper.setProps({ form: { ...form, title: 'Updated title' } })
    expect(mocks.remove).not.toHaveBeenCalled()

    await wrapper.setProps({ form: { ...form, id: 2, slug: 'another-form' } })
    expect([...notifications.keys()]).toEqual(['unrelated'])
  })
})
