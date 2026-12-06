// @vitest-environment nuxt
import { afterEach, describe, expect, it } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { getSolutionPage } from '~/data/seo/solution-pages.js'

mockNuxtImport('useRoute', () => () => ({ params: { slug: 'forms-for-accountants' }, query: {} }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appName: 'Formy', appUrl: 'https://formy.co.il' },
}))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useHead', () => () => {})
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(null) }) }))
mockNuxtImport('useInternalNavigationRef', () => () => ref(null))

import SolutionPage from '~/pages/solutions/[slug].vue'

const global = {
  stubs: {
    NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
    LandingContact: true,
    SiteFooter: true,
    LandingIcon: true,
  },
}
const wrappers: VueWrapper[] = []

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('accountants solution page', () => {
  it('links the Tax Authority under the one Form 101 answer, and nowhere else in the FAQ', () => {
    const wrapper = mount(SolutionPage, { global })
    wrappers.push(wrapper)
    const page = getSolutionPage('forms-for-accountants')!
    const details = wrapper.findAll('details')
    expect(details.map(detail => detail.get('summary').text())).toEqual(page.faqs.map(faq => faq.question))

    const withLinks = details.filter(detail => detail.find('ul').exists())
    expect(withLinks.map(detail => detail.get('summary').text()))
      .toEqual(['אפשר להשתמש ב-Formy כמערכת לטופס 101 אלקטרוני?'])
    const links = withLinks[0].findAll('ul a')
    expect(links.map(link => link.attributes('href'))).toEqual([
      'https://www.gov.il/BlobFolder/service/itc-application-for-electronic-101/he/IncomeTax_employers-info-120126-1.pdf',
      'https://www.gov.il/he/service/itc-application-for-electronic-101',
    ])
    expect(withLinks[0].text()).toContain('2026-000058')
    expect(withLinks[0].text()).toContain('נקרא ב-6 בנובמבר 2026')
  })

  it('links the Electronic Signature Law under the section that defines a certified signature, and the comparison post', () => {
    const wrapper = mount(SolutionPage, { global })
    wrappers.push(wrapper)
    const withSources = wrapper.findAll('article')
      .filter(article => article.findAll('h3').some(heading => heading.text() === 'מקורות רשמיים'))
    expect(withSources.map(article => article.get('h2').text())).toEqual(['מה Formy לא מחליף במשרד רו״ח'])
    const law = withSources[0].get('ul a[target="_blank"]')
    expect(law.attributes('href')).toBe('https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=2000673')
    expect(withSources[0].text()).toContain('הנוסח המשולב נקרא ב-7 בנובמבר 2026 בוויקיטקסט')
    expect(wrapper.findAll('a').map(link => link.attributes('data-to')))
      .toContain(JSON.stringify('/blog/approved-vs-regular-digital-signature'))
  })
})
