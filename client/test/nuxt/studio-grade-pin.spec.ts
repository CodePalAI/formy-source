import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import GradeCountList from '~/components/studio/run/GradeCountList.vue'

/**
 * A run's grade rows light their forms on the map when pointed at; a click
 * did nothing more (a dead click). It keeps them lit now, until clicked again.
 */
describe('the grade rows beside the map', () => {
  it('keeps a grade lit after a click, until it is clicked again', async () => {
    const wrapper = await mountSuspended(GradeCountList, { props: { counts: { green: 5, yellow: 2, red: 0, unchanged: 1 } } })
    const yellow = wrapper.get('[data-testid="studio-grade-count-yellow"]')

    await yellow.trigger('click')
    expect(yellow.attributes('aria-pressed')).toBe('true')
    await yellow.trigger('pointerleave')
    expect(wrapper.emitted('focus-grade')?.at(-1)).toEqual(['yellow'])

    await yellow.trigger('click')
    expect(yellow.attributes('aria-pressed')).toBe('false')
    await yellow.trigger('pointerleave')
    expect(wrapper.emitted('focus-grade')?.at(-1)).toEqual([null])
  })

  it('offers nothing to pick for a grade with no forms', async () => {
    const wrapper = await mountSuspended(GradeCountList, { props: { counts: { green: 5, yellow: 0, red: 0, unchanged: 0 } } })
    const red = wrapper.get('[data-testid="studio-grade-count-red"]')
    expect(red.attributes('disabled')).toBeDefined()
    expect(red.attributes('aria-pressed')).toBeUndefined()
  })

  it('lets go of a pinned grade when its panel goes (the map does not stay dimmed)', async () => {
    const wrapper = await mountSuspended(GradeCountList, { props: { counts: { green: 5, yellow: 2, red: 0, unchanged: 1 } } })
    await wrapper.get('[data-testid="studio-grade-count-green"]').trigger('click')
    expect(wrapper.emitted('focus-grade')?.at(-1)).toEqual(['green'])

    wrapper.unmount()
    expect(wrapper.emitted('focus-grade')?.at(-1)).toEqual([null])
  })

  it('lets go of a grade only pointed at, too', async () => {
    const wrapper = await mountSuspended(GradeCountList, { props: { counts: { green: 5, yellow: 2, red: 0, unchanged: 1 } } })
    await wrapper.get('[data-testid="studio-grade-count-yellow"]').trigger('pointerenter')
    expect(wrapper.emitted('focus-grade')?.at(-1)).toEqual(['yellow'])

    wrapper.unmount()
    expect(wrapper.emitted('focus-grade')?.at(-1)).toEqual([null])
  })

  it('says nothing when it goes having lit nothing', async () => {
    const wrapper = await mountSuspended(GradeCountList, { props: { counts: { green: 5, yellow: 2, red: 0, unchanged: 1 } } })
    wrapper.unmount()
    expect(wrapper.emitted('focus-grade')).toBeUndefined()
  })
})
