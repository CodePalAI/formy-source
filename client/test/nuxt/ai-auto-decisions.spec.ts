import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'

/**
 * The automatic mode's receipt.
 *
 * It skips the review screen, which is what makes it faster — but the decisions
 * are still made, and an author who cannot see which ones has no way to
 * disagree with them. Without this the mode is a box that produces forms for
 * reasons nobody can inspect.
 *
 * It is body only: the heading and the single way out belong to the editor's
 * entry-notice modal, which is what keeps this out of the editor column where
 * it used to push the whole creator down. Dismissal is covered by that modal's
 * own suite.
 */

const store = reactive({
  aiAutoDecisions: [] as unknown[],
  clearAiAutoDecisions: vi.fn(() => {
    store.aiAutoDecisions = []
  }),
})

// Auto-imports, stubbed the way the chat-modal suite stubs them: the component
// is mounted on its own, without the Nuxt app that would supply them.
;(globalThis as unknown as Record<string, unknown>).useWorkingFormStore = () => store
;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    (params ? `${key}:${JSON.stringify(params)}` : key),
})

const AiAutoDecisions = (
  await import('../../components/open/forms/components/form-components/AiAutoDecisions.vue')
).default

const DECISIONS = [
  {
    header: 'חתימה',
    question: 'האם הלקוח צריך לחתום?',
    kind: 'choice',
    multi_select: false,
    options: [
      { label: 'כן, חתימה לאישור', description: '', recommended: true, instruction: null },
      { label: 'בלי חתימה', description: '', recommended: false, instruction: 'הסר חתימה' },
    ],
  },
  {
    header: 'מעמ',
    question: 'האם להציג סכום כולל מעמ?',
    kind: 'choice',
    multi_select: false,
    options: [
      { label: 'עם מעמ', description: '', recommended: true, instruction: null },
      { label: 'בלי מעמ', description: '', recommended: false, instruction: 'הסר מעמ' },
    ],
  },
]

function mountStrip() {
  return mount(AiAutoDecisions, {
    global: {
      stubs: {
        UIcon: { template: '<i />' },
        UButton: {
          props: ['label', 'disabled', 'icon', 'ariaLabel'],
          emits: ['click'],
          template: '<button @click="$emit(\'click\')">{{ label }}</button>',
        },
      },
    },
  })
}

describe('AiAutoDecisions', () => {
  beforeEach(() => {
    store.aiAutoDecisions = DECISIONS
    store.clearAiAutoDecisions.mockClear()
  })

  it('names every decision that was made without asking', () => {
    const wrapper = mountStrip()

    expect(wrapper.text()).toContain('חתימה')
    expect(wrapper.text()).toContain('מעמ')
  })

  // The answer that was applied, not the question that was skipped: an author
  // scanning this wants to know what their form does, and the question only
  // becomes interesting once they disagree with the answer.
  it('shows the answer that was applied, not the question', () => {
    const wrapper = mountStrip()

    expect(wrapper.text()).toContain('כן, חתימה לאישור')
    expect(wrapper.text()).toContain('עם מעמ')
    expect(wrapper.text()).not.toContain('האם הלקוח צריך לחתום?')
  })

  it('shows only the recommended answer, which is the one autopilot applied', () => {
    const wrapper = mountStrip()

    expect(wrapper.text()).not.toContain('בלי חתימה')
    expect(wrapper.text()).not.toContain('בלי מעמ')
  })

  it('renders nothing at all after any other kind of start', () => {
    store.aiAutoDecisions = []

    expect(mountStrip().find('[data-testid="ai-auto-decisions"]').exists()).toBe(false)
  })

  // The chrome belongs to the entry-notice modal, so the strip cannot carry a
  // second close control that settles the decisions behind the modal's back.
  it('leaves closing to the modal that frames it', () => {
    const wrapper = mountStrip()

    expect(wrapper.find('[data-testid="ai-auto-decisions-dismiss"]').exists()).toBe(false)
    expect(store.clearAiAutoDecisions).not.toHaveBeenCalled()
  })

  // A question the repair layer left without a flagged answer still has to read
  // as a sentence rather than a blank.
  it('falls back to the first answer when none is flagged', () => {
    store.aiAutoDecisions = [{
      header: 'עותק',
      question: 'לשלוח עותק?',
      kind: 'choice',
      multi_select: false,
      options: [
        { label: 'כן, שלחו עותק', description: '', recommended: false, instruction: null },
        { label: 'לא', description: '', recommended: false, instruction: 'בטל עותק' },
      ],
    }]

    expect(mountStrip().text()).toContain('כן, שלחו עותק')
  })

  it('survives a decision that arrived with no options', () => {
    store.aiAutoDecisions = [{
      header: 'ריק',
      question: '?',
      kind: 'choice',
      multi_select: false,
      options: [],
    }]

    expect(mountStrip().text()).toContain('ריק')
  })
})
