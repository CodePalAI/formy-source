// @vitest-environment nuxt
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useWorkingFormStore } from '~/stores/working_form'

/**
 * The journey a new account actually takes: land on the chooser, pick a way in,
 * answer at most one more question, and arrive in an editor.
 *
 * Asserted against the working form the editor is handed rather than against
 * the URL, because the URL was right the whole time the flow was wrong.
 */

const state = vi.hoisted(() => ({
  user: {
    value: null as null | Record<string, unknown>,
  },
  route: {
    name: 'forms-create',
    params: {} as Record<string, string>,
    query: {} as Record<string, string>,
    fullPath: '/forms/create',
  },
  confettiPlay: vi.fn(),
  confettiStop: vi.fn(),
  acknowledge: vi.fn(),
  push: vi.fn(),
  reducedMotion: false,
}))

mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useRouter', () => () => ({
  push: state.push,
  replace: state.push,
  options: { history: { state: {} } },
}))
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useAmplitude', () => () => ({ logEvent: vi.fn() }))
mockNuxtImport('useAuth', () => () => ({
  user: () => ({ data: state.user, refetch: vi.fn() }),
  acknowledgeCreationWelcome: () => ({ mutate: state.acknowledge }),
}))
mockNuxtImport('useConfetti', () => () => ({ play: state.confettiPlay, stop: state.confettiStop }))
// Held here rather than in the hoisted block so it is a real ref: the point of
// the flag in these tests is that it *changes* after the screen is up, and a
// plain value would let the page miss the change the assertions depend on.
const aiFeatureFlag = ref(true)
mockNuxtImport('useFeatureFlagRef', () => (flag: string, fallback: unknown) => (
  flag === 'ai_features' ? aiFeatureFlag : ref(fallback)
))
mockNuxtImport('useCurrentWorkspace', () => () => ({
  current: ref({ id: 7, features: { ai_generation: true } }),
  isLoading: ref(false),
}))
mockNuxtImport('useWorkspaces', () => () => ({ invalidateAll: vi.fn() }))
mockNuxtImport('useForms', () => () => ({
  detail: () => ({ data: ref(null), isLoading: ref(false), error: ref(null) }),
}))
mockNuxtImport('useTemplates', () => () => ({
  detail: () => ({ data: ref(null), error: ref(null), isSuccess: ref(true), isFetching: ref(false) }),
}))
vi.mock('@tanstack/vue-query', async (importOriginal) => ({
  ...await importOriginal<object>(),
  useQueryClient: () => ({ setQueryData: vi.fn() }),
}))
vi.mock('~/components/open/forms/components/FormEditor.vue', () => ({
  __esModule: true,
  default: { name: 'FormEditor', template: '<div data-editor />' },
}))

import CreatePage from '~/pages/forms/create/index.vue'
import { AI_GENERATION_RESUME_KEY, rememberAiGeneration } from '~/lib/forms/ai-generation-resume'

const globalOptions = {
  stubs: {
    NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
    Icon: true, UIcon: true, Loader: true, UAlert: true, USkeleton: true,
    AiClarificationReview: true, CreateFormAiComposer: true, CreateFormStartWorkspace: true,
    FormImportModal: {
      props: ['modelValue'],
      template: '<div v-if="modelValue" data-import-modal />',
    },
    UButton: {
      props: ['label', 'disabled'],
      emits: ['click'],
      template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>',
    },
  },
  mocks: { $t: (key: string) => key },
}

function mountCreatePage() {
  return mount(CreatePage, { global: globalOptions, attachTo: document.body })
}

function workingForm() {
  return useWorkingFormStore().content
}

beforeEach(() => {
  vi.clearAllMocks()
  setActivePinia(createPinia())
  vi.stubGlobal('useWorkingFormStore', useWorkingFormStore)
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('useAppStore', () => ({ quickRegisterModal: false }))
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? state.reducedMotion : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
    onchange: null,
  }))
  state.reducedMotion = false
  aiFeatureFlag.value = true
  state.route = reactive({ name: 'forms-create', params: {}, query: {}, fullPath: '/forms/create' })
  // Navigation is how every wizard step commits itself, so the double has to
  // actually move the URL — a `push` that resolves without changing anything
  // would let a step pass while the page it left behind is still on screen.
  state.push.mockImplementation((target: { query?: Record<string, string> }) => {
    state.route.query = { ...(target?.query ?? {}) }
    return Promise.resolve()
  })
  // The greeting waits for the server to say who won the claim.
  state.acknowledge.mockImplementation((
    _payload: unknown,
    options?: { onSuccess?: (result: { welcomed: boolean }) => void },
  ) => options?.onSuccess?.({ welcomed: true }))
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0)
    return 0
  })
  state.user.value = {
    id: 42,
    email: 'dana@example.test',
    email_verified_at: '2024-01-01T00:00:00Z',
    creation_welcome_seen_at: '2024-01-01T00:00:00Z',
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('creation wizard journey', () => {
  it('opens on the chooser rather than on any one way of starting', async () => {
    const wrapper = mountCreatePage()
    await flushPromises()

    expect(wrapper.find('[data-testid="create-method-ai"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="create-method-blank"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="create-method-predefined"]').exists()).toBe(true)
    // The two heavier detours stay off the main row: they lead somewhere else
    // rather than being a third and fourth thing to weigh up.
    expect(wrapper.find('[data-testid="create-method-templates"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="create-method-import"]').exists()).toBe(true)
    // One question at a time: the filling experience is not also on this screen.
    expect(wrapper.find('[data-testid="experience-choice-classic"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('opens a blank form straight in the editor, filled one page at a time', async () => {
    const wrapper = mountCreatePage()
    await flushPromises()

    await wrapper.get('[data-testid="create-method-blank"]').trigger('click')
    await flushPromises()

    // No question about the filling experience first: it can be changed in
    // the editor at any time, so asking up front only cost a decision.
    expect(wrapper.find('[data-testid="experience-choice-focused"]').exists()).toBe(false)
    expect(wrapper.find('[data-editor]').exists()).toBe(true)
    const form = workingForm()
    expect(form.presentation_style).toBe('classic')
    expect(form.properties).toEqual([])
    wrapper.unmount()
  })

  /**
   * The caret is spent once, and it used to be spent into a wall.
   *
   * `navigateStart` marks the page `inert` while the route settles, and the
   * phase changes before that attribute comes off — so the focus call landed
   * inside an inert subtree, where `focus()` does nothing at all and nothing
   * retries. Every step change left the caret on `<body>`, which is precisely
   * what moving it is supposed to prevent. Asserted as "never asked while
   * inert" rather than as a final `activeElement`, because the test DOM does
   * not enforce inert and would have called the broken version passing.
   */
  it('does not spend the caret while the page is still inert', async () => {
    const wrapper = mountCreatePage()
    await flushPromises()

    const inertWhenAsked: boolean[] = []
    const realFocus = HTMLElement.prototype.focus
    const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
      this: HTMLElement,
      ...args: unknown[]
    ) {
      if (this.tagName === 'H1') inertWhenAsked.push(Boolean(this.closest('[inert]')))
      return realFocus.apply(this, args as [])
    })

    // Away to the AI composer and back to the chooser: the return is the step
    // change that has to hand the caret back.
    await wrapper.get('[data-testid="create-method-ai"]').trigger('click')
    await flushPromises()
    wrapper.getComponent({ name: 'CreateFormAiComposer' }).vm.$emit('choose-another')
    await flushPromises()

    focusSpy.mockRestore()

    expect(inertWhenAsked).not.toContain(true)
    expect(inertWhenAsked).toContain(false)
    wrapper.unmount()
  })

  it('does not ask the pre-defined path a question it has already answered', async () => {
    const wrapper = mountCreatePage()
    await flushPromises()

    await wrapper.get('[data-testid="create-method-predefined"]').trigger('click')
    await flushPromises()

    // Straight to the editor: an authored form already knows how it is filled.
    expect(wrapper.find('[data-testid="experience-choice-classic"]').exists()).toBe(false)
    expect(wrapper.find('[data-editor]').exists()).toBe(true)
    expect(workingForm().properties.length).toBeGreaterThan(0)
    wrapper.unmount()
  })

  it('keeps importing an overlay on the chooser rather than a step of its own', async () => {
    const wrapper = mountCreatePage()
    await flushPromises()

    await wrapper.get('[data-testid="create-method-import"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-import-modal]').exists()).toBe(true)
    // Still on the chooser underneath, so closing the importer is not a dead end.
    expect(wrapper.find('[data-testid="create-method-ai"]').exists()).toBe(true)
    wrapper.unmount()
  })

  /**
   * One click, not two. Every row used to be a radio settled by a primary
   * button underneath, which charged two clicks for a question with one answer
   * — and put two interaction models on one screen, since the rows below the
   * list have always acted immediately.
   */
  it('opens the chosen path on the first click, with nothing to confirm', async () => {
    const wrapper = mountCreatePage()
    await flushPromises()

    expect(wrapper.find('[data-testid="wizard-continue"]').exists()).toBe(false)
    // Not radios either: in a radio group the arrow keys change the selection,
    // so a group that acted on change would carry a keyboard user off the
    // screen for pressing the key that only looks at the next option.
    expect(wrapper.findAll('input[type="radio"]')).toHaveLength(0)

    await wrapper.get('[data-testid="create-method-blank"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-editor]').exists()).toBe(true)
    wrapper.unmount()
  })

  /**
   * The AI feature flag arrives after the screen is already usable, and the row
   * it decides now acts on contact rather than merely selecting. Held shut
   * until the answer lands, so the flag cannot turn a press into a generation
   * the deployment cannot run.
   */
  it('holds the AI row shut until the flag says it can run', async () => {
    aiFeatureFlag.value = false

    const wrapper = mountCreatePage()
    await flushPromises()

    const ai = () => wrapper.get('[data-testid="create-method-ai"]').element as HTMLButtonElement
    expect(ai().disabled).toBe(true)

    aiFeatureFlag.value = true
    await flushPromises()

    expect(ai().disabled).toBe(false)
    wrapper.unmount()
  })
})

describe('creation first visit', () => {
  beforeEach(() => {
    state.user.value = {
      id: 42,
      email: 'dana@example.test',
      email_verified_at: '2024-01-01T00:00:00Z',
      creation_welcome_seen_at: null,
    }
  })

  it('greets a brand new account once and records that it did', async () => {
    const wrapper = mountCreatePage()
    await flushPromises()

    expect(wrapper.find('[data-testid="create-welcome-greeting"]').exists()).toBe(true)
    // A quiet hello: the confetti burst that used to come with it was too much.
    expect(state.confettiPlay).not.toHaveBeenCalled()
    // Recorded on the account, not in this tab: the second device is still the
    // same person, and being congratulated on signing up twice is a small
    // insult.
    expect(state.acknowledge).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('does not greet an account that has been here before', async () => {
    state.user.value = {
      id: 42,
      email: 'dana@example.test',
      email_verified_at: '2024-01-01T00:00:00Z',
      creation_welcome_seen_at: '2024-05-05T09:00:00Z',
    }
    const wrapper = mountCreatePage()
    await flushPromises()

    expect(wrapper.find('[data-testid="create-welcome-greeting"]').exists()).toBe(false)
    expect(state.confettiPlay).not.toHaveBeenCalled()
    expect(state.acknowledge).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})

describe('creation verification', () => {
  it('leaves an unverified address to the publish step instead of every creation screen', async () => {
    state.user.value = {
      id: 42,
      email: 'dana@example.test',
      email_verified_at: null,
      creation_welcome_seen_at: '2024-01-01T00:00:00Z',
    }
    const wrapper = mountCreatePage()
    await flushPromises()

    // The editor asks for a code where publish is pressed. Announcing that
    // step on each creation screen put a warning above the one question these
    // screens ask.
    expect(wrapper.text()).not.toContain('dana@example.test')

    await wrapper.get('[data-testid="create-method-blank"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).not.toContain('dana@example.test')
    wrapper.unmount()
  })
})

describe('creation AI hand-off', () => {
  /**
   * A generation the server finished is kept for this tab until the form it
   * built is in the editor. The review in between holds the result in memory
   * only, so a phone that reloads the page there must still find the run.
   */
  it('keeps a generated form recoverable through the review, and lets go once it is in the editor', async () => {
    window.sessionStorage.clear()
    state.route.query = { base: 'ai' }
    rememberAiGeneration({ completionId: 77, workspaceId: 7, prompt: 'טופס הרשמה לחוג', now: Date.now() })
    const wrapper = mountCreatePage()
    await flushPromises()

    const structure = {
      title: 'Generated',
      properties: [],
      clarifications: [{ id: 'audience', question: 'Who fills it in?', options: [] }],
    }
    wrapper.getComponent({ name: 'CreateFormAiComposer' }).vm.$emit('generated', {
      structure,
      completionId: 77,
      presentationStyle: 'classic',
      mode: 'interactive',
    })
    await flushPromises()

    expect(wrapper.findComponent({ name: 'AiClarificationReview' }).exists()).toBe(true)
    expect(window.sessionStorage.getItem(AI_GENERATION_RESUME_KEY)).not.toBeNull()

    wrapper.getComponent({ name: 'AiClarificationReview' }).vm.$emit('done', { structure })
    await flushPromises()

    expect(wrapper.find('[data-editor]').exists()).toBe(true)
    expect(workingForm()?.title).toBe('Generated')
    expect(window.sessionStorage.getItem(AI_GENERATION_RESUME_KEY)).toBeNull()
    wrapper.unmount()
  })
})
