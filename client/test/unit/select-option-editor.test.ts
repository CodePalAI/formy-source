import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { appendSelectOption, flattenPastedTable, parseSelectOptionLines, pasteSelectOptions, renameSelectOption } from '../../lib/forms/select-option-editor.js'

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

describe('a table pasted into the options box', () => {
  // A customer pasted his client list straight out of Excel and got one
  // option per row, each holding the name, the phone and the address joined
  // by invisible tabs.
  const clients = 'דנה לוי\t050-1111111\tהרצל 3\r\nיוסי כהן\t052-2222222\tביאליק 5\r\nדנה לוי\t050-1111111\tהרצל 3\r\n'

  it('keeps the first column and each name once', () => {
    expect(flattenPastedTable(clients)).toMatchObject({
      text: 'דנה לוי\nיוסי כהן',
      column: 0,
      columns: 3,
      samples: ['דנה לוי', '050-1111111', 'הרצל 3'],
      duplicatesRemoved: 1,
    })
  })

  it('keeps another column when asked to', () => {
    expect(flattenPastedTable(clients, 2)?.text).toBe('הרצל 3\nביאליק 5')
  })

  it('starts from the first column that has something in it', () => {
    // A sheet copied from column A when the names start in column B.
    expect(flattenPastedTable('\tדנה\t050\n\tיוסי\t052')).toMatchObject({ text: 'דנה\nיוסי', column: 1 })
  })

  it('reads a cell with a line break in it as one cell, the way Excel quotes it', () => {
    const pasted = 'דנה\t"הרצל 3\nתל אביב"\n"יוסי ""הגדול"""\t"ביאליק 5"'
    expect(flattenPastedTable(pasted)?.text).toBe('דנה\nיוסי "הגדול"')
    expect(flattenPastedTable(pasted, 1)?.text).toBe('הרצל 3 תל אביב\nביאליק 5')
  })

  it('falls back to lines when a quote never closes', () => {
    expect(flattenPastedTable('"דנה\t050\nיוסי\t052')?.text).toBe('"דנה\nיוסי')
  })

  it('leaves a plain list, and lines already on their own, as they are', () => {
    expect(flattenPastedTable('כן\nלא')).toBeNull()
    expect(flattenPastedTable('קיים\nדנה\t050\nקיים')).toMatchObject({ text: 'קיים\nדנה', duplicatesRemoved: 1 })
  })

  it('still carries scores, conditions and images across through the textarea', () => {
    const previous = [{ id: 'דנה לוי', name: 'דנה לוי', score: 2, image: 'https://example.com/a.png' }]
    const table = flattenPastedTable(clients)!
    expect(parseSelectOptionLines(table.text, previous)).toEqual([
      { id: 'דנה לוי', name: 'דנה לוי', score: 2, image: 'https://example.com/a.png' },
      { id: 'יוסי כהן', name: 'יוסי כהן' },
    ])
  })
})

describe('a list pasted into one row of the option list', () => {
  let counter = 0
  const idFactory = () => `new-${++counter}`
  const starters = [{ name: 'אפשרות 1', id: 'Option 1' }, { name: 'אפשרות 2', id: 'Option 2' }]

  it('replaces the starter options with one option per pasted line', () => {
    counter = 0
    const result = pasteSelectOptions(starters, 0, 'דנה\nיוסי\nדנה\n', { idFactory })
    expect(result).toMatchObject({ added: 2, duplicatesRemoved: 1, removedPlaceholders: 2, columns: 1 })
    expect(result!.options).toEqual([
      { id: 'new-1', name: 'דנה', image: null },
      { id: 'new-2', name: 'יוסי', image: null },
    ])
  })

  it('keeps one column of a pasted table', () => {
    counter = 0
    const result = pasteSelectOptions(starters, 1, 'דנה\t050\nיוסי\t052', { idFactory })
    expect(result!.options.map(option => option.name)).toEqual(['דנה', 'יוסי'])
    expect(result).toMatchObject({ columns: 2, column: 0 })
  })

  it('adds after the row it was pasted into, and keeps every real option whole', () => {
    counter = 0
    const conditions = { operatorIdentifier: 'and', children: [] }
    const options = [
      { id: 'a', name: 'צפון', conditions },
      { id: 'b', name: 'דרום', score: 3 },
      { id: 'c', name: 'מרכז', image: 'https://example.com/c.png' },
    ]
    const result = pasteSelectOptions(options, 0, 'שרון\nדרום\nגליל', { idFactory })
    expect(result!.options).toEqual([
      { id: 'a', name: 'צפון', conditions },
      { id: 'new-1', name: 'שרון', image: null },
      { id: 'new-2', name: 'גליל', image: null },
      { id: 'b', name: 'דרום', score: 3 },
      { id: 'c', name: 'מרכז', image: 'https://example.com/c.png' },
    ])
    expect(result).toMatchObject({ added: 2, duplicatesRemoved: 1, removedPlaceholders: 0 })
  })

  it('keeps a starter option that was given a score', () => {
    const result = pasteSelectOptions([{ name: 'אפשרות 1', id: 'x', score: 4 }], 0, 'א\nב', { idFactory })
    expect(result!.options[0]).toEqual({ name: 'אפשרות 1', id: 'x', score: 4 })
  })

  it('lets a single plain line paste as usual', () => {
    expect(pasteSelectOptions(starters, 0, 'דנה לוי')).toBeNull()
    expect(pasteSelectOptions(starters, 0, '')).toBeNull()
    expect(pasteSelectOptions(starters, 0, 'דנה\n')).toBeNull()
  })
})
