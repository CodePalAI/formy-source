import { describe, expect, it, vi } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, ref } from 'vue'
import CustomerStoryPage from '~/pages/customers/[slug].vue'
import { customerStoryProblems } from '~/lib/customers/customer-story.js'

// /customers/<slug> (SEO + GEO plan item #40) rendered from a story entry.
//
// TEST FIXTURE ONLY: the business below is invented, to check that the page
// renders what the consent allows and its disclosure. It is mocked into this
// test and never registered in data/customers/index.js.

const { route, seo, fixtureStory } = vi.hoisted(() => ({
  route: { params: { slug: 'fixture-business' } as Record<string, string> },
  seo: [] as Array<Record<string, any>>,
  fixtureStory: {
    schema: 'formy.customer-story/1',
    slug: 'fixture-business',
    publishedAt: '2027-02-01',
    updatedAt: null,
    customer: {
      name: 'FIXTURE עסק לדוגמה',
      field: 'FIXTURE משרד לדוגמה',
      about: ['FIXTURE: פסקה בדויה שמתארת עסק שלא קיים, לבדיקת העמוד בלבד.'],
      website: 'https://example.com',
      customerSince: '2026-03',
      logo: null,
    },
    story: {
      title: 'FIXTURE: איך עסק בדוי עבר לטפסים דיגיטליים',
      description: 'FIXTURE: תיאור בדוי לתוצאות החיפוש, באורך שעומד בכללים, לבדיקה בלבד ולא לפרסום.',
      summary: 'FIXTURE: פתיח בדוי שעונה על השאלה מיד, באורך שעומד בכללים, לבדיקה בלבד.',
      before: ['FIXTURE: פסקה בדויה על איך זה עבד לפני, לבדיקה בלבד.'],
      built: {
        text: ['FIXTURE: פסקה בדויה על מה שנבנה, לבדיקה בלבד ולא לפרסום.'],
        capabilities: ['conditional-logic'],
        templates: ['fixture-template'],
      },
      after: ['FIXTURE: פסקה בדויה על מה שהשתנה, לבדיקה בלבד ולא לפרסום.'],
    },
    metrics: [{ label: 'FIXTURE זמן', value: '1', period: 'FIXTURE תקופה', source: 'FIXTURE לפי מדידה בדויה' }],
    quote: { text: 'FIXTURE: ציטוט בדוי לבדיקה.', by: { name: 'FIXTURE שם', role: 'FIXTURE תפקיד' } },
    interview: { on: '2027-01-10', method: 'phone' },
    consent: {
      method: 'formy-signed-form',
      grantedBy: { name: 'FIXTURE שם', role: 'FIXTURE תפקיד' },
      grantedOn: '2027-01-10',
      record: 'form:fixture-consent-form/submission:1',
      scope: { name: true, logo: false, quote: true, metrics: true },
      textApprovedOn: '2027-01-20',
      textSha256: 'a'.repeat(64),
    },
    disclosure: { benefit: 'none', relationship: 'FIXTURE: קשר בדוי לבדיקה בלבד.' },
    provenance: { capabilities: ['conditional-logic'], lastVerified: null, author: 'tomer-gal', approvedBy: 'approved by Tomer Gal (CTO) — standing approval, 2026-10-16' },
  },
}))

vi.mock('~/data/customers/index.js', () => ({
  CUSTOMER_STORIES: [],
  publishedCustomerStories: () => [],
  getCustomerStory: (slug: string) => (slug === fixtureStory.slug ? fixtureStory : null),
}))
vi.mock('~/lib/templates/template-card-index.js', () => ({
  loadTemplateCardIndex: () => Promise.resolve({ ownHe: { 'fixture-template': { name: 'FIXTURE תבנית' } } }),
}))

mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useOpnSeoMeta', () => (value: Record<string, unknown>) => { seo.push(value) })
mockNuxtImport('useCurrentActor', () => () => ({ isAuthenticated: ref(false), isLocalActorMode: ref(false) }))
mockNuxtImport('useMarketingCtaAuth', () => () => computed(() => false))

const NuxtLink = defineComponent({
  props: { to: { type: [String, Object], required: true } },
  setup: (props, { slots }) => () => h('a', { href: typeof props.to === 'string' ? props.to : JSON.stringify(props.to) }, slots.default?.()),
})
const global = { stubs: { NuxtLink, ContentProvenanceNote: true } }

describe('/customers/<slug>', () => {
  it('uses a fixture that passes the publication rules', () => {
    expect(customerStoryProblems(fixtureStory)).toEqual([])
  })

  it('renders the story, only the parts the business allowed, and how it was written', async () => {
    const wrapper = await mountSuspended(CustomerStoryPage, { global })
    const text = wrapper.text()

    expect(wrapper.findAll('h1')).toHaveLength(1)
    expect(wrapper.get('h1').text()).toBe(fixtureStory.story.title)
    expect(wrapper.get('[data-testid="customer-story-byline"]').text()).toContain('תומר גל')
    expect(wrapper.findAll('h2').map((heading) => heading.text())).toEqual([
      'מי הם', 'איך זה עבד לפני', 'מה בנו ב-Formy', 'מה השתנה', 'במילים שלהם', 'איך נכתב הסיפור הזה', 'לבנות תהליך דומה בעסק שלכם',
    ])
    // No logo without the logo scope; the website link is nofollow.
    expect(wrapper.find('[data-testid="customer-story-card"] img').exists()).toBe(false)
    expect(wrapper.get('a[href="https://example.com"]').attributes('rel')).toBe('nofollow noopener')
    expect(text).toContain('מרץ 2026')
    // The capability links its owner page, the template its page.
    expect(wrapper.get('[data-testid="customer-story-capabilities"] a').text()).toBe('לוגיקה מותנית')
    expect(wrapper.get('[data-testid="customer-story-templates"] a').attributes('href')).toBe('/templates/fixture-template')
    expect(wrapper.get('[data-testid="customer-story-metrics"]').text()).toContain('FIXTURE לפי מדידה בדויה')
    expect(wrapper.get('[data-testid="customer-story-quote"]').text()).toContain('FIXTURE: ציטוט בדוי לבדיקה.')

    const disclosure = wrapper.get('[data-testid="customer-story-disclosure"]').text()
    expect(disclosure).toContain('בשיחת טלפון')
    expect(disclosure).toContain('FIXTURE שם, FIXTURE תפקיד, אישר/ה בכתב את הנוסח שמופיע כאן ב-20 בינואר 2027')
    expect(disclosure).toContain('ואת פרסום שם העסק, הציטוט והמספרים')
    expect(disclosure).toContain('העסק לא קיבל תשלום, הנחה או כל טובת הנאה אחרת')
    expect(wrapper.get('[data-testid="customer-story-relationship"]').text()).toContain('FIXTURE: קשר בדוי לבדיקה בלבד.')

    const cta = wrapper.findAll('a').find((link) => link.text() === 'פתיחת חשבון בחינם והתחלה מהתבנית')
    expect(cta?.attributes('href')).toContain('"ref":"customers_fixture_business"')
    expect(cta?.attributes('href')).toContain('"template":"fixture-template"')

    const meta = seo.at(-1)!
    expect(meta.description).toBe(fixtureStory.story.description)
    const jsonLd = meta.extraJsonLd.map((block: any) => block.value)
    expect(jsonLd.map((block: any) => block['@type'])).toEqual(['Article'])
    expect(jsonLd[0].about).toEqual({ '@type': 'Organization', name: 'FIXTURE עסק לדוגמה', url: 'https://example.com' })
    expect(JSON.stringify(jsonLd)).not.toMatch(/Review|Rating/)
  })
  // A slug without a published story is a 404 before anything renders:
  // test/unit/customer-stories.test.ts pins that guard and the empty registry.
})
