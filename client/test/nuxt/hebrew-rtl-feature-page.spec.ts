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
const heading = 'טפסים בעברית ו-RTL — מהעורך עד לתשובת הלקוח'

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

describe('Hebrew RTL feature: an evaluator guide, not an unverified quality claim', () => {
  it('server-renders the buyer job, reusable preview route and clear example/demo boundaries', async () => {
    const html = await renderToString(HebrewRtlPage, { global: { stubs, plugins: [createHead()] } })
    const document = new DOMParser().parseFromString(html, 'text/html')

    expect(document.querySelectorAll('h1')).toHaveLength(1)
    expect(document.querySelector('h1')?.textContent?.trim()).toBe(heading)
    expect(document.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="hebrew-rtl-preview"]')?.getAttribute('href'))
      .toBe(`/templates/${templateSlug}`)
    expect(document.querySelector('[data-testid="hebrew-rtl-start"]')?.getAttribute('href'))
      .toBe(`/register?template=${templateSlug}`)
    expect(document.body.textContent).toContain('זו תבנית בעברית שאפשר להתאים לתוכן מעורב')
    expect(document.body.textContent).toContain('לא תבנית חדשה עם ממשק דו-לשוני מלא')
    expect(document.body.textContent).toContain('היא לא שולחת ולא שומרת פנייה אמיתית')
    expect(document.body.textContent).toContain('התצוגה כאן אינה טופס פעיל')
    expect(document.querySelector('bdi[dir="ltr"]')?.textContent).toBe('alpha@example.test')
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

    expect(document.title).toBe('טפסים בעברית ו-RTL — בדיקת מסלול העבודה | Formy')
    expect(meta('description')).toContain('מדריך בדיקה עם גבולות ברורים')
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

  it('credits documented competitor Hebrew/RTL and separates documentation from equivalent workflow testing', () => {
    const wrapper = renderPage()
    const comparison = wrapper.get('#comparison')
    const entries = comparison.findAll('li')

    expect(entries.find(entry => entry.find('h3').text() === 'Fillout')?.text())
      .toContain('בהליך המתועד אין צורך ב-CSS מותאם')
    expect(entries.find(entry => entry.find('h3').text() === 'Typeform')?.text())
      .toContain('תמיכה ב-RTL בעברית ובערבית')
    expect(entries.find(entry => entry.find('h3').text() === 'Typeform')?.text())
      .toContain('ממשק הבנייה עצמו זמין באנגלית ובספרדית')
    expect(entries.find(entry => entry.find('h3').text() === 'Jotform')?.text())
      .toContain('מכסה רכיבים בסיסיים וחלק מהווידג׳טים')
    expect(comparison.text()).toContain('לא תוצאות של ניסוי השוואתי בחשבונות המתחרים')
    // Each documented alternative cites its own RTL documentation, then links
    // its full comparison page (#36), in the order the page lists them. Fillout
    // and Typeform have switching pages out of the index since 2026-11-18, so
    // their entries link none.
    expect(comparison.findAll('a').map(link => link.attributes('href'))).toEqual([
      'https://www.fillout.com/help/right-to-left-forms',
      'https://help.typeform.com/hc/en-us/articles/360050914231-Change-your-form-language',
      'https://www.jotform.com/help/how-to-align-your-forms-to-a-right-to-left-direction/',
      '/compare/jotform',
      'https://workspace.google.com/intl/he/products/forms/',
      '/compare/google-forms',
    ])
    for (const name of ['Jotform', 'Google Forms']) {
      const entry = entries.find(item => item.find('h3').text() === name)
      expect(entry?.find('a[href^="/compare/"]').text(), name).toBe(`השוואה מלאה: Formy מול ${name}`)
    }
    expect(wrapper.text()).toContain('עצם התמיכה בעברית אינה סיבה לעבור')
  })

  it('keeps independent-recipient, actual PDF and email acceptance gates visible', () => {
    const wrapper = renderPage()
    const checklist = wrapper.get('#selftest').text()
    expect(checklist).toContain('הרשימה היא הוראות לבדיקה שלכם, לא דוח הצלחה')
    expect(checklist).toContain('אין פרטים או חתימה מהפנייה הראשונה במילוי השני')
    expect(checklist).toContain('הורידו PDF מכל אחת משתי ההגשות ופתחו את הקבצים')
    expect(checklist).toContain('אינו מציג בדיקת קצה לקצה מאומתת')
    expect(checklist).toContain('תצוגת HTML מקומית אינה הוכחת מסירה')
    expect(checklist).toContain('זו אינה הצהרת עמידה של הטופס הסופי')
    expect(checklist).toContain('חתימת בעל העסק אינה אישור של הלקוח')
    expect(wrapper.text()).not.toMatch(/חשבונית מס|הוצאה מוכרת|כל רכיב.*אוטומטית|פותרת את כל אלה|כל טופס נבנה כ-RTL מלא/)
  })

  it('preserves free unsigned utility, related destinations and existing section anchors', () => {
    const wrapper = renderPage()
    const free = FALLBACK_PLAN_MATRIX.tiers.free
    expect(wrapper.text()).toContain('טפסים ותגובות רגילות ללא חתימה הם ללא הגבלה')
    expect(wrapper.text()).toContain(`${free.limits.signed_submissions_limit} מסמכים חתומים בחודש קלנדרי`)
    expect(wrapper.text()).toContain('אין צורך להוסיף חתימה לפניית שירות רגילה')
    expect(wrapper.text()).toContain('מגבלות אחרות, כגון שדות ואחסון')
    for (const id of ['overview', 'comparison', 'capabilities', 'bidi', 'israeli', 'selftest', 'rtl-details', 'workflow', 'use-cases', 'templates', 'faq']) {
      expect(wrapper.find(`#${id}`).exists(), id).toBe(true)
    }
    for (const link of wrapper.findAll('nav[aria-label="ניווט פנים-עמוד"] a')) {
      expect(wrapper.find(link.attributes('href')).exists()).toBe(true)
    }
    for (const to of ['/features', '/features/digital-signature', '/features/ai-form-builder', '/features/form-templates', '/features/multi-step-forms', '/features/accessibility', '/integrations', '/templates', '/pricing', '/blog/google-forms-rtl-guide', '/solutions/google-forms-alternative']) {
      expect(wrapper.find(`a[href="${to}"]`).exists(), to).toBe(true)
    }
  })
})
