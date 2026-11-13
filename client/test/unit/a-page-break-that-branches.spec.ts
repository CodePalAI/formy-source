import { describe, it, expect } from 'vitest'
import { computed, reactive } from 'vue'

import { useFormStructure } from '~/lib/forms/composables/useFormStructure.js'
import { formPages, pageIndexForBreakId } from '~/lib/forms/pageBreaks.js'
import FormPropertyLogicRule from '~/lib/forms/FormPropertyLogicRule.js'

/**
 * Branching a form used to mean hiding every field on every page in between.
 * `skip-to-page` says it once, on the block that owns the Next button.
 *
 * The rule lives on the page break deliberately: it is the branch point, so
 * "where does this page go?" is answered by opening one block rather than
 * auditing every field on the page.
 */

const state = (field) => ({ hidden: !!field.hidden, hiddenIndicator: false })

const build = (properties, currentPage = 0, data = {}) => useFormStructure(
  computed(() => ({ properties })),
  reactive({ currentPage }),
  computed(() => data),
  { getState: state },
)

const field = (id, extra = {}) => ({ id, name: id, type: 'text', ...extra })
const pageBreak = (id, extra = {}) => ({ id, name: id, type: 'nf-page-break', ...extra })

/** "answer equals value" against one field. */
const equals = (fieldId, value) => ({
  operatorIdentifier: 'and',
  children: [{
    identifier: fieldId,
    value: {
      property_meta: { id: fieldId, type: 'text' },
      operator: 'equals',
      value,
    },
  }],
})

const skipRule = (targetBreakId, conditions) => ({
  conditions,
  actions: ['skip-to-page'],
  skipTo: targetBreakId,
})

// Four pages: intro / business / personal / done.
// The break closing page 0 branches past page 1 when kind = "company".
const branching = (conditions = equals('kind', 'company')) => [
  field('kind'),
  pageBreak('b1', { logic: skipRule('b2', conditions) }),
  field('personal-detail'),
  pageBreak('b2'),
  field('company-detail'),
  pageBreak('b3'),
  field('done'),
]

describe('deriving the pages an author can branch to', () => {
  it('identifies each page by the break that opens it', () => {
    expect(formPages(branching())).toEqual([
      { index: 0, openedBy: null, name: 'kind' },
      { index: 1, openedBy: 'b1', name: 'personal-detail' },
      { index: 2, openedBy: 'b2', name: 'company-detail' },
      { index: 3, openedBy: 'b3', name: 'done' },
    ])
  })

  it('resolves a break to the page it opens', () => {
    const properties = branching()

    expect(pageIndexForBreakId(properties, 'b2')).toBe(2)
    expect(pageIndexForBreakId(properties, 'b3')).toBe(3)
  })

  it('has no page for a break that was deleted', () => {
    expect(pageIndexForBreakId(branching(), 'gone')).toBe(null)
  })

  it('does not hand a page to an inert break', () => {
    // `b2` closes a run of nothing but breaks, so it opens no page of its own.
    const pages = formPages([field('a'), pageBreak('b1'), pageBreak('b2'), field('b')])

    expect(pages).toHaveLength(2)
    expect(pages[1].openedBy).toBe('b1')
  })
})

describe('a page break that branches', () => {
  it('sends the respondent to the named page when the condition holds', () => {
    const s = build(branching(), 0, { kind: 'company' })

    expect(s.skipTargetForPage(0)).toBe(2)
  })

  it('advances normally when the condition does not hold', () => {
    const s = build(branching(), 0, { kind: 'person' })

    expect(s.skipTargetForPage(0)).toBe(null)
  })

  it('advances normally when the destination was deleted', () => {
    const s = build(branching(), 0, { kind: 'company' })
    const orphaned = build(
      [field('kind'), pageBreak('b1', { logic: skipRule('gone', equals('kind', 'company')) }), field('x')],
      0,
      { kind: 'company' },
    )

    expect(s.skipTargetForPage(0)).toBe(2)
    expect(orphaned.skipTargetForPage(0)).toBe(null)
  })

  it('refuses a backward jump rather than looping the respondent', () => {
    const properties = [
      field('a'),
      pageBreak('b1'),
      field('b'),
      pageBreak('b2', { logic: skipRule('b1', equals('a', 'yes')) }),
      field('c'),
    ]
    const s = build(properties, 1, { a: 'yes' })

    expect(s.skipTargetForPage(1)).toBe(null)
  })

  it('treats a rule pointing at its own break as an ordinary advance', () => {
    // A break opens the page after it, so its own id resolves to the next page.
    // That is a no-op rather than a loop, and is safe to honour.
    const properties = [
      field('a'),
      pageBreak('b1', { logic: skipRule('b1', equals('a', 'yes')) }),
      field('b'),
    ]
    const s = build(properties, 0, { a: 'yes' })

    expect(s.skipTargetForPage(0)).toBe(1)
    expect(s.nextRenderedPage(1)).toBe(1)
  })

  it('lands past the destination when logic has emptied it', () => {
    const properties = [
      field('kind'),
      pageBreak('b1', { logic: skipRule('b2', equals('kind', 'company')) }),
      field('personal'),
      pageBreak('b2'),
      field('company', { hidden: true }),
      pageBreak('b3'),
      field('done'),
    ]
    const s = build(properties, 0, { kind: 'company' })

    // Page 2 is the named destination but renders nothing, so the respondent
    // is not dropped onto a blank page on the way to a branch.
    expect(s.skipTargetForPage(0)).toBe(3)
  })

  it('ignores a rule with no destination', () => {
    const properties = [
      field('kind'),
      pageBreak('b1', { logic: { conditions: equals('kind', 'company'), actions: ['skip-to-page'] } }),
      field('x'),
    ]
    const s = build(properties, 0, { kind: 'company' })

    expect(s.skipTargetForPage(0)).toBe(null)
  })

  it('ignores a destination whose opening break logic has hidden', () => {
    const properties = [
      field('kind'),
      pageBreak('b1', { logic: skipRule('b2', equals('kind', 'company')) }),
      field('personal'),
      pageBreak('b2', { hidden: true }),
      field('company'),
    ]
    const s = build(properties, 0, { kind: 'company' })

    // A hidden break merges its page away, so it opens nothing to jump to.
    expect(s.skipTargetForPage(0)).toBe(null)
  })

  it('leaves pages without a branch alone', () => {
    const s = build(branching(), 1, { kind: 'company' })

    expect(s.skipTargetForPage(1)).toBe(null)
  })
})

describe('saving a skip rule', () => {
  const validate = (property) => new FormPropertyLogicRule(property).isValid()

  it('accepts a complete rule on a page break', () => {
    expect(validate(pageBreak('b1', {
      logic: skipRule('b2', equals('kind', 'company')),
    }))).toBe(true)
  })

  it('refuses a skip with no destination', () => {
    expect(validate(pageBreak('b1', {
      logic: { conditions: equals('kind', 'company'), actions: ['skip-to-page'] },
    }))).toBe(false)
  })

  it('refuses a skip on anything that is not a page break', () => {
    expect(validate(field('kind', {
      logic: skipRule('b2', equals('kind', 'company')),
    }))).toBe(false)
  })

  it('still accepts hiding a page break', () => {
    expect(validate(pageBreak('b1', {
      logic: { conditions: equals('kind', 'company'), actions: ['hide-block'] },
    }))).toBe(true)
  })

  it('still refuses an action a page break cannot perform', () => {
    expect(validate(pageBreak('b1', {
      logic: { conditions: equals('kind', 'company'), actions: ['require-answer'] },
    }))).toBe(false)
  })

  it('leaves the six original actions working exactly as before', () => {
    expect(validate(field('a', {
      logic: { conditions: equals('kind', 'x'), actions: ['hide-block'] },
    }))).toBe(true)
    expect(validate(field('a', {
      required: true,
      logic: { conditions: equals('kind', 'x'), actions: ['require-answer'] },
    }))).toBe(false)
    expect(validate(field('a', {
      logic: { conditions: equals('kind', 'x'), actions: ['not-an-action'] },
    }))).toBe(false)
  })
})
