// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'

const startGeneration = vi.fn()
const resumeGeneration = vi.fn()
const cancelGeneration = vi.fn()
const openUserSettings = vi.fn()
const { routeQuery, logEvent } = vi.hoisted(() => ({
  routeQuery: {} as Record<string, unknown>,
  logEvent: vi.fn(),
}))
mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
mockNuxtImport('useAmplitude', () => () => ({ logEvent }))

const isRunning = ref(false)
const elapsedSeconds = ref(0)
// True once the server has taken the job. It is what tells the composer that
// the staged files are spent - the worker deletes them whether it succeeds or
// not - so a refusal before dispatch must leave it false.
const wasAccepted = ref(false)
const rememberMode = vi.fn()

vi.mock('~/composables/forms/useAiModePreference', () => ({
  AI_MODE_INTERACTIVE: 'interactive',
  AI_MODE_AUTOMATIC: 'automatic',
  useAiModePreference: () => ({
    rememberMode,
    // Interactive whatever is in storage: automatic has to be chosen, never
    // inherited from a session the author does not remember.
    getInitialMode: () => 'interactive',
    AI_MODE_INTERACTIVE: 'interactive',
    AI_MODE_AUTOMATIC: 'automatic',
  }),
}))

vi.mock('~/composables/forms/useAiGenerationJob', () => ({
  useAiGenerationJob: () => ({
    status: ref('idle'),
    elapsedSeconds,
    error: ref(null),
    wasAccepted,
    isRunning,
    start: startGeneration,
    resume: resumeGeneration,
    cancel: cancelGeneration,
  }),
}))

vi.mock('~/composables/usePlanLimitUpgrade', () => ({
  handlePlanLimitError: vi.fn(() => false),
  openPlanLimitUpgrade: vi.fn(),
}))

vi.mock('~/composables/useAppModals', () => ({
  useAppModals: () => ({ openUserSettings }),
}))

const quota = ref<{ limit: number, used: number, target_plan?: string } | null>(null)
const remaining = ref(0)
const isExhausted = ref(false)
const aiLimits = ref<Record<string, unknown> | null>(null)

vi.mock('~/composables/forms/useAiQuota', () => ({
  useAiQuota: () => ({
    quota,
    limits: aiLimits,
    remaining,
    isExhausted,
    refresh: vi.fn(() => Promise.resolve(null)),
  }),
}))

const uploadAttachment = vi.fn()

vi.mock('~/api/forms', () => ({
  formsApi: {
    ai: {
      uploadAttachment: (...args: unknown[]) => uploadAttachment(...args),
    },
  },
}))

const workspace = ref<{ id?: number, features: { ai_generation: boolean } }>({ features: { ai_generation: true } })
const isWorkspaceLoading = ref(false)
const refetchWorkspace = vi.fn()

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({
    current: workspace,
    isLoading: isWorkspaceLoading,
    refetch: refetchWorkspace,
  }),
}))

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  locale: ref('he'),
  t: (key: string) => key,
})
;(globalThis as unknown as Record<string, unknown>).useAppDirection = () => ({
  isRtl: ref(true),
})
;(globalThis as unknown as Record<string, unknown>).useCurrentWorkspace = () => ({
  current: workspace,
  isLoading: isWorkspaceLoading,
  refetch: refetchWorkspace,
})
;(globalThis as unknown as Record<string, unknown>).useAmplitude = () => ({ logEvent })

import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { useAiPromptLimits } from '~/composables/forms/useAiPromptLimits'
import {
  AI_GENERATION_RESUME_KEY,
  readAiGeneration,
  rememberAiGeneration,
} from '~/lib/forms/ai-generation-resume'

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import CreateFormAiComposer from '../../components/pages/forms/create/CreateFormAiComposer.vue'

function mountComposer(props: Record<string, unknown> = {}) {
  return mount(CreateFormAiComposer, {
    props,
    global: {
      stubs: {
        UButton: {
          props: ['label', 'disabled', 'type', 'leadingIcon', 'trailingIcon'],
          emits: ['click'],
          template: '<button :type="type || \'button\'" :disabled="disabled" @click="$emit(\'click\')"><i v-if="leadingIcon" :data-icon="leadingIcon" />{{ label }}<slot /><i v-if="trailingIcon" :data-icon="trailingIcon" /></button>',
        },
        UIcon: { template: '<i />' },
        // Renders its trigger and its content inline: the tip's reachability is
        // what this suite checks, not the popover's own positioning.
        UPopover: { template: '<div><slot /><slot name="content" /></div>' },
      },
    },
    attachTo: document.body,
  })
}

beforeEach(() => {
  for (const key of Object.keys(routeQuery)) delete routeQuery[key]
  window.sessionStorage.clear()
  rememberMode.mockReset()
  startGeneration.mockReset()
  resumeGeneration.mockReset()
  cancelGeneration.mockReset()
  vi.mocked(openPlanLimitUpgrade).mockReset()
  logEvent.mockReset()
  openUserSettings.mockReset()
  isRunning.value = false
  elapsedSeconds.value = 0
  wasAccepted.value = false
  quota.value = null
  remaining.value = 0
  isExhausted.value = false
  workspace.value = { features: { ai_generation: true } }
  isWorkspaceLoading.value = false
  aiLimits.value = null
  uploadAttachment.mockReset()
  uploadAttachment.mockImplementation((file: File) => Promise.resolve({
    attachment: {
      id: `att-${file.name}`,
      name: file.name,
      size: file.size,
      mime_type: file.type,
    },
  }))
  // The job resolves with the structure plus the post-charge allowance, so the
  // screen can update its counter from the answer itself.
  startGeneration.mockResolvedValue({ structure: { properties: [] }, completionId: 41 })
})

describe('CreateFormAiComposer', () => {
  it('places the back arrow before the label so it points outward in RTL', async () => {
    const wrapper = mountComposer()
    const button = wrapper.get('[data-testid="ai-composer-back"]')

    expect(button.element.firstElementChild?.getAttribute('data-icon')).toBe('i-heroicons-arrow-right')
    expect(button.element.firstChild).toBe(button.get('i').element)
    expect(button.text()).toBe('forms.create.ai.back')
    await button.trigger('click')
    expect(wrapper.emitted('choose-another')).toHaveLength(1)
    wrapper.unmount()
  })

  it('opens straight into a focused prompt rather than a starting-point list', async () => {
    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()
    const prompt = wrapper.get('[data-testid="ai-composer-prompt"]')

    expect(prompt.exists()).toBe(true)
    expect(document.activeElement).toBe(prompt.element)
    expect(wrapper.find('[data-testid="ai-composer-locked"]').exists()).toBe(false)
  })

  it('offers the one-minute clip beside the hint, outside what the box is described by', async () => {
    const wrapper = mountComposer()
    const link = wrapper.get('[data-testid="ai-composer-video"]')

    expect(link.element.tagName).toBe('BUTTON')
    expect(link.attributes('type')).toBe('button')
    expect(link.attributes('aria-haspopup')).toBe('dialog')
    expect(link.text()).toBe('forms.create.video.composer_link')
    expect(wrapper.get('[data-testid="ai-composer-prompt"]').attributes('aria-describedby')).toBe('ai-composer-prompt-help')
    expect(wrapper.get('#ai-composer-prompt-help').text()).toBe('forms.create.ai.composer.prompt_hint')

    await link.trigger('click')

    expect(logEvent).toHaveBeenCalledWith('how_to_video_opened', { slug: 'create-form-with-ai', surface: 'ai_composer' })
    expect(startGeneration).not.toHaveBeenCalled()
  })

  it('fills the prompt from an idea chip so the blank page is never a dead end', async () => {
    const wrapper = mountComposer()

    await wrapper.get('[data-testid="ai-composer-idea-contact"]').trigger('click')

    expect((wrapper.get('[data-testid="ai-composer-prompt"]').element as HTMLTextAreaElement).value)
      .toBe('forms.create.ai.composer.ideas.contact.prompt')
  })

  it('lets the author undo an idea that replaced their own description', async () => {
    const wrapper = mountComposer()
    await wrapper.get('textarea').setValue('The description I wrote')
    await wrapper.get('[data-testid="ai-composer-idea-contact"]').trigger('click')
    await wrapper.get('[data-testid="ai-composer-idea-feedback"]').trigger('click')
    await wrapper.get('[data-testid="ai-composer-undo-idea"]').trigger('click')

    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('The description I wrote')
    expect(wrapper.find('[data-testid="ai-composer-undo-idea"]').exists()).toBe(false)
  })

  it('retires the idea undo after the author starts editing again', async () => {
    const wrapper = mountComposer()
    await wrapper.get('textarea').setValue('My original description')
    await wrapper.get('[data-testid="ai-composer-idea-contact"]').trigger('click')
    await wrapper.get('textarea').setValue('My updated description')

    expect(wrapper.find('[data-testid="ai-composer-undo-idea"]').exists()).toBe(false)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('My updated description')
  })

  it('names the folded mode setting on its toggle without burying the create action', async () => {
    const wrapper = mountComposer()
    const toggle = wrapper.get('[data-testid="ai-composer-settings-toggle"]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(toggle.text()).toContain('forms.create.ai.mode.interactive_label')
    // The filling experience is on the box now, not behind the fold.
    expect(wrapper.find('#ai-composer-settings [data-testid="ai-style-switch"]').exists()).toBe(false)
    expect(wrapper.get('#ai-composer-settings').isVisible()).toBe(false)

    await toggle.trigger('click')
    expect(wrapper.get('#ai-composer-settings').isVisible()).toBe(true)
    expect(toggle.attributes('aria-expanded')).toBe('true')
  })

  it('generates with the selected experience and emits the resulting structure', async () => {
    vi.useFakeTimers()
    const wrapper = mountComposer()

    await wrapper.find('input[value="focused"]').setValue(true)
    await wrapper.get('[data-testid="ai-composer-prompt"]').setValue('טופס יצירת קשר')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()

    expect(startGeneration).toHaveBeenCalledWith({
      prompt: 'טופס יצירת קשר',
      presentationStyle: 'focused',
      // Chosen on the switch, so the server builds exactly that.
      presentationStyleSource: 'author',
      // Nothing was attached, so the model is given the sentence alone.
      attachmentIds: [],
      onAccepted: expect.any(Function),
      onAcceptedAfterCancel: expect.any(Function),
    })

    // The overlay is given a beat to land on 100% before the editor takes over,
    // so the hand-off is deliberately not immediate.
    expect(wrapper.emitted('generated')).toBeUndefined()

    await vi.advanceTimersByTimeAsync(1000)

    expect(wrapper.emitted('generated')?.at(-1)).toEqual([{
      structure: { properties: [] },
      completionId: 41,
      presentationStyle: 'focused',
      // Interactive unless the author says otherwise: the review step is only
      // skipped when someone has explicitly asked not to be asked.
      mode: 'interactive',
    }])
    vi.useRealTimers()
  })

  it('submits on the keyboard shortcut', async () => {
    const wrapper = mountComposer()

    await wrapper.get('[data-testid="ai-composer-prompt"]').setValue('טופס משוב')
    await wrapper.get('[data-testid="ai-composer-prompt"]').trigger('keydown', { key: 'Enter', metaKey: true })

    expect(startGeneration).toHaveBeenCalledTimes(1)
  })

  it('refuses to submit an empty prompt', async () => {
    const wrapper = mountComposer()

    await wrapper.get('form').trigger('submit')

    expect(startGeneration).not.toHaveBeenCalled()
  })

  it('keeps the chosen style and an unsent description when revisiting the AI workspace', async () => {
    const wrapper = mountComposer({ styleChoice: 'focused', prompt: 'A description kept by the create page' })
    expect((wrapper.get('input[value="focused"]').element as HTMLInputElement).checked).toBe(true)
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('A description kept by the create page')

    await wrapper.get('textarea').setValue('Updated description')
    expect(wrapper.emitted('update:prompt')?.at(-1)).toEqual(['Updated description'])
    await wrapper.get('[data-testid="ai-composer-back"]').trigger('click')
    expect(wrapper.emitted('choose-another')).toHaveLength(1)
    expect(wrapper.emitted('cancel')).toBeUndefined()
  })

  describe('the filling experience', () => {
    const FOCUSED_PROMPT = 'שאלון משוב קצר, שאלה אחת בכל פעם'

    function switchOf(wrapper: ReturnType<typeof mountComposer>) {
      return wrapper.get('[data-testid="ai-style-switch"]')
    }

    function checked(wrapper: ReturnType<typeof mountComposer>, style: string) {
      return (wrapper.get(`[data-testid="ai-style-input-${style}"]`).element as HTMLInputElement).checked
    }

    it('starts on רציף every visit, whatever an older version left in storage', async () => {
      window.localStorage.setItem('formy:create-form-style:v2', 'focused')
      window.localStorage.setItem('formy:create-form-style', 'focused')
      const wrapper = mountComposer()

      expect(switchOf(wrapper).attributes('data-style')).toBe('classic')
      expect(switchOf(wrapper).attributes('data-source')).toBe('default')
      expect(checked(wrapper, 'classic')).toBe(true)
      expect(wrapper.get('[data-testid="ai-style-caption"]').text()).toContain('forms.create.wizard.classic_summary')
      wrapper.unmount()
      window.localStorage.clear()
    })

    it('shows the switch on the box, with both options and the default named', () => {
      const wrapper = mountComposer()
      const shell = wrapper.get('.ai-composer__shell')

      expect(shell.find('[data-testid="ai-style-switch"]').exists()).toBe(true)
      expect(wrapper.get('[data-testid="ai-style-option-classic"]').text()).toContain('forms.create.wizard.classic_name')
      expect(wrapper.get('[data-testid="ai-style-option-classic"]').text()).toContain('forms.create.style.default_badge')
      expect(wrapper.get('[data-testid="ai-style-option-focused"]').text()).toContain('forms.create.wizard.focused_name')
      expect(wrapper.get('[data-testid="ai-style-input-focused"]').attributes('aria-describedby')).toBeTruthy()
    })

    it('remembers nothing between forms: not on generate, not on start blank', async () => {
      vi.useFakeTimers()
      const setItem = vi.spyOn(Storage.prototype, 'setItem')
      const wrapper = mountComposer()

      await wrapper.get('[data-testid="ai-style-input-focused"]').setValue(true)
      await wrapper.get('textarea').setValue('טופס יצירת קשר')
      await wrapper.get('form').trigger('submit')
      await vi.advanceTimersByTimeAsync(1000)

      const styleWrites = setItem.mock.calls.filter(([key]) => String(key).startsWith('formy:create-form-style'))
      expect(styleWrites).toEqual([])
      expect(wrapper.emitted('update:styleChoice')?.at(-1)).toEqual(['focused'])
      setItem.mockRestore()
      wrapper.unmount()
      vi.useRealTimers()
    })

    it('moves to שלב-אחר-שלב when the description asks for one question at a time, and says so', async () => {
      const wrapper = mountComposer()

      await wrapper.get('textarea').setValue(FOCUSED_PROMPT)

      expect(switchOf(wrapper).attributes('data-style')).toBe('focused')
      expect(switchOf(wrapper).attributes('data-source')).toBe('detected')
      expect(checked(wrapper, 'focused')).toBe(true)
      expect(wrapper.get('[data-testid="ai-style-detected"]').text()).toBe('forms.create.ai.composer.style.detected')
      expect(wrapper.get('[data-testid="ai-style-detected"]').attributes('role')).toBe('status')
      expect(logEvent).toHaveBeenCalledWith('ai_composer_style_detected', { style: 'focused' })

      await wrapper.get('form').trigger('submit')
      expect(startGeneration).toHaveBeenCalledWith(expect.objectContaining({
        presentationStyle: 'focused',
        presentationStyleSource: 'detected',
      }))
    })

    it('moves back when the phrase is deleted', async () => {
      const wrapper = mountComposer()
      await wrapper.get('textarea').setValue(FOCUSED_PROMPT)
      await wrapper.get('textarea').setValue('שאלון משוב קצר')

      expect(switchOf(wrapper).attributes('data-style')).toBe('classic')
      expect(switchOf(wrapper).attributes('data-source')).toBe('default')
      expect(wrapper.get('[data-testid="ai-style-detected"]').text()).toBe('')
    })

    it('does not read "steps" or page breaks as one question at a time', async () => {
      const wrapper = mountComposer()
      await wrapper.get('textarea').setValue('טופס הרשמה בשלושה שלבים עם מעבר עמוד אחרי הפרטים')

      expect(switchOf(wrapper).attributes('data-style')).toBe('classic')
      await wrapper.get('form').trigger('submit')
      expect(startGeneration).toHaveBeenCalledWith(expect.objectContaining({
        presentationStyle: 'classic',
        presentationStyleSource: 'default',
      }))
    })

    it('lets a choice on the switch win over the description, in both directions', async () => {
      const wrapper = mountComposer()
      await wrapper.get('textarea').setValue(FOCUSED_PROMPT)
      await wrapper.get('[data-testid="ai-style-input-classic"]').setValue(true)

      expect(switchOf(wrapper).attributes('data-style')).toBe('classic')
      expect(switchOf(wrapper).attributes('data-source')).toBe('manual')
      expect(logEvent).toHaveBeenCalledWith('ai_composer_style_selected', { style: 'classic', overrode_detection: true })

      await wrapper.get('textarea').setValue(`${FOCUSED_PROMPT}, כמו טייפפורם`)
      expect(switchOf(wrapper).attributes('data-style')).toBe('classic')

      await wrapper.get('form').trigger('submit')
      expect(startGeneration).toHaveBeenCalledWith(expect.objectContaining({
        presentationStyle: 'classic',
        presentationStyleSource: 'author',
      }))
    })

    it('shows the style the server settled on and opens the editor in it', async () => {
      vi.useFakeTimers()
      startGeneration.mockImplementationOnce(({ onAccepted }) => {
        onAccepted({ completionId: 90, presentationStyle: 'focused' })
        return Promise.resolve({ structure: { properties: [] }, completionId: 90 })
      })
      const wrapper = mountComposer()
      await wrapper.get('textarea').setValue('a quiz, typeform like')
      await wrapper.get('form').trigger('submit')
      await wrapper.vm.$nextTick()

      expect(switchOf(wrapper).attributes('data-style')).toBe('focused')
      expect(readAiGeneration()).toMatchObject({ presentation_style: 'focused' })

      await vi.advanceTimersByTimeAsync(1000)
      expect(wrapper.emitted('generated')?.at(-1)?.[0]).toMatchObject({ presentationStyle: 'focused' })
      wrapper.unmount()
      vi.useRealTimers()
    })

    it('resumes a run in its own style, even when its words would say otherwise', async () => {
      rememberAiGeneration({
        completionId: 79,
        workspaceId: null,
        prompt: 'שאלה אחת בכל פעם',
        presentationStyle: 'classic',
        mode: 'interactive',
        attachmentCount: 0,
        now: Date.now() - 5_000,
      })
      resumeGeneration.mockReturnValueOnce(new Promise(() => {}))
      const wrapper = mountComposer()
      await flushPromises()

      expect(resumeGeneration).toHaveBeenCalledTimes(1)
      expect(switchOf(wrapper).attributes('data-style')).toBe('classic')
      expect(switchOf(wrapper).attributes('data-source')).toBe('restored')
      wrapper.unmount()
    })
  })

  it('preserves an over-limit prompt rather than silently truncating it', async () => {
    const { AI_PROMPT_MAX_LENGTH } = useAiPromptLimits()
    const description = 'א'.repeat(AI_PROMPT_MAX_LENGTH + 17)
    routeQuery.prompt = description
    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()

    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe(description)
    expect(wrapper.find('[data-testid="ai-composer-prompt-over-limit"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="ai-composer-submit"]').attributes('disabled')).toBeDefined()
    expect(startGeneration).not.toHaveBeenCalled()
  })

  it('says what is missing when the shortcut is pressed on an empty box', async () => {
    const wrapper = mountComposer()
    await wrapper.get('[data-testid="ai-composer-prompt"]').trigger('keydown', { key: 'Enter', metaKey: true })
    await wrapper.vm.$nextTick()

    // The button is disabled, so the shortcut is the only way to reach this —
    // and answering a deliberate keypress with silence reads as a broken page.
    expect(startGeneration).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="ai-composer-error"]').text())
      .toContain('forms.create.ai.composer.prompt_required')
  })

  it('ignores the submit shortcut during text composition', async () => {
    const wrapper = mountComposer()
    await wrapper.get('textarea').setValue('טופס משוב')
    await wrapper.get('textarea').trigger('keydown', { key: 'Enter', ctrlKey: true, isComposing: true })
    expect(startGeneration).not.toHaveBeenCalled()
  })

  it('prevents a second generation during the completion handoff', async () => {
    vi.useFakeTimers()
    const wrapper = mountComposer()
    await wrapper.get('textarea').setValue('טופס הרשמה')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('form').trigger('submit')

    expect(startGeneration).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.emitted('generated')).toHaveLength(1)
    wrapper.unmount()
    vi.useRealTimers()
  })

  it('does not discard a completed form when cancellation arrives during handoff', async () => {
    vi.useFakeTimers()
    const wrapper = mountComposer()
    await wrapper.get('textarea').setValue('טופס הרשמה')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    wrapper.findComponent({ name: 'AiGenerationOverlay' }).vm.$emit('cancel')
    await vi.advanceTimersByTimeAsync(1000)

    expect(wrapper.emitted('generated')).toHaveLength(1)
    expect(cancelGeneration).not.toHaveBeenCalled()
    expect(wrapper.get('.ai-composer').attributes('inert')).toBeUndefined()
    wrapper.unmount()
    vi.useRealTimers()
  })

  it('still clears a completed handoff when the author leaves the workspace', async () => {
    vi.useFakeTimers()
    const wrapper = mountComposer()
    await wrapper.get('textarea').setValue('טופס הרשמה')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.emitted('generated')).toBeUndefined()
    vi.useRealTimers()
  })

  it('keeps a replacement generation visible when a cancelled request rejects late', async () => {
    vi.useFakeTimers()
    let rejectOld!: (error: Error) => void
    startGeneration.mockImplementationOnce(() => new Promise((_, reject) => { rejectOld = reject }))
    const wrapper = mountComposer()
    await wrapper.get('textarea').setValue('טופס הרשמה')
    await wrapper.get('form').trigger('submit')
    wrapper.findComponent({ name: 'AiGenerationOverlay' }).vm.$emit('cancel')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    rejectOld(new Error('generation_cancelled'))
    await flushPromises()
    expect(wrapper.get('.ai-composer').attributes('inert')).toBeDefined()
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.emitted('generated')).toHaveLength(1)
    wrapper.unmount()
    vi.useRealTimers()
  })

  it('keeps the waiting dialog on screen across the gap between a finished job and the hand-off', async () => {
    vi.useFakeTimers()
    // The real job reports itself finished — dropping `isRunning` — several
    // microtasks before the result reaches this component, and Vue flushes in
    // between. Ungated, the dialog left, reset its timer and re-entered, which
    // is the flicker at the end of every successful generation.
    startGeneration.mockImplementationOnce(() => {
      isRunning.value = true
      return Promise.resolve()
        .then(() => { isRunning.value = false })
        .then(() => Promise.resolve())
        .then(() => ({ structure: { properties: [] }, completionId: 51 }))
    })

    const wrapper = mountComposer()
    await wrapper.get('textarea').setValue('טופס הרשמה')
    await wrapper.get('form').trigger('submit')

    const overlay = wrapper.findComponent({ name: 'AiGenerationOverlay' })
    const node = document.body.querySelector('[data-testid="ai-generation-overlay"]')
    expect(node).not.toBeNull()

    for (let tick = 0; tick < 10; tick += 1) {
      await Promise.resolve()
      await wrapper.vm.$nextTick()
      expect(overlay.props('open')).toBe(true)
      // Same element throughout: a re-entry would have mounted a new one.
      expect(document.body.querySelector('[data-testid="ai-generation-overlay"]')).toBe(node)
    }

    expect(overlay.props('completed')).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.emitted('generated')).toHaveLength(1)
    isRunning.value = false
    wrapper.unmount()
    vi.useRealTimers()
  })

  it('does not hand off a request that finishes after leaving the workspace', async () => {
    vi.useFakeTimers()
    let resolveJob!: (value: unknown) => void
    startGeneration.mockImplementationOnce(() => new Promise(resolve => { resolveJob = resolve }))
    const wrapper = mountComposer()
    await wrapper.get('textarea').setValue('טופס הרשמה')
    await wrapper.get('form').trigger('submit')
    wrapper.unmount()
    resolveJob({ structure: { properties: [] }, completionId: 42 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(wrapper.emitted('generated')).toBeUndefined()
    vi.useRealTimers()
  })

  it('narrates the wait behind the generation overlay and stays escapable', async () => {
    const wrapper = mountComposer()
    isRunning.value = true
    elapsedSeconds.value = 7
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    // The overlay teleports to <body>, and it covers the composer rather than
    // replacing it, so the page underneath must be taken out of the tab order.
    const overlay = document.body.querySelector('[data-testid="ai-generation-overlay"]')
    expect(overlay).not.toBeNull()
    expect(wrapper.get('.ai-composer').attributes('inert')).toBeDefined()

    // A ~30s wait with no way out is a trap, so the composer opts into a cancel.
    const cancel = document.body.querySelector<HTMLElement>('[data-testid="ai-generation-overlay-cancel"]')
    expect(cancel).not.toBeNull()
    cancel!.click()
    expect(cancelGeneration).toHaveBeenCalled()

    wrapper.unmount()
  })

  it('puts the waiting dialog away when the run it was opened for is cancelled', async () => {
    // Cancelling has to clear the same flag that holds the dialog across the
    // whole request, not just the job's own running state. Missed, the dialog
    // survives the cancel with no way left to dismiss it.
    startGeneration.mockImplementationOnce(() => {
      isRunning.value = true
      return new Promise(() => {})
    })
    const wrapper = mountComposer()
    await wrapper.get('textarea').setValue('טופס משוב')
    await wrapper.get('form').trigger('submit')
    await wrapper.vm.$nextTick()

    const overlay = wrapper.findComponent({ name: 'AiGenerationOverlay' })
    expect(overlay.props('open')).toBe(true)

    overlay.vm.$emit('cancel')
    isRunning.value = false
    await wrapper.vm.$nextTick()

    expect(cancelGeneration).toHaveBeenCalled()
    expect(overlay.props('open')).toBe(false)
    expect(wrapper.get('.ai-composer').attributes('inert')).toBeUndefined()

    wrapper.unmount()
  })

  it('puts the waiting dialog away when the server refuses the run on plan limits', async () => {
    // The plan-limit branch returns early, before the inline error is set, and
    // is the easiest place for a future edit to slip past the line that closes
    // the dialog. An upgrade prompt behind an unclosable modal is unusable.
    const { handlePlanLimitError } = await import('~/composables/usePlanLimitUpgrade')
    vi.mocked(handlePlanLimitError).mockReturnValueOnce(true)
    startGeneration.mockRejectedValueOnce({ response: { status: 402 } })
    const wrapper = mountComposer()

    await wrapper.get('textarea').setValue('טופס תשלום')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(handlePlanLimitError).toHaveBeenCalled()
    expect(wrapper.find('[data-testid="ai-composer-error"]').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'AiGenerationOverlay' }).props('open')).toBe(false)
    expect(wrapper.get('.ai-composer').attributes('inert')).toBeUndefined()

    wrapper.unmount()
  })

  it('shows unavailable AI and plan details without selling an upgrade', async () => {
    workspace.value = { features: { ai_generation: false } }
    const wrapper = mountComposer()

    expect(wrapper.find('[data-testid="ai-composer-prompt"]').exists()).toBe(false)
    const locked = wrapper.get('[data-testid="ai-composer-locked"]')
    expect(locked.exists()).toBe(true)

    await wrapper.get('[data-testid="ai-composer-plan-details"]').trigger('click')
    expect(openUserSettings).toHaveBeenCalledWith('billing')
    expect(openPlanLimitUpgrade).not.toHaveBeenCalled()

    await wrapper.get('[data-testid="ai-composer-locked-blank"]').trigger('click')
    expect(wrapper.emitted('start-blank')?.at(-1)).toEqual([{ presentationStyle: 'classic' }])
  })

  it('surfaces a generation failure inline and keeps the prompt editable', async () => {
    startGeneration.mockRejectedValueOnce(new Error('generation_timeout'))
    const wrapper = mountComposer()

    await wrapper.get('[data-testid="ai-composer-prompt"]').setValue('טופס הזמנה')
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="ai-composer-error"]').text())
      .toContain('forms.create.ai.composer.timeout_error')
    expect(wrapper.find('[data-testid="ai-composer-prompt"]').exists()).toBe(true)
    // The waiting dialog is held open for the whole request rather than for as
    // long as the job reports itself running, so every way a request can end
    // has to put it away again. Left open on a failure it is an unclosable
    // modal over a page the user can no longer reach.
    expect(wrapper.findComponent({ name: 'AiGenerationOverlay' }).props('open')).toBe(false)
    expect(wrapper.get('.ai-composer').attributes('inert')).toBeUndefined()
  })

  // A spent monthly allowance is not a broken feature, but for a long time the
  // only sign of it was the submit button turning into an upgrade button —
  // which reads as the product failing and then trying to sell you something.
  it.each(['basic', null])('preserves the %s quota recommendation after the allowance is spent', async (targetPlan) => {
    quota.value = { limit: 20, used: 20, target_plan: targetPlan }
    remaining.value = 0
    isExhausted.value = true

    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()

    const notice = wrapper.get('[data-testid="ai-composer-exhausted"]')
    expect(notice.text()).toContain('ai_quota.exhausted_title')
    expect(notice.text()).toContain('ai_quota.exhausted_body')
    expect(notice.attributes('role')).toBe('status')

    expect(wrapper.find('[data-testid="ai-composer-submit"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="ai-composer-exhausted-upgrade"]').text())
      .toContain('ai_quota.exhausted_cta')
    await wrapper.get('[data-testid="ai-composer-exhausted-upgrade"]').trigger('click')
    expect(openPlanLimitUpgrade).toHaveBeenCalledWith({
      type: 'plan_limit',
      code: 'ai_generations',
      target_plan: targetPlan,
    })
    // The card already says none are left; the counter repeating it is noise.
    expect(wrapper.find('[data-testid="ai-composer-quota"]').exists()).toBe(false)
    // Being out of AI is not being out of options.
    expect(wrapper.find('[data-testid="ai-composer-blank"]').exists()).toBe(true)
  })

  it('keeps the composer submittable while the allowance holds', async () => {
    quota.value = { limit: 20, used: 3 }
    remaining.value = 17
    isExhausted.value = false

    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-composer-exhausted"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="ai-composer-submit"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="ai-composer-quota"]').text()).toContain('ai_quota.remaining')
  })

  describe('choosing how the AI works with you', () => {
    it('starts interactive, so nobody is opted into silent decisions', () => {
      const wrapper = mountComposer()
      const control = wrapper.getComponent({ name: 'SegmentedControl' })

      expect(control.props('modelValue')).toBe('interactive')
    })

    it('offers both modes, and names them', () => {
      const wrapper = mountComposer()
      const options = wrapper.getComponent({ name: 'SegmentedControl' }).props('options')

      expect(options.map((o: { value: string }) => o.value)).toEqual(['interactive', 'automatic'])
    })

    // The tip has to be reachable by touch and keyboard, not hover: a large
    // share of these authors are on a phone, and an explanation they cannot
    // open is the same as no explanation.
    it('explains both modes behind a control anyone can open', () => {
      const wrapper = mountComposer()

      expect(wrapper.find('[data-testid="ai-mode-tip"]').exists()).toBe(true)
      expect(wrapper.get('[data-testid="ai-mode-tip"]').attributes('aria-label')).toBeTruthy()
    })

    it('carries an explicitly chosen mode into the generation', async () => {
      vi.useFakeTimers()
      const wrapper = mountComposer()

      wrapper.getComponent({ name: 'SegmentedControl' }).vm.$emit('update:modelValue', 'automatic')
      await wrapper.vm.$nextTick()

      await wrapper.get('[data-testid="ai-composer-prompt"]').setValue('טופס יצירת קשר')
      await wrapper.get('form').trigger('submit')
      await Promise.resolve()
      await Promise.resolve()
      await vi.advanceTimersByTimeAsync(1000)

      expect(wrapper.emitted('generated')?.at(-1)?.[0]).toMatchObject({ mode: 'automatic' })
      vi.useRealTimers()
    })

    // Remembered only on an explicit click. A mode recorded because it happened
    // to be selected is indistinguishable from one that was chosen, and the
    // filling-experience preference had to be version-reset once for exactly
    // that reason.
    it('remembers a mode the author actually picked', async () => {
      const wrapper = mountComposer()

      wrapper.getComponent({ name: 'SegmentedControl' }).vm.$emit('update:modelValue', 'automatic')
      await wrapper.vm.$nextTick()

      expect(rememberMode).toHaveBeenCalledWith('automatic')
    })
  })

})

/**
 * A scan used to cost two model calls - one to turn the page into a
 * description, a second to turn that description into a form - and both were
 * charged, so an import quietly cost double what a typed prompt did. The files
 * now ride along with the prompt into the single call that builds the form.
 */
describe('CreateFormAiComposer attachments', () => {
  function file(name: string, { size = 1024, type = 'application/pdf' } = {}) {
    const made = new File(['x'], name, { type })
    Object.defineProperty(made, 'size', { value: size })
    return made
  }

  async function attach(wrapper: ReturnType<typeof mountComposer>, files: File[]) {
    const input = wrapper.get('[data-testid="ai-composer-file-input"]')
      .element as HTMLInputElement
    Object.defineProperty(input, 'files', { value: files, configurable: true })
    await wrapper.get('[data-testid="ai-composer-file-input"]').trigger('change')
    await flushPromises()
  }

  // "I have an existing form" on the start screen: the file chosen there is
  // the whole request, so the form is built the moment it has uploaded.
  it('builds from a file chosen on the start screen without a second click', async () => {
    const wrapper = mountComposer({ pendingDocuments: [file('intake.xlsx', { type: '' })] })
    await flushPromises()
    await flushPromises()

    expect(uploadAttachment).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('pending-documents-consumed')).toHaveLength(1)
    expect(startGeneration).toHaveBeenCalledWith(expect.objectContaining({
      prompt: '',
      attachmentIds: ['att-intake.xlsx'],
    }))
  })

  it('leaves a start-screen file that failed to upload in the tray, and builds nothing', async () => {
    uploadAttachment.mockImplementationOnce(() => Promise.reject(new Error('upload_failed')))
    const wrapper = mountComposer({ pendingDocuments: [file('intake.docx')] })
    await flushPromises()
    await flushPromises()

    expect(startGeneration).not.toHaveBeenCalled()
    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(0)
  })

  it('attaches but does not build when the month\'s generations are spent', async () => {
    isExhausted.value = true
    const wrapper = mountComposer({ pendingDocuments: [file('intake.pdf')] })
    await flushPromises()
    await flushPromises()

    expect(uploadAttachment).toHaveBeenCalledTimes(1)
    expect(startGeneration).not.toHaveBeenCalled()
    expect(wrapper.emitted('pending-documents-consumed')).toHaveLength(1)
  })

  // A failed job hands its files back to staging and says so. One that did
  // not say so (a move that failed, a server from before the hand-back) has
  // spent them: left in the tray they are ids pointing at nothing, and the
  // retry the author is about to press builds a form from the prompt alone.
  it('drops the attachments a failed generation did not hand back', async () => {
    startGeneration.mockImplementationOnce(() => {
      wasAccepted.value = true
      return Promise.reject(new Error('generation_failed'))
    })
    const wrapper = mountComposer({ prompt: 'טופס הזמנה' })
    await attach(wrapper, [file('page-1.pdf')])
    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(1)

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(0)
    expect(wrapper.get('[data-testid="ai-attachments-refusal"]').text())
      .toContain('cleared_after_failure')
  })

  function failure(code: string, { attachmentsKept = false } = {}) {
    const error = new Error('generation_failed') as Error & { data?: Record<string, unknown> }
    error.data = { message: `server sentence for ${code}`, code, attachmentsKept }
    return error
  }

  // Found in production: the AI account ran out of credit, every generation
  // failed, and the author was told "something went wrong" and "attach your
  // files again" - neither of which they could do anything with.
  it('says the AI is down, keeps the files it handed back, and leads with a blank form', async () => {
    startGeneration.mockImplementationOnce(() => {
      wasAccepted.value = true
      return Promise.reject(failure('ai_unavailable', { attachmentsKept: true }))
    })
    const wrapper = mountComposer({ prompt: 'טופס הזמנה' })
    await attach(wrapper, [file('tax-residency.pdf')])

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    const panel = wrapper.get('[data-testid="ai-composer-failure"]')
    expect(panel.attributes('data-code')).toBe('ai_unavailable')
    expect(panel.attributes('role')).toBe('alert')
    expect(panel.text()).toContain('forms.create.ai.failure.ai_unavailable_title')
    expect(panel.text()).toContain('forms.create.ai.failure.ai_unavailable_body')
    expect(wrapper.get('[data-testid="ai-composer-failure-reassurance"]').text())
      .toBe('forms.create.ai.failure.kept_files')
    expect(wrapper.find('[data-testid="ai-composer-error"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="ai-attachments-refusal"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(1)
    expect(wrapper.findComponent({ name: 'AiGenerationOverlay' }).props('open')).toBe(false)

    const actions = panel.findAll('button').map(button => button.attributes('data-testid'))
    expect(actions.slice(0, 2)).toEqual(['ai-composer-failure-blank', 'ai-composer-failure-retry'])

    await wrapper.get('[data-testid="ai-composer-failure-blank"]').trigger('click')
    expect(wrapper.emitted('start-blank')?.at(-1)).toEqual([{ presentationStyle: 'classic' }])
  })

  it('retries with the same files from the failure panel', async () => {
    startGeneration.mockImplementationOnce(() => {
      wasAccepted.value = true
      return Promise.reject(failure('ai_busy', { attachmentsKept: true }))
    })
    const wrapper = mountComposer({ prompt: 'טופס הזמנה' })
    await attach(wrapper, [file('page-1.pdf')])

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    const panel = wrapper.get('[data-testid="ai-composer-failure"]')
    expect(panel.attributes('data-code')).toBe('ai_busy')
    expect(panel.findAll('button')[0].attributes('data-testid')).toBe('ai-composer-failure-retry')

    await wrapper.get('[data-testid="ai-composer-failure-retry"]').trigger('click')
    await flushPromises()

    expect(startGeneration).toHaveBeenCalledTimes(2)
    expect(startGeneration.mock.calls[1][0]).toMatchObject({ attachmentIds: ['att-page-1.pdf'] })
    expect(wrapper.find('[data-testid="ai-composer-failure"]').exists()).toBe(false)
  })

  // Refused before anything was charged or queued, because the server already
  // knows the AI is down: the same panel, and the files were never touched.
  it('answers a request refused up front with the same panel and the files in place', async () => {
    quota.value = { limit: 3, used: 1 }
    remaining.value = 2
    const refused = new Error('Failed Dependency') as Error & { data?: Record<string, unknown>, status?: number }
    refused.data = { message: 'server sentence', code: 'ai_unavailable' }
    refused.status = 424
    startGeneration.mockRejectedValueOnce(refused)
    const wrapper = mountComposer({ prompt: 'טופס הזמנה' })
    await attach(wrapper, [file('page-1.pdf')])

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-testid="ai-composer-failure"]').attributes('data-code')).toBe('ai_unavailable')
    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="ai-composer-failure-reassurance"]').text())
      .toBe('forms.create.ai.failure.kept_files forms.create.ai.failure.not_charged')
  })

  it('claims nothing about files when none were attached', async () => {
    startGeneration.mockImplementationOnce(() => {
      wasAccepted.value = true
      return Promise.reject(failure('generation_failed'))
    })
    const wrapper = mountComposer({ prompt: 'טופס הזמנה' })

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[data-testid="ai-composer-failure"]').attributes('data-code')).toBe('generation_failed')
    expect(wrapper.find('[data-testid="ai-composer-failure-reassurance"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="ai-attachments-refusal"]').exists()).toBe(false)
  })

  // Cancelling is a client-side act: the accepted job keeps running and its
  // `finally` still deletes every staged file. Left in the tray, those rows
  // name ids that now point at nothing, and the next Generate would build from
  // the prompt alone and charge for it without saying so.
  it('drops the attachments a cancelled generation already consumed', async () => {
    startGeneration.mockImplementationOnce(() => {
      wasAccepted.value = true
      isRunning.value = true
      return new Promise(() => {})
    })
    const wrapper = mountComposer({ prompt: 'טופס הזמנה' })
    await attach(wrapper, [file('page-1.pdf')])

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(1)

    wrapper.findComponent({ name: 'AiGenerationOverlay' }).vm.$emit('cancel')
    isRunning.value = false
    await flushPromises()

    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(0)
    expect(wrapper.get('[data-testid="ai-attachments-refusal"]').text())
      .toContain('cleared_after_cancel')
  })

  // A plan limit or an over-long prompt is refused before the job is
  // dispatched, so nothing was read and nothing was deleted. Clearing here
  // would make the author re-upload to fix a problem with their sentence.
  it('keeps the attachments when the request never reached the worker', async () => {
    startGeneration.mockRejectedValueOnce(new Error('generation_failed'))
    const wrapper = mountComposer({ prompt: 'טופס הזמנה' })
    await attach(wrapper, [file('page-1.pdf')])

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(1)
  })

  it('sends every attached file with the prompt, in one request', async () => {
    const wrapper = mountComposer({ prompt: 'טופס הרשמה לסדנה' })
    await attach(wrapper, [file('page-1.pdf'), file('page-2.pdf')])

    await wrapper.get('form').trigger('submit')
    await Promise.resolve()

    expect(uploadAttachment).toHaveBeenCalledTimes(2)
    expect(startGeneration).toHaveBeenCalledTimes(1)
    expect(startGeneration).toHaveBeenCalledWith(expect.objectContaining({
      prompt: 'טופס הרשמה לסדנה',
      attachmentIds: ['att-page-1.pdf', 'att-page-2.pdf'],
    }))
    wrapper.unmount()
  })

  /**
   * Someone who photographs their paper form has said what they want as
   * clearly as a sentence would. Demanding a description as well reads as the
   * upload not having counted.
   */
  it('generates from files alone, with nothing typed', async () => {
    const wrapper = mountComposer()
    expect(wrapper.get('[data-testid="ai-composer-submit"]').attributes('disabled')).toBeDefined()

    await attach(wrapper, [file('scan.pdf')])

    expect(wrapper.get('[data-testid="ai-composer-submit"]').attributes('disabled')).toBeUndefined()
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    expect(startGeneration).toHaveBeenCalledWith(expect.objectContaining({
      attachmentIds: ['att-scan.pdf'],
    }))
    wrapper.unmount()
  })

  it('refuses to generate while a file is still uploading', async () => {
    let release: ((value: unknown) => void) | null = null
    uploadAttachment.mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))

    const wrapper = mountComposer({ prompt: 'טופס יצירת קשר' })
    const input = wrapper.get('[data-testid="ai-composer-file-input"]').element as HTMLInputElement
    Object.defineProperty(input, 'files', { value: [file('slow.pdf')], configurable: true })
    await wrapper.get('[data-testid="ai-composer-file-input"]').trigger('change')
    await wrapper.vm.$nextTick()

    // Generating now would name a file the server has not finished receiving.
    expect(wrapper.get('[data-testid="ai-composer-submit"]').attributes('disabled')).toBeDefined()
    await wrapper.get('form').trigger('submit')
    expect(startGeneration).not.toHaveBeenCalled()

    release?.({ attachment: { id: 'att-slow', name: 'slow.pdf', size: 1024, mime_type: 'application/pdf' } })
    await flushPromises()

    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    expect(startGeneration).toHaveBeenCalledWith(expect.objectContaining({ attachmentIds: ['att-slow'] }))
    wrapper.unmount()
  })

  /**
   * The cap is the tier's, and it is reached by dragging in more files than it
   * allows - which is one refusal about a group, not one per file.
   */
  it('takes what fits and says once why the rest did not', async () => {
    aiLimits.value = { attachments_per_request: 2, attachments_target_plan: 'pro' }
    const wrapper = mountComposer({ prompt: 'טופס' })
    await flushPromises()

    await attach(wrapper, [file('a.pdf'), file('b.pdf'), file('c.pdf')])

    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(2)
    expect(wrapper.findAll('[data-testid="ai-attachments-refusal"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="ai-composer-attach"]').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('clears the refusal once removing a file makes room', async () => {
    aiLimits.value = { attachments_per_request: 1 }
    const wrapper = mountComposer({ prompt: 'טופס' })
    await flushPromises()
    await attach(wrapper, [file('a.pdf'), file('b.pdf')])
    expect(wrapper.find('[data-testid="ai-attachments-refusal"]').exists()).toBe(true)

    await wrapper.get('[data-testid="ai-attachment-remove"]').trigger('click')
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-attachments-refusal"]').exists()).toBe(false)
    wrapper.unmount()
  })

  /**
   * The same file twice is the same bytes encoded twice, charged twice by the
   * provider and counted once against the cap.
   */
  it('refuses a file that is already attached', async () => {
    const wrapper = mountComposer({ prompt: 'טופס' })
    await attach(wrapper, [file('scan.pdf')])
    await attach(wrapper, [file('scan.pdf')])

    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(1)
    expect(wrapper.get('[data-testid="ai-attachments-refusal"]').text())
      .toContain('forms.create.ai.attachments.duplicate')
    wrapper.unmount()
  })

  it('keeps a failed upload visible instead of dropping it silently', async () => {
    uploadAttachment.mockRejectedValueOnce(new Error('network'))
    const wrapper = mountComposer({ prompt: 'טופס' })
    await attach(wrapper, [file('scan.pdf')])

    expect(wrapper.findAll('[data-testid="ai-attachment-error"]')).toHaveLength(1)
    // A failed file is not in the request, but it is still on screen, because
    // one that vanished is indistinguishable from one the author removed.
    await wrapper.get('form').trigger('submit')
    await Promise.resolve()
    expect(startGeneration).toHaveBeenCalledWith(expect.objectContaining({ attachmentIds: [] }))
    wrapper.unmount()
  })

  /**
   * The server deletes staged files once the job that read them finishes, so
   * ids held past a successful generation point at nothing.
   */
  it('lets go of the files once a form has been built from them', async () => {
    vi.useFakeTimers()
    const wrapper = mountComposer({ prompt: 'טופס' })
    const input = wrapper.get('[data-testid="ai-composer-file-input"]').element as HTMLInputElement
    Object.defineProperty(input, 'files', { value: [file('scan.pdf')], configurable: true })
    await wrapper.get('[data-testid="ai-composer-file-input"]').trigger('change')
    await vi.advanceTimersByTimeAsync(0)

    await wrapper.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(1000)

    expect(wrapper.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(0)
    vi.useRealTimers()
    wrapper.unmount()
  })

  it('hands the uploaded list to the page so stepping back does not lose it', async () => {
    const wrapper = mountComposer({ prompt: 'טופס' })
    await attach(wrapper, [file('scan.pdf')])

    const emitted = wrapper.emitted('update:attachedFiles')?.at(-1)?.[0] as unknown[]
    expect(emitted).toEqual([expect.objectContaining({ id: 'att-scan.pdf', name: 'scan.pdf' })])

    // Already on the server: coming back must not re-upload them.
    const returned = mountComposer({ prompt: 'טופס', attachedFiles: emitted })
    expect(returned.findAll('[data-testid="ai-attachment-ready"]')).toHaveLength(1)
    expect(uploadAttachment).toHaveBeenCalledTimes(1)
    wrapper.unmount()
    returned.unmount()
  })
})

/**
 * The caret is the one piece of state a page can take away from someone
 * without any visible cause, and everything that decides whether this screen
 * shows a form at all — the workspace, the plan, the entitlement — resolves
 * over the network a beat after the page looks finished.
 */
describe('CreateFormAiComposer focus', () => {
  // Earlier suites mount into the same document and leave their DOM behind, so
  // the caret has to be handed back before each of these can mean anything.
  beforeEach(() => {
    (document.activeElement as HTMLElement | null)?.blur?.()
  })

  it('waits for the box to exist rather than for a timer', async () => {
    workspace.value = null
    const wrapper = mountComposer()
    await flushPromises()

    // Entitlement has not answered yet, so there is no form and nothing to focus.
    expect(wrapper.find('[data-testid="ai-composer-prompt"]').exists()).toBe(false)

    workspace.value = { features: { ai_generation: true } }
    await flushPromises()
    await wrapper.vm.$nextTick()

    expect(document.activeElement).toBe(wrapper.get('[data-testid="ai-composer-prompt"]').element)
    wrapper.unmount()
  })

  it('leaves the keyboard where the reader put it when hydration finishes late', async () => {
    workspace.value = null
    const wrapper = mountComposer()
    await flushPromises()

    // While the plan was still resolving, the reader reached for something else.
    const elsewhere = document.createElement('button')
    document.body.appendChild(elsewhere)
    elsewhere.focus()
    expect(document.activeElement).toBe(elsewhere)

    workspace.value = { features: { ai_generation: true } }
    await flushPromises()
    await wrapper.vm.$nextTick()

    // A late answer to a question nobody is waiting on any more is not a reason
    // to yank the caret across the page.
    expect(document.activeElement).toBe(elsewhere)
    elsewhere.remove()
    wrapper.unmount()
  })

  it('does not open the phone keyboard before anyone asks to type', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('pointer: coarse'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
      onchange: null,
    }))

    const wrapper = mountComposer()
    await flushPromises()
    await wrapper.vm.$nextTick()

    const prompt = wrapper.get('[data-testid="ai-composer-prompt"]')
    expect(prompt.exists()).toBe(true)
    // The keyboard would cover the idea chips and the attach control, which are
    // the two things someone arriving on a phone is most likely to want.
    expect(document.activeElement).not.toBe(prompt.element)

    // Asking to write, on the other hand, is still answered.
    await wrapper.get('[data-testid="ai-composer-idea-contact"]').trigger('click')
    await wrapper.vm.$nextTick()
    expect(document.activeElement).toBe(prompt.element)

    vi.unstubAllGlobals()
    wrapper.unmount()
  })
})

describe('CreateFormAiComposer prompt box sizing', () => {
  /**
   * The box was hand-resizable, which put a drag grip in the corner of the one
   * control the page exists for - and in RTL, in its bottom-left.
   */
  it('offers no hand-resize grip on the box the page is built around', async () => {
    const wrapper = mountComposer()
    await flushPromises()

    const box = wrapper.get('[data-testid="ai-composer-prompt"]')
    expect(box.classes()).toContain('resize-none')
    expect(box.classes()).not.toContain('resize-y')
    wrapper.unmount()
  })

  it('grows the box to its contents when the value is written for the reader', async () => {
    const wrapper = mountComposer()
    await flushPromises()

    const box = wrapper.get('[data-testid="ai-composer-prompt"]')
    const element = box.element as HTMLTextAreaElement
    // jsdom reports no layout, so the height is asserted as behaviour: the
    // component measures and writes a height rather than leaving it to a drag.
    Object.defineProperty(element, 'scrollHeight', { value: 212, configurable: true })

    await box.setValue('שורה\nשורה\nשורה\nשורה\nשורה')
    await flushPromises()
    await wrapper.vm.$nextTick()

    expect(element.style.height).toBe('212px')
    wrapper.unmount()
  })
})

describe('CreateFormAiComposer resuming an interrupted generation', () => {
  const PROMPT = 'טופס הרשמה לחוג'

  function storedRun() {
    const raw = window.sessionStorage.getItem(AI_GENERATION_RESUME_KEY)
    return raw ? JSON.parse(raw) : null
  }

  function keepRun(overrides: Record<string, unknown> = {}) {
    rememberAiGeneration({
      completionId: 77,
      workspaceId: null,
      prompt: PROMPT,
      presentationStyle: 'focused',
      mode: 'automatic',
      attachmentCount: 2,
      now: Date.now() - 95_000,
      ...overrides,
    })
  }

  async function settle(wrapper: ReturnType<typeof mountComposer>) {
    await flushPromises()
    await wrapper.vm.$nextTick()
  }

  it('keeps a run the moment the server accepts it, so a reload can find it', async () => {
    startGeneration.mockImplementationOnce(({ onAccepted }) => {
      onAccepted({ completionId: 77 })
      return new Promise(() => {})
    })
    workspace.value = { id: 5, features: { ai_generation: true } }
    const wrapper = mountComposer({ styleChoice: 'focused' })

    await wrapper.get('textarea').setValue(PROMPT)
    await wrapper.get('form').trigger('submit')

    expect(storedRun()).toMatchObject({
      completion_id: 77,
      workspace_id: 5,
      prompt: PROMPT,
      presentation_style: 'focused',
      mode: 'interactive',
      attachment_count: 0,
    })
    // Leaving mid-run is not abandoning it: the server is still building.
    wrapper.unmount()
    expect(storedRun()).toMatchObject({ completion_id: 77 })
  })

  it('picks the run back up after a reload, with the clock where it was', async () => {
    vi.useFakeTimers()
    keepRun()
    resumeGeneration.mockResolvedValueOnce({ structure: { properties: [] }, completionId: 77 })
    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()

    expect(resumeGeneration).toHaveBeenCalledWith({ completionId: 77, acceptedAt: Date.now() - 95_000 })
    expect(startGeneration).not.toHaveBeenCalled()
    const overlay = wrapper.findComponent({ name: 'AiGenerationOverlay' })
    expect(overlay.props()).toMatchObject({ open: true, resumed: true, elapsedOffset: 95, attachmentCount: 2 })
    // What was asked is back in the box, should the run fail and need asking again.
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe(PROMPT)
    expect(logEvent).toHaveBeenCalledWith('ai_composer_generation_resumed', { completion_id: 77, elapsed_seconds: 95 })

    await vi.advanceTimersByTimeAsync(1000)

    // Handed over with the choices it was started with, not today's defaults.
    expect(wrapper.emitted('generated')?.at(-1)).toEqual([{
      structure: { properties: [] },
      completionId: 77,
      presentationStyle: 'focused',
      mode: 'automatic',
    }])
    // Kept for a reload during the review, but never offered again to this
    // page load: going back to the composer means starting something new.
    expect(storedRun()).toMatchObject({ completion_id: 77 })
    expect(readAiGeneration()).toBeNull()
    wrapper.unmount()
    vi.useRealTimers()
  })

  it('does not offer a delivered run to the same page load twice', async () => {
    vi.useFakeTimers()
    startGeneration.mockImplementationOnce(({ onAccepted }) => {
      onAccepted({ completionId: 78 })
      return Promise.resolve({ structure: { properties: [] }, completionId: 78 })
    })
    const first = mountComposer()
    await first.get('textarea').setValue(PROMPT)
    await first.get('form').trigger('submit')
    await vi.advanceTimersByTimeAsync(1000)
    expect(first.emitted('generated')).toHaveLength(1)
    first.unmount()

    const second = mountComposer()
    await second.vm.$nextTick()

    expect(resumeGeneration).not.toHaveBeenCalled()
    expect(second.findComponent({ name: 'AiGenerationOverlay' }).props('open')).toBe(false)
    second.unmount()
    vi.useRealTimers()
  })

  it('resumes a link\'s prompt when it is the very run in flight', async () => {
    keepRun()
    routeQuery.prompt = `  ${PROMPT} `
    resumeGeneration.mockReturnValueOnce(new Promise(() => {}))
    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()

    expect(resumeGeneration).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('lets a link with a different prompt win over an older run', async () => {
    keepRun()
    routeQuery.prompt = 'טופס משוב לאירוע'
    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()

    expect(resumeGeneration).not.toHaveBeenCalled()
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('טופס משוב לאירוע')
    expect(storedRun()).toBeNull()
    wrapper.unmount()
  })

  it('lets a file chosen on the start screen win over an older run', async () => {
    keepRun()
    const wrapper = mountComposer({
      pendingDocuments: [new File(['x'], 'form.pdf', { type: 'application/pdf' })],
    })
    await wrapper.vm.$nextTick()

    expect(resumeGeneration).not.toHaveBeenCalled()
    expect(storedRun()).toBeNull()
    wrapper.unmount()
  })

  it('leaves a run started in another workspace where it is', async () => {
    keepRun({ workspaceId: 9 })
    workspace.value = { id: 5, features: { ai_generation: true } }
    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()

    expect(resumeGeneration).not.toHaveBeenCalled()
    expect(wrapper.findComponent({ name: 'AiGenerationOverlay' }).props('open')).toBe(false)
    wrapper.unmount()
  })

  it('forgets a resumed run the author stops', async () => {
    keepRun()
    resumeGeneration.mockReturnValueOnce(new Promise(() => {}))
    const wrapper = mountComposer()
    await wrapper.vm.$nextTick()

    wrapper.findComponent({ name: 'AiGenerationOverlay' }).vm.$emit('cancel')
    await wrapper.vm.$nextTick()

    expect(cancelGeneration).toHaveBeenCalled()
    expect(storedRun()).toBeNull()
    expect(wrapper.findComponent({ name: 'AiGenerationOverlay' }).props()).toMatchObject({ open: false, resumed: false })
    wrapper.unmount()
  })

  it('reports a resumed run that failed like any other, with the prompt ready to try again', async () => {
    keepRun()
    resumeGeneration.mockRejectedValueOnce(new Error('generation_timeout'))
    const wrapper = mountComposer()
    await settle(wrapper)

    expect(wrapper.get('[data-testid="ai-composer-error"]').text()).toContain('forms.create.ai.composer.timeout_error')
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe(PROMPT)
    expect(wrapper.findComponent({ name: 'AiGenerationOverlay' }).props('open')).toBe(false)
    // Only this page stopped waiting: a queued job can still finish, and the
    // next load should find it rather than charge for it again.
    expect(storedRun()).toMatchObject({ completion_id: 77 })
    wrapper.unmount()
  })

  it('forgets a resumed run the server says failed', async () => {
    keepRun()
    resumeGeneration.mockRejectedValueOnce(Object.assign(new Error('generation_failed'), { data: { attachmentsKept: true } }))
    const wrapper = mountComposer()
    await settle(wrapper)

    expect(wrapper.find('[data-testid="ai-composer-error"]').exists()).toBe(true)
    expect(storedRun()).toBeNull()
    wrapper.unmount()
  })

  it.each(['generation_unavailable', 'generation_already_saved'])(
    'stands down without a word when the run is %s',
    async (reason) => {
      keepRun()
      resumeGeneration.mockRejectedValueOnce(new Error(reason))
      const wrapper = mountComposer()
      await settle(wrapper)

      // Nothing failed that the author did: no error, no closed door, just the
      // composer, ready.
      expect(wrapper.find('[data-testid="ai-composer-error"]').exists()).toBe(false)
      expect(wrapper.findComponent({ name: 'AiGenerationOverlay' }).props('open')).toBe(false)
      expect(wrapper.get('.ai-composer').attributes('inert')).toBeUndefined()
      expect(storedRun()).toBeNull()
      expect(logEvent).toHaveBeenCalledWith('ai_composer_generation_resume_dropped', { reason })
      wrapper.unmount()
    },
  )
})
