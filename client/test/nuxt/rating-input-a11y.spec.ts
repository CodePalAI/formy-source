import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import RatingInput from '../../components/forms/heavy/RatingInput.vue'

/**
 * The star rating wrapped its stars in a `role="slider"`. `slider` is a leaf
 * role — it must not own focusable descendants — but every star is separately
 * focusable and separately labelled, so axe reported `nested-interactive` and
 * assistive tech was handed a slider it could not sensibly drive.
 *
 * Picking one of N labelled options is a radiogroup, which is allowed to own
 * focusable children, so the group is now a radiogroup and the stars are
 * radios. The existing roving tabindex is unchanged.
 */
const mountRating = (props: Record<string, unknown> = {}) =>
  mount(RatingInput, {
    props: { name: 'satisfaction', numberOfStars: 5, ...props },
    global: {
      mocks: {
        $t: (key: string, params?: Record<string, unknown>) =>
          params ? `${key}:${Object.values(params).join(',')}` : key,
      },
      stubs: {
        InputWrapper: {
          template: '<div><slot name="label" /><slot /><slot name="help" /><slot name="error" /></div>',
        },
        Icon: true,
      },
      provide: { form: undefined },
    },
  })

describe('RatingInput accessible structure', () => {
  it('does not nest focusable stars inside a slider', () => {
    const wrapper = mountRating()

    expect(wrapper.find('[role="slider"]').exists()).toBe(false)
    expect(wrapper.find('.stars-outer').attributes('role')).toBe('radiogroup')
  })

  it('names the group and every star', () => {
    const wrapper = mountRating()

    expect(wrapper.find('.stars-outer').attributes('aria-label')).toBeTruthy()

    const stars = wrapper.findAll('[role="radio"]')
    expect(stars).toHaveLength(5)
    for (const star of stars) {
      expect(star.attributes('aria-label')).toBeTruthy()
    }
  })

  it('exposes the chosen star as the checked radio and the only tab stop', () => {
    const wrapper = mountRating({ modelValue: 3 })
    const stars = wrapper.findAll('[role="radio"]')

    expect(stars.map((s) => s.attributes('aria-checked'))).toEqual([
      'false', 'false', 'true', 'false', 'false',
    ])
    expect(stars.map((s) => s.attributes('tabindex'))).toEqual([
      '-1', '-1', '0', '-1', '-1',
    ])
  })

  it('falls back to the first star as the tab stop when unanswered', () => {
    const wrapper = mountRating()
    const stars = wrapper.findAll('[role="radio"]')

    expect(stars.filter((s) => s.attributes('tabindex') === '0')).toHaveLength(1)
    expect(stars[0].attributes('tabindex')).toBe('0')
  })
})

/**
 * A 1-10 rating on a 360px phone laid its ten 32px stars out as `inline-block`
 * inside a 260px column, so they wrapped: eight on the first row and two on a
 * second. Measured live, that is exactly what a respondent saw -- a scale that
 * reads as two separate controls, with no way to tell that the two stranded
 * stars continue the first row.
 *
 * The stars now share the row: each one flexes down to whatever fits and is
 * capped at its configured size, so a five-star rating is untouched at 32px
 * and a ten-star rating shrinks to 26px on one line. 26px still clears the
 * 24px WCAG 2.2 AA target-size floor.
 */
describe('a rating with many stars on a narrow screen', () => {
  const starClass = (wrapper: ReturnType<typeof mountRating>) =>
    wrapper.findAll('[role="radio"]')[0].attributes('class') ?? ''

  it('keeps the stars on one row rather than letting them wrap', () => {
    const outer = mountRating({ numberOfStars: 10 }).find('.stars-outer')
    expect(outer.attributes('class')).toMatch(/\bflex\b/)
    expect(outer.attributes('class')).toMatch(/\bflex-nowrap\b/)
  })

  it('lets each star shrink to share the width it has', () => {
    const classes = starClass(mountRating({ numberOfStars: 10 }))
    // `flex-1` alone is not enough: a flex item will not shrink below its
    // content unless min-width is released.
    expect(classes).toMatch(/\bflex-1\b/)
    expect(classes).toMatch(/\bmin-w-0\b/)
  })

  it('caps a star at its configured size so a short scale is unchanged', () => {
    expect(starClass(mountRating({ numberOfStars: 5 }))).toMatch(/\bmax-w-8\b/)
    expect(starClass(mountRating({ numberOfStars: 5, size: 'sm' }))).toMatch(/\bmax-w-6\b/)
  })

  it('keeps a star square as it shrinks, so the glyph is not stretched', () => {
    expect(starClass(mountRating({ numberOfStars: 10 }))).toMatch(/\baspect-square\b/)
    // The icon takes its size from the star rather than carrying its own,
    // which is what lets the cap and the shrink apply to both at once.
    const icon = mountRating({ numberOfStars: 10 }).findAll('[role="radio"]')[0].find('icon-stub')
    const iconClass = icon.exists() ? icon.attributes('class') ?? '' : ''
    expect(iconClass).toMatch(/\bw-full\b/)
    expect(iconClass).toMatch(/\bh-full\b/)
  })
})

/**
 * A chosen star differed from one not chosen only in colour: yellow-400 at
 * 1.57:1 on the white card, neutral-200 at 1.26:1, and forced colors gave
 * both the same colour. A chosen star is now solid and every other star an
 * outline, and each colour is 3:1 or more against the card, light and dark.
 */
describe('what each star shows', () => {
  const stars = (wrapper: ReturnType<typeof mountRating>) => wrapper.findAll('[role="radio"]')
  const shapes = (wrapper: ReturnType<typeof mountRating>) =>
    stars(wrapper).map(star => star.find('icon-stub').attributes('name'))
  const classes = (wrapper: ReturnType<typeof mountRating>) =>
    stars(wrapper).map(star => (star.attributes('class') ?? '').split(/\s+/))
  const SOLID = 'heroicons:star-solid'
  const OUTLINE = 'heroicons:star'

  it('draws the chosen stars solid and the rest as outlines', () => {
    expect(shapes(mountRating({ modelValue: 3 }))).toEqual([SOLID, SOLID, SOLID, OUTLINE, OUTLINE])
    expect(shapes(mountRating())).toEqual(Array(5).fill(OUTLINE))
    expect(shapes(mountRating({ modelValue: 5 }))).toEqual(Array(5).fill(SOLID))
  })

  it('colours the chosen stars yellow-700, yellow-400 in dark, and the rest neutral-500, neutral-400 in dark', () => {
    const [chosen, , , other] = classes(mountRating({ modelValue: 3 }))
    expect(chosen).toEqual(expect.arrayContaining(['!text-yellow-700', 'dark:!text-yellow-400']))
    expect(other).toEqual(expect.arrayContaining(['text-neutral-500', 'dark:text-neutral-400']))
    expect(other.filter(name => name.includes('yellow'))).toEqual([])
    for (const star of [chosen, other]) {
      expect(star).not.toEqual(expect.arrayContaining(['text-neutral-200']))
      expect(star).not.toEqual(expect.arrayContaining(['dark:text-neutral-700']))
      expect(star.filter(name => name.startsWith('!dark:'))).toEqual([])
    }
  })

  it('previews a choice on hover as outlines in the chosen colour, never solid', async () => {
    const wrapper = mountRating({ modelValue: 3 })
    await stars(wrapper)[4].trigger('mouseenter')

    expect(shapes(wrapper)).toEqual([SOLID, SOLID, SOLID, OUTLINE, OUTLINE])
    for (const star of classes(wrapper).slice(3)) {
      expect(star).toEqual(expect.arrayContaining(['!text-yellow-700', 'dark:!text-yellow-400']))
    }

    await stars(wrapper)[4].trigger('mouseleave')
    expect(classes(wrapper)[4].filter(name => name.includes('yellow'))).toEqual([])
  })
})
