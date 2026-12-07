import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import AiClarificationReview from '~/components/pages/forms/create/AiClarificationReview.vue'

/**
 * The screen that decides whether this feature reads as a confident assistant
 * or a needy one.
 *
 * The invariants worth holding are all about not blocking: the author arrives
 * with everything already answered, both ways out are enabled from the first
 * paint, and a failure to apply their changes still leaves them able to leave.
 */

const isRunning = ref(false)
const apply = vi.fn()

vi.mock('~/composables/forms/useAiClarifications', async () => {
  const lib = await import('../../lib/forms/aiClarifications')

  return {
    useAiClarifications: () => ({
      status: ref('idle'),
      isRunning,
      elapsedSeconds: ref(0),
      defaultAnswers: lib.defaultClarificationAnswers,
      isUnchanged: lib.isClarificationUnchanged,
      instructionsFor: lib.clarificationInstructions,
      coverImageFor: lib.clarificationCoverImage,
      apply,
      cancel: vi.fn(),
    }),
  }
})

const SIGNATURE = {
  header: 'חתימה',
  question: 'האם הלקוח צריך לחתום?',
  kind: 'choice',
  multi_select: false,
  media_query: null,
  media_query_en: null,
  options: [
    { label: 'כן', description: 'הלקוח יחתום במסך.', recommended: true, instruction: null },
    { label: 'לא', description: 'בלי חתימה.', recommended: false, instruction: 'הסר את שדה החתימה' },
  ],
}

const STRUCTURE = {
  title: 'טופס הצעת מחיר',
  properties: [
    { id: 'b1', type: 'text', name: 'שם מלא', required: true },
    { id: 'b2', type: 'email', name: 'אימייל' },
    { id: 'b3', type: 'nf-text', name: 'כותרת' },
  ],
  clarifications: [SIGNATURE],
}

function mountReview(structure = STRUCTURE) {
  return mount(AiClarificationReview, {
    props: { structure, presentationStyle: 'classic' },
    global: {
      stubs: {
        UIcon: { template: '<i />' },
        UButton: {
          props: ['label', 'disabled', 'loading', 'icon'],
          emits: ['click'],
          template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
        },
      },
    },
  })
}

describe('AiClarificationReview', () => {
  beforeEach(() => {
    isRunning.value = false
    apply.mockReset()
    apply.mockResolvedValue({ properties: null, coverImage: undefined, changed: 0 })
  })

  it('renders the decisions the generator made', async () => {
    const wrapper = mountReview()

    expect(wrapper.text()).toContain('האם הלקוח צריך לחתום?')
    expect(wrapper.find('[data-testid="ai-clarification-0"]').exists()).toBe(true)
  })

  // The author is reviewing, not filling anything in. Nothing may block: the
  // way forward works from the first paint, and there is exactly one of it
  // until the author changes something.
  it('lets the author leave immediately, without answering anything', () => {
    const wrapper = mountReview()

    const carryOn = wrapper.get('[data-testid="ai-review-continue"]').element as HTMLButtonElement

    expect(carryOn.disabled).toBe(false)
    expect(wrapper.find('[data-testid="ai-review-skip"]').exists()).toBe(false)
  })

  // Once something changed, leaving unchanged is a different choice from
  // applying, so it earns its own button.
  it('offers to leave unchanged once an answer changes', async () => {
    const wrapper = mountReview()

    await wrapper.get('[data-testid="ai-clarification-0-input-1"]').trigger('change')

    const skip = wrapper.get('[data-testid="ai-review-skip"]').element as HTMLButtonElement
    expect(skip.disabled).toBe(false)
  })

  it('shows the form on a phone, before anything is applied', () => {
    const wrapper = mountReview()

    expect(wrapper.text()).toContain('טופס הצעת מחיר')
  })

  it('carries the form on untouched when nothing was changed', async () => {
    const wrapper = mountReview()

    await wrapper.get('[data-testid="ai-review-continue"]').trigger('click')
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('done')?.at(-1)?.[0]).toEqual({ structure: STRUCTURE })
  })

  // Accepting every recommendation is the common case and must cost nothing.
  it('spends no request when every recommendation stands', async () => {
    const wrapper = mountReview()

    await wrapper.get('[data-testid="ai-review-continue"]').trigger('click')
    await Promise.resolve()

    expect(apply).toHaveBeenCalledTimes(1)
    const [call] = apply.mock.calls
    expect(call[0].answers).toEqual([{ optionIndexes: [0], freeText: '' }])
  })

  it('skips without applying anything at all', async () => {
    const wrapper = mountReview()

    await wrapper.get('[data-testid="ai-clarification-0-input-1"]').trigger('change')
    await wrapper.get('[data-testid="ai-review-skip"]').trigger('click')

    expect(apply).not.toHaveBeenCalled()
    expect(wrapper.emitted('done')?.at(-1)?.[0]).toEqual({ structure: STRUCTURE })
  })

  it('carries an updated block list into the editor', async () => {
    const changed = [{ id: 'b1', type: 'text', name: 'שם מלא' }]
    apply.mockResolvedValue({ properties: changed, coverImage: undefined, changed: 1 })

    const wrapper = mountReview()
    await wrapper.get('[data-testid="ai-review-continue"]').trigger('click')
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('done')?.at(-1)?.[0].structure.properties).toEqual(changed)
  })

  // A picture is a form attribute, applied here rather than through the model,
  // so it has to land even when nothing else changed.
  it('carries a chosen cover image even with no other change', async () => {
    apply.mockResolvedValue({ properties: null, coverImage: 'https://example.test/a.jpg', changed: 0 })

    const wrapper = mountReview()
    await wrapper.get('[data-testid="ai-review-continue"]').trigger('click')
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    const done = wrapper.emitted('done')?.at(-1)?.[0]
    expect(done.structure.cover_picture).toBe('https://example.test/a.jpg')
    expect(done.structure.properties).toEqual(STRUCTURE.properties)
  })

  // The form is already built and already paid for, so a failed refinement is
  // never a dead end.
  it('reports a failure and still lets the author through', async () => {
    apply.mockRejectedValue(new Error('chat_failed'))

    const wrapper = mountReview()
    await wrapper.get('[data-testid="ai-review-continue"]').trigger('click')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-review-error"]').exists()).toBe(true)
    expect(wrapper.emitted('done')).toBeUndefined()
    expect((wrapper.get('[data-testid="ai-review-skip"]').element as HTMLButtonElement).disabled).toBe(false)
  })

  it('says nothing about a turn the author stopped', async () => {
    apply.mockRejectedValue(new Error('chat_cancelled'))

    const wrapper = mountReview()
    await wrapper.get('[data-testid="ai-review-continue"]').trigger('click')
    await Promise.resolve()
    await Promise.resolve()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="ai-review-error"]').exists()).toBe(false)
  })

  it('lists the form it built, skipping layout blocks', () => {
    const wrapper = mountReview()

    expect(wrapper.text()).toContain('שם מלא')
    expect(wrapper.text()).toContain('אימייל')
    expect(wrapper.text()).not.toContain('כותרת')
  })

  it('holds every answer while the form is being updated', async () => {
    isRunning.value = true
    const wrapper = mountReview()

    expect((wrapper.get('[data-testid="ai-clarification-0-input-1"]').element as HTMLInputElement).disabled)
      .toBe(true)
  })
})
