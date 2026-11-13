// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CountryFlag from '../../components/forms/heavy/CountryFlag.vue'

// The same element and classes as vue-country-flag-next's <country-flag>, so
// the package's CSS (ported verbatim into the component) and the callers'
// Tailwind classes still meet the same markup. Only the image changed.
const flagUrl = (file: string) => new RegExp(`background-image:\\s*url\\("?/img/flags/v1/${file}\\.png"?\\)`)

describe('CountryFlag', () => {
  it('renders the package element with the flag file of its country', () => {
    const span = mount(CountryFlag, { props: { country: 'IL' } }).get('span')

    expect(span.classes()).toEqual(['flag', 'f-il', 'normal-flag'])
    expect(span.attributes('style')).toMatch(flagUrl('il'))
    expect(span.text()).toBe('')
  })

  it.each([
    ['small', 'small-flag'],
    ['normal', 'normal-flag'],
    ['big', 'big-flag'],
  ])('maps size %s to the package class %s', (size, sizeClass) => {
    const span = mount(CountryFlag, { props: { country: 'us', size } }).get('span')
    expect(span.classes()).toEqual(['flag', 'f-us', sizeClass])
  })

  it('renders Andorra under the package rename', () => {
    const span = mount(CountryFlag, { props: { country: 'AD' } }).get('span')
    expect(span.classes()).toContain('f-andorra')
    expect(span.attributes('style')).toMatch(flagUrl('andorra'))
  })

  it('keeps the classes its callers pass, which the package CSS keys on', () => {
    const span = mount(CountryFlag, {
      props: { country: 'IL' },
      attrs: { class: '-mt-[9px]! rounded' },
    }).get('span')
    expect(span.classes()).toEqual(['flag', 'f-il', 'normal-flag', '-mt-[9px]!', 'rounded'])
  })

  it('renders nothing without a country', () => {
    expect(mount(CountryFlag, { props: { country: '' } }).find('span').exists()).toBe(false)
  })
})
