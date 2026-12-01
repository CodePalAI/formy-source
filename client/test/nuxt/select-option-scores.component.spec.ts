// @vitest-environment nuxt
import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import SelectOptionScores from '~/components/open/forms/fields/components/SelectOptionScores.vue'

// Echoing the key plus its params is enough to assert *which* line rendered
// and what numbers it names, without pinning the copy itself.
const translate = (key: string, params?: Record<string, unknown>) => (
  params ? `${key}:${Object.values(params).join(',')}` : key
)

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }),
}))
vi.stubGlobal('useI18n', () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }))

/**
 * The points table an author fills in to turn a `select` question into a quiz
 * answer worth something.
 *
 * Every assertion here stands for a way the table could quietly lie to her: a
 * box showing a `0` she never typed, a row that silently stops counting after
 * a rename, a default that overwrites a score she set, or a range hint that
 * tells her to write result bands her form can never reach.
 */

// Reactive, because the editor hands this panel a live field: options are
// added, renamed and re-imported underneath it while it is open.
const field = (overrides: Record<string, unknown> = {}) => reactive({
  id: 'q1',
  name: 'שאלה',
  type: 'select',
  select: {
    options: [
      { id: 'a', name: 'כמעט אף פעם' },
      { id: 'b', name: 'לפעמים' },
      { id: 'c', name: 'לעיתים קרובות' },
    ],
  },
  ...overrides,
})

const mountScores = (subject: Record<string, unknown>) => mount(SelectOptionScores, {
  props: { field: subject },
  global: {
    mocks: { $t: translate },
    stubs: {
      FieldSettingToggle: {
        props: ['modelValue', 'form', 'name'],
        template: '<button class="toggle" @click="$emit(\'update:modelValue\', !form[name])" />',
      },
    },
  },
})

const boxes = (wrapper: ReturnType<typeof mountScores>) => wrapper.findAll('input[type="number"]')

describe('SelectOptionScores', () => {
  it('shows nothing but the toggle until scoring is turned on', () => {
    const wrapper = mountScores(field())

    // An author who does not run quizzes never sees a points table.
    expect(boxes(wrapper)).toHaveLength(0)
  })

  it('seeds a 1..n scale on the first click, which is what a questionnaire almost always wants', async () => {
    const subject = field()
    const wrapper = mountScores(subject)

    await wrapper.find('.toggle').trigger('click')

    expect(subject.option_scores_enabled).toBe(true)
    expect(subject.select.options.map((option) => option.score)).toEqual([1, 2, 3])
    expect(boxes(wrapper).map((box) => box.element.value)).toEqual(['1', '2', '3'])
  })

  it('never overwrites points the author already set', async () => {
    const subject = field({
      select: { options: [{ id: 'a', name: 'א', score: 7 }, { id: 'b', name: 'ב' }] },
    })

    await mountScores(subject).find('.toggle').trigger('click')

    expect(subject.select.options.map((option) => option.score)).toEqual([7, 2])
  })

  it('leaves a box the author deliberately cleared empty rather than showing a 0 she never typed', async () => {
    const subject = field({ option_scores_enabled: true })
    const wrapper = mountScores(subject)

    const box = boxes(wrapper)[0]
    await box.setValue('')

    expect(subject.select.options[0].score).toBeNull()
    expect(boxes(wrapper)[0].element.value).toBe('')
  })

  it('accepts zero, a negative penalty and a fraction', async () => {
    const subject = field({ option_scores_enabled: true })
    const wrapper = mountScores(subject)

    await boxes(wrapper)[0].setValue('0')
    await boxes(wrapper)[1].setValue('-2')
    await boxes(wrapper)[2].setValue('1.5')

    expect(subject.select.options.map((option) => option.score)).toEqual([0, -2, 1.5])
  })

  it('scores a row added after the fact, so the table is never silently short', async () => {
    const subject = field({ option_scores_enabled: true })
    const wrapper = mountScores(subject)
    await wrapper.vm.$nextTick()

    subject.select = {
      options: [...subject.select.options, { id: 'd', name: 'תמיד' }],
    }
    await wrapper.vm.$nextTick()

    expect(subject.select.options[3].score).toBe(4)
  })

  it('scores a renamed row, which the legacy textarea editor rebuilds from scratch', async () => {
    const subject = field({ option_scores_enabled: true })
    const wrapper = mountScores(subject)
    await wrapper.vm.$nextTick()

    // Typing in the one-option-per-line box replaces the whole list; a row that
    // came back without its score would sit there reading as 0.
    subject.select = { options: [{ id: 'לפעמים בלבד', name: 'לפעמים בלבד' }] }
    await wrapper.vm.$nextTick()

    expect(subject.select.options[0].score).toBe(1)
  })

  it('tells the author the span this question contributes', async () => {
    const subject = field({ option_scores_enabled: true })
    const wrapper = mountScores(subject)
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('editor.field_options.option_scores.range_hint:1,3')
  })

  it('reads a multi-select as any subset of its answers, not as one pick', async () => {
    const subject = field({
      type: 'multi_select',
      option_scores_enabled: true,
      multi_select: {
        options: [
          { id: 'a', name: 'א', score: -1 },
          { id: 'b', name: 'ב', score: 2 },
          { id: 'c', name: 'ג', score: 3 },
        ],
      },
    })

    const wrapper = mountScores(subject)

    // Every positive answer can be ticked at once, so the ceiling is their sum.
    expect(wrapper.text()).toContain('editor.field_options.option_scores.range_hint:-1,5')
  })

  it('says so plainly when there are no answers to score yet', () => {
    const subject = field({ option_scores_enabled: true, select: { options: [] } })

    expect(mountScores(subject).text()).toContain('editor.field_options.option_scores.no_options')
  })

  it('labels every box with its answer, so the table is usable without sight of the row', async () => {
    const wrapper = mountScores(field({ option_scores_enabled: true }))

    expect(boxes(wrapper).map((box) => box.attributes('aria-label'))).toEqual([
      'editor.field_options.option_scores.points_for:כמעט אף פעם',
      'editor.field_options.option_scores.points_for:לפעמים',
      'editor.field_options.option_scores.points_for:לעיתים קרובות',
    ])
  })
})
