// @vitest-environment nuxt
//
// A url answer in the submissions table, the cards and the answer reader. A
// draft is stored without the url rule, so the cell can be handed
// "javascript:"; clicking it would run script on the app's origin as the
// form's owner. The cell links only what the notification email would link
// (ExternalLinkSanitizer), and shows the rest as text.

import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import OpenUrl from '../../components/open/tables/components/OpenUrl.vue'
import fixture from '../fixtures/external-link-vectors.json'

enableAutoUnmount(afterEach)

type Vector = { name: string, input: unknown, expected: string | null }
const vectors = (fixture as { url: Vector[] })
  .url.filter(vector => typeof vector.input === 'string' && vector.input.trim() !== '')

function mountCell(value: unknown) {
  return mount(OpenUrl, { props: { value, property: { type: 'url' } } })
}

describe('url answer cell', () => {
  it.each(vectors.filter(vector => vector.expected !== null).map(vector => [vector.name, vector] as const))(
    'links %s to the destination it shows',
    (_, vector) => {
      const link = mountCell(vector.input).get('a')

      expect(link.attributes('href')).toBe(vector.expected)
      expect(link.text()).toBe(vector.expected)
    },
  )

  it.each(vectors.filter(vector => vector.expected === null).map(vector => [vector.name, vector] as const))(
    'shows %s as text, with no link',
    (_, vector) => {
      const wrapper = mountCell(vector.input)

      expect(wrapper.find('a').exists()).toBe(false)
      expect(wrapper.find('[href]').exists()).toBe(false)
      expect(wrapper.element.tagName).toBe('SPAN')
      expect(wrapper.text()).toBe((vector.input as string).trim())
    },
  )

  it('shows a javascript: answer stored before the server rule as text', () => {
    const stored = 'javascript:fetch(\'/api/fake\')'
    const wrapper = mountCell(stored)

    expect(wrapper.html()).not.toContain('href')
    expect(wrapper.text()).toBe(stored)
  })

  it('opens a link in a new tab without handing it the opener or the referrer', () => {
    const link = mountCell('https://example.com/page').get('a')

    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toBe('noopener noreferrer nofollow')
  })

  it.each([null, ''])('renders nothing for %j', (value) => {
    expect(mountCell(value).html()).toBe('<!--v-if-->')
  })
})
