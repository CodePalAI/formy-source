import { readFileSync } from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import integrations from '../../data/forms/integrations.json'
import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { FEATURE_HERO_SCREENSHOTS } from '../../data/seo/feature-hero-screenshots.js'
import { CaptureSources } from '../support/capture-sources'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const source = read('../../pages/features/monday-integration.vue')
const descriptor = parse(source).descriptor

async function pageSetup({ authenticated = false, localActor = false, selfHosted = false, publicRegistration = false } = {}) {
  const head: { script: { key: string, innerHTML: Vue.ComputedRef<string> }[] }[] = []
  let metadata: Record<string, unknown> = {}
  let pageMeta: Record<string, unknown> = {}
  let routeRules: Record<string, unknown> = {}
  const dependencies = {
    computed: Vue.computed,
    useMarketingCtaAuth,
    FEATURE_HERO_SCREENSHOTS,
    definePageMeta: (value: Record<string, unknown>) => { pageMeta = value },
    defineRouteRules: (value: Record<string, unknown>) => { routeRules = value },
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
      publicAssetUrl, primaryCta, primaryCtaFinal, heroImage, heroShot, heroProof, sectionNav,
      valueProps, connectionMethods, workflowSteps, makeRecipe, fieldMapping,
      mondayAutomations, useCases, boardTemplates, securityNotes,
      relatedLinks, faqItems, canonicalUrl, seoTitle, seoDescription, lastUpdatedIso
    }
  `)(dependencies)
  let page: ReturnType<typeof evaluateSetup>
  await renderToString(Vue.createSSRApp({
    setup() {
      page = evaluateSetup()
      return () => null
    },
  }))
  if (!page) throw new Error('Monday page setup did not run')
  const schemas = head.flatMap(entry => entry.script.map(item => JSON.parse(item.innerHTML.value)))
  return { page, metadata, pageMeta, routeRules, schemas }
}

async function renderPage(options = {}) {
  const result = await pageSetup(options)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/features', name: 'features', component: {} },
      { path: '/integrations', name: 'integrations', component: {} },
      { path: '/templates', name: 'templates', component: {} },
      { path: '/pricing', name: 'pricing', component: {} },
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
  app.component('CaptureSources', CaptureSources)
  // The owner-review line (OwnerReviewNote.vue) is checked by owner-reviews.test.ts;
  // it shows nothing until data/seo/owner-reviews.js lists the page.
  app.component('OwnerReviewNote', { render: () => null })
  // The page's "updated" line (PageUpdatedNote.vue) is checked by seo-page-updated-dates.test.ts.
  app.component('PageUpdatedNote', { render: () => null })
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return { ...result, html }
}

describe('Monday intake: truthful intermediary readiness, not provider proof', () => {
  it.each([
    [{}, 'register'],
    [{ authenticated: true }, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('preserves deterministic SSR actor and ref handoff for %j', async (options, routeName) => {
    const { page, html } = await renderPage(options)
    expect(page.primaryCta.value.to).toEqual({
      name: routeName, query: { ref: 'features_monday_integration' },
    })
    expect(page.primaryCtaFinal.value.to).toEqual({
      name: routeName, query: { ref: 'features_monday_integration_final' },
    })
    expect(html).toContain('?ref=features_monday_integration')
    expect(html).toContain('?ref=features_monday_integration_final')
    expect(page.primaryCta.value.to.query).not.toHaveProperty('template')
    expect(page.primaryCta.value.to.query).not.toHaveProperty('plan')
  })

  it('renders the actual transport boundary, setup direction and stable payload keys', async () => {
    const { html, page } = await renderPage()
    expect(integrations).not.toHaveProperty('monday')
    expect(integrations.webhook.file_name).toBe('WebhookIntegration')
    expect(integrations.make.file_name).toBe('MakeIntegration')
    expect(html).toContain('אין ב-Formy מחבר מובנה ל-monday.com')
    expect(html).toContain('את כתובת ה-Webhook יוצרים במערכת המקבלת ומדביקים ב-Formy')
    expect(html).toContain('אישור HTTP מהמערכת המקבלת אינו הוכחה שנוצר פריט תקין בלוח')
    expect(html).toContain('data[field-id].value')
    expect(html).toContain('submission_id')
    expect(html).toContain('לא מתכון שנבדק מול חשבון Monday')
    // The how-to is a separate, listed guide. This page points to it rather
    // than repeat it, and still claims no provider-tested recipe.
    expect(html).toContain('href="/integrations/how-to-connect-your-form-with-monday"')
    expect(page.heroShot.alt).not.toContain('מעביר ליד')
    expect(page.heroShot.caption).toContain('אין ב-Formy מחבר מובנה ל-monday.com')
    expect(html).toContain('dir="rtl"')
    for (const item of page.sectionNav) expect(html).toContain(`id="${item.id}"`)
  })

  // 2026-11-20 (lane H, H1c; the coordinator's ruling of 08:46): monday.com is verdict 1 on the stricter reading (its
  // terms bar competitive use of the services), and the page's monday API facts rested on one record read on 5
  // September (docs/integrations/monday-intake-readiness.mdx), with no date on the page. They left: the column-type
  // rules, errors with HTTP 200, the rate and complexity limits, the Idempotency-Key cache and the token's reach. The
  // reader checks those in monday's API documentation and in the Make scenario; Formy's side stays.
  it('keeps Formy\'s side of mapping, identity, attachments and ambiguous outcomes, and leaves monday\'s rules to its documentation', async () => {
    const { html } = await renderPage()
    for (const phrase of [
      'מזהי העמודות', 'People', 'HTTP 200', 'תוצאה לא ידועה',
      'אותה כתובת אימייל יכולה לייצג שתי פניות שונות',
      'קישור לקובץ אינו קובץ שהועלה ל-Monday',
      'PDF אינו מוכיח שכל החותמים השלימו את התהליך',
      'נרשם באירועי האינטגרציה ב-Formy כהצלחה, אבל אינו הוכחה שהפריט קיים בלוח',
      'ובתיעוד ה-API של Monday מה כל סוג עמודה מקבל',
      'את מגבלות הקצב בצד של Monday בודקים בתיעוד ה-API שלה',
      'מנגנון למניעת כפילויות בצד של Monday, אם יש כזה, בודקים בתיעוד ה-API שלה ובהגדרות התרחיש ב-Make',
      'איך מכניסים קובץ לעמודת Files, בודקים בתיעוד ה-API של Monday',
      'מה עמודת People מקבלת, בודקים בתיעוד ה-API של Monday',
      'בדקו ב-Monday למה הוא נותן גישה',
    ]) expect(html).toContain(phrase)
    expect(html).not.toMatch(/countryShortName|Retry-After|retry_in_seconds|Idempotency-Key|30 דקות|errors או נתונים חלקיים|עמודות מחושבות|לקריאה בלבד|לאינדקס|טקסט להצגה|שם פריט שאינו ריק|מזהה משתמש|יורש את הרשאות|scopes|מגבלות יומיות|ומורכבות|לתמיד|developer\.monday\.com|GraphQL/)
    expect(html).not.toMatch(/אף ליד לא נופל|בלי אובדן נתונים|נשמרים אוטומטית כקבצים|1 דקה, 5 דקות, 15 דקות/)
  })

  it('keeps ordinary unsigned intake free and names the alternatives without their facts', async () => {
    const { html } = await renderPage()
    expect(integrations.webhook.required_tier).toBe('free')
    expect(integrations.make.required_tier).toBe('free')
    expect(FALLBACK_PLAN_MATRIX.tiers.free.features.file_upload).toBe(false)
    expect(FALLBACK_PLAN_MATRIX.tiers.lite.features.file_upload).toBe(true)
    expect(html).toContain('טפסים ותגובות רגילות ללא חתימה אינם מוגבלים במספרם')
    expect(html).toContain('כל עוד אין המשך לתהליך חתימה')
    expect(html).toContain('העלאת קבצים זמינה מ-Lite')
    expect(html).toContain('אין צורך להוסיף חתימה לפניית שירות או לליד רגיל')
    expect(html).toContain('monday WorkForms')
    // 2026-11-20 (lane H, H1c): Fillout is verdict 1 (docs/competitive/hosts.md) and the comparison was read on 5
    // September, so it left with its links.
    expect(html).not.toMatch(/fillout\.com|Fillout/)
    expect(html).not.toMatch(/תרגום חלקי|ללא RTL מלא|קבילה לפי חוק|WCAG 2\.1 AA|עלות אפס|10 דקות|9\$|19\.99\$/)
  })

  it('keeps canonical and middleware contracts with only truthful page and FAQ schema', async () => {
    const { page, html, metadata, pageMeta, routeRules, schemas } = await renderPage()
    expect(pageMeta).toEqual({ middleware: ['root-redirect', 'self-hosted'] })
    expect(routeRules).toEqual({ swr: 3600 })
    expect(page.canonicalUrl.value).toBe('https://formy.test/features/monday-integration')
    expect(Vue.unref(metadata.ogUrl)).toBe(page.canonicalUrl.value)
    expect(Vue.unref(metadata.ogImage)).toBe('https://formy.test/img/social-preview.jpg')
    expect(metadata).not.toHaveProperty('robots')
    expect(metadata.description).toBe(page.seoDescription)
    expect(schemas.map(schema => schema['@type'])).toEqual(['WebPage', 'FAQPage'])
    expect(schemas[0]).toMatchObject({
      url: page.canonicalUrl.value,
      name: page.seoTitle.value,
      description: page.seoDescription.value,
      datePublished: '2026-05-24',
    })
    expect(html).toContain(schemas[0].headline)
    expect(schemas[0]).not.toHaveProperty('mainEntity')
    expect(schemas[1].mainEntity).toEqual(page.faqItems.map((faq: { question: string, answer: string }) => ({
      '@type': 'Question', name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })))
    expect(source).not.toMatch(/totalTime:|price: '0'|'@type': 'Service'|'@type': 'SoftwareApplication'/)
  })

  it('preserves existing related destinations without inventing an installed template', async () => {
    const { page } = await pageSetup()
    expect(page.relatedLinks.map((link: { to: unknown }) => link.to)).toEqual([
      '/integrations/how-to-connect-your-form-with-monday',
      { name: 'integrations', state: { ref: 'features_monday_integration_related' } },
      '/features/crm-integration',
      '/features/slack-integration',
      '/features/embed-forms',
      { name: 'templates', state: { ref: 'features_monday_integration_related' } },
      '/features/digital-signature',
      '/features/pdf-export',
      { name: 'pricing', state: { ref: 'features_monday_integration_related' } },
    ])
    expect(page.boardTemplates).toHaveLength(2)
    expect(page.useCases).toHaveLength(2)
    expect(page.boardTemplates[0].formyTemplate).toContain('אינה תבנית Formy מחוברת')
  })

  it('documents the provider gate without executable external mutations', () => {
    const docs = read('../../../docs/integrations/monday-intake-readiness.mdx')
    expect(docs).toContain('not a provider-tested')
    expect(docs).toContain('cannot establish provider credentials')
    expect(docs).toContain('two independent synthetic')
    expect(docs).toContain('without an onward signing flow')
    expect(docs).toContain('expires after 30 minutes')
    expect(docs).toContain('not just its ID')
    expect(docs).not.toMatch(/```|curl -X|fetch\(/)
  })
})
