// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import SiteFooter from '~/components/global/SiteFooter.vue'
import {
  FORMY_BY_OPERATOR_EN,
  FORMY_OPERATOR_NAME,
  FORMY_OPERATOR_STATEMENT_EN,
  FORMY_OPERATOR_URL,
} from '~/data/formy-entity.js'

/**
 * Meta checks a WhatsApp display name against the business it verified:
 * CodePal, at codepal.ai. It rejected "Formy" and "Formy by CodePal" while
 * the site said only "Formy מבית CodePal", in Hebrew and with no link, so the
 * footer's legal bar now says it in English and links CodePal's site
 * (docs/seo/entity-facts.md). The compact footer keeps that bar, so the line
 * is on every page that has a site footer. This mounts the real footer both
 * ways and reads the line a visitor and a reviewer get.
 */

mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(null) }) }))
mockNuxtImport('useSupport', () => () => ({ open: vi.fn() }))
mockNuxtImport('useCookieConsent', () => () => ({ openPreferences: vi.fn() }))
mockNuxtImport('useFeatureFlagRef', () => () => ref(''))

const operatorLine = async (compact: boolean) => {
  // The support button's label is the only `$t` here, and not under test.
  const footer = await mountSuspended(SiteFooter, { props: { compact }, global: { mocks: { $t: (key: string) => key } } })
  // The mode really is the one under test: compact drops the link groups.
  expect(footer.find('nav[aria-label="ניווט בתחתית האתר"]').exists()).toBe(!compact)
  const lines = footer.findAll('span[lang="en"]')
  expect(lines).toHaveLength(1)
  return lines[0]
}

describe.each([
  ['the full footer', false],
  ['the compact footer', true],
])('%s', (_name, compact) => {
  it('says in English that Formy is a product of CodePal', async () => {
    const line = await operatorLine(compact)

    expect(line.text().replace(/\s+/g, ' ').trim()).toBe(`${FORMY_BY_OPERATOR_EN} — ${FORMY_OPERATOR_STATEMENT_EN}`)
    expect(line.text()).toContain('Formy by CodePal — Formy is a product of CodePal.')
  })

  it('isolates the English from the Hebrew page around it', async () => {
    const line = await operatorLine(compact)

    expect(line.attributes('lang')).toBe('en')
    expect(line.attributes('dir')).toBe('ltr')
  })

  it('links CodePal to its own site, as a nofollow link in the same tab', async () => {
    const links = (await operatorLine(compact)).findAll('a')

    expect(links).toHaveLength(1)
    expect(links[0].text()).toBe(FORMY_OPERATOR_NAME)
    expect(links[0].attributes('href')).toBe(FORMY_OPERATOR_URL)
    expect(links[0].attributes('href')).toBe('https://codepal.ai/')
    // On every page, so it passes no ranking to the owner's other property
    // (Google's link-spam policy on sitewide cross-linking). /about keeps
    // the one followed link.
    expect(links[0].attributes('rel')).toBe('nofollow noopener')
    expect(links[0].attributes('target')).toBeUndefined()
    // Told apart from the text around it without relying on colour (WCAG 1.4.1).
    expect(links[0].classes()).toContain('underline')
  })
})
