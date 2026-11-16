import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { resolveBlockAlign, resolveBlockAlignClass } from '../../lib/forms/blockAlignment.js'
import { resolveComputedDisplay } from '../../lib/forms/computed/timeDifference.js'

/**
 * RTL correctness for field rendering.
 *
 * Formy is Hebrew-first, so "the value reads the right way round" is a product
 * requirement, not polish. Two failure modes are pinned here:
 *
 *  1. A hidden LTR default. The editor used to stamp `align: 'left'` on every
 *     field the moment its settings panel opened, even though no input field
 *     exposes an alignment control. The computed read-out honoured it and
 *     rendered Hebrew flush-left inside an RTL form.
 *
 *  2. Bidi reordering of numeric atoms. `dd/MM/yyyy HH:mm` is two number runs
 *     separated by a neutral space; inside an RTL paragraph the bidi algorithm
 *     swaps the runs, so "06/08/2026 00:05" renders as "00:05 06/08/2026".
 *     The fix is an explicit LTR isolate around the formatted value, which
 *     cannot be asserted through jsdom (it performs no bidi layout), so the
 *     wiring is read from source.
 */

const readSource = (relativePath: string) =>
  readFileSync(resolve(__dirname, '../../', relativePath), 'utf8')

describe('block alignment follows the form direction', () => {
  it('aligns a computed read-out to the form direction, ignoring a stray align', () => {
    const field = { type: 'computed', align: 'left' }

    expect(resolveBlockAlignClass(field, 'rtl')).toBe('text-right')
    expect(resolveBlockAlignClass(field, 'ltr')).toBe('text-left')
  })

  it('defaults every non-alignable block to the form direction', () => {
    for (const type of ['computed', 'text', 'date', 'number']) {
      expect(resolveBlockAlignClass({ type }, 'rtl')).toBe('text-right')
    }
  })

  it('still honours authored alignment on the blocks that expose the control', () => {
    expect(resolveBlockAlignClass({ type: 'nf-text', align: 'left' }, 'rtl')).toBe('text-left')
    expect(resolveBlockAlignClass({ type: 'nf-image', align: 'center' }, 'rtl')).toBe('text-center')
    expect(resolveBlockAlignClass({ type: 'nf-video', align: 'justify' }, 'rtl')).toBe('text-justify')
    expect(resolveBlockAlignClass({ type: 'nf-text' }, 'rtl')).toBe('text-right')
  })
})

/**
 * The PDF pipeline needs the raw value rather than a Tailwind class, and it
 * needs "the author set nothing" to stay distinguishable: an unaligned block
 * emits no rule at all and inherits the document's own direction, which is what
 * leaves documents nobody aligned untouched.
 */
describe('resolveBlockAlign', () => {
  it('returns the authored value for the blocks that expose the control', () => {
    expect(resolveBlockAlign({ type: 'nf-text', align: 'center' })).toBe('center')
    expect(resolveBlockAlign({ type: 'nf-image', align: 'left' })).toBe('left')
    expect(resolveBlockAlign({ type: 'nf-video', align: 'justify' })).toBe('justify')
  })

  it('returns null when the author set nothing', () => {
    expect(resolveBlockAlign({ type: 'nf-text' })).toBeNull()
    expect(resolveBlockAlign({ type: 'nf-text', align: null })).toBeNull()
    expect(resolveBlockAlign(null)).toBeNull()
  })

  it('ignores a stale value on a block type with no alignment control', () => {
    expect(resolveBlockAlign({ type: 'nf-audio', align: 'left' })).toBeNull()
    expect(resolveBlockAlign({ type: 'computed', align: 'left' })).toBeNull()
    expect(resolveBlockAlign({ type: 'text', align: 'left' })).toBeNull()
  })

  it('rejects a value that is not one of the four alignments', () => {
    // Reached through the class helper too, so an inherited key like
    // `constructor` can never be emitted as `pdf-block--align-constructor`.
    expect(resolveBlockAlign({ type: 'nf-text', align: 'constructor' })).toBeNull()
    expect(resolveBlockAlign({ type: 'nf-text', align: 'start' })).toBeNull()
    expect(resolveBlockAlignClass({ type: 'nf-text', align: 'constructor' }, 'rtl')).toBe('text-right')
  })
})

describe('editor no longer stamps a left-aligned default on input fields', () => {
  const fieldOptionsSource = readSource('components/open/forms/fields/components/FieldOptions.vue')
  const blockOptionsSource = readSource('components/open/forms/fields/components/BlockOptions.vue')

  it('FieldOptions writes no align default at all', () => {
    expect(fieldOptionsSource).not.toMatch(/this\.field\.align\s*=/)
  })

  it('BlockOptions seeds alignment from the resolved form direction', () => {
    expect(blockOptionsSource).toContain('resolveFormDirection')
    expect(blockOptionsSource).toMatch(/resolveFormDirection\(props\.form\) === 'rtl'/)
  })
})

describe('computed read-out direction', () => {
  const durationField = {
    type: 'computed',
    mode: 'time_difference',
    output_format: 'hh_mm',
    display_template: 'זמן העבודה היה {value}',
  }

  it('lets a templated duration follow the form direction', () => {
    expect(resolveComputedDisplay(durationField, 180).dir).toBeNull()
  })

  it('lets a templated number follow the form direction', () => {
    const field = { type: 'computed', display_template: 'סה"כ לתשלום: {value} ₪' }
    const display = resolveComputedDisplay(field, 120)

    expect(display.text).toBe('סה"כ לתשלום: 120 ₪')
    expect(display.dir).toBeNull()
  })

  it('keeps a bare numeric read-out pinned LTR', () => {
    expect(resolveComputedDisplay({ type: 'computed' }, 120).dir).toBe('ltr')
  })

  it('BlockRenderer trusts the resolver for both computed modes', () => {
    const source = readSource('components/open/forms/BlockRenderer.vue')

    expect(source).toMatch(
      /inputProperties\.dir = computedDisplay\.value\.dir \|\| formDirection\.value/
    )
    // The disabled box must show the rendered text (seconds humanised, template
    // applied), not the raw stored value — otherwise the direction above is
    // decided for a string the respondent never sees.
    expect(source).toMatch(
      /inputProperties\.form = \{ \.\.\.\(displayData\.value \|\| \{\}\), \[field\.id\]: computedDisplay\.value\.text \}/
    )
    expect(source).not.toMatch(/isTimeDifferenceField\(field\)\s*\n\s*\? \(computedDisplay/)
  })
})

describe('formatted dates are isolated from bidi reordering', () => {
  it('DateInput wraps its preview in an LTR isolate', () => {
    const source = readSource('components/forms/heavy/DateInput.vue')

    expect(source).toMatch(/<span dir="ltr">\{\{ formattedDatePreview \}\}<\/span>/)
  })

  it('the submissions table isolates every formatted date cell', () => {
    const source = readSource('components/open/tables/components/OpenDate.vue')

    expect(source).toMatch(/<span dir="ltr">\{\{ formattedDate\(value\) \}\}<\/span>/)
    expect(source).toMatch(/<span dir="ltr">\{\{ formattedDate\(value\[0\]\) \}\}<\/span>/)
    expect(source).toMatch(/<span dir="ltr">\{\{ formattedDate\(value\[1\]\) \}\}<\/span>/)
  })

  it('respondent-supplied values resolve their own direction', () => {
    // Phone numbers, IPs and barcodes carry no strong character, so `dir="auto"`
    // settles them LTR while Hebrew free text still renders RTL. It sits on an
    // inline isolate, so the answer still aligns with the ones around it.
    expect(readSource('components/open/tables/components/OpenText.vue')).toMatch(/<span\s+dir="auto"/)
    expect(readSource('components/open/tables/components/OpenUrl.vue')).toContain('dir="auto"')
  })
})
