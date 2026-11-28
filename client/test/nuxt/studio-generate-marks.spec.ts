import { afterEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import GeneratePreview from '~/components/studio/generate/GeneratePreview.vue'

/**
 * «טופס חדש»: after a follow-up, beside «מה השתנה», the sections it added or
 * changed are framed on the form's pages, where the engine drew them; the
 * first comes into view once its page is drawn, only as far as it has to.
 */
const stubs = { UIcon: true, UButton: true, UBadge: true, UDropdownMenu: true, UModal: true }
const pages = [{ page: 1, url: 'data:image/png;base64,AAAA' }, { page: 2, url: 'data:image/png;base64,BBBB' }]
const marks = [
  { key: 's2-1', page: 1, box: { x: 0.0714, y: 0.88, w: 0.8571, h: 0.07 } },
  { key: 's2-2', page: 2, box: { x: 0.0714, y: 0.064, w: 0.8571, h: 0.21 } },
]
const changes = {
  added: [],
  updated: [{ n: 2, title: 'פרטי חשבון הבנק', fields: 2, addedFields: ['סניף'], removedFields: [], renamedFields: [], renamedFrom: null }],
  removed: [],
  signatures: false,
  renamed: null,
}
const props = { pages, spec: { title: 'בקשה' }, generatedId: 'g1', changes }
const percent = (style: string | undefined, key: string) => Number.parseFloat(new RegExp(`${key}:\\s*([\\d.]+)%`).exec(style ?? '')?.[1] ?? 'NaN')

const original = Element.prototype.scrollIntoView
afterEach(() => {
  Element.prototype.scrollIntoView = original
})

describe('«טופס חדש»: what a follow-up changed, framed on its pages', () => {
  it('frames each changed section on its page, where the engine drew it', async () => {
    const wrapper = await mountSuspended(GeneratePreview, { props: { ...props, marks }, global: { stubs } })
    const on = (page: number) => wrapper.findAll(`[data-testid="studio-generate-page-${page}"] .studio-box--section`)
    expect(on(1)).toHaveLength(1)
    expect(on(2)).toHaveLength(1)
    const style = on(2)[0].attributes('style')
    expect(percent(style, 'top')).toBeCloseTo(6.4, 3)
    expect(percent(style, 'height')).toBeCloseTo(21, 3)
    expect(on(1)[0].attributes('aria-hidden')).toBe('true')
    // Said in words above, as before
    expect(wrapper.find('[data-testid="studio-generate-changes"]').exists()).toBe(true)
  })

  it('frames nothing while another request is applied, nor with no word of where', async () => {
    const applying = await mountSuspended(GeneratePreview, { props: { ...props, marks, generating: true }, global: { stubs } })
    expect(applying.findAll('.studio-box--section')).toHaveLength(0)

    const unplaced = await mountSuspended(GeneratePreview, { props: { ...props, marks: [] }, global: { stubs } })
    expect(unplaced.findAll('.studio-box').length).toBe(0)
  })

  it('brings the first mark into view once its page is drawn, and only once', async () => {
    const scrolled: Array<{ element: Element, options: unknown }> = []
    Element.prototype.scrollIntoView = function (this: Element, options?: boolean | ScrollIntoViewOptions) {
      scrolled.push({ element: this, options })
    }
    const wrapper = await mountSuspended(GeneratePreview, { props: { ...props, marks: [] }, global: { stubs } })
    await wrapper.setProps({ marks })

    // Page 2 drawn first: the first mark is on page 1, so nothing yet
    await wrapper.get('[data-testid="studio-generate-page-2"] img').trigger('load')
    await nextTick()
    expect(scrolled).toHaveLength(0)

    await wrapper.get('[data-testid="studio-generate-page-1"] img').trigger('load')
    await nextTick()
    expect(scrolled).toHaveLength(1)
    expect(scrolled[0].element.classList.contains('studio-box--section')).toBe(true)
    expect(scrolled[0].element.closest('[data-testid="studio-generate-page-1"]')).not.toBeNull()
    expect(scrolled[0].options).toMatchObject({ block: 'nearest', inline: 'nearest' })

    // Drawn again later, the page asks nothing more
    await wrapper.get('[data-testid="studio-generate-page-1"] img').trigger('load')
    await nextTick()
    expect(scrolled).toHaveLength(1)
  })
})

describe('«טופס חדש»: a long «מה השתנה» keeps the form\'s pages in view', () => {
  const updated = (n: number) => ({ n, title: `סעיף ${n}`, fields: 2, addedFields: [], removedFields: [], renamedFields: [], renamedFrom: null })
  const many = (count: number) => ({ added: [], updated: Array.from({ length: count }, (_, i) => updated(i + 1)), removed: [], signatures: false, renamed: null })
  const lines = (wrapper: { findAll: (selector: string) => unknown[] }) => wrapper.findAll('[data-testid="studio-generate-changes"] li').length

  it('shows the first three lines, and all of them on request, collapsed again for the next request', async () => {
    const wrapper = await mountSuspended(GeneratePreview, { props: { ...props, changes: many(9) }, global: { stubs } })
    const toggle = () => wrapper.get('[data-testid="studio-generate-changes-toggle"]')
    expect(lines(wrapper)).toBe(3)
    expect(toggle().text()).toBe('studio.generate.change_more')
    expect(toggle().attributes('aria-expanded')).toBe('false')
    expect(toggle().attributes('aria-controls')).toBe('studio-generate-changes-list')
    const list = () => wrapper.get('#studio-generate-changes-list')
    expect(list().attributes('tabindex')).toBeUndefined()

    await toggle().trigger('click')
    expect(lines(wrapper)).toBe(9)
    expect(toggle().text()).toBe('studio.generate.change_less')
    expect(toggle().attributes('aria-expanded')).toBe('true')
    // Open, it scrolls in its own box: a keyboard stop, named by its title
    expect(list().attributes('tabindex')).toBe('0')
    expect(list().attributes('aria-labelledby')).toBe('studio-generate-changes-title')

    await wrapper.setProps({ changes: many(6) })
    expect(lines(wrapper)).toBe(3)
    expect(toggle().attributes('aria-expanded')).toBe('false')
    expect(list().attributes('tabindex')).toBeUndefined()
  })

  it('shows a short list whole, with nothing to open, one line past the three included', async () => {
    for (const count of [1, 3, 4]) {
      const wrapper = await mountSuspended(GeneratePreview, { props: { ...props, changes: many(count) }, global: { stubs } })
      expect(lines(wrapper)).toBe(count)
      expect(wrapper.find('[data-testid="studio-generate-changes-toggle"]').exists()).toBe(false)
    }
  })
})
