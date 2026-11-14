import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { appendSelectOption, parseSelectOptionLines, renameSelectOption } from '../../lib/forms/select-option-editor.js'

describe('select option editor helpers', () => {
  it('preserves a stable option id when its label changes', () => {
    const options = [{ id: 'stable-id', name: 'Old label', image: 'https://example.com/a.png' }]

    expect(renameSelectOption(options, 0, 'New label')).toEqual([
      { id: 'stable-id', name: 'New label', image: 'https://example.com/a.png' },
    ])
  })

  it('creates a new option with an independent id', () => {
    expect(appendSelectOption([{ id: 'one', name: 'Option 1' }], 'Option', () => 'new-id')).toEqual([
      { id: 'one', name: 'Option 1' },
      { id: 'new-id', name: 'Option 2', image: null },
    ])
  })
})
describe('select option textarea parsing', () => {
  it('does not leave a carriage return on a list pasted out of a spreadsheet', () => {
    // Sheets and Excel paste CRLF, and the stray \r used to end up inside the
    // option name and id, so logic written against the option never matched.
    expect(parseSelectOptionLines('כן\r\nלא\r\nאולי')).toEqual([
      { name: 'כן', id: 'כן' },
      { name: 'לא', id: 'לא' },
      { name: 'אולי', id: 'אולי' },
    ])
  })

  it('splits a list whose lines end in a bare carriage return', () => {
    // Some spreadsheet exports still use CR alone. Splitting on "\n" only would
    // collapse the whole column into one option with CRs buried inside it.
    expect(parseSelectOptionLines('כן\rלא\rאולי')).toEqual([
      { name: 'כן', id: 'כן' },
      { name: 'לא', id: 'לא' },
      { name: 'אולי', id: 'אולי' },
    ])
  })

  it('ignores a blank line rather than making an option the API will reject', () => {
    expect(parseSelectOptionLines('כן\n\n   \nלא')).toEqual([
      { name: 'כן', id: 'כן' },
      { name: 'לא', id: 'לא' },
    ])
  })

  it('keeps an option that is just a zero', () => {
    expect(parseSelectOptionLines('0\n1\n2')).toEqual([
      { name: '0', id: '0' },
      { name: '1', id: '1' },
      { name: '2', id: '2' },
    ])
  })

  it('treats an emptied box as no options at all', () => {
    expect(parseSelectOptionLines('')).toEqual([])
    expect(parseSelectOptionLines(null)).toEqual([])
    expect(parseSelectOptionLines(undefined)).toEqual([])
  })

  it('carries per-option scores across an edit to the list', () => {
    // Every keystroke in the textarea rebuilds the whole list, so without this
    // fixing one typo reset the entire points table.
    const previous = [
      { name: 'כן', id: 'כן', score: 3 },
      { name: 'לא', id: 'לא', score: 1 },
    ]

    expect(parseSelectOptionLines('כן\nלא\nאולי', previous)).toEqual([
      { name: 'כן', id: 'כן', score: 3 },
      { name: 'לא', id: 'לא', score: 1 },
      { name: 'אולי', id: 'אולי' },
    ])
  })

  it('drops the score of an option that no longer exists', () => {
    expect(parseSelectOptionLines('לא', [{ name: 'כן', id: 'כן', score: 3 }])).toEqual([
      { name: 'לא', id: 'לא' },
    ])
  })

  it('keeps a deliberately cleared score cleared', () => {
    // `null` is what an emptied points box stores, and it must survive so the
    // editor does not re-seed it with a positional default.
    expect(parseSelectOptionLines('כן', [{ name: 'כן', id: 'כן', score: null }])).toEqual([
      { name: 'כן', id: 'כן', score: null },
    ])
  })
})

describe('select field settings order', () => {
  const source = readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../../components/open/forms/fields/components/SelectOptionEditor.vue'),
    'utf8',
  )

  const positionOf = (marker: string) => {
    const at = source.indexOf(marker)
    expect(at, `expected to find ${marker}`).toBeGreaterThan(-1)
    return at
  }

  /**
   * A switch that only exists once another switch is on has to sit underneath
   * it. This one used to render sixty lines higher, above the options list: an
   * author turned on "respondents can add options", looked below it, saw
   * nothing, and reported the feature missing. It was on screen the whole time,
   * further up than anyone would look.
   */
  it('puts the past-answer suggestions switch below the switches that reveal it', () => {
    const suggest = positionOf('name="suggest_past_answers"')

    expect(suggest).toBeGreaterThan(positionOf('name="allow_creation"'))
    expect(suggest).toBeGreaterThan(positionOf('name="allow_other"'))
  })

  it('puts the display switch above the setting whose help text names it', () => {
    // `allow_creation` is disabled by `without_dropdown` and its help text tells
    // the author to go and turn that off. An instruction pointing further down
    // a long panel is an instruction to go hunting.
    expect(positionOf('name="allow_creation"')).toBeGreaterThan(positionOf('name="without_dropdown"'))
  })

  it('does not put the option editor itself behind a paid plan', () => {
    // The panel holding the suggestions switch and per-option conditions used
    // to render only when `file_upload` was granted, so a free author had
    // nowhere to turn either on — while the server gated neither. A customer
    // saw the switch appear right after being given a plan and concluded it
    // was a paid feature. It is not; the interface simply said so.
    const options = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../../components/open/forms/fields/components/FieldOptions.vue'),
      'utf8',
    )

    const gate = options.match(/usesRichOptionEditor\(\)\s*\{([\s\S]*?)\}/)?.[1] ?? ''

    expect(gate).not.toContain('canUseOptionImages')
    expect(gate).toContain('select')
  })

  it('keeps the image controls behind the plan that pays for them', () => {
    // Splitting the gate must not give images away: only the panel is free.
    expect(source).toContain('canUseOptionImages')
    expect(source).toMatch(/usePlanFeatureGate\(\s*'file_upload'/)
  })

  it('keeps suggestions discoverable for supported top-level choices but excludes item children', () => {
    // It used to be absent until one of the switches above it was on — the
    // default state of every field — so the usual experience was a setting that
    // did not exist and then, later, silently did. A customer concluded it had
    // arrived with a plan upgrade, which was the only explanation on offer.
    const template = source.split('<script')[0]
    const row = template.indexOf('name="suggest_past_answers"')

    expect(row).toBeGreaterThan(-1)

    // The block gates on supported scope and type, not whether suggestions
    // are currently usable. Item children do not support past-answer lookup.
    expect(template).toContain('v-if="offersSuggestions"')
    expect(source).toContain("const offersSuggestions = computed(() => !isRepeaterChild.value && ['select', 'multi_select'].includes(props.field.type))")

    // And the row must always be able to say why it is inert.
    expect(template).toContain(':help="suggestionsHelp"')
  })

  it('keeps the "other" label inputs with the switch that reveals them', () => {
    const allowOther = positionOf('name="allow_other"')

    expect(positionOf('name="other_label"')).toBeGreaterThan(allowOther)
    expect(positionOf('name="other_placeholder"')).toBeGreaterThan(allowOther)
  })
})

describe('select option textarea preserves what it cannot show', () => {
  it('keeps an option its conditions when an unrelated line is edited', () => {
    // The textarea is the only editor a form can land in after a downgrade, an
    // import or an AI generation — and the server keeps honouring conditions it
    // cannot show. Rebuilding from the text alone removed them with no warning.
    const previous = [
      { id: 'צפון', name: 'צפון', conditions: { operatorIdentifier: 'and', children: [] } },
      { id: 'דרום', name: 'דרום' },
    ]

    const parsed = parseSelectOptionLines('צפון\nדרום', previous)

    expect(parsed[0].conditions).toEqual(previous[0].conditions)
  })

  it('keeps an option its image', () => {
    const previous = [{ id: 'א', name: 'א', image: 'https://example.com/a.png' }]

    expect(parseSelectOptionLines('א', previous)[0].image).toBe('https://example.com/a.png')
  })

  it('still carries the score it always carried', () => {
    const previous = [{ id: 'א', name: 'א', score: 5 }]

    expect(parseSelectOptionLines('א', previous)[0].score).toBe(5)
  })

  it('gives a genuinely new option nothing it did not have', () => {
    const parsed = parseSelectOptionLines('חדש', [{ id: 'א', name: 'א', score: 5 }])

    expect(parsed[0]).toEqual({ name: 'חדש', id: 'חדש' })
  })
})
