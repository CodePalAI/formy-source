import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, ref, unref } from 'vue'
import ChangelogIndex from '~/pages/changelog/index.vue'
import ChangelogMonth from '~/pages/changelog/[month].vue'
import { changelogEntries, getChangelogMonth } from '~/lib/changelog.js'

// The changelog pages (SEO + GEO plan item #33) rendered from the committed
// data: one h1, every entry with its date, plan line and owner link, the
// month's screenshots with their sizes, the provenance note and the RSS link.

const { route, seo, heads, cdn } = vi.hoisted(() => ({
  route: { params: { month: '2026-09' } as Record<string, string> },
  seo: [] as Array<Record<string, unknown>>,
  heads: [] as Array<Record<string, unknown>>,
  // Production loads the pages' images from the asset CDN, not the site origin.
  cdn: 'https://assets.formy.test/br',
}))

mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useOpnSeoMeta', () => (value: Record<string, unknown>) => { seo.push(value) })
mockNuxtImport('useHead', () => (value: Record<string, unknown>) => { heads.push(value) })
mockNuxtImport('usePublicAssetUrl', () => () => (path: string) => `${cdn}${path}`)
mockNuxtImport('useCurrentActor', () => () => ({ isAuthenticated: ref(false), isLocalActorMode: ref(false) }))
mockNuxtImport('useMarketingCtaAuth', () => () => computed(() => false))

const NuxtLink = defineComponent({
  props: { to: { type: [String, Object], required: true } },
  setup: (props, { slots }) => () => {
    const to = props.to as string | { name: string, query?: { ref?: string } }
    const href = typeof to === 'string' ? to : `/${to.name}${to.query?.ref ? `?ref=${to.query.ref}` : ''}`
    return h('a', { href }, slots.default?.())
  },
})

const global = { stubs: { NuxtLink } }

describe('/changelog', () => {
  it('lists the latest entries and every month, with one h1, the byline and the feed', () => {
    const wrapper = mount(ChangelogIndex, { global })
    expect(wrapper.findAll('h1')).toHaveLength(1)
    expect(wrapper.get('h1').text()).toBe('מה חדש ב-Formy: יומן השינויים במוצר')
    expect(wrapper.get('[data-testid="changelog-byline"]').text()).toContain('תומר גל')

    const latest = wrapper.findAll('#latest-heading + ul > li')
    expect(latest).toHaveLength(6)
    const newest = changelogEntries()[0]
    expect(latest[0].text()).toContain(newest.title)
    expect(latest[0].find(`a[href="/changelog/${newest.month}#${newest.id}"]`).exists()).toBe(true)

    for (const slug of ['2026-10', '2026-09', '2026-08']) {
      const month = getChangelogMonth(slug)!
      const section = wrapper.get(`[aria-labelledby="month-${slug}-heading"]`)
      expect(section.findAll('ol > li')).toHaveLength(month.entries.length)
      expect(section.find(`a[href="/changelog/${slug}"]`).exists()).toBe(true)
    }

    expect(wrapper.text()).toContain('זמינות היום:')
    expect(wrapper.find('a[href="/changelog/feed.xml"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="content-provenance-note"]').text()).toContain('העובדות על Formy נבדקו מול המוצר ב-17 באוקטובר 2026')
    expect(wrapper.find('a[href="/register?ref=changelog_index"]').exists()).toBe(true)
  })
})

describe('/changelog/[month]', () => {
  it('renders every entry of its month with its date, plan line, screenshot and owner page', () => {
    route.params = { month: '2026-09' }
    seo.length = 0
    const month = getChangelogMonth('2026-09')!
    const wrapper = mount(ChangelogMonth, { global })

    expect(wrapper.findAll('h1')).toHaveLength(1)
    expect(wrapper.get('h1').text()).toBe('מה חדש ב-Formy בספטמבר 2026')
    expect(String((seo.at(-1)!.title as { value: string }).value)).toContain(`${month.entries.length} עדכונים`)

    const articles = wrapper.findAll('[data-testid="changelog-entry"]')
    expect(articles.map((article) => article.attributes('id'))).toEqual(month.entries.map((entry) => entry.id))

    const sms = wrapper.get('#sms-notifications')
    expect(sms.get('time').attributes('datetime')).toBe('2026-09-09')
    expect(sms.text()).toContain('עלה לאוויר ב-9 בספטמבר 2026')
    expect(sms.text()).toContain('זמינות היום: לייט ומעלה')
    expect(sms.text()).toContain('לא בתקופת ניסיון')
    expect(sms.find('a[href="/features/sms-notifications"]').exists()).toBe(true)
    const image = sms.get('figure img')
    expect(image.attributes('width')).toBe('585')
    expect(image.attributes('height')).toBe('685')
    expect(image.attributes('alt')).toContain('לקבל הודעת SMS')

    const fixes = wrapper.get('#form-fixes-september')
    expect(fixes.text()).toContain('עלו לאוויר עד')
    expect(fixes.text()).not.toContain('זמינות היום:')
    expect(fixes.findAll('li time')).toHaveLength(3)

    expect(wrapper.text()).toContain('כתבנו בדיעבד ב-17 באוקטובר 2026')
    expect(wrapper.find('a[href="/changelog/2026-08"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/changelog/2026-10"]').exists()).toBe(true)
    expect(wrapper.find('a[href="/register?ref=changelog_2026_09"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="content-provenance-note"]').text()).toContain('17 באוקטובר 2026')
  })

  it('names the month\'s first screenshot in its BlogPosting by the URL the page loads it from', () => {
    route.params = { month: '2026-09' }
    heads.length = 0
    const month = getChangelogMonth('2026-09')!
    const wrapper = mount(ChangelogMonth, { global })

    const first = month.entries.find((entry) => entry.image)!
    const picture = wrapper.get(`#${first.id} figure picture`)
    expect(picture.findAll('source').map((source) => source.attributes('type'))).toContain('image/webp')
    expect(picture.get('img').attributes('src')).toBe(`${cdn}${first.image!.jpg}`)

    const scripts = heads.flatMap((head) => (head.script as Array<{ key: string, innerHTML: unknown }> | undefined) ?? [])
    const digest = JSON.parse(String(unref(scripts.find((script) => script.key === 'changelog-month-jsonld')!.innerHTML)))
    expect(digest['@type']).toBe('BlogPosting')
    expect(digest.image).toBe(`${cdn}${first.image!.jpg}`)
  })
})
