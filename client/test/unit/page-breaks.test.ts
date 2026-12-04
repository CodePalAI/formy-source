import { describe, it, expect } from 'vitest'

import {
  inertPageBreakReason,
  PAGE_BREAK_EMPTY,
  PAGE_BREAK_TRAILING,
} from '~/lib/forms/pageBreaks.js'

const field = (id) => ({ id, name: id, type: 'text' })
const hidden = (id) => ({ id, name: id, type: 'nf-text', hidden: true })
const pageBreak = (id, extra = {}) => ({ id, name: id, type: 'nf-page-break', ...extra })

describe('inertPageBreakReason', () => {
  it('flags a page break that ends the form', () => {
    const properties = [field('a'), pageBreak('tail')]

    expect(inertPageBreakReason(properties, 'tail')).toBe(PAGE_BREAK_TRAILING)
  })

  it('flags a page break with nothing between it and the previous one', () => {
    const properties = [field('a'), pageBreak('b1'), pageBreak('b2'), field('b')]

    expect(inertPageBreakReason(properties, 'b2')).toBe(PAGE_BREAK_EMPTY)
  })

  it('flags a page break sitting at the very top of the form', () => {
    const properties = [pageBreak('first'), field('a')]

    expect(inertPageBreakReason(properties, 'first')).toBe(PAGE_BREAK_EMPTY)
  })

  it('stays quiet for a page break that opens a real page', () => {
    const properties = [field('a'), pageBreak('b1'), field('b')]

    expect(inertPageBreakReason(properties, 'b1')).toBeNull()
  })

  it('counts hidden blocks as content, since logic can reveal them', () => {
    // A results page whose paragraphs all start hidden is still a real page.
    const properties = [field('a'), pageBreak('b1'), hidden('band'), pageBreak('b2'), field('b')]

    expect(inertPageBreakReason(properties, 'b2')).toBeNull()
  })

  it('ignores a hidden page break', () => {
    const properties = [field('a'), pageBreak('h', { hidden: true })]

    expect(inertPageBreakReason(properties, 'h')).toBeNull()
  })

  it('looks back only as far as the previous visible break', () => {
    const properties = [
      field('a'),
      pageBreak('h', { hidden: true }),
      pageBreak('b1'),
      field('b'),
      pageBreak('b2'),
    ]

    // `b1` closes a run containing `a`, so it is fine; `b2` trails the form.
    expect(inertPageBreakReason(properties, 'b1')).toBeNull()
    expect(inertPageBreakReason(properties, 'b2')).toBe(PAGE_BREAK_TRAILING)
  })

  it('returns null for an unknown id or a non-break block', () => {
    const properties = [field('a'), pageBreak('b1'), field('b')]

    expect(inertPageBreakReason(properties, 'nope')).toBeNull()
    expect(inertPageBreakReason(properties, 'a')).toBeNull()
  })

  it('tolerates a missing or malformed properties list', () => {
    expect(inertPageBreakReason(undefined, 'b1')).toBeNull()
    expect(inertPageBreakReason([null, undefined], 'b1')).toBeNull()
  })
})
