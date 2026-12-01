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
import { stripBidiMarks } from '../../lib/bidi.js'
import { CaptureSources } from '../support/capture-sources'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const source = read('../../pages/features/zapier-make-integration.vue')
const descriptor = parse(source).descriptor
const legacySource = read('../../components/pages/integrations/ZapierIntegrationBody.vue')
const legacyDescriptor = parse(legacySource).descriptor
const he = JSON.parse(read('../../i18n/lang/he.json'))
const webhookForm = read('../../components/open/integrations/WebhookIntegration.vue')
const webhookListener = read('../../../api/app/Listeners/Forms/NotifyFormSubmission.php')

// The copy states the retry schedule in words, so it is bound to the job that
// implements it: a changed schedule fails here instead of drifting silently.
function webhookAttemptSchedule() {
  const job = read('../../../api/app/Jobs/Integrations/DeliverWebhookJob.php')
  const schedule = job.match(/const ATTEMPT_SCHEDULE = \[([^\]]+)\]/)?.[1]
  if (!schedule) throw new Error('DeliverWebhookJob::ATTEMPT_SCHEDULE not found')
  const seconds = schedule.split(',').map(value => Number(value.trim()))
  return { attempts: seconds.length, lastAttemptSeconds: seconds.at(-1) }
}

async function pageSetup({ authenticated = false, localActor = false, selfHosted = false, publicRegistration = false } = {}) {
  const head: { script: { key: string, innerHTML: Vue.ComputedRef<string> }[] }[] = []
  let metadata: Record<string, unknown> = {}
  let pageMeta: Record<string, unknown> = {}
  let routeRules: Record<string, unknown> = {}
  const dependencies = {
    computed: Vue.computed,
    useMarketingCtaAuth,
    FEATURE_HERO_SCREENSHOTS,
    stripBidiMarks,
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
      valueProps, platformFit, capabilities, popularApps, workflowSteps,
      recipes, crmSteps, crmMappingRows, crmChecklist, notionChecks, useCases, automationTemplates, relatedLinks, faqItems,
      canonicalUrl, seoTitle, seoDescription, lastUpdatedIso
    }
  `)(dependencies)
  let page: ReturnType<typeof evaluateSetup>
  await renderToString(Vue.createSSRApp({
    setup() {
      page = evaluateSetup()
      return () => null
    },
  }))
  if (!page) throw new Error('Zapier/Make page setup did not run')
  const schemas = head.flatMap(entry => entry.script.map(item => JSON.parse(item.innerHTML.value)))
  return { page, metadata, pageMeta, routeRules, schemas }
}

async function renderTemplate(template: string, setup: () => object = () => ({})) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/features', name: 'features', component: {} },
      { path: '/integrations', name: 'integrations', component: {} },
      { path: '/pricing', name: 'pricing', component: {} },
      { path: '/register', name: 'register', component: {} },
      { path: '/login', name: 'login', component: {} },
      { path: '/forms/create', name: 'forms-create', component: {} },
      { path: '/:pathMatch(.*)*', component: {} },
    ],
  })
  const render = new Function('Vue', compile(template, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
  const app = Vue.createSSRApp({ setup, render })
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  const linkStub = Vue.defineComponent({
    props: ['to'],
    setup: (props, { slots }) => () => Vue.h('a', { href: router.resolve(props.to).href }, slots.default?.()),
  })
  app.component('NuxtLink', linkStub)
  app.component('UButton', linkStub)
  app.component('UIcon', { render: () => Vue.h('span') })
  app.component('CaptureSources', CaptureSources)
  // The owner-review line (OwnerReviewNote.vue) is checked by owner-reviews.test.ts;
  // it shows nothing until data/seo/owner-reviews.js lists the page.
  app.component('OwnerReviewNote', { render: () => null })
  // The page's "updated" line (PageUpdatedNote.vue) is checked by seo-page-updated-dates.test.ts.
  app.component('PageUpdatedNote', { render: () => null })
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return html
}

async function renderPage(options = {}) {
  const result = await pageSetup(options)
  return { ...result, html: await renderTemplate(descriptor.template!.content, () => result.page) }
}

describe('Zapier, Make and n8n: receiver readiness rather than native-app promises', () => {
  it.each([
    [{}, 'register'],
    [{ authenticated: true }, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('preserves deterministic SSR actor and ref handoffs for %j', async (options, routeName) => {
    const { page, html } = await renderPage(options)
    expect(page.primaryCta.value.to).toEqual({
      name: routeName, query: { ref: 'features_zapier_make_integration' },
    })

    expect(page.primaryCtaFinal.value.to).toEqual({
      name: routeName, query: { ref: 'features_zapier_make_integration_final' },
    })
    expect(html).toContain('?ref=features_zapier_make_integration')
    expect(html).toContain('?ref=features_zapier_make_integration_final')
    expect(page.primaryCta.value.to.query).not.toHaveProperty('template')
    expect(page.primaryCta.value.to.query).not.toHaveProperty('plan')
  })

  it('routes Zapier through the Webhook integration, with no app or deployment claims', async () => {
    const { html } = await renderPage()
    // The card used to open another product's Zapier listing, which connects
    // to that product's accounts. It now opens Formy's own webhook guide.
    expect(integrations.zapier.url).toBe('/integrations/how-to-connect-your-form-with-zapier')
    // The in-app Zapier card stays behind a deployment flag that production
    // leaves off, so the public copy routes through the Webhook card instead
    // and never sends a reader looking for a Zapier card.
    expect(integrations.zapier.deployment_flag).toBe('services.zapier.enabled')
    expect(integrations.webhook.name).toBe('התראת Webhook')
    // Make is configured inside Formy now: no `url` to send the owner to
    // someone else's app-invitation page, and no flags marking it read-only.
    expect(integrations.make).not.toHaveProperty('url')
    expect(integrations.make).not.toHaveProperty('is_external')
    expect(integrations.make).not.toHaveProperty('is_editable')
    expect(integrations.make.file_name).toBe('MakeIntegration')
    expect(html).toContain('ל-Formy אין אפליקציה בקטלוג של Zapier')
    expect(html).toContain('ב-Formy מוסיפים לטופס התראת Webhook ומדביקים בה את הכתובת')
    expect(html).toContain('טריגר Catch Hook של Webhooks by Zapier')
    expect(html).toContain('כרטיס Make ב-Formy אינו מפנה עוד להזמנה חיצונית')
    // Formy's Make app was published on 23 October 2026 at Make's invite-only
    // level and waits for Make's review (docs/marketplaces/make.md). The page
    // says so, and still not that a reviewed public module is available.
    expect(html).toContain('אפליקציית Formy ל-Make פורסמה ב-23 באוקטובר 2026 כאפליקציה שזמינה בהזמנה בלבד, ובאותו יום נשלחה לבדיקה של Make')
    expect(html).toContain('האפליקציה עוד לא אושרה ואינה מופיעה בקטלוג האפליקציות של Make')
    expect(html).toContain('וכדי להתחבר לא צריך הזמנה: מדביקים בכרטיס Make כתובת Custom Webhook')
    expect(html).not.toContain('טרם פורסמה')
    expect(html).not.toMatch(/opn\s?form/i)
    expect(html).not.toMatch(/ZAPIER_ENABLED|פריסה|מנהל המערכת|במוצר אחר|REST-hook|מפתח API/)
    expect(html).not.toMatch(/אפליקציית Formy רשמית|אפליקציית Zapier רשמית|מודול Make מוכן|אימות OAuth בטוח/)
  })

  it('renders actual payload and optional authentication boundaries', async () => {
    const { html } = await renderPage()
    for (const phrase of [
      'data[field-id].value', 'submission_id', 'attribution',
      'שדות מוסתרים', 'HMAC', 'רק אם הוגדר סוד',
      'Authorization', 'עשר שניות',
    ]) expect(html).toContain(phrase)
    expect(html).toContain('חיבור Make של Formy מסיר את המפתחות הישנים submission ו-message')
    expect(html).toContain('זיהוי מבנה מדוגמה אינו ולידציה')
    expect(html).not.toMatch(/slug אנגלי יציב|כל בקשת Webhook יוצאת עם חתימת|IP נשלחים אוטומטית/)
  })

  it('separates HTTP acceptance, execution and a correct destination outcome', async () => {
    const { html } = await renderPage()
    for (const phrase of [
      'HTTP 200 אינו הוכחה שהפעולה ביעד הושלמה',
      'תשובת HTTP 200 מכלי האוטומציה יכולה לציין רק שהבקשה התקבלה', 'תוצאה לא ידועה', 'כפילויות',
      'בדקו בתרחיש ב-Make מה קורה בו אחרי שגיאה', '429',
      'אין התחייבות לביצוע פעם אחת בלבד', 'קריאה חוזרת',
      'הצלחה, שגיאה או דילוג',
    ]) expect(html).toContain(phrase)
    expect(html).not.toMatch(/ניסיונות חוזרים אקספוננציאליים (?:עד|במשך עד) 24 שעות|לוגים מלאים|להוריד את הלוג כקובץ|בלי לאבד אף ליד/)
    // 2026-11-20 (lane H, H1c): Zapier and n8n are verdict 1 and Make's records hold one fact (docs/competitive/hosts.md),
    // so the page describes no platform's queueing, retries or URLs, and links none of their help pages as a source.
    expect(html).not.toMatch(/200 Accepted|ConnectionError|ModuleTimeoutError|help\.make\.com\/webhooks|docs\.n8n\.io/)
  })

  it('states the general Webhook retry schedule the delivery job implements, and Make\'s single attempt', async () => {
    const { html } = await renderPage()
    expect(html).toContain('עד שמונה ניסיונות, האחרון כיממה אחרי הראשון')
    expect(html).toContain('כרטיס Make שולח ניסיון אחד')
    expect(webhookAttemptSchedule()).toEqual({ attempts: 8, lastAttemptSeconds: 86400 })
    expect(webhookListener).toMatch(/integration_id === WebhookIntegration::INTEGRATION_ID\)\s*\{\s*DeliverWebhookJob::dispatchFor/)
    expect(read('../../../api/app/Integrations/Handlers/MakeIntegration.php')).toContain('extends ExternalAutomationIntegration')
  })

  it('preserves Free intake without promising free external tools or completed signatures', async () => {
    const { html } = await renderPage()
    expect(integrations.webhook.required_tier).toBe('free')
    expect(integrations.make.required_tier).toBe('free')
    expect(FALLBACK_PLAN_MATRIX.tiers.free.features.file_upload).toBe(false)
    expect(FALLBACK_PLAN_MATRIX.tiers.lite.features.file_upload).toBe(true)
    for (const phrase of [
      'טפסים ותגובות רגילות ללא חתימה אינם מוגבלים במספרם',
      'כל עוד אין המשך לתהליך חתימה', 'העלאת קבצים זמינה מ-Lite',
      'וב-Zapier גם אם Webhooks by Zapier כלול בו',
      'קישור לקובץ אינו הוכחה שהקובץ נשמר ביעד',
      'PDF אינו מוכיח שהנמען השלים חתימה',
      'אין צורך להוסיף חתימה לליד או לפניית שירות רגילה',
    ]) expect(html).toContain(phrase)
    expect(html).not.toMatch(/פועלת בהתאם ל-GDPR|חשבונית מס בשקלים|אוטומציה ראשונה ב-5 דקות|אפליקציות יעד מוכנות|אוטומציות מוכנות שעסקים ישראליים מפעילים/)
  })

  it('keeps existing SEO, RTL, anchors and image assets with visible FAQ schema', async () => {
    const { page, html, metadata, pageMeta, routeRules, schemas } = await renderPage()
    expect(pageMeta).toEqual({ middleware: ['root-redirect', 'self-hosted'] })
    expect(routeRules).toEqual({ swr: 3600 })
    expect(page.canonicalUrl.value).toBe('https://formy.test/features/zapier-make-integration')
    expect(Vue.unref(metadata.ogUrl)).toBe(page.canonicalUrl.value)
    expect(Vue.unref(metadata.ogImage)).toBe('https://formy.test/img/social-preview.jpg')
    // The hero is the real Make settings window (SEO + GEO plan item #34).
    expect(page.heroShot).toBe(FEATURE_HERO_SCREENSHOTS['/features/zapier-make-integration'])
    expect(page.heroImage).toBe('/img/product/feature-make-integration-he.jpg')
    expect(metadata).not.toHaveProperty('robots')
    expect(html).toContain('dir="rtl"')
    expect(page.sectionNav.map((item: { id: string }) => item.id)).toEqual([
      'overview', 'platforms', 'capabilities', 'apps', 'workflow', 'recipes', 'crm', 'notion', 'use-cases', 'templates', 'faq',
    ])
    for (const item of page.sectionNav) expect(html).toContain(`id="${item.id}"`)
    expect(schemas.map(schema => schema['@type'])).toEqual(['WebPage', 'FAQPage'])
    expect(schemas[0]).toMatchObject({
      url: page.canonicalUrl.value,
      name: page.seoTitle.value,
      description: page.seoDescription.value,
      datePublished: '2026-05-24',
    })
    expect(html).toContain(schemas[0].headline)
    expect(schemas[0]).not.toHaveProperty('mainEntity')
    // The FAQPage equals the visible FAQ with its bidi marks taken out (no marks in machine-read text).
    expect(schemas[1].mainEntity).toEqual(page.faqItems.map((faq: { question: string, answer: string }) => ({
      '@type': 'Question', name: stripBidiMarks(faq.question),
      acceptedAnswer: { '@type': 'Answer', text: stripBidiMarks(faq.answer) },
    })))
    expect(JSON.stringify(schemas[1])).not.toMatch(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/)
    expect(source).not.toMatch(/totalTime:|price: '0'|'@type': 'Service'|'@type': 'SoftwareApplication'/)
  })

  it('preserves template and related routes without treating them as installed automations', async () => {
    const { page } = await pageSetup()
    expect(page.automationTemplates.map((item: { to: string }) => item.to)).toEqual([
      '/templates/client-inquiry-service-request-form-template',
      '/templates/business-event-registration-form-template',
      '/templates/customer-support-and-inquiry-form-template',
      '/templates/job-application-form-template',
    ])
    expect(page.relatedLinks.map((item: { to: unknown }) => item.to)).toEqual([
      { name: 'features' }, { name: 'integrations' }, '/features/webhooks',
      '/features/google-sheets-integration',
      '/integrations/how-to-connect-your-form-with-make',
      '/integrations/how-to-connect-your-form-with-monday',
      '/integrations/how-to-connect-your-form-with-zapier',
      '/blog/make-vs-zapier-vs-n8n',
      '/features/digital-signature', '/features/payment-forms',
      { name: 'pricing', state: { ref: 'features_zapier_make_integration_related' } },
    ])
    expect(page.recipes).toHaveLength(2)
  })

  it('labels the Zapier guide by its webhook path and keeps the honesty qualifiers', async () => {
    const { html } = await renderPage()
    expect(html).toContain('Zapier: מדריך חיבור דרך Webhook')
    expect(html).not.toContain('מדריך קודם')
    expect(html).toContain('לא מתכון שנבדק מול חשבון ספק')
    expect(html).toContain('תבנית טופס אינה כוללת אוטומציה מחוברת')
  })
})

describe('Zapier guide: the Formy Webhook to a Webhooks by Zapier Catch Hook', () => {
  it('states there is no Formy Zapier app and walks the Catch Hook path with the real UI labels', async () => {
    const html = await renderTemplate(legacyDescriptor.template!.content)
    for (const phrase of [
      'ל-Formy אין אפליקציה בקטלוג של Zapier',
      'ואין חשבון Formy שמתחברים',
      'Webhooks by Zapier', 'Catch Hook', 'Pick Off A Child Key', 'Test trigger', 'Publish',
      'שדה בלי ערך אינו נשלח',
    ]) expect(html).toContain(phrase)
    // Every Formy label the steps name is the one the app renders.
    for (const label of [
      he.forms.show.nav.integrations,
      integrations.webhook.name,
      he.integrations.events.title,
      he.integrations.events.status_success,
    ]) expect(html).toContain(`<span class="font-medium text-ink-900">${label}</span>`)
    for (const label of ['כתובת ה-Webhook', 'סוד ה-Webhook']) {
      expect(webhookForm).toContain(`label="${label}"`)
      expect(html).toContain(`<span class="font-medium text-ink-900">${label}</span>`)
    }
    expect(html).not.toMatch(/opn\s?form/i)
    expect(html).not.toMatch(/פריסה|מנהל המערכת|ZAPIER_ENABLED|מפתח API|OAuth|New Submission|REST-hook|במוצר אחר|דגל זמינות/)
    expect(html).not.toMatch(/חברו את חשבון Zapier|צרו מפתח חדש|עדכון של\s*תגובה קיימת|אפליקציית Formy רשמית/)
    expect(legacyDescriptor.script).toBeNull()
    expect(legacyDescriptor.scriptSetup).toBeNull()
  })

  it('distinguishes receiver acceptance, destination read-back and external plan costs in steps and FAQ', async () => {
    const html = await renderTemplate(legacyDescriptor.template!.content)
    // "Every Formy plan, including Free" is the webhook card's entitlement:
    // no plan feature and no deployment flag gate it, in the app or the API.
    const apiIntegrations = JSON.parse(read('../../../api/resources/data/forms/integrations.json'))
    for (const catalog of [integrations, apiIntegrations]) {
      expect(catalog.webhook.required_tier).toBe('free')
      expect(catalog.webhook).not.toHaveProperty('required_feature')
      expect(catalog.webhook).not.toHaveProperty('deployment_flag')
    }
    for (const phrase of [
      'אינטגרציית Webhook זמינה בכל המסלולים של Formy, כולל Free',
      'בדקו במסלול Zapier שלכם אם Webhooks by Zapier כלול בו',
      'data[field-id].value', 'שתי הגשות סינתטיות',
      'קריאה חוזרת', 'תוצאה לא ידועה', 'כפילויות',
      'HTTP 200 אינו הוכחה שהפעולה ביעד הושלמה',
      'אין צורך להוסיף חתימה לפנייה רגילה',
    ]) expect(html).toContain(phrase)
    const faq = html.match(/<dl\b[^>]*>([\s\S]*?)<\/dl>/)?.[1] ?? ''
    expect(faq).toContain('HTTP 200')
    expect(faq).toContain('Webhooks by Zapier')
    expect(faq).toContain('הרשאות')
    expect(faq).toContain('כולל Free')
    expect(html).not.toMatch(/בלי התערבות ידנית|כל תגובה חדשה בטופס יכולה להמשיך אוטומטית|שליחה אחת של הטופס/)
  })

  it('states the timeout, retry schedule, edit resend and deprecated payload block the code implements', async () => {
    const html = await renderTemplate(legacyDescriptor.template!.content)
    for (const phrase of [
      'עד עשר שניות', 'עד שמונה ניסיונות, האחרון כיממה אחרי הראשון',
      'תגובה שנערכה בטופס שמאפשר עריכת', 'submission_id',
      'אל תמפו מתוך submission', 'כמיושן',
    ]) expect(html).toContain(phrase)
    expect(read('../../../api/app/Integrations/Handlers/WebhookIntegration.php')).toMatch(/const DELIVERY_TIMEOUT_SECONDS = 10;/)
    expect(webhookAttemptSchedule()).toEqual({ attempts: 8, lastAttemptSeconds: 86400 })
    expect(read('../../../api/resources/lang/he/messages.php')).toMatch(/'submission_field_deprecated' => '[^']*מיושן/)
  })

  it('retains the eight-step article, RTL, routes and CTA without a hotlinked illustration', async () => {
    const html = await renderTemplate(legacyDescriptor.template!.content)
    expect(html).toContain('dir="rtl"')
    expect([...html.matchAll(/href="([^"]+)"/g)].map(match => match[1])).toEqual([
      // Where it tells the reader to check their Zapier plan, the guide to choosing an automation
      // platform (SEO #09, at #44's request: the post had two inbound links).
      '/blog/make-vs-zapier-vs-n8n',
      // The intro links back to the buyer page (docs/seo/integration-intent-ownership.md).
      '/features/zapier-make-integration',
      '/home', '/register', '/integrations/how-to-enable-slack-notifications-on-your-form',
    ])
    expect([...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1])).toEqual([
      'zapier-benefits-heading', 'zapier-steps-heading', 'zapier-cta-heading',
      'zapier-related-heading', 'zapier-faq-heading',
    ])
    const steps = html.match(/<ol class="space-y-5">([\s\S]*?)<\/ol>/)?.[1] ?? ''
    expect([...steps.matchAll(/<li\b/g)]).toHaveLength(8)
    for (let index = 1; index <= 8; index++) expect(steps).toMatch(new RegExp(`>\\s*${index}\\s*</span>`))
    expect(html).toContain('נסו את Formy בחינם')
    expect(legacySource).not.toMatch(/<img\b/)
    expect(legacySource).not.toContain('notion.so')
  })
})
