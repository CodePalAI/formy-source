import { describe, it, expect } from 'vitest'
import { computed, reactive } from 'vue'

import { useFormStructure } from '~/lib/forms/composables/useFormStructure.js'

/**
 * The logic builder has no "skip this page" action. An author who wants a page
 * to disappear for some respondents has exactly one way to say it: put a
 * condition on every field on that page. Taken literally that is what used to
 * happen — the fields went away and the page stayed, so the respondent was
 * handed a step with nothing on it but a Next button, and had to click through
 * emptiness to reach the questions meant for them.
 *
 * Pages deliberately survive their fields being hidden (`calculatePages` counts
 * hidden blocks on purpose, because logic can reveal them again later). So the
 * fix is not to stop building the page; it is to stop *walking the respondent
 * through* it. Traversal skips what renders nothing, while the page indices
 * underneath stay stable — reindexing pages reactively would move the ground
 * under a respondent who is standing on it.
 */

const state = (field: any) => ({
  hidden: !!field.hidden,
  hiddenIndicator: false,
})

const build = (properties: any[], currentPage = 0, getState = state) => useFormStructure(
  computed(() => ({ properties })),
  reactive({ currentPage }),
  computed(() => ({})),
  { getState },
)

const field = (id: string, extra = {}) => ({ id, name: id, type: 'text', ...extra })
const pageBreak = (id: string) => ({ id, name: id, type: 'nf-page-break' })

// Three pages, the middle one entirely hidden by logic.
const withHiddenMiddlePage = () => [
  field('a'),
  pageBreak('b1'),
  field('m1', { hidden: true }),
  field('m2', { hidden: true }),
  pageBreak('b2'),
  field('z'),
]

describe('a page whose fields are all hidden', () => {
  it('still exists, so logic can reveal it again', () => {
    const s = build(withHiddenMiddlePage())

    expect(s.pageCount.value).toBe(3)
    expect(s.getPageFields(1)).toHaveLength(3)
  })

  it('is not a step the respondent is walked through', () => {
    const s = build(withHiddenMiddlePage())

    expect(s.isPageRendered(0)).toBe(true)
    expect(s.isPageRendered(1)).toBe(false)
    expect(s.isPageRendered(2)).toBe(true)
  })

  it('is stepped over going forward', () => {
    const s = build(withHiddenMiddlePage())

    expect(s.nextRenderedPage(1)).toBe(2)
  })

  it('is stepped over going back', () => {
    const s = build(withHiddenMiddlePage(), 2)

    expect(s.previousRenderedPage(1)).toBe(0)
  })

  it('becomes a step again once logic reveals a single field on it', () => {
    const properties = withHiddenMiddlePage()
    properties[2] = field('m1') // condition now passes

    const s = build(properties)

    expect(s.isPageRendered(1)).toBe(true)
    expect(s.nextRenderedPage(1)).toBe(1)
  })
})

describe('the end of a form with hidden trailing pages', () => {
  it('offers submit instead of next when every page after this one is empty', () => {
    const s = build([
      field('a'),
      pageBreak('b1'),
      field('tail', { hidden: true }),
    ], 0)

    expect(s.pageCount.value).toBe(2)
    expect(s.isLastPage.value).toBe(true)
  })

  it('still offers next when a later page has something on it', () => {
    const s = build(withHiddenMiddlePage(), 0)

    expect(s.isLastPage.value).toBe(false)
  })

  it('reports the last page as last', () => {
    const s = build(withHiddenMiddlePage(), 2)

    expect(s.isLastPage.value).toBe(true)
  })

  it('has nowhere to go forward from the final rendered page', () => {
    const s = build(withHiddenMiddlePage(), 2)

    expect(s.nextRenderedPage(3)).toBe(null)
  })

  it('has nowhere to go back from the first rendered page', () => {
    const s = build(withHiddenMiddlePage(), 0)

    expect(s.previousRenderedPage(-1)).toBe(null)
  })
})

describe('the Back button label across a skipped page', () => {
  it('names the page the respondent actually lands on', () => {
    const properties = withHiddenMiddlePage()
    const s = build(properties, 2)

    // Landing on page 0 means the break that opened it, `b1`, is the one whose
    // settings describe the destination — not `b2`, which sits behind the page
    // being skipped.
    expect(s.previousPageBreak.value?.id).toBe('b1')
  })
})

describe('hidden fields in the editor, where the author is shown them anyway', () => {
  /**
   * `OpenFormField` renders a field when `showHidden || !hidden`, so in the
   * editor and in preview a hidden field is on screen with an indicator. A page
   * of them is not blank there, and collapsing it would hide the author's own
   * work from them mid-edit.
   */
  const asAuthorSees = (field: any) => ({
    hidden: !!field.hidden,
    hiddenIndicator: !!field.hidden,
  })

  it('keeps the page walkable', () => {
    const s = build(withHiddenMiddlePage(), 0, asAuthorSees)

    expect(s.isPageRendered(1)).toBe(true)
    expect(s.nextRenderedPage(1)).toBe(1)
    expect(s.isLastPage.value).toBe(false)
  })
})

describe('a form with nothing hidden', () => {
  const plain = () => [field('a'), pageBreak('b1'), field('b'), pageBreak('b2'), field('c')]

  it('walks one page at a time, exactly as before', () => {
    const s = build(plain())

    expect(s.nextRenderedPage(1)).toBe(1)
    expect(s.nextRenderedPage(2)).toBe(2)
    expect(s.previousRenderedPage(1)).toBe(1)
    expect(s.previousRenderedPage(0)).toBe(0)
  })

  it('ends on the final page', () => {
    expect(build(plain(), 0).isLastPage.value).toBe(false)
    expect(build(plain(), 1).isLastPage.value).toBe(false)
    expect(build(plain(), 2).isLastPage.value).toBe(true)
  })

  it('treats a single-page form as its own last page', () => {
    const s = build([field('a'), field('b')])

    expect(s.isLastPage.value).toBe(true)
    expect(s.isPageRendered(0)).toBe(true)
  })
})

describe('a form with nothing on it at all', () => {
  it('does not claim to have a page worth showing', () => {
    const s = build([])

    expect(s.isPageRendered(0)).toBe(false)
    expect(s.nextRenderedPage(0)).toBe(null)
    expect(s.isLastPage.value).toBe(true)
  })

  it('does not count a page break as something to render', () => {
    const s = build([field('a'), pageBreak('b1'), pageBreak('b2')])

    expect(s.isPageRendered(0)).toBe(true)
    expect(s.nextRenderedPage(1)).toBe(null)
  })
})
