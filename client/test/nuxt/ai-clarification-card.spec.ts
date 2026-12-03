import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import AiClarificationCard from '~/components/pages/forms/create/AiClarificationCard.vue'

/**
 * The card is the whole feature's surface: it is where the decisions the
 * generator made are put back to someone who runs a business and has never
 * configured software. Everything here is about that reader.
 */

const isFeatureEnabled = ref(true)
mockNuxtImport('useFeatureFlagRef', () => () => isFeatureEnabled)

// Explicitly imported by `UnsplashImages` rather than auto-imported, so it is
// mocked as a module. The picker's own behaviour is covered where it lives;
// here it only needs to mount.
vi.mock('~/composables/query/useContent', () => ({
  useContent: () => ({
    unsplash: {
      list: () => ({ data: ref([]), isLoading: ref(false) }),
    },
  }),
}))

vi.mock('~/api/content', () => ({
  contentApi: { unsplash: { download: vi.fn() } },
}))

function question(overrides = {}) {
  return {
    header: 'חתימה',
    question: 'האם הלקוח צריך לחתום על ההצעה?',
    kind: 'choice',
    multi_select: false,
    media_query: null,
    media_query_en: null,
    options: [
      {
        label: 'כן, חתימה לאישור',
        description: 'הלקוח יאשר את ההצעה בחתימה לפני השליחה.',
        recommended: true,
        instruction: null,
      },
      {
        label: 'בלי חתימה',
        description: 'האישור ייעשה במילוי הטופס בלבד.',
        recommended: false,
        instruction: 'הסר את שדה החתימה',
      },
    ],
    ...overrides,
  }
}

function mountCard(props = {}) {
  return mountSuspended(AiClarificationCard, {
    props: {
      clarification: question(),
      index: 0,
      modelValue: { optionIndexes: [0], freeText: '' },
      ...props,
    },
    global: {
      // Same stubs the chat-modal suite uses: the icons are decoration, and
      // leaving them unresolved fills the run with warnings that would hide a
      // real one.
      stubs: {
        UIcon: { template: '<i />' },
        USkeleton: { template: '<span />' },
        UInput: { template: '<input />' },
        UButton: {
          props: ['label', 'disabled', 'type', 'icon'],
          emits: ['click'],
          template: '<button :type="type || \'button\'" :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>',
        },
      },
    },
  })
}

describe('AiClarificationCard', () => {
  beforeEach(() => {
    isFeatureEnabled.value = true
  })

  it('renders the decision and both of its answers', async () => {
    const wrapper = await mountCard()

    expect(wrapper.text()).toContain('האם הלקוח צריך לחתום על ההצעה?')
    expect(wrapper.text()).toContain('כן, חתימה לאישור')
    expect(wrapper.text()).toContain('בלי חתימה')
  })

  // Every option says what it means for the business, not what it does to the
  // form. Without the consequence a card is a list of words to guess between.
  it('shows the consequence of each answer, not just its name', async () => {
    const wrapper = await mountCard()

    expect(wrapper.text()).toContain('הלקוח יאשר את ההצעה בחתימה לפני השליחה.')
    expect(wrapper.text()).toContain('האישור ייעשה במילוי הטופס בלבד.')
  })

  // Named on the option itself so the recommendation cannot drift from the
  // answer it describes, or from the one the automatic mode applies.
  it('marks exactly the recommended answer', async () => {
    const wrapper = await mountCard()

    expect(wrapper.find('[data-testid="ai-clarification-0-recommended-0"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="ai-clarification-0-recommended-1"]').exists()).toBe(false)
  })

  it('opens with the recommended answer already chosen', async () => {
    const wrapper = await mountCard()
    const input = wrapper.get('[data-testid="ai-clarification-0-input-0"]').element as HTMLInputElement

    expect(input.checked).toBe(true)
  })

  it('reports a different answer without losing anything else', async () => {
    const wrapper = await mountCard({
      modelValue: { optionIndexes: [0], freeText: '', mediaUrl: 'https://example.test/a.jpg' },
    })

    await wrapper.get('[data-testid="ai-clarification-0-input-1"]').trigger('change')

    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toEqual({
      optionIndexes: [1],
      freeText: '',
      mediaUrl: 'https://example.test/a.jpg',
    })
  })

  describe('a question that takes several answers', () => {
    const multi = () => question({
      header: 'פרטים',
      question: 'מה עוד לאסוף?',
      multi_select: true,
      options: [
        { label: 'טלפון', description: '', recommended: true, instruction: null },
        { label: 'כתובת', description: '', recommended: false, instruction: 'הוסף כתובת' },
        { label: 'תעודת זהות', description: '', recommended: false, instruction: 'הוסף ת"ז' },
      ],
    })

    it('uses checkboxes rather than radios', async () => {
      const wrapper = await mountCard({ clarification: multi() })
      const input = wrapper.get('[data-testid="ai-clarification-0-input-0"]').element as HTMLInputElement

      expect(input.type).toBe('checkbox')
    })

    it('adds to the selection instead of replacing it', async () => {
      const wrapper = await mountCard({ clarification: multi() })

      await wrapper.get('[data-testid="ai-clarification-0-input-1"]').trigger('change')

      expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toMatchObject({ optionIndexes: [0, 1] })
    })

    it('removes an answer that is unticked', async () => {
      const wrapper = await mountCard({
        clarification: multi(),
        modelValue: { optionIndexes: [0, 1], freeText: '' },
      })

      await wrapper.get('[data-testid="ai-clarification-0-input-0"]').trigger('change')

      expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toMatchObject({ optionIndexes: [1] })
    })
  })

  // Added by the interface, never by the model: a model asked to write its own
  // escape hatch sometimes writes a fourth real option instead, and then there
  // is no way out of the question at all.
  describe('the way out of a question', () => {
    it('offers a free-text answer on every question', async () => {
      const wrapper = await mountCard()

      expect(wrapper.find('[data-testid="ai-clarification-0-other-toggle"]').exists()).toBe(true)
    })

    it('reports what was typed alongside the chosen answer', async () => {
      const wrapper = await mountCard()

      await wrapper.get('[data-testid="ai-clarification-0-other-toggle"]').trigger('click')
      const field = wrapper.get('[data-testid="ai-clarification-0-other-input"]')
      await field.setValue('רק אם הסכום מעל 5000')

      expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toMatchObject({
        optionIndexes: [0],
        freeText: 'רק אם הסכום מעל 5000',
      })
    })
  })

  describe('a decision answered with a picture', () => {
    const image = () => question({
      header: 'תמונת נושא',
      question: 'נוסיף תמונה בראש הטופס?',
      kind: 'image',
      media_query: 'מצלמות אבטחה',
      media_query_en: 'security cameras',
      options: [
        { label: 'כן', description: '', recommended: true, instruction: null },
        { label: 'בלי תמונה', description: '', recommended: false, instruction: 'הסר את התמונה' },
      ],
    })

    it('offers the picker under the answer that keeps the image', async () => {
      const wrapper = await mountCard({
        clarification: image(),
        modelValue: { optionIndexes: [0], freeText: '' },
      })

      expect(wrapper.findComponent({ name: 'UnsplashImages' }).exists()).toBe(true)
    })

    it('hides the picker when the author asked for no image', async () => {
      const wrapper = await mountCard({
        clarification: image(),
        modelValue: { optionIndexes: [1], freeText: '' },
      })

      expect(wrapper.findComponent({ name: 'UnsplashImages' }).exists()).toBe(false)
    })

    it('never offers a picker on a question answered in words', async () => {
      const wrapper = await mountCard()

      expect(wrapper.findComponent({ name: 'UnsplashImages' }).exists()).toBe(false)
    })
  })

  it('cannot be answered while the form is being updated', async () => {
    const wrapper = await mountCard({ disabled: true })
    const input = wrapper.get('[data-testid="ai-clarification-0-input-1"]').element as HTMLInputElement

    expect(input.disabled).toBe(true)
  })
})
