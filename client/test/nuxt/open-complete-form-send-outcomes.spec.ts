// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { computed, reactive, ref } from 'vue'

/**
 * What a respondent is told when a public send is repeated under its send key
 * (docs/development/submission-revisions.mdx, "Repeated sends"), and when the
 * load balancer answers for a re-seal's maintenance. How the send itself is
 * repeated is covered in form-manager-repeated-send.spec.ts; here the form
 * manager is a stand-in and only the page's answer to each outcome is read.
 */

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  submit: vi.fn(),
  renderer: {
    props: ['formManager', 'submissionError', 'submissionErrorAction'],
    emits: ['submit'],
    template: `<div>
      <div v-if="formManager.state.isSubmitted" data-testid="after-submit"><slot name="after-submit" /></div>
      <template v-else>
        <p v-if="submissionError" data-testid="submission-error">{{ submissionError }}</p>
        <button data-testid="send" @click="$emit('submit')">Send</button>
      </template>
    </div>`,
  },
}))

const state = reactive({ isProcessing: false, isSubmitted: false })
const strategy = ref({ display: {}, admin: {}, validation: { performActualSubmission: true } })
const retriesBySendKey = ref(false)
const answers = { name: 'דנה' }

const form = {
  id: 1,
  slug: 'workshop',
  title: 'סדנה',
  properties: [{ id: 'name', type: 'text' }],
  presentation_style: 'classic',
}

vi.mock('~/lib/forms/composables/useFormManager', () => ({
  useFormManager: () => ({
    state,
    strategy,
    structure: ref(null),
    initialize: vi.fn().mockResolvedValue(undefined),
    updateConfig: vi.fn().mockResolvedValue(undefined),
    form: { data: () => answers },
    submittedAnswers: () => answers,
    config: ref({ id: 1, definition_revision: 'revision-1', properties: form.properties }),
    pendingSubmission: { versionIssue: ref(null), responseIssue: ref(null), retriesBySendKey },
    canReviewAsNewResponse: computed(() => false),
    submit: mocks.submit,
    restart: vi.fn(async () => {
      state.isSubmitted = false
    }),
    reviewAsNewResponse: vi.fn(),
    completePaidSubmission: vi.fn(),
  }),
}))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ formValidationError: vi.fn(() => ({ id: 'x' })), remove: vi.fn(), confirm: vi.fn(), error: vi.fn() }),
}))

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: ref('he') }),
}))

vi.mock('~/components/open/forms/OpenForm.vue', () => ({ default: { ...mocks.renderer, name: 'OpenForm' } }))
vi.mock('~/components/open/forms/OpenFormFocused.vue', () => ({ default: { ...mocks.renderer, name: 'OpenFormFocused' } }))

mockNuxtImport('useRoute', () => () => ({
  name: 'forms-slug',
  path: `/forms/${form.slug}`,
  fullPath: `/forms/${form.slug}`,
  query: {},
}))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: { value: null } }) }))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import OpenCompleteForm from '~/components/open/forms/OpenCompleteForm.vue'

function mountForm() {
  return mountSuspended(OpenCompleteForm, {
    attachTo: document.body,
    props: { form },
    global: {
      stubs: {
        VTransition: { template: '<div><slot /></div>' },
        FirstSubmissionModal: true,
        FormSuccessPage: { name: 'FormSuccessPage', template: '<div data-testid="success-page" />' },
        FormCleanings: true,
        FormMadeWithInvite: true,
        EvidenceCopyPanel: true,
        UAlert: true,
        UButton: {
          name: 'UButton',
          inheritAttrs: false,
          emits: ['click'],
          template: '<button type="button" v-bind="$attrs" @click="$emit(\'click\', $event)"><slot /></button>',
        },
      },
    },
  })
}

type Wrapper = Awaited<ReturnType<typeof mountForm>>

async function send(wrapper: Wrapper) {
  await wrapper.get('[data-testid="send"]').trigger('click')
  await flushPromises()
}

function failWith(error: unknown) {
  mocks.submit.mockImplementation(async () => {
    throw error
  })
}

function noResponse() {
  return Object.assign(new Error('[POST] "/forms/workshop/answer": <no response> Failed to fetch'), { name: 'FetchError' })
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('useWorkingFormStore', () => ({ setStructureService: () => {} }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  state.isProcessing = false
  state.isSubmitted = false
  retriesBySendKey.value = false
  mocks.submit.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a send whose earlier try had already arrived', () => {
  it('says the response arrived once and was not sent again', async () => {
    mocks.submit.mockImplementation(async () => {
      state.isSubmitted = true
      return { submission_id: 'resp-1', send_kept: true }
    })

    const wrapper = await mountForm()
    await send(wrapper)

    expect(wrapper.get('[data-testid="send-kept"]').text()).toBe('forms.send_kept')
    expect(wrapper.find('[data-testid="success-page"]').exists()).toBe(true)
    expect(wrapper.emitted('submitted')).toEqual([[true]])
  })

  it('says nothing of the kind after an ordinary send', async () => {
    mocks.submit.mockImplementation(async () => {
      state.isSubmitted = true
      return { submission_id: 'resp-1' }
    })

    const wrapper = await mountForm()
    await send(wrapper)

    expect(wrapper.find('[data-testid="send-kept"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="success-page"]').exists()).toBe(true)
  })
})

describe('a send that got no reply', () => {
  it('tells the respondent that sending again cannot send it twice, when the send is keyed', async () => {
    retriesBySendKey.value = true
    failWith(noResponse())

    const wrapper = await mountForm()
    await send(wrapper)

    expect(wrapper.get('[data-testid="submission-error"]').text()).toBe('forms.send_connection_error')
  })

  it('names only the connection when nothing keys the send', async () => {
    failWith(noResponse())

    const wrapper = await mountForm()
    await send(wrapper)

    expect(wrapper.get('[data-testid="submission-error"]').text()).toBe('forms.connection_error')
  })
})

describe('a send that meets a re-seal’s maintenance', () => {
  it('says Formy is being updated and holds the next send for the wait it asked for', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    failWith(Object.assign(new Error('[POST] "/forms/workshop/answer": 503 Service Unavailable'), {
      name: 'FetchError',
      statusCode: 503,
      data: { code: 'maintenance', retry_after: 30, message: 'Formy is being updated.' },
    }))

    const wrapper = await mountForm()
    await send(wrapper)

    expect(wrapper.get('[data-testid="submission-error"]').text()).toBe('forms.maintenance.submit_paused')
    expect(state.isSubmitted).toBe(false)

    mocks.submit.mockClear()
    await send(wrapper)
    expect(mocks.submit).not.toHaveBeenCalled()

    vi.advanceTimersByTime(31_000)
    await flushPromises()
    mocks.submit.mockImplementation(async () => {
      state.isSubmitted = true
      return { submission_id: 'resp-1' }
    })
    await send(wrapper)
    expect(mocks.submit).toHaveBeenCalledOnce()
  })
})
