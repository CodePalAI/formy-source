// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import FormStylePreview from '~/components/pages/forms/create/FormStylePreview.vue'
// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import CreateExperienceStep from '~/components/pages/forms/create/wizard/CreateExperienceStep.vue'

/**
 * The filling-experience preview is the only explanation of the choice that
 * does not require reading, so the ways it can quietly break — running forever,
 * running where nobody can see it, strobing for someone who asked for less
 * motion, or hijacking the choice it is supposed to illustrate — all matter
 * more than they look like they do.
 */

const observed: Array<(entries: Array<{ isIntersecting: boolean }>) => void> = []

function stubIntersectionObserver() {
  class FakeIntersectionObserver {
    callback: (entries: Array<{ isIntersecting: boolean }>) => void

    constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
      this.callback = callback
      observed.push(callback)
    }

    observe() {}
    disconnect() {}
    unobserve() {}
  }

  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
}

function stubReducedMotion(reduced: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduced : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
    onchange: null,
  }))
}

// `UIcon` is a Nuxt UI global; resolving it here would pull the icon runtime in
// for no benefit, since none of these assertions are about the glyph.
const global = { stubs: { UIcon: true } }

// Messages are not loaded in this environment, so `t` hands back the key. That
// is fine for everything here except the accessible names, which are built by
// interpolating the option's own label — with a stub that drops parameters both
// cards would come out with the identical name and the assertion that they do
// not would be unfalsifiable. Interpolated the way the sibling specs do it.
;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  locale: ref('he'),
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key,
})

function scrollIntoView() {
  for (const callback of observed) callback([{ isIntersecting: true }])
}

beforeEach(() => {
  observed.length = 0
  vi.useFakeTimers()
  stubIntersectionObserver()
  stubReducedMotion(false)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('filling-experience preview', () => {
  it('holds still until it is scrolled into view, then runs once and stops', async () => {
    const wrapper = mount(FormStylePreview, {
      props: { variant: 'classic', label: 'רציף' },
      global,
    })
    await flushPromises()

    // Nothing below the fold should be animating: the run would be over before
    // anyone looked at it, and the work is spent for nobody.
    expect(wrapper.find('.style-preview__runner--playing').exists()).toBe(false)

    scrollIntoView()
    await flushPromises()
    expect(wrapper.find('.style-preview__runner--playing').exists()).toBe(true)

    // Finite, not a loop. Two panels moving forever beside each other make the
    // pair harder to compare, not easier.
    vi.advanceTimersByTime(5000)
    await flushPromises()
    expect(wrapper.find('.style-preview__runner--playing').exists()).toBe(false)
  })

  it('replays on demand without touching the choice it illustrates', async () => {
    const wrapper = mount(CreateExperienceStep, { global })
    await flushPromises()
    scrollIntoView()
    await flushPromises()
    vi.advanceTimersByTime(5000)
    await flushPromises()

    const replay = wrapper.find('[data-testid="style-preview-replay-focused"]')
    expect(replay.exists()).toBe(true)

    await replay.trigger('click')
    await flushPromises()

    // The card acts on its own click now, and this control sits on top of it.
    // Pressing it must not count as choosing that option — replaying a
    // demonstration to understand it is the opposite of having decided, and
    // here that mistake would open the editor rather than move a dot.
    expect(wrapper.emitted('choose')).toBeUndefined()
  })

  it('chooses from anywhere on the card, not only from the small button', async () => {
    const wrapper = mount(CreateExperienceStep, { global })
    await flushPromises()

    // The visible button is a strip at the bottom of a tall panel that hovers
    // as one piece. If only that strip acted, every click on the preview, the
    // name or the feature list would land on something that looks pressable
    // and does nothing. Chromium will not dispatch a real click through a
    // stretched `::after` on a `<button>`, so the card itself must listen.
    const cards = wrapper.findAll('.experience')
    expect(cards.length).toBe(2)

    // Read the option off the card rather than assuming an order, so a change
    // to which style leads does not turn this into a false failure.
    const optionOf = (i: number) =>
      cards[i].find('[data-testid^="experience-choice-"]').attributes('data-testid')!
        .replace('experience-choice-', '')

    await cards[0].trigger('click')
    expect(wrapper.emitted('choose')?.[0]).toEqual([optionOf(0)])

    // The button still works, and works exactly once — that is what a keyboard
    // press on it produces, and a second event here would race the navigation.
    await cards[1].find('[data-testid^="experience-choice-"]').trigger('click')
    expect(wrapper.emitted('choose')).toHaveLength(2)
    expect(wrapper.emitted('choose')?.[1]).toEqual([optionOf(1)])
  })

  it('names each choice by the form it creates', async () => {
    const wrapper = mount(CreateExperienceStep, { global })
    await flushPromises()

    // The button's own words are the name — "create a continuous form" and
    // "create a step-by-step form" — so a screen reader hears two different
    // actions, and the one-line summary rides along as the description.
    const names = ['classic', 'focused'].map((variant) => {
      const choose = wrapper.get(`[data-testid="experience-choice-${variant}"]`)
      expect(choose.attributes('aria-label')).toBeUndefined()
      expect(choose.text()).not.toContain('preview_replay')

      const describedBy = choose.attributes('aria-describedby')!
      expect(wrapper.find(`#${describedBy}`).text())
        .toBe(`forms.create.wizard.${variant}_summary`)
      return choose.text().trim()
    })

    expect(names).toEqual(['forms.create.wizard.classic_action', 'forms.create.wizard.focused_action'])
  })

  it('replays the option that was just chosen', async () => {
    const wrapper = mount(FormStylePreview, {
      props: { variant: 'focused', label: 'שאלה בכל פעם', active: false },
      global,
    })
    await flushPromises()
    scrollIntoView()
    await flushPromises()
    vi.advanceTimersByTime(6000)
    await flushPromises()
    expect(wrapper.find('.style-preview__runner--playing').exists()).toBe(false)

    await wrapper.setProps({ active: true })
    await flushPromises()
    expect(wrapper.find('.style-preview__runner--playing').exists()).toBe(true)
  })

  it('shows a still frame and no replay control when motion is unwelcome', async () => {
    stubReducedMotion(true)

    const wrapper = mount(FormStylePreview, {
      props: { variant: 'focused', label: 'שאלה בכל פעם', active: true },
      global,
    })
    await flushPromises()
    scrollIntoView()
    await flushPromises()
    vi.advanceTimersByTime(6000)
    await flushPromises()

    expect(wrapper.find('.style-preview__runner--playing').exists()).toBe(false)
    // A replay button that visibly does nothing is worse than no button.
    expect(wrapper.find('[data-testid="style-preview-replay-focused"]').exists()).toBe(false)
    // The explanation still has to survive: the first question is on screen.
    expect(wrapper.find('.style-preview__card--first').exists()).toBe(true)
  })

  it('keeps the cards to one line each and explains the difference on request', async () => {
    const wrapper = mount(CreateExperienceStep, { global })
    await flushPromises()

    // No caption, disclaimer or feature ticks on the cards: the tray says
    // "picture", the summary says what it is, and the rest waits to be asked.
    expect(wrapper.find('.style-preview__tag').exists()).toBe(false)
    expect(wrapper.find('.experience__disclaimer').exists()).toBe(false)
    expect(wrapper.findAll('.style-preview--lg').length).toBe(2)

    const toggle = wrapper.get('[data-testid="experience-explain-toggle"]')
    const panel = wrapper.get('[data-testid="experience-explain"]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(toggle.attributes('aria-controls')).toBe(panel.attributes('id'))
    expect(panel.attributes('inert')).toBeDefined()

    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(panel.attributes('inert')).toBeUndefined()
    expect(panel.text()).toContain('forms.create.wizard.classic_when')
    expect(panel.text()).toContain('forms.create.wizard.focused_when')

    // Reading the explanation is not choosing.
    expect(wrapper.emitted('choose')).toBeUndefined()
  })
})
