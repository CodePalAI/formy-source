import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import TemplatePageStage from '~/components/studio/templates/TemplatePageStage.vue'

/**
 * A Word template corrected on its page (R4 #6): every block says what it
 * is with one click, the form's area moves and resizes there (the keyboard
 * too), and what the area writes over is shown under it.
 */
const stubs = {
  UIcon: true,
  // The block and its roles, both rendered: the panel is the content of an open popover
  UPopover: { props: ['open'], template: '<div><slot /><div v-if="open" class="popover-content"><slot name="content" /></div></div>' },
}

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h })
const parts = [
  { id: 'h1', kind: 'header', page: 1, box: box(0.1, 0.03, 0.8, 0.06), kindSource: 'engine', engineKind: 'header', applied: true },
  { id: 'b1', kind: 'fixed_text', page: 1, box: box(0.1, 0.2, 0.8, 0.02), kindSource: 'engine', engineKind: 'fixed_text', applied: true },
  { id: 'b2', kind: 'ignore', page: 1, box: box(0.1, 0.3, 0.8, 0.02), kindSource: 'person', engineKind: 'fixed_text', applied: false },
  { id: 'f1', kind: 'footer', page: 1, box: box(0.1, 0.9, 0.8, 0.05), kindSource: 'engine', engineKind: 'footer', applied: true },
]
const pages = [{ page: 1, url: 'data:image/png;base64,iVBORw0KGgo=', width: 600, height: 848 }]

function mount(props = {}) {
  return mountSuspended(TemplatePageStage, {
    props: { pages, parts, correctable: true, region: { page: 1, box: box(0.1, 0.18, 0.8, 0.2) }, covered: ['b1'], ...props },
    global: { stubs },
  })
}

describe('TemplatePageStage, the correction layer', () => {
  it('makes every block a button, with what it is and what the area writes over', async () => {
    const wrapper = await mount()
    for (const id of ['h1', 'b1', 'b2', 'f1']) expect(wrapper.find(`[data-testid="studio-template-part-${id}"]`).exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-template-part-b1"]').classes()).toContain('is-covered')
    expect(wrapper.find('[data-testid="studio-template-part-b2"]').classes()).toContain('is-ignored')
    expect(wrapper.find('[data-testid="studio-template-region"]').attributes('data-shape')).toBe('box')
  })

  it('offers the six roles when the API names them, the form\'s place, and the way back to what was read', async () => {
    const six = ['header', 'footer', 'declaration', 'signatures', 'fixed_text', 'ignore']
    const wrapper = await mount({ openPart: 'b2', parts: parts.map(part => ({ ...part, roles: part.kind === 'header' || part.kind === 'footer' ? [] : six })) })
    const panel = wrapper.find('[data-testid="studio-template-roles-b2"]')
    expect(panel.findAll('[role="radio"]').map(option => option.attributes('data-testid'))).toEqual([
      'studio-template-role-header',
      'studio-template-role-footer',
      'studio-template-role-declaration',
      'studio-template-role-signatures',
      'studio-template-role-fixed_text',
      'studio-template-role-ignore',
    ])
    expect(panel.find('[data-testid="studio-template-role-ignore"]').attributes('aria-checked')).toBe('true')

    await panel.find('[data-testid="studio-template-role-footer"]').trigger('click')
    expect(wrapper.emitted('role')?.[0]?.[0]).toMatchObject({ part: { id: 'b2' }, kind: 'footer' })

    await panel.find('[data-testid="studio-template-role-back"]').trigger('click')
    expect(wrapper.emitted('role')?.[1]?.[0]).toMatchObject({ part: { id: 'b2' }, kind: 'fixed_text' })

    await panel.find('[data-testid="studio-template-role-place"]').trigger('click')
    expect(wrapper.emitted('place')?.[0]?.[0]).toMatchObject({ id: 'b2' })
  })

  it('moves where the form starts with ↑ ↓, one place at a time, and has no bottom edge to drag: the frame runs to the footer', async () => {
    const wrapper = await mount()
    const handle = wrapper.find('[data-testid="studio-template-area-move"]')

    await handle.trigger('keydown', { key: 'ArrowDown' })
    expect(wrapper.emitted('area-step')?.[0]?.[0]).toEqual({ page: 1, direction: 1 })
    // Shift no longer changes a height the engine does not keep
    await handle.trigger('keydown', { key: 'ArrowUp', shiftKey: true })
    expect(wrapper.emitted('area-step')?.[1]?.[0]).toEqual({ page: 1, direction: -1 })
    expect(wrapper.emitted('area')).toBeUndefined()

    expect(wrapper.find('[data-testid="studio-template-area-top"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-template-area-bottom"]').exists()).toBe(false)
    // The name and the top edge are a layer of their own, above a kept declaration drawn over the frame
    const region = wrapper.find('[data-testid="studio-template-region"]')
    expect(region.find('[data-testid="studio-template-area-move"]').exists()).toBe(false)
    expect(wrapper.find('.area-controls [data-testid="studio-template-area-move"]').exists()).toBe(true)
    expect(wrapper.find('.area-controls [data-testid="studio-template-area-top"]').exists()).toBe(true)
  })

  it('never offers a role the engine cannot apply yet, nor the header or footer without the API\'s word', async () => {
    const wrapper = await mount({ openPart: 'b1', frameRoles: false })
    const offered = wrapper.find('[data-testid="studio-template-roles-b1"]').findAll('[role="radio"]').map(option => option.attributes('data-testid'))
    expect(offered).toEqual(['studio-template-role-declaration', 'studio-template-role-signatures', 'studio-template-role-fixed_text'])
    // The file's own header stays as it is: nothing to choose
    const header = await mount({ openPart: 'h1', frameRoles: false })
    expect(header.find('[data-testid="studio-template-roles-h1"]').exists()).toBe(false)
  })

  it('offers the roles the API names for a block, and none for the file\'s own header', async () => {
    const withRoles = parts.map(part => ({ ...part, roles: part.kind === 'header' || part.kind === 'footer' ? [] : ['fixed_text', 'ignore'] }))
    const wrapper = await mount({ parts: withRoles, openPart: 'b1' })
    expect(wrapper.find('[data-testid="studio-template-roles-b1"]').findAll('[role="radio"]').map(option => option.attributes('data-testid'))).toEqual(['studio-template-role-fixed_text', 'studio-template-role-ignore'])
    // The header is outlined, not a button, and opens nothing
    const header = wrapper.find('[data-testid="studio-template-part-h1"]')
    expect(header.element.tagName).toBe('SPAN')
    expect(header.classes()).toContain('is-fixed')
  })

  it('offers exactly the API\'s roles, and a mark it keeps but does not apply yet stays chosen, with its note', async () => {
    const tonight = ['declaration', 'signatures', 'fixed_text', 'ignore']
    const withRoles = parts.map(part => ({ ...part, roles: part.kind === 'header' || part.kind === 'footer' ? [] : tonight }))
    const offered = (wrapper: Awaited<ReturnType<typeof mount>>, id: string) => wrapper.find(`[data-testid="studio-template-roles-${id}"]`).findAll('[role="radio"]').map(option => option.attributes('data-testid')?.replace('studio-template-role-', ''))

    const plain = await mount({ parts: withRoles, openPart: 'b1' })
    expect(offered(plain, 'b1')).toEqual(tonight)
    expect(plain.find('[data-testid="studio-template-role-not-applied"]').exists()).toBe(false)

    // Marked the header before tonight: kept, said not to apply, still chosen and changeable
    const marked = withRoles.map(part => (part.id === 'b1' ? { ...part, kind: 'header', kindSource: 'person', applied: false } : part))
    const kept = await mount({ parts: marked, openPart: 'b1' })
    expect(offered(kept, 'b1')).toEqual(['header', ...tonight])
    expect(kept.find('[data-testid="studio-template-role-header"]').attributes('aria-checked')).toBe('true')
    expect(kept.find('[data-testid="studio-template-role-not-applied"]').exists()).toBe(true)

    // No word from the API on a block's roles: never the header or footer
    const unsaid = await mount({ parts: parts.map(part => ({ ...part, roles: undefined })), openPart: 'b1' })
    expect(offered(unsaid, 'b1')).toEqual(tonight)
  })

  it('names the organisation\'s logo and details at the top of the body as such, and lights them apart from the text', async () => {
    const withLetterhead = parts.map(part => (part.id === 'b1' ? { ...part, letterhead: true } : part))
    const wrapper = await mount({ parts: withLetterhead, region: null, covered: [] })
    const block = wrapper.find('[data-testid="studio-template-part-b1"]')
    expect(block.classes()).toContain('is-kept')
    // Its own box only takes the click; one outline round the logo and details shows it
    expect(block.classes()).toContain('is-letterhead')
    expect(wrapper.find('[data-testid="studio-template-letterhead-1"]').exists()).toBe(true)
    // Right under the file's header: the header's line drawn inside it, the outline's at its own top
    const tight = await mount({ parts: parts.map(part => (part.id === 'b1' ? { ...part, letterhead: true, box: box(0.1, 0.09, 0.8, 0.1) } : part)), region: null, covered: [] })
    expect(tight.find('[data-testid="studio-template-letterhead-1"]').classes()).toContain('is-under-header')
    expect(tight.find('[data-testid="studio-template-part-h1"]').classes()).toContain('is-over-letterhead')
    expect(wrapper.find('[data-testid="studio-template-part-h1"]').classes()).not.toContain('is-over-letterhead')
    await block.trigger('pointerenter')
    expect(wrapper.emitted('highlight')?.at(-1)?.[0]).toBe('letterhead')

    // The «טקסט קבוע» chip does not light it; its own does
    const text = await mount({ parts: withLetterhead, region: null, covered: [], highlight: 'fixed_text' })
    expect(text.find('[data-testid="studio-template-part-b1"]').classes()).not.toContain('is-lit')
    const own = await mount({ parts: withLetterhead, region: null, covered: [], highlight: 'letterhead' })
    expect(own.find('[data-testid="studio-template-part-b1"]').classes()).toContain('is-lit')
    expect(own.find('[data-testid="studio-template-letterhead-1"]').classes()).toContain('is-lit')
  })

  it('draws a new area with a drag while marking, and offers nothing to click under it', async () => {
    const wrapper = await mount({ marking: true, region: null })
    expect(wrapper.find('[data-testid="studio-template-draw-1"]').exists()).toBe(true)
  })

  it('while a new frame is marked, the old one shows without its name and edge: a drag draws, never moves (and saves) the old', async () => {
    const wrapper = await mount({ marking: true })
    expect(wrapper.find('[data-testid="studio-template-draw-1"]').exists()).toBe(true)
    // The old frame alone: no line marker beside it
    expect(wrapper.findAll('[data-testid="studio-template-region"]').map(region => region.attributes('data-shape'))).toEqual(['box'])
    expect(wrapper.find('.area-controls').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-template-area-move"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="studio-template-area-top"]').exists()).toBe(false)

    await wrapper.setProps({ marking: false })
    expect(wrapper.find('.area-controls [data-testid="studio-template-area-move"]').exists()).toBe(true)
  })

  it('says the parts that follow the form «after the form», and sets the frame\'s name clear of them, its edge kept at the top', async () => {
    // The demo template: a declaration, the signatures and the file's line under them, inside the frame
    const kept = [
      parts[0],
      { id: 'd1', kind: 'declaration', page: 1, box: box(0.1, 0.16, 0.8, 0.05), kindSource: 'engine', engineKind: 'declaration', applied: true },
      { id: 's1', kind: 'signatures', page: 1, box: box(0.1, 0.21, 0.8, 0.08), kindSource: 'engine', engineKind: 'signatures', applied: true },
      { id: 't1', kind: 'fixed_text', page: 1, box: box(0.1, 0.29, 0.8, 0.02), kindSource: 'engine', engineKind: 'fixed_text', applied: true },
      parts[3],
    ]
    const wrapper = await mount({ parts: kept, region: { page: 1, box: box(0.1, 0.13, 0.8, 0.76) }, covered: [] })
    for (const id of ['d1', 's1', 't1']) {
      expect(wrapper.find(`[data-testid="studio-template-part-${id}"] .kept-chip`).text()).toBe('studio.templates.correct.after_form_chip')
    }
    // Under the last of them: (0.31 - 0.13) / 0.76 of the frame, plus its 6 px
    const label = wrapper.get('[data-testid="studio-template-area-move"]')
    expect(label.attributes('style')).toContain('top: calc(23.684% + 6px)')
    expect(wrapper.find('.area-controls [data-testid="studio-template-area-top"]').exists()).toBe(true)

    // With nothing kept in the frame, the name stays at its top
    const plain = await mount()
    expect(plain.get('[data-testid="studio-template-area-move"]').attributes('style') ?? '').not.toContain('top:')
    expect(plain.find('.kept-chip').exists()).toBe(false)
  })

  it('says a part left out «לא ייכלל» alone, never «אחרי הטופס», and on a whole form keeps only the declaration and signatures', async () => {
    const after = [
      parts[0],
      { id: 'd1', kind: 'declaration', page: 1, box: box(0.1, 0.16, 0.8, 0.05), kindSource: 'engine', engineKind: 'declaration', applied: true },
      { id: 's1', kind: 'signatures', page: 1, box: box(0.1, 0.21, 0.8, 0.08), kindSource: 'engine', engineKind: 'signatures', applied: true },
      { id: 'x1', kind: 'ignore', page: 1, box: box(0.1, 0.29, 0.8, 0.02), kindSource: 'person', engineKind: 'fixed_text', applied: false },
      { id: 't1', kind: 'fixed_text', page: 1, box: box(0.1, 0.33, 0.8, 0.02), kindSource: 'engine', engineKind: 'fixed_text', applied: true },
      parts[3],
    ]
    const region = { page: 1, box: box(0.1, 0.13, 0.8, 0.76) }
    const letterhead = await mount({ parts: after, region, covered: [] })
    const ignored = letterhead.get('[data-testid="studio-template-part-x1"]')
    expect(ignored.find('.ignored-chip').text()).toBe('studio.templates.correct.ignored_chip')
    expect(ignored.find('.kept-chip').exists()).toBe(false)
    expect(ignored.classes()).not.toContain('is-kept-in-area')
    expect(letterhead.get('[data-testid="studio-template-part-t1"] .kept-chip').text()).toBe('studio.templates.correct.after_form_chip')

    // A whole form: the old body after the signatures is written over, not kept
    const whole = await mount({ parts: after, region, covered: ['t1'], trailingKept: false })
    expect(whole.find('[data-testid="studio-template-part-t1"] .kept-chip').exists()).toBe(false)
    expect(whole.get('[data-testid="studio-template-part-t1"]').classes()).toContain('is-covered')
    expect(whole.get('[data-testid="studio-template-part-s1"] .kept-chip').exists()).toBe(true)
  })

  it('draws a place between two blocks as one line, with no frame and nothing to drag', async () => {
    const wrapper = await mount({ region: { page: 1, box: box(0.1, 0.4, 0.8, 0.005), insertion: true } })
    expect(wrapper.findAll('[data-testid="studio-template-region"]').map(region => region.attributes('data-shape'))).toEqual(['line'])
    expect(wrapper.find('.area-controls').exists()).toBe(false)
  })

  it('offers a zoom on a phone over the page being corrected, its pages scrolling sideways in their own box', async () => {
    const wrapper = await mount({ zoomable: true })
    const pages = () => wrapper.get('[data-testid="studio-template-stage-pages"]')
    const value = () => wrapper.get('[data-testid="studio-template-zoom-fit"]')
    expect(wrapper.find('[data-testid="studio-template-zoom"]').exists()).toBe(true)
    expect(value().text()).toBe('100%')
    expect(wrapper.get('[data-testid="studio-template-zoom-out"]').attributes('disabled')).toBeDefined()
    expect(pages().classes()).not.toContain('is-zoomed')
    // At 100% the zoom stays in its place; zoomed, it is held in reach as the page scrolls
    const group = () => wrapper.get('[data-testid="studio-template-zoom"]')
    expect(group().classes()).not.toContain('is-sticky')

    await wrapper.get('[data-testid="studio-template-zoom-in"]').trigger('click')
    expect(value().text()).toBe('150%')
    expect(pages().classes()).toContain('is-zoomed')
    expect(pages().attributes('style')).toContain('--zoom: 1.5')
    expect(group().classes()).toContain('is-sticky')

    for (let step = 0; step < 4; step += 1) await wrapper.get('[data-testid="studio-template-zoom-in"]').trigger('click')
    expect(value().text()).toBe('300%')
    expect(wrapper.get('[data-testid="studio-template-zoom-in"]').attributes('disabled')).toBeDefined()

    // The value goes back to the page's own size
    await value().trigger('click')
    expect(value().text()).toBe('100%')
    expect(pages().classes()).not.toContain('is-zoomed')
    expect(group().classes()).not.toContain('is-sticky')

    // Not asked for: no zoom, and the pages never zoomed
    const plain = await mount()
    expect(plain.find('[data-testid="studio-template-zoom"]').exists()).toBe(false)
    expect(plain.get('[data-testid="studio-template-stage-pages"]').classes()).not.toContain('is-zoomed')
  })

  it('keeps the point in the middle of the view where it was as the zoomed page grows and shrinks', async () => {
    const wrapper = await mount({ zoomable: true })
    const scroller = wrapper.get('[data-testid="studio-template-stage-pages"]').element as HTMLElement
    const figure = wrapper.get('[data-testid="studio-template-page-1"]').element as HTMLElement
    // The page is 848 px tall at 100%, its top 100 px down the window; zoomed, it is as many times taller
    const zoom = () => Number(/--zoom:\s*([\d.]+)/.exec(scroller.getAttribute('style') ?? '')?.[1] ?? 1)
    const rect = () => ({ top: 100, bottom: 100 + 848 * zoom(), height: 848 * zoom(), left: 0, right: 390, width: 390, x: 0, y: 100, toJSON: () => ({}) }) as DOMRect
    scroller.getBoundingClientRect = rect
    figure.getBoundingClientRect = rect
    const original = window.scrollBy
    const scrollBy = vi.fn()
    window.scrollBy = scrollBy as unknown as typeof window.scrollBy
    try {
      // The middle of the page's visible part, (middle - 100) px down it, is 1.5 times as far down at 150%
      const middle = (100 + Math.min(100 + 848, window.innerHeight)) / 2
      await wrapper.get('[data-testid="studio-template-zoom-in"]').trigger('click')
      await nextTick()
      expect(scrollBy).toHaveBeenCalledTimes(1)
      expect(scrollBy.mock.calls[0][0]).toBe(0)
      expect(scrollBy.mock.calls[0][1]).toBeCloseTo((middle - 100) * 0.5, 3)

      // Back to 100%: the page shrinks under the point, and the window comes back up by as much
      const zoomedMiddle = (100 + Math.min(100 + 848 * 1.5, window.innerHeight)) / 2
      await wrapper.get('[data-testid="studio-template-zoom-fit"]').trigger('click')
      await nextTick()
      expect(scrollBy).toHaveBeenCalledTimes(2)
      expect(scrollBy.mock.calls[1][1]).toBeCloseTo((zoomedMiddle - 100) / 1.5 - (zoomedMiddle - 100), 3)
    }
    finally {
      window.scrollBy = original
    }
  })
})
