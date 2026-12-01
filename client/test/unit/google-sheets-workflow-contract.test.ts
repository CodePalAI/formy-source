import { readFileSync } from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import integrations from '../../data/forms/integrations.json'
import integrationMetaHe from '../../data/integrations/meta.he.js'
import { getIntegrationFaqs } from '../../data/seo/integration-faqs.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { normalizeIntegrationSlug } from '../../lib/integrations/catalog.js'
import { sitemapEntryDay } from '../../lib/seo/page-dates.js'
import { stripBidiMarks } from '../../lib/bidi.js'
import { buildIntegrationsFaq, resolveIntegrationsDirectory } from '../../lib/integrations/directory.js'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { TOMER_GAL, authorPersonJsonLd } from '../../data/authors.js'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'
import { FEATURE_HERO_SCREENSHOTS } from '../../data/seo/feature-hero-screenshots.js'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const source = read('../../pages/features/google-sheets-integration.vue')
const descriptor = parse(source).descriptor
const templatePath = '/templates/client-inquiry-service-request-form-template'
const integrationSlug = 'how-to-integrate-google-sheets-with-your-form'
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor

// Run the actual consumers. Only the Nuxt environment is stubbed: every guide is
// bundled, so the pages have nothing to fetch.
async function integrationConsumer(file: '[slug]') {
  const sfc = parse(read(`../../pages/integrations/${file}.vue`)).descriptor
  const setup = sfc.scriptSetup!.content
  type Script = { key: string, innerHTML: string | Vue.ComputedRef<string> }
  const head: { script: Script[] | Vue.ComputedRef<Script[]> }[] = []
  const metadata: Record<string, unknown>[] = []
  const components = Object.fromEntries(
    [...setup.matchAll(/^import (\w+) from '[^']+\.vue'$/gm)]
      .map(([, name]) => [name, { render: () => Vue.h('div') }]),
  )
  const dependencies = {
    ...components,
    computed: Vue.computed,
    ref: Vue.ref,
    integrationMetaHe,
    getIntegrationFaqs,
    normalizeIntegrationSlug,
    sitemapEntryDay,
    stripBidiMarks,
    TOMER_GAL,
    authorPersonJsonLd,
    usePublicAssetUrl: () => (path: string) => path,
    useRoute: () => ({ params: { slug: integrationSlug } }),
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
    useAppDirection: () => ({ direction: Vue.ref('rtl'), isRtl: Vue.ref(true) }),
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useOpnSeoMeta: (value: Record<string, unknown>) => metadata.push(value),
    useHead: (value: typeof head[number]) => head.push(value),
    useRequestEvent: () => { throw new Error('A published guide must not set an error status') },
    setResponseStatus: () => { throw new Error('A published guide must not set an error status') },
  }
  const body = setup.replace(/^import .+ from ['"].+['"]\s*$/gm, '').replace(/import\.meta\.server/g, 'true')
  const bindings = 'integrationH1, integrationDescription, integrationSeoTitle, canonicalUrl, responseStatus'
  const page = await new AsyncFunction('dependencies', `
    const { ${Object.keys(dependencies).join(', ')} } = dependencies
    ${body}
    return { ${bindings} }
  `)(dependencies)
  const schema = (key: string) => {
    const entry = head.flatMap(value => Vue.unref(value.script)).find(value => value.key === key)!
    return JSON.parse(Vue.unref(entry.innerHTML))
  }
  return { page, metadata, schema, template: sfc.template!.content }
}

async function pageSetup({ authenticated = false, localActor = false, selfHosted = false, publicRegistration = false } = {}) {
  const head: { script: { key: string, innerHTML: Vue.ComputedRef<string> }[] }[] = []
  let metadata: Record<string, unknown> = {}
  const dependencies = {
    computed: Vue.computed,
    useMarketingCtaAuth,
    FEATURE_HERO_SCREENSHOTS,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
    usePublicAssetUrl: () => (path: string) => path,
    useCurrentActor: () => ({
      isAuthenticated: Vue.ref(authenticated),
      isLocalActorMode: Vue.ref(localActor),
    }),
    useFeatureFlag: (key: string) => key === 'self_hosted' ? selfHosted : publicRegistration,
    useOpnSeoMeta: (value: Record<string, unknown>) => { metadata = value },
    useHead: (value: typeof head[number]) => { head.push(value) },
  }
  const evaluateSetup = () => new Function('dependencies', `
    const { ${Object.keys(dependencies).join(', ')} } = dependencies
    ${descriptor.scriptSetup!.content.replace(/^import .+ from ['"].+['"]\s*$/gm, '')}
    return {
      publicAssetUrl, primaryCta, ctaWithRef, heroShot, heroImage, heroProof, sectionNav,
      valueProps, rtlPoints, capabilities, workflowSteps,
      useCases, automationPaths, securityPoints, relatedLinks, faqItems, canonicalUrl, lastUpdatedIso
    }
  `)(dependencies)
  let page: ReturnType<typeof evaluateSetup>
  await renderToString(Vue.createSSRApp({
    setup() {
      page = evaluateSetup()
      return () => null
    },
  }))
  if (!page) throw new Error('Google Sheets page setup did not run')
  const schema = (key: string) => JSON.parse(head[0].script.find(item => item.key === key)!.innerHTML.value)
  return { page, metadata, head, schema }
}

async function renderPage(options = {}) {
  const result = await pageSetup(options)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/features', name: 'features', component: {} },
      { path: '/pricing', name: 'pricing', component: {} },
      { path: '/templates', name: 'templates', component: {} },
      { path: '/integrations', name: 'integrations', component: {} },
      { path: '/register', name: 'register', component: {} },
      { path: '/login', name: 'login', component: {} },
      { path: '/forms/create', name: 'forms-create', component: {} },
      { path: '/:pathMatch(.*)*', component: {} },
    ],
  })
  const render = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
  const app = Vue.createSSRApp({ setup: () => result.page, render })
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  app.component('NuxtLink', Vue.defineComponent({
    props: ['to'],
    setup: (props, { slots }) => () => Vue.h('a', { href: router.resolve(props.to).href }, slots.default?.()),
  }))
  app.component('UIcon', { render: () => Vue.h('span') })
  // The owner-review line (OwnerReviewNote.vue) is checked by owner-reviews.test.ts;
  // it shows nothing until data/seo/owner-reviews.js lists the page.
  app.component('OwnerReviewNote', { render: () => null })
  // The page's "updated" line (PageUpdatedNote.vue) is checked by seo-page-updated-dates.test.ts.
  app.component('PageUpdatedNote', { render: () => null })
  app.component('CaptureSources', CaptureSources)
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return { ...result, html }
}

describe('Google Sheets request workflow: content and rendering contract, not provider acceptance', () => {
  it('keeps the unsigned connector job Free and names only real optional paid needs', async () => {
    expect(integrations.google_sheets.required_tier).toBe('free')
    expect(integrations.google_sheets).not.toHaveProperty('required_feature')
    expect(FALLBACK_PLAN_MATRIX.tiers.free.limits.forms).toBeNull()
    expect(FALLBACK_PLAN_MATRIX.tiers.free.limits.submissions_per_month).toBeNull()
    const { html } = await renderPage()
    expect(html).toContain('Google Sheets כלול גם במסלול Free')
    expect(html).toContain('טפסים והגשות ללא חתימה ללא הגבלה')
    expect(html).toContain('Lite')
    expect(html).toContain('Basic')
    expect(html).toContain('שיתוף הגיליון ב-Google אינו הזמנת חבר צוות ל-Formy')
  })

  it('renders a reusable request template and an explicitly manual private follow-up queue', async () => {
    const { html } = await renderPage()
    expect(html).toContain(`href="${templatePath}"`)
    expect(html).toContain('לשונית ניהול נפרדת')
    expect(html).toContain('אחראי טיפול')
    expect(html).toContain('סטטוס טיפול')
    expect(html).toContain('מעתיקים ידנית')
    expect(html).toContain('שדה מוסתר אינו הרשאה')
    expect(html).toContain('שתי פניות בדיקה')
    expect(html).toContain('ללא פרטי הפנייה הראשונה')
    // 2026-11-20 (lane H, H1c): the page no longer compares Google Forms and Fillout (their facts were read on 5
    // September); it tells the reader when to stay with what they have.
    expect(html).toContain('אם התהליך הקיים שלכם כבר מספיק לפנייה רגילה ולמעקב ידני')
    expect(html).not.toMatch(/Google Forms עם Sheets יכול להספיק|fillout\.com/i)
  })

  it('explains the actual destination, date and failure boundaries', async () => {
    const { html } = await renderPage()
    for (const boundary of [
      'שבחרתם במפורש בבורר',
      'ש-Formy יצרה',
      'שנה-חודש-יום',
      'שעה ודקות בתצוגת 24 שעות',
      'Asia/Jerusalem',
      'DD/MM/YYYY',
      'נכתבים כטקסט',
      'החיבור אינו מגדיר אוטומטית כיוון RTL',
      'שמירת החיבור אינה אישור שהנתונים הגיעו',
      'אין הבטחה להשלמה אוטומטית של הגשות שהוחמצו',
      'לפני ניסיון נוסף בדקו אם השורה כבר קיימת',
    ]) expect(html).toContain(boundary)
  })

  it('keeps public copy and schema free of unsupported performance, mapping and compliance promises', async () => {
    const { html, schema, metadata } = await renderPage()
    const structured = JSON.stringify(['gs-howto-jsonld', 'gs-software-jsonld', 'gs-service-jsonld', 'gs-faq-jsonld'].map(schema))
    const allCopy = html + structured + Vue.unref(metadata.description)
    expect(allCopy).not.toMatch(/בזמן אמת|תוך שניות|פחות מחמש דקות|עברית שבורה|בעיות RTL ידועות|תאימות לחוק הגנת הפרטיות|הסכום ומזהה החיוב/)
    expect(allCopy).not.toContain('אפשר גם להחליט אילו שדות מהטופס יועברו')
    expect(schema('gs-howto-jsonld')).not.toHaveProperty('totalTime')
  })

  it('uses the visible FAQ and workflow arrays in JSON-LD without changing the canonical or OG family', async () => {
    const { html, page, schema, metadata } = await renderPage()
    expect(page.canonicalUrl.value).toBe('https://formy.test/features/google-sheets-integration')
    expect(Vue.unref(metadata.ogImage)).toBe('https://formy.test/img/social-preview.jpg')
    expect(schema('gs-faq-jsonld').mainEntity).toEqual(page.faqItems.map((item: { question: string, answer: string }) => ({
      '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })))
    expect(schema('gs-howto-jsonld').step.map((step: { text: string }) => step.text))
      .toEqual(page.workflowSteps.map((step: { description: string }) => step.description))
    expect(html).toContain('dir="rtl"')
    for (const item of page.sectionNav) expect(html).toContain(`id="${item.id}"`)
    expect(source).toContain("middleware: ['root-redirect', 'self-hosted']")
    expect(source).toContain('swr: 3600')
  })

  it('shows the Sheets window as the one eager hero, at its real size, and names that file in the WebPage schema', async () => {
    const { html, page, schema } = await renderPage()
    const markup = html.replace(/<!--[\s\S]*?-->/g, '')
    const shot = FEATURE_HERO_SCREENSHOTS['/features/google-sheets-integration']
    // The hero's five-column side (test/unit/feature-hero-screenshots.test.ts).
    const sizes = '(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), calc(100vw - 2.5rem)'
    expect(page.heroShot).toBe(shot)
    expect(page.heroImage).toBe(shot.jpg)
    const img = markup.match(new RegExp(`<img[^>]+src="${page.heroImage}"[^>]*>`))?.[0]
    expect(img).toBeDefined()
    expect(markup).toContain(`<picture>${captureSourcesHtml({ jpg: shot.jpg, webp: shot.webp }, sizes)}<img`)
    expect(source).toContain(`sizes="${sizes}"`)
    expect(img).toContain(`width="${shot.width}"`)
    expect(img).toContain(`height="${shot.height}"`)
    expect(img).toContain('loading="eager"')
    expect(img).toContain('fetchpriority="high"')
    expect(markup.match(/fetchpriority="high"/g)).toHaveLength(1)
    const escaped = shot.caption.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    expect(markup).toContain(`${escaped}</figcaption>`)
    expect(schema('gs-webpage-jsonld').primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `https://formy.test${shot.jpg}`,
      width: shot.width,
      height: shot.height,
      caption: shot.caption,
    })
  })

  it.each([
    [{}, 'register'],
    [{ authenticated: true }, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('preserves the deterministic SSR CTA and ref for %j', async (options, routeName) => {
    const { page } = await pageSetup(options)
    expect(page.ctaWithRef('features_google_sheets_hero')).toEqual({
      name: routeName, query: { ref: 'features_google_sheets_hero' },
    })
  })

  it('corrects the linked guide without a conflicting instantaneous-delivery promise', () => {
    const guide = read('../../components/pages/integrations/GoogleSheetsIntegrationBody.vue')
    expect(parse(guide).errors).toEqual([])
    expect(guide).not.toMatch(/בזמן אמת|מתעדכן מיד|בלי לאבד פרטים בדרך/)
    expect(guide).toContain('Google Sheets כלול גם במסלול Free')
    expect(guide).toContain('שתי פניות בדיקה')
    expect(guide).toContain('לשונית ניהול נפרדת')
    expect(guide).toContain(templatePath)
    expect(guide).toContain('אין הבטחה להשלמה אוטומטית')
  })

  it('mirrors all guide FAQs exactly in the schema source and warns about shared-header renames', () => {
    const guide = read('../../components/pages/integrations/GoogleSheetsIntegrationBody.vue')
    const text = (markup: string) => markup.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    const visibleFaqs = [...guide.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/g)]
      .map(([, question, answer]) => ({ question: text(question), answer: text(answer) }))
    const schemaFaqs = getIntegrationFaqs('how-to-integrate-google-sheets-with-your-form')
    expect(visibleFaqs).toHaveLength(3)
    expect(visibleFaqs).toEqual(schemaFaqs)
    expect(schemaFaqs[0].answer).toContain('מומלצת לשונית נפרדת לכל טופס')
    expect(schemaFaqs[0].answer).toContain('שדה יכול לאמץ עמודה בעלת אותו שם')
    expect(schemaFaqs[0].answer).toContain('עשוי לשנות את הכותרת המשותפת')
    // Google's file picker is live on formy.co.il (GOOGLE_PICKER_ENABLED), so an
    // existing spreadsheet the owner picks is a valid destination too.
    expect(schemaFaqs[0].answer).toContain('שבחרתם במפורש בבורר')
    expect(schemaFaqs[0].answer).not.toContain('כותרות נוספות מתווספות בלבד')
  })

  it('uses bounded metadata in the actual guide SEO and TechArticle', async () => {
    const { page, metadata, schema } = await integrationConsumer('[slug]')
    const meta = integrationMetaHe[integrationSlug]
    const resolveText = (value: unknown) => typeof value === 'function' ? value() : Vue.unref(value)
    const article = schema('integration-detail-jsonld')
    expect(page.responseStatus.value).toBe(200)
    expect(resolveText(metadata[0].title)).toBe(meta.meta_title)
    expect(resolveText(metadata[0].description)).toBe(meta.description)
    expect(resolveText(metadata[0].canonical)).toBe(`https://formy.test/integrations/${integrationSlug}`)
    expect(resolveText(metadata[0].robots)).toBeNull()
    expect(article.headline).toBe(meta.h1)
    expect(article.description).toBe(meta.description)
    expect(article['@type']).toBe('TechArticle')
    expect(article.mainEntityOfPage).toBe(`https://formy.test/integrations/${integrationSlug}`)
    expect([meta.h1, meta.meta_title, article.description].join(' ')).not.toMatch(/בזמן אמת|תוך שניות|מיידי/)
    expect(article.description).toContain('בתור משימות')
    expect(article.description).toContain('עלולה להיכשל')
    expect(article.description).toContain('ידנית')
    expect(meta.meta_title.length).toBeLessThanOrEqual(55)
    expect(meta.description.length).toBeLessThanOrEqual(155)
  })

  // The /integrations directory card and FAQ keep the same boundaries the
  // guide does: delivery can fail, success on Formy's side is not proof at the
  // destination, and the mapping happens in the receiving system.
  it('keeps the Sheets card and the delivery FAQ on /integrations bounded', () => {
    const directory = resolveIntegrationsDirectory()
    const card = directory.entries.find((entry) => entry.id === 'google-sheets')!
    const copy = [card.does, card.connect, card.limit].join(' ')
    expect(copy).not.toMatch(/בזמן אמת|תוך שניות|מיידי|ללא העתקה ידנית/)
    expect(copy).toContain('בבורר הקבצים של Google')
    expect(card.limit).toBe('תגובות שהגיעו לפני החיבור לא מועתקות לגיליון.')
    expect(card.guide?.path).toBe(`/integrations/${integrationSlug}`)
    expect(card.buyer?.path).toBe('/features/google-sheets-integration')
    expect(card.availability.tier).toBe('free')

    const webhook = directory.entries.find((entry) => entry.id === 'webhook')!
    expect(webhook.limit).toContain('את המיפוי לשדות עושים במערכת שמקבלת')

    const delivery = buildIntegrationsFaq(directory).find((item) => item.question === 'איך יודעים אם חיבור עבד, ולמה הוא נכשל?')!
    for (const boundary of ['אירועים קודמים', '"לא נשלח" או "נכשל"', 'שליחה מוצלחת מצד Formy לא מוכיחה שהפעולה הושלמה ביעד', 'תגובת בדיקה']) {
      expect(delivery.answer).toContain(boundary)
    }
    expect(delivery.answer).not.toMatch(/בזמן אמת|יקבלו כל הגשה מיד|כל תשובה חדשה זורמת אוטומטית|מגדירים אילו שדות יישלחו/)
  })
})
