import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MAX_FORMULA_LENGTH } from '../../lib/forms/computed/timeDifference.js'

/**
 * Phase 3 — Hebrew-first authoring UX for the `computed` field type.
 *
 * Structural contract for ComputedFieldOptions.vue plus the FieldOptions
 * panel wiring. Source-read assertions are intentional: we want the
 * RTL-safe textarea (`dir="ltr"`), char counter, and Hebrew copy keys to
 * be load-bearing — a refactor that drops them should fail this test.
 */

const componentSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/fields/components/ComputedFieldOptions.vue'),
  'utf8'
)

const fieldOptionsSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/fields/components/FieldOptions.vue'),
  'utf8'
)

const heLocale = JSON.parse(
  readFileSync(resolve(__dirname, '../../i18n/lang/he.json'), 'utf8')
)

const enLocale = JSON.parse(
  readFileSync(resolve(__dirname, '../../i18n/lang/en.json'), 'utf8')
)

describe('ComputedFieldOptions structural contract', () => {
  it('forces LTR direction on the formula textarea', () => {
    expect(componentSource).toMatch(/<textarea[\s\S]*?dir="ltr"/)
  })

  it('renders a monospace, full-width textarea', () => {
    expect(componentSource).toMatch(/font-mono/)
    expect(componentSource).toMatch(/w-full/)
  })

  it('caps formula length at 1024 characters', () => {
    expect(MAX_FORMULA_LENGTH).toBe(1024)
    expect(componentSource).toMatch(/return MAX_FORMULA_LENGTH/)
    expect(componentSource).not.toMatch(/FORMULA_MAX_LENGTH\s*=/)
    expect(componentSource).toMatch(/:maxlength="maxLength"/)
  })

  it('exposes a char counter and parse-error surface', () => {
    expect(componentSource).toMatch(/{{ length }}\/{{ maxLength }}/)
    expect(componentSource).toMatch(/parseError/)
  })

  it('binds directly to field.formula', () => {
    expect(componentSource).toMatch(/this\.field\.formula\s*=\s*value/)
  })
})

describe('FieldOptions wiring for the computed block', () => {
  it('imports and registers ComputedFieldOptions', () => {
    expect(fieldOptionsSource).toMatch(/import ComputedFieldOptions from '\.\/ComputedFieldOptions\.vue'/)
    expect(fieldOptionsSource).toMatch(/components: \{[^}]*ComputedFieldOptions/)
  })

  it('renders ComputedFieldOptions when the field type is computed', () => {
    expect(fieldOptionsSource).toMatch(
      /<ComputedFieldOptions[\s\S]*?v-if="field\.type === 'computed'"/
    )
  })
})

describe('Hebrew + English copy for the computed authoring panel', () => {
  const requiredKeys = [
    'section_title',
    'formula_label',
    'formula_placeholder',
    'formula_help',
    'error_length',
    'error_invalid_chars',
    'error_unbalanced',
  ]

  it.each(requiredKeys)('he.json provides editor.field_options.computed.%s', (key) => {
    const value = heLocale?.editor?.field_options?.computed?.[key]
    expect(value, `missing he-IL translation for ${key}`).toBeTruthy()
    expect(typeof value).toBe('string')
  })

  it.each(requiredKeys)('en.json provides editor.field_options.computed.%s', (key) => {
    const value = enLocale?.editor?.field_options?.computed?.[key]
    expect(value, `missing en translation for ${key}`).toBeTruthy()
    expect(typeof value).toBe('string')
  })

  it('Hebrew section title uses Hebrew script', () => {
    const title = heLocale?.editor?.field_options?.computed?.section_title
    expect(title).toMatch(/[\u0590-\u05FF]/)
  })
})

/**
 * The guided time-difference builder. These are the parts that turn "the
 * engine can subtract two dates" into something an author can actually
 * configure without reading documentation, so each one is load-bearing.
 */
describe('ComputedFieldOptions time-difference builder', () => {
  it('offers a mode selector rather than defaulting everyone into raw formulas', () => {
    expect(componentSource).toMatch(/name="mode"/)
    expect(componentSource).toMatch(/COMPUTED_MODE_TIME_DIFFERENCE/)
  })

  it('picks endpoints from named date fields, never from raw UUIDs', () => {
    expect(componentSource).toMatch(/name="from_field"/)
    expect(componentSource).toMatch(/name="to_field"/)
    expect(componentSource).toMatch(/selectableDateFields/)
    expect(componentSource).toMatch(/property\.name \|\|/)
  })

  it('receives the form so the endpoint pickers have properties to list', () => {
    expect(fieldOptionsSource).toMatch(/<ComputedFieldOptions[\s\S]*?:form="form"/)
  })

  it('disables time mode instead of hiding it when the form lacks a pairable date pair', () => {
    // Two date fields are not enough on their own: an hours-only field and a
    // dated one are on different scales and can never subtract. Both the
    // gate and the endpoint seeding read the same helper so they cannot
    // disagree about what "pairable" means.
    expect(componentSource).toMatch(
      /disabledModes\(\)[\s\S]{0,200}this\.firstPairableEndpoints\(\)/
    )
    expect(componentSource).toMatch(/firstPairableDateFields/)
    expect(componentSource).toMatch(/mode_time_unavailable/)
  })

  it('shows a live preview of the exact rendered string, including the negative case', () => {
    expect(componentSource).toMatch(/previewText/)
    expect(componentSource).toMatch(/negativePreviewText/)
  })

  it('makes the negative case an explicit authoring decision', () => {
    expect(componentSource).toMatch(/name="negative_behavior"/)
    expect(componentSource).toMatch(/name="negative_text"/)
  })

  it('offers a one-click summary line, hidden until the value resolves', () => {
    expect(componentSource).toMatch(/addSummaryLine/)
    expect(componentSource).toMatch(/hidden: true/)
    expect(componentSource).toMatch(/actions: \['show-block'\]/)
    expect(componentSource).toMatch(/is_not_empty/)
  })

  it('generates the formula rather than asking the author to write one', () => {
    expect(componentSource).toMatch(/buildTimeDifferenceFormula/)
    expect(componentSource).toMatch(/syncFormula/)
  })

  it('keeps the raw formula reachable behind progressive disclosure', () => {
    expect(componentSource).toMatch(/advancedOpen/)
    expect(componentSource).toMatch(/switch_to_formula/)
  })

  /**
   * "שעה בלבד" date fields are the natural way to author an entrance/exit
   * pair — the date is the same day and never asked for — so they have to be
   * first-class endpoints rather than silently missing from the dropdowns.
   */
  describe('hours-only endpoints', () => {
    it('warns instead of computing when the two endpoints are on different scales', () => {
      expect(componentSource).toMatch(/hasScaleMismatch/)
      expect(componentSource).toMatch(/warning_scale_mismatch/)
    })

    // The other endpoint hints describe a result that is merely coarser. This
    // one means no result at all, so styling it identically would read as
    // "this still works, just roughly".
    it('marks the scale mismatch as blocking and styles it apart from the coarse hints', () => {
      expect(componentSource).toMatch(
        /warning_scale_mismatch[\s\S]{0,120}blocking: true/
      )
      expect(componentSource).toMatch(/warning\.blocking \? 'text-red-600' : 'text-amber-700'/)
    })

    it('does not claim an hours-only field is missing its time picker', () => {
      expect(componentSource).toMatch(
        /with_time !== true && property\.time_only !== true/
      )
    })

    it('seeds the endpoints from a pair that can actually subtract', () => {
      expect(componentSource).toMatch(/firstPairableEndpoints/)
    })

    it('offers the overnight reading only for an hours-only pair', () => {
      expect(componentSource).toMatch(
        /isClockPair[\s\S]{0,200}negative_overnight_option/
      )
      expect(componentSource).toMatch(/NEGATIVE_BEHAVIOR_OVERNIGHT/)
    })

    // Re-pointing an endpoint at a dated field, or switching back to number
    // mode, would leave `overnight` selected but no longer listed, and the
    // runtime would keep adding a day to a value that never crosses midnight.
    it('drops the overnight reading when the pair or the mode stops qualifying', () => {
      const method = componentSource.slice(
        componentSource.indexOf('dropStaleOvernightBehavior() {'),
        componentSource.indexOf('syncFormula() {')
      )

      expect(method).toContain('this.isTimeMode && this.isClockPair')
      expect(method).toContain('NEGATIVE_BEHAVIOR_TEXT')
      expect(componentSource).toMatch(/onEndpointChange\(\)[\s\S]{0,200}dropStaleOvernightBehavior\(\)/)
    })

    // Leaving time mode hides the select without clearing it, so both exits
    // from the guided panel have to clean up.
    it.each(['onModeChange', 'switchToFormulaMode'])('cleans up on %s', (method) => {
      const body = componentSource.slice(
        componentSource.indexOf(`${method}(`),
        componentSource.indexOf(`${method}(`) + 1400
      )

      expect(body).toContain('dropStaleOvernightBehavior()')
    })

    // The endpoints can stop being hours-only from a panel this one never sees
    // — unchecking "hours only" on a field that is already an endpoint — so
    // reopening the panel has to clean up too, not just changing an endpoint.
    it('drops a stale overnight reading when the panel is reopened', () => {
      const createdHook = componentSource.slice(
        componentSource.indexOf('created()'),
        componentSource.indexOf('computed: {')
      )

      expect(createdHook).toContain('dropStaleOvernightBehavior()')
    })

    it.each([
      'warning_scale_mismatch',
      'negative_overnight_option',
      'preview_overnight_prefix',
    ])('both locales provide editor.field_options.computed.%s', (key) => {
      expect(heLocale?.editor?.field_options?.computed?.[key]).toMatch(/[\u0590-\u05FF]/)
      expect(typeof enLocale?.editor?.field_options?.computed?.[key]).toBe('string')
    })
  })

  const timeModeKeys = [
    'mode_label',
    'mode_time',
    'mode_number',
    'mode_time_unavailable',
    'from_field_label',
    'to_field_label',
    'output_format_label',
    'duration_style_label',
    'hide_zero_units_label',
    'preview_label',
    'preview_positive_prefix',
    'preview_negative_prefix',
    'preview_empty_prefix',
    'negative_behavior_label',
    'negative_text_label',
    'empty_text_label',
    'display_style_label',
    'add_summary_line',
    'summary_sentence',
    'advanced_label',
    'generated_formula_label',
    'switch_to_formula',
  ]

  it.each(timeModeKeys)('he.json provides editor.field_options.computed.%s', (key) => {
    const value = heLocale?.editor?.field_options?.computed?.[key]
    expect(value, `missing he-IL translation for ${key}`).toBeTruthy()
    expect(value).toMatch(/[\u0590-\u05FF]/)
  })

  it.each(timeModeKeys)('en.json provides editor.field_options.computed.%s', (key) => {
    const value = enLocale?.editor?.field_options?.computed?.[key]
    expect(value, `missing en translation for ${key}`).toBeTruthy()
    expect(typeof value).toBe('string')
  })
})

/**
 * Display template — lets the author wrap the computed result in their own
 * sentence ("שהיתם אצלנו {value}") instead of a bare "3 שעות ו-30 דקות".
 */
describe('display template', () => {
  it('offers the input in time mode, above the live preview', () => {
    const templateIndex = componentSource.indexOf('name="display_template"')
    const previewIndex = componentSource.indexOf('preview_label')
    expect(templateIndex).toBeGreaterThan(-1)
    expect(templateIndex).toBeLessThan(previewIndex)
  })

  it('offers the input in numeric formula mode too', () => {
    const occurrences = componentSource.split('name="display_template"').length - 1
    expect(occurrences).toBe(2)
  })

  it('feeds the template through the live preview', () => {
    expect(componentSource).toMatch(
      /previewText\(\)[\s\S]{0,200}applyDisplayTemplate\(this\.field\?\.display_template/
    )
  })

  it('feeds the template through the negative preview as well', () => {
    // Routed through the runtime formatter rather than re-deriving each branch
    // in the panel, so the preview cannot say one thing while the form renders
    // another — `resolveComputedDisplay` applies the template itself.
    expect(componentSource).toMatch(
      /negativePreviewText\(\)[\s\S]{0,400}resolveComputedDisplay\(this\.field, this\.negativePreviewSeconds/
    )
  })

  it('drops the LTR pin once a template turns the read-out into a sentence', () => {
    expect(componentSource).toMatch(
      /previewDirection\(\)[\s\S]{0,300}isValidDisplayTemplate\(this\.field\?\.display_template\)\) return null/
    )
  })

  it('warns when the template is missing the token', () => {
    expect(componentSource).toContain('displayTemplateError')
    expect(componentSource).toContain('template_error_token')
    expect(componentSource).toContain('template_error_length')
  })

  it('carries the template copy in both locales', () => {
    for (const locale of [heLocale, enLocale]) {
      const computed = locale.editor.field_options.computed
      expect(computed.template_label).toBeTruthy()
      expect(computed.template_help).toBeTruthy()
      expect(computed.template_placeholder).toBeTruthy()
      expect(computed.template_placeholder_number).toBeTruthy()
      expect(computed.template_error_token).toBeTruthy()
      expect(computed.template_error_length).toBeTruthy()
    }
  })
})

/**
 * Settings that were offered but did nothing, and read-outs that described a
 * configuration the field no longer had. Each assertion below stands for a
 * control an author could act on and get no result from.
 */
describe('computed settings that must not lie to the author', () => {
  const blocksTypes = JSON.parse(
    readFileSync(resolve(__dirname, '../../data/blocks_types.json'), 'utf8')
  )
  // The cell-props map moved out of `OpenTable.vue` so the mobile card list
  // renders values the same way; the locale wiring lives there now.
  const cellPropsSource = readFileSync(
    resolve(__dirname, '../../components/open/tables/submissionFieldComponents.js'),
    'utf8'
  )
  const openComputedSource = readFileSync(
    resolve(__dirname, '../../components/open/tables/components/OpenComputed.vue'),
    'utf8'
  )

  it('seeds mode and display style so no selector renders with nothing chosen', () => {
    expect(componentSource).toMatch(/created\(\)\s*\{[\s\S]{0,600}COMPUTED_MODES\.includes\(this\.field\.mode\)/)
    expect(componentSource).toMatch(/this\.field\.mode = DEFAULT_COMPUTED_MODE/)
    expect(componentSource).toMatch(/DISPLAY_STYLES\.includes\(this\.field\.display_style\)/)
    expect(blocksTypes.computed.default_values.mode).toBe('number')
    expect(blocksTypes.computed.default_values.display_style).toBe('input')
  })

  // A static "3 שעות ו-30 דקות" example sat next to the `שעון` and `דקות`
  // formats, which produce nothing of the sort.
  it('renders each format and style option with the string it actually produces', () => {
    expect(componentSource).toMatch(/durationExample\(value, this\.durationConfig\.style\)/)
    expect(componentSource).toMatch(/durationExample\(this\.durationConfig\.format, value\)/)
    expect(componentSource).toMatch(/<ComputedOptionRow :option="option" \/>/)
  })

  it('reads the style and zero-unit toggles off the resolved format, not a bare property', () => {
    expect(componentSource).toMatch(/supportsStyle\(\)[\s\S]{0,120}this\.durationConfig\.format/)
    expect(componentSource).toMatch(/supportsZeroUnits\(\)[\s\S]{0,160}this\.durationConfig\.format/)
  })

  it('places the live preview below every setting it reflects', () => {
    const negativeIndex = componentSource.indexOf('name="negative_behavior"')
    const emptyTextIndex = componentSource.indexOf('name="empty_text"')
    const previewIndex = componentSource.indexOf('preview_label')

    expect(negativeIndex).toBeGreaterThan(-1)
    expect(previewIndex).toBeGreaterThan(negativeIndex)
    expect(previewIndex).toBeGreaterThan(emptyTextIndex)
  })

  it('previews the not-yet-answered state, which is what the field shows most of the time', () => {
    expect(componentSource).toMatch(/emptyPreviewText\(\)[\s\S]{0,200}empty_text/)
    expect(componentSource).toContain('preview_empty_prefix')
  })

  it('offers the display style in both modes, not just for durations', () => {
    const displayStyleIndex = componentSource.indexOf('name="display_style"')
    const numericBranchEnd = componentSource.indexOf('numberPreviewText')

    expect(displayStyleIndex).toBeGreaterThan(numericBranchEnd)
  })

  it('follows the mode when defaulting the display style', () => {
    expect(componentSource).toMatch(/applyDefaultDisplayStyle\(\)/)
    expect(componentSource).toMatch(/resolveComputedDisplayStyle\(\{[\s\S]{0,120}display_style: undefined/)
  })

  // The button used to track "added" in component state, so reopening the panel
  // re-armed it and a second click appended a second summary block.
  it('derives the summary line from the form, and adds it at most once', () => {
    expect(componentSource).toMatch(/summaryBlockId\(\)[\s\S]{0,160}-summary/)
    expect(componentSource).toMatch(
      /summaryLineAdded\(\)[\s\S]{0,300}properties[\s\S]{0,200}this\.summaryBlockId/
    )
    expect(componentSource).toMatch(/addSummaryLine\(\)\s*\{\s*if \(this\.summaryLineAdded\) return/)
    expect(componentSource).toMatch(/:disabled="summaryLineAdded"/)
    expect(componentSource).not.toMatch(/generateUUID/)
  })

  it('hides the state toggles the renderer overrides for a computed field', () => {
    expect(fieldOptionsSource).toMatch(
      /<HiddenRequiredDisabled[\s\S]{0,200}:can-be-required="!isComputed(?: && [^"]+)?"[\s\S]{0,80}:can-be-disabled="!isComputed(?: && [^"]+)?"/
    )
  })

  it('drops the prefill input, which the server overwrites on submit', () => {
    expect(fieldOptionsSource).toMatch(
      /!\['files', 'signature', 'rich_text', 'payment', 'computed'\]\.includes\(field\.type\)/
    )
  })

  it('drops the placeholder for a computed field that renders as a plain line', () => {
    expect(fieldOptionsSource).toMatch(
      /hasPlaceholder\(\)[\s\S]{0,300}resolveComputedDisplayStyle\(this\.field\) === DISPLAY_STYLE_TEXT/
    )
  })

  it('tells the submissions table which language the duration is worded in', () => {
    expect(cellPropsSource).toMatch(/column\?\.type === 'computed'[\s\S]{0,80}resolveFormLanguage\(form\)/)
    expect(openComputedSource).toMatch(/locale: \{/)
    expect(openComputedSource).toMatch(/\{ locale: props\.locale \}/)
  })
})

/**
 * Copy. The panel is the only place these strings appear, so a wrong label is
 * indistinguishable from a broken setting.
 */
describe('computed authoring copy', () => {
  const he = heLocale.editor.field_options.computed
  const en = enLocale.editor.field_options.computed

  it('names the section exactly as the block is named in the editor', () => {
    const blocksTypes = JSON.parse(
      readFileSync(resolve(__dirname, '../../data/blocks_types.json'), 'utf8')
    )
    expect(he.section_title).toBe(blocksTypes.computed.title)
  })

  it('keeps the result format and the wrapper sentence distinguishable', () => {
    expect(he.output_format_label).not.toBe(he.template_label)
    expect(he.output_format_label).not.toContain('תבנית')
    expect(en.output_format_label).not.toBe(en.template_label)
  })

  it('describes the negative behaviour as a condition, not as the preview label', () => {
    expect(he.negative_behavior_label).not.toBe(he.preview_negative_prefix)
    expect(en.negative_behavior_label).not.toBe(en.preview_negative_prefix)
  })

  it('says משך, not המשך, for a duration', () => {
    expect(he.negative_show_option).not.toContain('המשך')
  })

  it('labels days_hours for all three units it now renders', () => {
    expect(he.format_days_hours).toContain('דקות')
    expect(en.format_days_hours.toLowerCase()).toContain('minutes')
  })

  // Examples are rendered live from the formatter, so authored ones can only
  // go stale.
  it('leaves the examples to the formatter', () => {
    for (const key of ['format_clock', 'format_decimal_hours', 'style_long', 'style_short']) {
      expect(he[key], key).not.toMatch(/[0-9]/)
      expect(he[key], key).not.toContain('(')
    }
  })

  it('addresses the respondent consistently across the summary line and the wrapper', () => {
    expect(he.summary_sentence).toBe('שהיתם אצלנו')
    expect(he.template_placeholder).toContain(he.summary_sentence)
    expect(en.template_placeholder).toContain(en.summary_sentence)
  })
})
