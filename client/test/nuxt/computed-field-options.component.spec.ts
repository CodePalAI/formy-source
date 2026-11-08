// @vitest-environment nuxt
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import ComputedFieldOptions from '~/components/open/forms/fields/components/ComputedFieldOptions.vue'
import { useWorkingFormStore } from '~/stores/working_form.js'

/**
 * The authoring panel for `computed`, mounted for real.
 *
 * Every assertion here stands for a control an author could act on and get
 * either nothing or the wrong thing back: a radio group with no option
 * selected, an example describing a format the field is not using, a preview
 * of a state the field never reaches, or a button that adds a second copy of
 * the block it already added.
 */

const HE = {
  'editor.field_options.computed.format_hours_minutes': 'שעות ודקות',
  'editor.field_options.computed.format_days_hours': 'ימים, שעות ודקות',
  'editor.field_options.computed.format_clock': 'שעון',
  'editor.field_options.computed.format_minutes': 'דקות',
  'editor.field_options.computed.format_decimal_hours': 'שעות עשרוניות',
  'editor.field_options.computed.style_long': 'ארוך',
  'editor.field_options.computed.style_short': 'קצר',
  'editor.field_options.computed.preview_nothing': 'לא יוצג דבר',
}

const translate = (key: string) => HE[key] ?? key

const dateField = (id: string, name: string) => ({
  id,
  name,
  type: 'date',
})

const form = () => ({
  language: 'he',
  properties: [
    dateField('entrance', 'כניסה'),
    dateField('leaving', 'יציאה'),
    { id: 'computed-id', name: 'משך השהייה', type: 'computed' },
  ],
})

const mountPanel = (field: Record<string, unknown>) => {
  const store = useWorkingFormStore()
  const config = form()
  config.properties[2] = field as never
  store.content = config

  return mount(ComputedFieldOptions, {
    props: { field, form: config },
    global: {
      mocks: { $t: translate },
      stubs: {
        Icon: true,
        UIcon: true,
        UButton: {
          props: ['label', 'disabled'],
          template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
        },
        UTooltip: { template: '<div><slot /></div>' },
        EditorSectionHeader: true,
        // The AI generator owns its own workspace/plan context and is covered
        // by its own spec; stubbing keeps this one about the authoring panel.
        AiFormulaGenerator: true,
        'toggle-switch-input': true,
        'select-input': true,
        'text-input': true,
      },
    },
  })
}

const timeField = (overrides: Record<string, unknown> = {}) => ({
  id: 'computed-id',
  name: 'משך השהייה',
  type: 'computed',
  mode: 'time_difference',
  from_field: 'entrance',
  to_field: 'leaving',
  formula: '{leaving} - {entrance}',
  ...overrides,
})

describe('ComputedFieldOptions (mounted)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('useI18n', () => ({
      locale: ref('he'),
      t: translate,
    }))
  })

  // A field authored before the guided builder carries no `mode`, which left
  // the mode radio group rendering with nothing marked while the panel below
  // it showed the numeric branch.
  it('shows legacy defaults without creating a schema edit when the panel opens', () => {
    const field = { id: 'legacy', name: 'סכום', type: 'computed', formula: '{a} + {b}' }
    const original = structuredClone(field)
    const wrapper = mountPanel(field)

    expect(wrapper.find('#legacy-computed-mode [role="radio"][aria-checked="true"]').text())
      .toContain('editor.field_options.computed.mode_number')
    expect(wrapper.find('#legacy-display-style [role="radio"][aria-checked="true"]').text())
      .toContain('editor.field_options.computed.display_style_input')
    expect(field).toEqual(original)
    wrapper.unmount()
    mountPanel(field)
    expect(field).toEqual(original)
  })

  it('resolves a legacy duration display style without persisting a default', () => {
    const field = timeField()
    const original = structuredClone(field)
    const wrapper = mountPanel(field)

    expect(wrapper.vm.choiceForm.display_style).toBe('text')
    expect(field).toEqual(original)
  })

  it('reads missing date-part choices from the formula and persists explicit changes only', () => {
    const field = {
      id: 'calendar', name: 'שנת החשבונית', type: 'computed',
      mode: 'date_part', formula: 'YEAR({entrance})',
    }
    const original = structuredClone(field)
    const wrapper = mountPanel(field)

    expect(wrapper.vm.choiceForm.date_field).toBe('entrance')
    expect(wrapper.vm.choiceForm.date_part).toBe('year')
    expect(wrapper.vm.datePartExample).toBe(2026)
    expect(field).toEqual(original)

    wrapper.vm.choiceForm.date_part = 'month'
    wrapper.vm.syncFormula()
    expect(field).toMatchObject({ date_part: 'month', formula: 'MONTH({entrance})' })
    wrapper.vm.choiceForm.date_field = 'leaving'
    wrapper.vm.syncFormula()
    expect(field).toMatchObject({ date_field: 'leaving', formula: 'MONTH({leaving})' })
  })

  it('still repairs explicitly unsupported selector values', () => {
    const field = {
      id: 'legacy', name: 'סכום', type: 'computed',
      formula: '{a}', mode: 'unsupported', display_style: 'unsupported',
    }
    mountPanel(field)
    expect(field).toMatchObject({ mode: 'number', display_style: 'input' })
  })

  it('leaves an explicit configuration alone', () => {
    const field = timeField({ display_style: 'input' })
    mountPanel(field)

    expect(field.mode).toBe('time_difference')
    expect(field.display_style).toBe('input')
  })

  it('offers the display style in numeric mode, not only for durations', () => {
    const numeric = mountPanel({ id: 'legacy', name: 'סכום', type: 'computed', formula: '{a}' })
    const time = mountPanel(timeField())

    expect(numeric.html()).toContain('editor.field_options.computed.display_style_label')
    expect(time.html()).toContain('editor.field_options.computed.display_style_label')
  })

  it('shows each format with the string that format actually produces', () => {
    const wrapper = mountPanel(timeField())
    const options = wrapper.vm.outputFormatOptions as Array<Record<string, string>>
    const byValue = Object.fromEntries(options.map((option) => [option.value, option.example]))

    expect(byValue.hours_minutes).toBe('3 שעות ו-30 דקות')
    expect(byValue.clock).toBe('03:30')
    expect(byValue.minutes).toBe('210 דקות')
    expect(byValue.decimal_hours).toBe('3.5 שעות')
    // The multi-day sample, so the option shows the list form it now renders.
    expect(byValue.days_hours).toBe('יומיים, 3 שעות ו-30 דקות')
  })

  it('shows each wording style against the format the author actually picked', () => {
    const wrapper = mountPanel(timeField({ output_format: 'minutes' }))
    const options = wrapper.vm.durationStyleOptions as Array<Record<string, string>>

    expect(options.map((option) => option.example)).toEqual(['210 דקות', '210 דק׳'])
  })

  it('hides the style and zero-unit controls the chosen format has no use for', () => {
    const clock = mountPanel(timeField({ output_format: 'clock' }))
    expect(clock.vm.supportsStyle).toBe(false)
    expect(clock.vm.supportsZeroUnits).toBe(false)

    // Unset format resolves to the default, which does support both — reading
    // the raw property instead of the resolved config hid them on a new field.
    const unset = mountPanel(timeField())
    expect(unset.vm.supportsStyle).toBe(true)
    expect(unset.vm.supportsZeroUnits).toBe(true)
  })

  it('previews the normal, reversed and not-yet-answered results', () => {
    const wrapper = mountPanel(timeField({
      negative_behavior: 'text',
      negative_text: 'בדקו את סדר התאריכים',
      empty_text: 'יחושב אוטומטית',
    }))

    expect(wrapper.vm.previewText).toBe('3 שעות ו-30 דקות')
    expect(wrapper.vm.negativePreviewText).toBe('בדקו את סדר התאריכים')
    expect(wrapper.vm.emptyPreviewText).toBe('יחושב אוטומטית')
  })

  it('says so explicitly when a branch renders nothing at all', () => {
    const wrapper = mountPanel(timeField({ negative_behavior: 'hide' }))

    expect(wrapper.vm.negativePreviewText).toBe('לא יוצג דבר')
    expect(wrapper.vm.emptyPreviewText).toBe('לא יוצג דבר')
  })

  it('previews the wrapper sentence in numeric mode once one is authored', () => {
    const bare = mountPanel({ id: 'n', name: 'סכום', type: 'computed', formula: '{a}' })
    expect(bare.vm.numberPreviewText).toBe('')

    const wrapped = mountPanel({
      id: 'n2',
      name: 'סכום',
      type: 'computed',
      formula: '{a}',
      display_template: 'סה״כ: {value} ₪',
    })
    expect(wrapped.vm.numberPreviewText).toBe('סה״כ: 250 ₪')
  })

  it('follows the mode when defaulting the display style', () => {
    const field = { id: 'legacy', name: 'סכום', type: 'computed', formula: '{a}' }
    const wrapper = mountPanel(field)
    expect(wrapper.vm.choiceForm.display_style).toBe('input')
    expect(field).not.toHaveProperty('display_style')

    wrapper.vm.onModeChange('time_difference')
    expect(field.display_style).toBe('text')

    wrapper.vm.switchToFormulaMode()
    expect(field.display_style).toBe('input')
  })

  // The button used to track "added" in component state, so reopening the
  // panel re-armed it and a second click appended a duplicate block.
  it('adds the summary line once, and stays added across a remount', () => {
    const field = timeField()
    const wrapper = mountPanel(field)
    const store = useWorkingFormStore()

    expect(wrapper.vm.summaryLineAdded).toBe(false)
    wrapper.vm.addSummaryLine()
    wrapper.vm.addSummaryLine()

    const summaries = store.content.properties.filter((property) => property.id === 'computed-id-summary')
    expect(summaries).toHaveLength(1)
    expect(summaries[0].hidden).toBe(true)
    expect(wrapper.vm.summaryLineAdded).toBe(true)

    const reopened = mount(ComputedFieldOptions, {
      props: { field, form: store.content },
      global: {
        mocks: { $t: translate },
        stubs: { Icon: true, UIcon: true, UButton: true, UTooltip: true, EditorSectionHeader: true, 'toggle-switch-input': true, 'select-input': true, 'text-input': true },
      },
    })
    expect(reopened.vm.summaryLineAdded).toBe(true)
  })

  it('places the summary line directly after the field it summarises', () => {
    const field = timeField()
    const wrapper = mountPanel(field)
    const store = useWorkingFormStore()

    wrapper.vm.addSummaryLine()

    const ids = store.content.properties.map((property) => property.id)
    expect(ids.indexOf('computed-id-summary')).toBe(ids.indexOf('computed-id') + 1)
  })
})
