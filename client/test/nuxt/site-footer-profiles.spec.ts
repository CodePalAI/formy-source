// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import SiteFooter from '~/components/global/SiteFooter.vue'
import { SOCIAL_PROFILES, SOCIAL_PROFILE_URLS } from '~/data/social-profiles.js'

/**
 * The footer's profile icons are the crawlable half of the Organization's
 * `sameAs` (docs/seo/entity-facts.md): Google matches the links it can follow
 * on the page against the profiles the JSON-LD declares. Each icon is a path
 * looked up by the profile's key, so a profile added to the list without its
 * glyph renders as an empty circle. This mounts the real footer and reads the
 * links a visitor and a crawler get.
 */

mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(null) }) }))
mockNuxtImport('useSupport', () => () => ({ open: vi.fn() }))
mockNuxtImport('useCookieConsent', () => () => ({ openPreferences: vi.fn() }))
mockNuxtImport('useFeatureFlagRef', () => () => ref(''))

const profileLinks = async () => {
  // The support button's label is the only `$t` here, and not under test.
  const footer = await mountSuspended(SiteFooter, { global: { mocks: { $t: (key: string) => key } } })
  return footer.get('ul[aria-label="הפרופילים החברתיים של Formy"]').findAll('a[target="_blank"]')
}

describe('the site footer\'s profile links', () => {
  it('links every official profile, in the order the Organization declares them', async () => {
    const links = await profileLinks()

    expect(links.map(link => link.attributes('href'))).toEqual(SOCIAL_PROFILE_URLS)
  })

  it('links the LinkedIn showcase page by its public address, named for a screen reader', async () => {
    const linkedin = (await profileLinks()).find(link => link.attributes('href')?.includes('linkedin.com'))!

    expect(linkedin.attributes('href')).toBe('https://www.linkedin.com/showcase/formyil/')
    // The icon opens a new tab, and its name says so, as the site's other external links do.
    expect(linkedin.attributes('aria-label')).toBe('Formy בלינקדאין (נפתח בכרטיסייה חדשה)')
    expect(linkedin.attributes('rel')).toBe('noopener noreferrer')
  })

  it('draws a glyph of its own for every profile', async () => {
    const glyphs = (await profileLinks()).map(link => link.get('svg path').attributes('d') ?? '')

    expect(glyphs).toHaveLength(SOCIAL_PROFILES.length)
    for (const glyph of glyphs) expect(glyph).toMatch(/^M[\d.]/)
    expect(new Set(glyphs).size).toBe(glyphs.length)
  })
})
