// @vitest-environment nuxt
import { afterEach, describe, expect, it } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
// @ts-expect-error SFC imports do not carry TypeScript declarations.
import TemplateGalleryCard from '~/components/pages/templates/TemplateGalleryCard.vue'
// @ts-expect-error SFC imports do not carry TypeScript declarations.
import SingleTemplate from '~/components/pages/templates/SingleTemplate.vue'

enableAutoUnmount(afterEach)

// Production sets app.cdnURL (NUXT_APP_CDN_URL), and a bound catalog photo must
// follow it to the asset CDN rather than load from the page origin.
describe('catalog photos follow app.cdnURL', () => {
  const config = useRuntimeConfig()
  const original = config.app.cdnURL
  // A synthetic slug: once a real template gets a cover, the cover replaces
  // its catalog photo on these cards.
  const template = {
    slug: 'cdn-sample-template',
    name: 'תבנית לדוגמה',
    short_description: 'תיאור',
    image_url: '/img/templates/photo-1454165804606-c3d57bc86b40.jpg',
    types: [],
    industries: [],
  }
  const global = {
    stubs: {
      UIcon: { template: '<i />' },
      NuxtLink: { props: ['to'], template: '<a><slot /></a>' },
      TemplateTags: { template: '<div />' },
    },
  }

  afterEach(() => { config.app.cdnURL = original })

  it.each([
    ['https://assets.formy.test/br', `https://assets.formy.test/br${template.image_url}`],
    ['', template.image_url],
  ])('cdnURL %j', (cdnURL, expected) => {
    config.app.cdnURL = cdnURL

    const card = mount(TemplateGalleryCard, { props: { template, featured: true }, global })

    expect(card.get('img').attributes('src')).toBe(expected)
  })

  // The catalog's own card never shows the photo: a cover, the template's
  // form (lib/templates/template-thumbs.js) or the placeholder.
  it('leaves the photo off the catalog\'s template card', () => {
    config.app.cdnURL = 'https://assets.formy.test/br'

    const single = mount(SingleTemplate, { props: { template }, global })

    expect(single.find('img').exists()).toBe(false)
    expect(single.html()).not.toContain(template.image_url)
  })
})
