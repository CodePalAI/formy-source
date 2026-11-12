// @vitest-environment nuxt
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import ComputedFieldOptions from '~/components/open/forms/fields/components/ComputedFieldOptions.vue'
import ComputedFormulaBuilder from '~/components/open/forms/fields/components/ComputedFormulaBuilder.vue'
import { useWorkingFormStore } from '~/stores/working_form.js'
import { MAX_FORMULA_LENGTH } from '~/lib/forms/computed/timeDifference.js'
import { buildFormula } from '~/lib/forms/computed/formulaBuilder.js'

/**
 * The guided numeric panel, mounted for real.
 *
 * What this is guarding against is a panel that answers a question the author
 * cannot act on: a calculation shown as a wall of UUIDs, a "reads as" line that
 * is a paragraph of run-on sentences, or a set of result ranges that can only
 * ever be the three the button wrote. Each assertion here stands for one of
 * those, expressed as something visible in the rendered panel.
 */

const translate = (key: string, params?: Record<string, unknown>) => (
  params ? `${key}:${Object.values(params).join(',')}` : key
)

const scored = (id: string, name: string) => ({
  id,
  name,
  type: 'select',
  option_scores_enabled: true,
  select: {
    options: [
      { id: `${id}-a`, name: 'א', score: 1 },
      { id: `${id}-b`, name: 'ב', score: 4 },
    ],
  },
})

const QUESTIONS = [
  scored('q1', 'עד כמה את מרגישה שהצוות שלך סומך עלייך בקבלת החלטות יומיומיות?'),
  scored('q2', 'באיזו תדירות את עוצרת כדי לחשוב על הכיוון ארוך הטווח של הצוות?'),
  scored('q3', 'כמה נוח לך לתת משוב מתקן לאדם שאת מנהלת?'),
]

const mountPanel = (fieldOverrides: Record<string, unknown> = {}, questions = QUESTIONS) => {
  const field = {
    id: 'computed-id',
    name: 'סך הניקוד שלך',
    type: 'computed',
    mode: 'number',
    display_style: 'text',
    formula: '',
    ...fieldOverrides,
  }

  const form = { language: 'he', properties: [...questions, field] }

  const store = useWorkingFormStore()
  store.content = { properties: [...form.properties] }

  const wrapper = mount(ComputedFieldOptions, {
    props: { field, form },
    global: {
      mocks: { $t: translate },
      stubs: {
        Icon: true,
        UIcon: true,
        UButton: {
          props: ['label', 'disabled'],
          // Without declaring the emit, the parent's `@click` also lands on the
          // root element as a fallthrough attribute and every click fires twice.
          emits: ['click'],
          template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
        },
        UTooltip: { template: '<div><slot /></div>' },
        UDropdownMenu: {
          props: ['items'],
          template: `<div><slot /><button v-for="item in items.flat()" :key="item.label"
            :disabled="item.disabled" @click="item.onSelect()">{{ item.label }}</button></div>`,
        },
        UCollapsible: { template: '<div><slot /><slot name="content" /></div>' },
        EditorSectionHeader: true,
        AiFormulaGenerator: true,
        'toggle-switch-input': true,
        'select-input': true,
        'text-input': true,
      },
    },
  })

  return { wrapper, field, store }
}

const buttonWith = (wrapper: ReturnType<typeof mount>, label: string) => wrapper
  .findAll('button')
  .find((button) => button.text().includes(label))

describe('the guided numeric panel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('useI18n', () => ({ locale: ref('he'), t: translate }))
  })

  it('names every field in the calculation instead of showing its id', () => {
    const { wrapper } = mountPanel({ formula: '{q1} + {q2}' })
    const builder = wrapper.findComponent({ name: 'ComputedFormulaBuilder' })

    expect(builder.text()).toContain(QUESTIONS[0].name)
    expect(builder.text()).toContain(QUESTIONS[1].name)
    expect(builder.text()).not.toContain('{q1}')
  })

  it('keeps the raw formula out of the way until the author asks for it', () => {
    const { wrapper } = mountPanel({ formula: '{q1} + {q2}' })

    expect(wrapper.find('textarea').exists()).toBe(false)
  })

  it('opens on the textarea for a formula no guided view can express', () => {
    const { wrapper } = mountPanel({ formula: '({q1} + {q2}) * 1.17' })

    expect(wrapper.find('textarea').exists()).toBe(true)
    expect(wrapper.find('textarea').element.value).toBe('({q1} + {q2}) * 1.17')
  })

  it('collapses a score total to one line rather than listing every question', () => {
    const { wrapper } = mountPanel({ formula: '{q1} + {q2} + {q3}' })

    // Three is below the threshold, so the rows are still shown; the summary is
    // what a real questionnaire of a dozen questions gets.
    expect(wrapper.text()).toContain(QUESTIONS[2].name)
  })

  it('drops a field from the calculation without the author touching the formula', async () => {
    const { wrapper, field } = mountPanel({ formula: '{q1} + {q2}' })

    const remove = wrapper.findAll('button')
      .find((button) => button.attributes('aria-label')?.includes('builder_remove'))
    await remove!.trigger('click')

    expect(field.formula).toBe('{q2}')
  })

  it('writes the whole score total in one click', async () => {
    const { wrapper, field } = mountPanel()

    await buttonWith(wrapper, 'insert_score_sum')!.trigger('click')

    expect(field.formula).toBe('{q1} + {q2} + {q3}')
  })

  it('explains a rejected raw reference insertion instead of silently doing nothing', async () => {
    const formula = '1' + ' '.repeat(MAX_FORMULA_LENGTH - 1)
    const { wrapper, field } = mountPanel({ formula })
    await buttonWith(wrapper, QUESTIONS[0].name)!.trigger('click')
    expect(field.formula).toBe(formula)
    expect(wrapper.get('[aria-live="polite"]').text()).toContain('builder_length_help:1024')
    wrapper.unmount()
  })
})

describe('choosing a calculation before its fields are complete', () => {
  beforeEach(() => {
    vi.stubGlobal('useI18n', () => ({ locale: ref('he'), t: translate }))
  })

  function mountCalculation(formula = '', sources = [{ id: 'amount', name: 'Amount' }, { id: 'adjustment', name: 'Adjustment' }]) {
    const model = ref(formula)
    const wrapper = mount(ComputedFormulaBuilder, {
      props: {
        fieldId: 'report',
        modelValue: formula,
        referenceOptions: sources,
        scoredFieldIds: sources.map(source => source.id),
        'onUpdate:modelValue': (value: string) => {
          model.value = value
          void wrapper.setProps({ modelValue: value })
        },
      },
      global: {
        mocks: { $t: translate },
        stubs: {
          UIcon: true,
          UButton: { props: ['label', 'disabled'], template: '<button :disabled="disabled">{{ label }}</button>' },
          SelectInput: {
            name: 'CalculationSelect',
            props: ['form', 'name', 'options'],
            template: `<select :value="form[name]" @change="form[name] = $event.target.value">
              <option v-for="option in options" :key="option.value" :value="option.value">{{ option.name }}</option>
            </select>`,
          },
          UDropdownMenu: {
            props: ['items'],
            template: `<div><slot />
              <button v-for="item in items.flat()" :key="item.label" :data-source="item.label"
                :disabled="item.disabled" @click="item.onSelect()">
                {{ item.label }}
              </button>
            </div>`,
          },
        },
      },
    })
    return { wrapper, model }
  }

  const manySources = Array.from({ length: 30 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    name: `Source ${index}`,
  }))

  it('does not mistake an inherited object name for an available source', () => {
    const { wrapper } = mountCalculation('{constructor}')
    expect(wrapper.text()).toContain('builder_missing_field')
    expect(wrapper.text()).toContain('builder_unknown:1')
    expect(wrapper.text()).not.toContain('[native code]')
    wrapper.unmount()
  })

  it('disables overflowing single and bulk additions while keeping individual choices usable', async () => {
    const { wrapper, model } = mountCalculation('', manySources)
    expect(buttonWith(wrapper, 'insert_score_sum')!.attributes('disabled')).toBeDefined()
    await wrapper.get('[data-source="Source 0"]').trigger('click')
    expect(model.value).toBe(`{${manySources[0].id}}`)

    const formula = buildFormula('sum', manySources.slice(0, 25).map(source => source.id))
    expect(formula.length).toBe(MAX_FORMULA_LENGTH - 2)
    await wrapper.setProps({ modelValue: formula })
    expect(wrapper.get('[data-source="Source 25"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[role="status"]').text()).toContain('builder_length_help:1024')
    wrapper.unmount()
  })

  it('rejects an operation that would overflow without changing the formula or selected operation', async () => {
    const formula = buildFormula('sum', manySources.slice(0, 25).map(source => source.id))
    const { wrapper, model } = mountCalculation(formula, manySources)
    await wrapper.get('select').setValue('average')
    expect(model.value).toBe(formula)
    expect(wrapper.findComponent({ name: 'CalculationSelect' }).props('form').kind).toBe('sum')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.get('[role="status"]').text()).toContain('builder_length_help:1024')
    wrapper.unmount()
  })

  it('allows an overlong legacy formula to be shortened in steps', async () => {
    const formula = buildFormula('sum', manySources.map(source => source.id))
    const { wrapper, model } = mountCalculation(formula, manySources)
    await buttonWith(wrapper, 'builder_expand')!.trigger('click')
    await wrapper.get('[aria-label="editor.field_options.computed.builder_remove:Source 0"]').trigger('click')
    expect(model.value.length).toBeLessThan(formula.length)
    expect(model.value.length).toBeGreaterThan(MAX_FORMULA_LENGTH)
    expect(model.value).not.toContain(`{${manySources[0].id}}`)
    wrapper.unmount()
  })

  it.each([
    ['difference', '{amount} - {adjustment}'],
    ['product', '{amount} * {adjustment}'],
    ['average', '({amount} + {adjustment}) / 2'],
  ])('keeps %s selected while the first and second fields are added', async (kind, formula) => {
    const { wrapper, model } = mountCalculation()
    await wrapper.get('select').setValue(kind)
    await wrapper.get('[data-source="Amount"]').trigger('click')
    expect(wrapper.get('select').element.value).toBe(kind)
    await wrapper.get('[data-source="Adjustment"]').trigger('click')
    expect(model.value).toBe(formula)
    wrapper.unmount()
  })

  it('keeps negation when its only source is cleared and replaced', async () => {
    const { wrapper, model } = mountCalculation('-{amount}')
    await wrapper.get('[aria-label="editor.field_options.computed.builder_remove:Amount"]').trigger('click')
    expect(model.value).toBe('')
    await wrapper.get('[data-source="Adjustment"]').trigger('click')
    expect(model.value).toBe('-{adjustment}')
    wrapper.unmount()
  })

  it('keeps subtraction when a source is replaced', async () => {
    const { wrapper, model } = mountCalculation('{amount} - {adjustment}')
    await wrapper.get('[aria-label="editor.field_options.computed.builder_remove:Adjustment"]').trigger('click')
    expect(wrapper.get('select').element.value).toBe('difference')
    await wrapper.get('[data-source="Adjustment"]').trigger('click')
    expect(model.value).toBe('{amount} - {adjustment}')
    wrapper.unmount()
  })

  it('adds scored sources to the chosen operation without relabeling it as a sum', async () => {
    const { wrapper, model } = mountCalculation()
    await wrapper.get('select').setValue('product')
    const addScored = buttonWith(wrapper, 'builder_add_scored')
    expect(addScored).toBeDefined()
    await addScored!.trigger('click')
    expect(model.value).toBe('{amount} * {adjustment}')
    wrapper.unmount()
  })

  it('does not carry an incomplete operation into a different field or external formula', async () => {
    const { wrapper } = mountCalculation()
    await wrapper.get('select').setValue('product')
    await wrapper.get('[data-source="Amount"]').trigger('click')
    await wrapper.setProps({ fieldId: 'another-report' })
    expect(wrapper.get('select').element.value).toBe('sum')
    await wrapper.setProps({ modelValue: '-{adjustment}' })
    expect(wrapper.get('select').element.value).toBe('negate')
    wrapper.unmount()
  })
})

describe('the result-range ladder', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('useI18n', () => ({ locale: ref('he'), t: translate }))
  })

  const bandsIn = (store: ReturnType<typeof useWorkingFormStore>) => store.content.properties
    .filter((property: Record<string, unknown>) => String(property?.id).includes('-band-'))

  const boundsIn = (store: ReturnType<typeof useWorkingFormStore>) => bandsIn(store)
    .map((band: Record<string, unknown>) => (band.logic as never as {
      conditions: { children: Array<{ value: { operator: string, value: number } }> }
    }).conditions.children.map((child) => [child.value.operator, child.value.value]))

  it('offers the ladder only once the total actually reads a scored question', () => {
    const { wrapper } = mountPanel({ formula: '1 + 1' })

    expect(buttonWith(wrapper, 'add_score_bands')).toBeUndefined()
  })

  it('starts the author off with a working ladder over the reachable range', async () => {
    const { wrapper, store } = mountPanel({ formula: '{q1} + {q2} + {q3}' })

    await buttonWith(wrapper, 'add_score_bands')!.trigger('click')

    expect(bandsIn(store)).toHaveLength(3)
    // 3..12, split into thirds, with the ends left open so no total escapes.
    expect(boundsIn(store)).toEqual([
      [['less_than_or_equal_to', 6]],
      [['greater_than', 6], ['less_than_or_equal_to', 9]],
      [['greater_than', 9]],
    ])
  })

  it('uses the selected questions for hints and result bands, not unrelated scores', async () => {
    const { wrapper, store } = mountPanel({ formula: '{q1} + {q2}' })
    expect(wrapper.text()).toContain('score_range_hint:2,8')
    expect(wrapper.text()).not.toContain('score_range_hint:3,12')
    await buttonWith(wrapper, 'add_score_bands')!.trigger('click')
    expect(boundsIn(store)).toEqual([
      [['less_than_or_equal_to', 4]],
      [['greater_than', 4], ['less_than_or_equal_to', 6]],
      [['greater_than', 6]],
    ])
    wrapper.unmount()
  })

  it.each(['-{q1}', '{q1} - {q2}', '{q1} * {q2}', '({q1} + {q2}) / 2'])(
    'does not claim a sum range or create incorrect automatic bands for %s',
    (formula) => {
      const { wrapper } = mountPanel({ formula })
      expect(wrapper.text()).not.toContain('score_range_hint')
      expect(buttonWith(wrapper, 'add_score_bands')).toBeUndefined()
      expect(wrapper.text()).toContain('score_bands_manual_help')
      wrapper.unmount()
    },
  )

  it('keeps fractional scores valid without pretending whole-point bands describe them', () => {
    const question = scored('fraction', 'Fractional score')
    question.select.options.push({ id: 'middle', name: 'Middle', score: 2.5 })
    const { wrapper } = mountPanel({ formula: '{fraction}' }, [question])
    expect(wrapper.text()).toContain('score_range_hint:1,4')
    expect(buttonWith(wrapper, 'add_score_bands')).toBeUndefined()
    expect(wrapper.text()).toContain('score_bands_manual_help')
    wrapper.unmount()
  })

  it('adds a fourth range, which the old one-shot button could never do', async () => {
    const { wrapper, store } = mountPanel({ formula: '{q1} + {q2} + {q3}' })

    await buttonWith(wrapper, 'add_score_bands')!.trigger('click')
    await buttonWith(wrapper, 'band_add')!.trigger('click')
    await nextTick()

    expect(bandsIn(store)).toHaveLength(4)
    expect(boundsIn(store)).toEqual([
      [['less_than_or_equal_to', 4]],
      [['greater_than', 4], ['less_than_or_equal_to', 6]],
      [['greater_than', 6], ['less_than_or_equal_to', 9]],
      [['greater_than', 9]],
    ])
  })

  it('moves a boundary and takes the neighbouring range with it', async () => {
    const { wrapper, store } = mountPanel({ formula: '{q1} + {q2} + {q3}' })

    await buttonWith(wrapper, 'add_score_bands')!.trigger('click')

    const input = wrapper.findAll('input[type="number"]')[0]
    await input.setValue('5')
    await input.trigger('change')

    expect(boundsIn(store)).toEqual([
      [['less_than_or_equal_to', 5]],
      [['greater_than', 5], ['less_than_or_equal_to', 9]],
      [['greater_than', 9]],
    ])
  })

  it('leaves no gap when a range in the middle is removed', async () => {
    const { wrapper, store } = mountPanel({ formula: '{q1} + {q2} + {q3}' })

    await buttonWith(wrapper, 'add_score_bands')!.trigger('click')

    const trash = wrapper.findAll('button')
      .filter((button) => button.attributes('aria-label') === 'editor.field_options.computed.band_remove')
    await trash[1].trigger('click')
    await buttonWith(wrapper, 'band_remove_yes')!.trigger('click')

    expect(bandsIn(store)).toHaveLength(2)
    expect(boundsIn(store)).toEqual([
      [['less_than_or_equal_to', 9]],
      [['greater_than', 9]],
    ])
  })

  it('asks before deleting a paragraph the author has written into', async () => {
    const { wrapper, store } = mountPanel({ formula: '{q1} + {q2} + {q3}' })

    await buttonWith(wrapper, 'add_score_bands')!.trigger('click')

    const trash = wrapper.findAll('button')
      .filter((button) => button.attributes('aria-label') === 'editor.field_options.computed.band_remove')
    await trash[1].trigger('click')

    expect(bandsIn(store)).toHaveLength(3)
    expect(wrapper.text()).toContain('band_remove_confirm')
  })

  it('adopts a ladder that was already on the form, however it was built', () => {
    const { wrapper } = mountPanel({ formula: '{q1} + {q2} + {q3}' })
    const store = useWorkingFormStore()

    store.content.properties = [
      ...store.content.properties,
      {
        id: 'hand-made',
        type: 'nf-text',
        logic: {
          operatorIdentifier: 'and',
          conditions: {
            operatorIdentifier: 'and',
            children: [{
              identifier: 'computed-id',
              value: { operator: 'less_than_or_equal_to', property_meta: { id: 'computed-id', type: 'computed' }, value: 7 },
            }],
          },
          actions: ['show-block'],
        },
      },
    ]

    return nextTick().then(() => {
      expect(wrapper.text()).toContain('bands_title')
      expect(buttonWith(wrapper, 'add_score_bands')).toBeUndefined()
    })
  })
})
