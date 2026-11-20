// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { computed, reactive, ref } from 'vue'

/**
 * The cleanings notice tells a form's owner what their plan took off the
 * form. It is a lazy part of the public form, so rendering it costs files: it
 * used to be rendered for every respondent, where it showed nothing (only the
 * owner's copy of a form carries `cleanings`) yet still fetched four files on
 * the first load, each one more request a lossy network can drop
 * (FORMY-PHP-35). It is rendered only when there is something to show.
 */

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  renderer: {
    props: ['formManager'],
    template: '<div><slot name="cleanings" /></div>',
  },
}))

const strategy = ref({ display: { showFormCleanings: true }, admin: {}, validation: { performActualSubmission: true } })

vi.mock('~/lib/forms/composables/useFormManager', () => ({
  useFormManager: () => ({
    state: reactive({ isProcessing: false, isSubmitted: false }),
    strategy,
    structure: ref(null),
    initialize: vi.fn().mockResolvedValue(undefined),
    updateConfig: vi.fn().mockResolvedValue(undefined),
    form: { data: () => ({}) },
    submittedAnswers: () => ({}),
    config: ref({ id: 1, properties: [] }),
    pendingSubmission: { versionIssue: ref(null), responseIssue: ref(null), retriesBySendKey: ref(false) },
    canReviewAsNewResponse: computed(() => false),
    submit: vi.fn(),
    restart: vi.fn(),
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
vi.mock('~/components/pages/forms/show/FormCleanings.vue', () => ({
  __esModule: true,
  default: { name: 'FormCleanings', props: ['form'], template: '<div data-testid="form-cleanings" />' },
}))

mockNuxtImport('useRoute', () => () => ({ name: 'forms-slug', path: '/forms/workshop', fullPath: '/forms/workshop', query: {} }))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: { value: null } }) }))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import OpenCompleteForm from '~/components/open/forms/OpenCompleteForm.vue'

async function mountForm(extra: Record<string, unknown> = {}) {
  const wrapper = await mountSuspended(OpenCompleteForm, {
    props: {
      form: {
        id: 1,
        slug: 'workshop',
        title: 'סדנה',
        properties: [{ id: 'name', type: 'text' }],
        presentation_style: 'classic',
        ...extra,
      },
    },
    global: {
      stubs: {
        VTransition: { template: '<div><slot /></div>' },
        FirstSubmissionModal: true,
        FormSuccessPage: true,
        FormMadeWithInvite: true,
        EvidenceCopyPanel: true,
        UAlert: true,
      },
    },
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  vi.stubGlobal('useWorkingFormStore', () => ({ setStructureService: () => {} }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  strategy.value = { ...strategy.value, display: { showFormCleanings: true } }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the cleanings notice on a public form', () => {
  it('shows the owner what their plan took off the form', async () => {
    const wrapper = await mountForm({ cleanings: { form: ['Custom domain is not available on your plan.'] } })

    expect(wrapper.find('[data-testid="form-cleanings"]').exists()).toBe(true)
  })

  it('is not rendered, nor fetched, for a respondent, whose copy of the form has no cleanings', async () => {
    const wrapper = await mountForm()

    expect(wrapper.find('[data-testid="form-cleanings"]').exists()).toBe(false)
  })

  it('is not rendered when nothing was taken off the form', async () => {
    for (const cleanings of [[], {}, { form: [] }, { Name: [null, ''] }]) {
      const wrapper = await mountForm({ cleanings })

      expect(wrapper.find('[data-testid="form-cleanings"]').exists()).toBe(false)
      wrapper.unmount()
    }
  })

  it('is not rendered where the form shows no cleanings at all', async () => {
    strategy.value = { ...strategy.value, display: { showFormCleanings: false } }
    const wrapper = await mountForm({ cleanings: { form: ['Custom domain is not available on your plan.'] } })

    expect(wrapper.find('[data-testid="form-cleanings"]').exists()).toBe(false)
  })
})
