import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type PropType } from 'vue'
import { mount, renderToString } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type RouteLocationRaw } from 'vue-router'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import HebrewRtlPage from '../../pages/features/hebrew-rtl-forms.vue'
import { buildAuthIntention, parseAuthIntention } from '../../lib/auth/template-intent'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'

// Rendered-page and handoff contracts only. No template API, recipient
// submission, PDF download or email delivery is simulated as workflow proof.
const actor = vi.hoisted(() => ({
  authenticated: false,
  local: false,
  selfHosted: false,
  registration: false,
}))

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => actor.authenticated),
  isLocalActorMode: computed(() => actor.local),
}))
mockNuxtImport('useFeatureFlag', () => (name: string) =>
  name === 'self_hosted' ? actor.selfHosted : actor.registration)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: {
    appUrl: 'https://formy.co.il',
    appName: 'Formy',
    seo: { defaultLocale: 'he_IL', defaultOgImage: '/img/social-preview.jpg' },
  },
}))
mockNuxtImport('useRoute', () => () => ({
  path: '/features/hebrew-rtl-forms',
  query: {},
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/features', name: 'features', component: {} },
    { path: '/pricing', name: 'pricing', component: {} },
    { path: '/register', name: 'register', component: {} },
    { path: '/login', name: 'login', component: {} },
    { path: '/forms/create', name: 'forms-create', component: {} },
    { path: '/:pathMatch(.*)*', component: {} },
  ],
})

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<RouteLocationRaw>, required: true } },
  setup: (props, { slots }) => () => h('a', { href: router.resolve(props.to).href }, slots.default?.()),
})
const stubs = { NuxtLink: LinkStub }
const wrappers: ReturnType<typeof mount>[] = []
const templateSlug = 'client-inquiry-service-request-form-template'
const pageUrl = 'https://formy.co.il/features/hebrew-rtl-forms'
const heading = 'טפסים בעברית ו-RTL: מהעורך ועד ה-PDF'

function renderPage() {
  const wrapper = mount(HebrewRtlPage, { global: { stubs, plugins: [createHead()] } })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  Object.assign(actor, { authenticated: false, local: false, selfHosted: false, registration: false })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('Hebrew RTL feature: what Formy does for Hebrew, each fact grounded in the code', () => {
  it('server-renders the origin story, reusable preview route and clear example/demo boundaries', async () => {
    const html = await renderToString(HebrewRtlPage, { global: { stubs, plugins: [createHead()] } })
    const document = new DOMParser().parseFromString(html, 'text/html')

    expect(document.querySelectorAll('h1')).toHaveLength(1)
    expect(document.querySelector('h1')?.textContent?.trim()).toBe(heading)
    expect(document.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="hebrew-rtl-preview"]')?.getAttribute('href'))
      .toBe(`/templates/${templateSlug}`)
    expect(document.querySelector('[data-testid="hebrew-rtl-start"]')?.getAttribute('href'))
      .toBe(`/register?template=${templateSlug}`)
    // The /about origin story, in the founders' plural voice.
    expect(document.body.textContent).toContain('הכלים שניסינו נשברו על עברית מימין לשמאל')
    expect(document.body.textContent).toContain('ההדגמה שם לא שולחת ולא שומרת פנייה')
    expect(document.body.textContent).toContain('ערכים לדוגמה, לא צילום מסך')
    expect([...document.querySelectorAll('#bidi bdi[dir="ltr"]')].map(node => node.textContent))
      .toEqual(['050-1234567', 'office@example.test', '06/08/2026 14:30'])
    expect(document.querySelector('#bidi form')).toBeNull()
    expect(document.querySelector('#bidi img')).toBeNull()
  })

  it.each([
    { name: 'anonymous', authenticated: false, local: false, selfHosted: false, registration: false, destination: 'register' },
    { name: 'authenticated', authenticated: true, local: false, selfHosted: false, registration: false, destination: 'forms-create' },
    { name: 'local actor', authenticated: false, local: true, selfHosted: true, registration: false, destination: 'forms-create' },
    { name: 'closed self-hosted', authenticated: false, local: false, selfHosted: true, registration: false, destination: 'login' },
    { name: 'open self-hosted', authenticated: false, local: false, selfHosted: true, registration: true, destination: 'register' },
  ])('preserves the selected template in both $name CTAs without invented tracking or paid intent', async (mode) => {
    Object.assign(actor, mode)
    const wrapper = renderPage()
    await nextTick()
    const target = { name: mode.destination, query: { template: templateSlug } }
    for (const testId of ['hebrew-rtl-start', 'hebrew-rtl-start-final']) {
      expect(wrapper.get(`[data-testid="${testId}"]`).attributes('href')).toBe(router.resolve(target).href)
    }
    expect(wrapper.findAllComponents(LinkStub).map(link => link.props('to'))).toContainEqual(target)
    expect(wrapper.html()).not.toContain('ref=features_hebrew')
    expect(wrapper.html()).not.toContain('plan=')
  })

  it.each(['login', 'register'])('retains selection through the existing %s auth contract and respects higher-priority destinations', (entry) => {
    const intention = buildAuthIntention(`/${entry}?template=${templateSlug}`)
    const context = parseAuthIntention(intention)
    expect(context).toEqual({ template: templateSlug })
    expect(resolvePostAuthDestination({ ...context, isNewUser: true }))
      .toEqual({ name: 'forms-create', query: { template: templateSlug } })
    expect(resolvePostAuthDestination(context))
      .toEqual({ name: 'forms-create', query: { template: templateSlug } })
    expect(resolvePostAuthDestination({ ...context, isInvited: true })).toEqual({ name: 'home' })
    expect(resolvePostAuthDestination({ ...context, intendedUrl: '/forms/existing/edit' })).toBe('/forms/existing/edit')
  })

  it('renders matching metadata, canonical and visible FAQ schema without a capability guarantee inventory', async () => {
    const head = createHead()
    const html = await renderToString(HebrewRtlPage, { global: { stubs, plugins: [head] } })
    const { headTags } = await renderSSRHead(head)
    const document = new DOMParser().parseFromString(`<html><head>${headTags}</head><body>${html}</body></html>`, 'text/html')
    const meta = (name: string) => document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')
    const schemas = [...document.querySelectorAll('script[type="application/ld+json"]')]
      .map(script => JSON.parse(script.textContent || '{}'))

    expect(document.title).toBe('טפסים בעברית ו-RTL: מהעורך ועד ה-PDF, המייל והנייד | Formy')
    expect(meta('description')).toContain('שעון 24 שעות')
    expect(meta('description')?.length).toBeLessThanOrEqual(160)
    expect(meta('og:title')).toBe(document.title)
    expect(meta('twitter:title')).toBe(document.title)
    expect(meta('og:description')).toBe(meta('description'))
    expect(meta('twitter:description')).toBe(meta('description'))
    expect(meta('og:image')).toBe('https://formy.co.il/img/social-preview.jpg')
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(pageUrl)
    expect(meta('robots') || '').not.toMatch(/noindex|none/)
    expect(schemas.map(schema => schema['@type']).sort()).toEqual(['BreadcrumbList', 'FAQPage', 'WebPage'])
    expect(schemas.find(schema => schema['@type'] === 'WebPage')).toMatchObject({
      url: pageUrl,
      headline: heading,
      description: meta('description'),
      dateModified: document.querySelector('time')?.getAttribute('datetime'),
    })
    const visibleFaq = [...document.querySelectorAll('#faq details')].map(item => ({
      '@type': 'Question',
      name: item.querySelector('summary')?.textContent?.trim(),
      acceptedAnswer: { '@type': 'Answer', text: item.querySelector('p')?.textContent?.trim() },
    }))
    expect(schemas.find(schema => schema['@type'] === 'FAQPage').mainEntity).toEqual(visibleFaq)
  })

  // 2026-11-20 (lane H, H1c): every vendor fact here was read on 5 September (Fillout and Typeform are verdict 1, and
  // Jotform's and Google's reads ran out with the rest), so the section tells the reader how to check another tool
  // and links the two comparisons, without other products' facts.
  it('tells the reader how to compare another tool, and links the full comparisons, without other products\' facts', () => {
    const wrapper = renderPage()
    const comparison = wrapper.get('#comparison')

    expect(comparison.get('h2').text()).toBe('איך משווים לכלי אחר')
    expect(comparison.text()).toContain('תיעוד מתאר הגדרה, לא תוצאה')
    expect(comparison.findAll('a').map(link => link.attributes('href'))).toEqual(['/compare/jotform', '/compare/google-forms'])
    for (const [href, name] of [['/compare/jotform', 'Jotform'], ['/compare/google-forms', 'Google Forms']]) {
      expect(comparison.get(`a[href="${href}"]`).text()).toBe(`Formy מול ${name}`)
    }
    expect(comparison.text()).not.toMatch(/Fillout|Typeform|5 בספטמבר|הליך המתועד/)
    // 2026-11-26 (de-AI sweep): the page states what Formy does instead of arguing the reader out of switching.
    expect(wrapper.text()).not.toContain('עצם התמיכה בעברית אינה סיבה לעבור')
  })

  it('names the Israeli specifics the code implements, and what it does not do yet, in one box', () => {
    const wrapper = renderPage()
    const capabilities = wrapper.get('#capabilities').text()
    expect(capabilities).toContain('+972501234567')
    expect(capabilities).toContain('יום/חודש/שנה')
    expect(capabilities).toContain('שעון של 24 שעות')
    expect(capabilities).toContain('ספרת הביקורת')
    expect(capabilities).toContain('Rubik')
    expect(capabilities).toContain('SHA-256')
    expect(wrapper.findAll('#rtl-details li')).toHaveLength(3)
    // Since 26 Nov 2026 the ID field checks the check digit as the customer types, with a note that does not block sending.
    expect(wrapper.get('#rtl-details').text()).toContain('הממלא רואה הערה מתחת לשדה, ויכול לתקן או להמשיך')
    expect(wrapper.get('#rtl-details').text()).not.toContain('לא בזמן שהלקוח ממלא')
  })

  it('keeps independent-recipient, actual PDF and email acceptance gates visible', () => {
    const wrapper = renderPage()
    const checklist = wrapper.get('#selftest').text()
    expect(checklist).toContain('בטופס השני אין פרטים או חתימה מהפנייה הראשונה')
    expect(checklist).toContain('הורידו PDF מכל אחת משתי ההגשות ופתחו את הקבצים')
    expect(checklist).toContain('כדאי לשלוח מייל בדיקה לתיבה שלכם')
    expect(checklist).toContain('זו אינה הצהרת עמידה של הטופס הסופי')
    expect(checklist).toContain('הלקוח עצמו חותם עליו, לא בעל העסק')
    expect(wrapper.text()).not.toMatch(/חשבונית מס|הוצאה מוכרת|כל רכיב.*אוטומטית|פותרת את כל אלה|כל טופס נבנה כ-RTL מלא/)
  })

  it('preserves free unsigned utility, related destinations and existing section anchors', () => {
    const wrapper = renderPage()
    const free = FALLBACK_PLAN_MATRIX.tiers.free
    expect(wrapper.text()).toContain('טפסים ותגובות רגילות ללא חתימה הם ללא הגבלה')
    expect(wrapper.text()).toContain(`${free.limits.signed_submissions_limit} מסמכים חתומים בחודש קלנדרי`)
    expect(wrapper.text()).toContain('מגבלות אחרות, כגון שדות ואחסון')
    for (const id of ['overview', 'comparison', 'capabilities', 'bidi', 'israeli', 'selftest', 'rtl-details', 'workflow', 'use-cases', 'templates', 'faq']) {
      expect(wrapper.find(`#${id}`).exists(), id).toBe(true)
    }
    for (const link of wrapper.findAll('nav[aria-label="ניווט פנים-עמוד"] a')) {
      expect(wrapper.find(link.attributes('href')).exists()).toBe(true)
    }
    for (const to of ['/features', '/features/digital-signature', '/features/ai-form-builder', '/features/multi-step-forms', '/features/accessibility', '/integrations', '/templates', '/pricing', '/blog/google-forms-rtl-guide', '/compare/google-forms']) {
      expect(wrapper.find(`a[href="${to}"]`).exists(), to).toBe(true)
    }
    expect(wrapper.find('a[href="/solutions/google-forms-alternative"]').exists()).toBe(false)
  })
})
