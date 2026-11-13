// @vitest-environment nuxt
//
// A retired page (RETIRED_MARKETING_PAGES) answers 410, and error.vue tells
// the reader the page was removed and where to go instead.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import { translateHe } from '../support/i18n'

mockNuxtImport('useOpnSeoMeta', () => vi.fn())

vi.mock('~/lib/seo/indexability-contract.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/seo/indexability-contract.js')>()
  const page = Object.freeze({
    approval: 'item 4',
    decision: 'fixture',
    next: Object.freeze([
      { label: 'השירות ב-gov.il', href: 'https://www.gov.il/he/service/retired-fixture' },
      { label: 'המחשבון של הביטוח הלאומי', href: 'https://www.btl.gov.il/retired-fixture' },
    ]),
  })
  return {
    ...actual,
    retiredMarketingPage: (path: string) => actual.normalizePath(path) === '/tools/retired-fixture' ? page : null,
  }
})

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translateHe, locale: ref('he') }))
})

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import ErrorPage from '../../error.vue'

const mountError = (error: Record<string, unknown>) => mount(ErrorPage, {
  props: { error },
  global: {
    stubs: {
      NuxtLayout: { template: '<div><slot /></div>' },
      NuxtLink: { template: '<a><slot /></a>' },
      UButton: { template: '<button><slot /></button>' },
      ClientOnly: true,
      AppProvider: true,
      LazySupportWidget: true,
    },
  },
})

describe('the error page of a retired page', () => {
  it('says the page was removed and links where to go instead, from the error URL', () => {
    const page = mountError({ statusCode: 410, url: '/tools/retired-fixture/?ref=internal' })
    expect(page.find('h1').text()).toBe('העמוד הוסר (410)')
    expect(page.find('[data-testid="retired-page"]').text()).toBe('הסרנו את העמוד הזה מהאתר.')
    const next = page.find('[data-testid="retired-page-next"]')
    expect(next.text()).toContain('המידע העדכני נמצא כאן:')
    expect(next.findAll('a').map((link) => [link.text(), link.attributes('href')])).toEqual([
      ['השירות ב-gov.il', 'https://www.gov.il/he/service/retired-fixture'],
      ['המחשבון של הביטוח הלאומי', 'https://www.btl.gov.il/retired-fixture'],
    ])
  })

  it('still says the page was removed when it has nowhere to send the reader', () => {
    const page = mountError({ statusCode: 410, url: '/tools/another-page' })
    expect(page.find('[data-testid="retired-page"]').exists()).toBe(true)
    expect(page.find('[data-testid="retired-page-next"]').exists()).toBe(false)
  })

  it('leaves a 404 as it was', () => {
    const page = mountError({ statusCode: 404, url: '/tools/retired-fixture' })
    expect(page.find('h1').text()).toBe('העמוד לא נמצא (404)')
    expect(page.find('[data-testid="retired-page"]').exists()).toBe(false)
  })
})
