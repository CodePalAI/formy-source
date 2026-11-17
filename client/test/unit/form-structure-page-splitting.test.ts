import { describe, it, expect } from 'vitest'
import { computed, reactive } from 'vue'

import { useFormStructure } from '~/lib/forms/composables/useFormStructure.js'

/**
 * A page break only splits a page when the run it closes has something to
 * render. Grouping has always honoured that; boundaries used not to, and every
 * index derived from them drifted by a page for the rest of the form.
 */
const build = (properties, currentPage = 0) => useFormStructure(
  computed(() => ({ properties })),
  reactive({ currentPage }),
  computed(() => ({})),
  { getState: (field) => ({ hidden: !!field.hidden }) },
)

const text = (id) => ({ id, name: id, type: 'nf-text', content: `<p>${id}</p>` })
const field = (id) => ({ id, name: id, type: 'text' })
const pageBreak = (id, extra = {}) => ({ id, name: id, type: 'nf-page-break', ...extra })

describe('useFormStructure page splitting', () => {
  it('splits on a page break that closes a page with content', () => {
    const s = build([field('a'), pageBreak('b1'), field('b')])

    expect(s.fieldGroups.value).toHaveLength(2)
    expect(s.pageCount.value).toBe(2)
    expect(s.pageBoundaries.value).toHaveLength(2)
  })

  it('does not create a page for a trailing page break', () => {
    const s = build([field('a'), pageBreak('tail')])

    expect(s.fieldGroups.value).toHaveLength(1)
    expect(s.pageBoundaries.value).toHaveLength(1)
  })

  it('keeps boundaries and groups in agreement across consecutive page breaks', () => {
    const s = build([field('a'), pageBreak('b1'), pageBreak('b2'), field('b')])

    // The run between the two breaks renders nothing, so it is not a page.
    expect(s.fieldGroups.value).toHaveLength(2)
    expect(s.pageBoundaries.value).toHaveLength(s.fieldGroups.value.length)
  })

  it('resolves a field to the page that actually renders it after an empty run', () => {
    const properties = [field('a'), pageBreak('b1'), pageBreak('b2'), field('b'), field('c')]
    const s = build(properties)

    // `b` and `c` render on the second page, not the third that the stale
    // boundary list used to imply.
    expect(s.getPageForField(3)).toBe(1)
    expect(s.getPageForField(4)).toBe(1)
    expect(s.getPageFields(s.getPageForField(3))).toEqual(
      expect.arrayContaining([properties[3], properties[4]]),
    )
  })

  it('attributes a property inside an empty run to the page that absorbs it', () => {
    const s = build([field('a'), pageBreak('b1'), pageBreak('b2'), field('b')])

    expect(s.getPageForField(2)).toBe(1)
  })

  it('inserts a new block at the end of the page the author is looking at', () => {
    const properties = [field('a'), pageBreak('b1'), pageBreak('b2'), field('b')]
    const s = build(properties, 1)

    // Page 1 is `b` at index 3, so a new block belongs at index 4 — not at the
    // end of page 0, which is where the mismatched boundaries pointed.
    expect(s.determineInsertIndex(null, 1)).toBe(4)
  })

  it('ignores a hidden page break when splitting', () => {
    const s = build([field('a'), pageBreak('hidden', { hidden: true }), field('b')])

    expect(s.fieldGroups.value).toHaveLength(1)
    expect(s.pageBoundaries.value).toHaveLength(1)
  })

  it('treats a form with no page breaks as a single page', () => {
    const s = build([text('intro'), field('a'), field('b')])

    expect(s.fieldGroups.value).toHaveLength(1)
    expect(s.getPageForField(2)).toBe(0)
    expect(s.pageBoundaries.value[0]).toEqual({ start: 0, end: 2 })
  })

  it('handles an empty form without inventing pages', () => {
    const s = build([])

    expect(s.fieldGroups.value).toEqual([[]])
    expect(s.pageCount.value).toBe(1)
    expect(s.getPageForField(0)).toBe(0)
  })

  it('keeps every property index mapped to a real page', () => {
    const properties = [
      text('intro'),
      field('q1'),
      pageBreak('b1'),
      pageBreak('b2'),
      field('q2'),
      pageBreak('b3'),
      field('q3'),
      pageBreak('tail'),
    ]
    const s = build(properties)

    properties.forEach((_, index) => {
      const page = s.getPageForField(index)
      expect(page).toBeGreaterThanOrEqual(0)
      expect(page).toBeLessThan(s.pageCount.value)
    })
  })
})
