import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Fields that share a row are independent cells of a 12-column grid, so
 * nothing makes their labels the same height. A one-line "תאריך" beside a
 * two-line "שם ומשפחה…" put the two inputs 13px apart on a live form, which a
 * customer reported as the fields "not being on the same line".
 *
 * The fix reserves two label lines for any field that can share a row. These
 * assertions pin the two halves together — the marker class the grid emits and
 * the rule that consumes it — because either one alone silently does nothing.
 */

const read = (p: string) => readFileSync(resolve(__dirname, '../../', p), 'utf8')

const openForm = read('components/open/forms/OpenForm.vue')
const appCss = read('css/app.css')

/** Every width that puts a field in a shared row. */
const SHARED_ROW_WIDTHS = ['1/2', '1/3', '2/3', '1/4', '3/4']

describe('shared-row fields are marked', () => {
  const widthFn = openForm.slice(
    openForm.indexOf('const getFieldWidthClasses'),
    openForm.indexOf('// Branding display control')
  )

  it.each(SHARED_ROW_WIDTHS)('marks a %s field', (width) => {
    const branch = widthFn.slice(widthFn.indexOf(`'${width}'`))
    const returned = branch.slice(branch.indexOf('return'), branch.indexOf('\n', branch.indexOf('return')))
    expect(returned).toContain('nf-row-field')
  })

  it('does not mark a full-width field, which never shares a row', () => {
    expect(widthFn).toMatch(/width === 'full'\) return 'col-span-full'/)
  })

  it('keeps the marker on the same element as the column span', () => {
    // The rule is a descendant selector rooted at the width cell. Splitting
    // them onto different elements would break it silently.
    expect(widthFn).toMatch(/nf-row-field @xl:col-span-\d+ col-span-full/)
  })
})

describe('the reservation rule', () => {
  const rule = appCss.slice(appCss.indexOf('Side-by-side field alignment'))

  it('exists and targets the marker', () => {
    expect(rule).toContain('.nf-row-field .input-label')
  })

  it('reserves two lines, with a fallback for engines without lh', () => {
    expect(rule).toContain('min-height: 2lh')
    expect(rule).toMatch(/min-height: 2\.4em;\s*\n\s*min-height: 2lh/)
  })

  it('puts the reserved space above the label, not between label and input', () => {
    expect(rule).toContain('align-content: end')
  })

  it('applies only where fields actually share a row', () => {
    // `@xl` is 36rem; below it every field is full width and must not reserve.
    expect(rule).toContain('@container (min-width: 36rem)')
  })
})
