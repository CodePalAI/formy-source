import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createMemoryHistory, createRouter } from 'vue-router'
import { describe, expect, it } from 'vitest'

import { useMarketingCtaAuth } from '../../composables/useMarketingCtaAuth.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '../../lib/seo/indexability-contract.js'
import * as pageData from '../../data/seo/morning-integration.js'
import { readFeatureCaptures } from '../../scripts/seo/page-images/feature-captures.mjs'
import { CaptureSources, captureSourcesHtml } from '../support/capture-sources'

const clientRoot = resolve(__dirname, '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(repoRoot, path), 'utf8')
const source = read('client/pages/features/morning-integration.vue')
const descriptor = parse(source).descriptor
const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

async function pageSetup({ authenticated = false, localActor = false, selfHosted = false, publicRegistration = false } = {}) {
  const metadata: Record<string, unknown> = {}
  let pageMeta: Record<string, unknown> = {}
  let routeRules: Record<string, unknown> = {}
  const dependencies = {
    computed: Vue.computed,
    useMarketingCtaAuth,
    definePageMeta: (value: Record<string, unknown>) => { pageMeta = value },
    defineRouteRules: (value: Record<string, unknown>) => { routeRules = value },
    useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: 'https://formy.test' } }),
    usePublicAssetUrl: () => (path: string) => path,
    useCurrentActor: () => ({
      isAuthenticated: Vue.ref(authenticated),
      isLocalActorMode: Vue.ref(localActor),
    }),
    useFeatureFlag: (key: string) => key === 'self_hosted' ? selfHosted : publicRegistration,
    useOpnSeoMeta: (value: Record<string, unknown>) => Object.assign(metadata, value),
    ...pageData,
    TOMER_GAL: {
      name: 'תומר גל',
      role: 'שותף מייסד ו-CTO ב-Formy',
      alternateName: 'Tomer Gal',
      jobTitle: 'Co-founder and CTO',
      path: '/authors/tomer-gal',
      photo: { avatarWebp: '/img/authors/tomer.webp', avatarJpg: '/img/authors/tomer.jpg' },
    },
    authorPersonJsonLd: (author: Record<string, string>) => ({ '@type': 'Person', name: author.name }),
    INDEXABLE_STATIC_MARKETING_PATHS,
  }
  const evaluateSetup = () => new Function('dependencies', `
    const { ${Object.keys(dependencies).join(', ')} } = dependencies
    ${descriptor.scriptSetup!.content.replace(/^import[\s\S]*?from ['"].+['"]\s*$/gm, '')}
    return {
      page, verifiedAt, verifiedLabel, quickFacts, sectionNav, valuePoints,
      documentTypes, connectSteps, settingsGroups, vatOptions, previewPoints,
      issuanceStates, planNotes, formyPlanRows, morningPlanRows, morningPricingUrl,
      allocationSteps, notSupported, faqItems, relatedLinks, quoteToInvoicePath,
      primaryCta, finalCta, canonicalUrl, seoTitle, authorPath, author, publicAssetUrl,
      priceListReadLabel, updatedAt, updatedLabel, taxRulesReadLabel, allocationRule, allocationSources,
      productDocsReadLabel, morningDocumentTypesHelpUrl, morningApiDocsUrl, settingsShot
    }
  `)(dependencies)
  let page: ReturnType<typeof evaluateSetup> | undefined
  await renderToString(Vue.createSSRApp({
    setup() {
      page = evaluateSetup()
      return () => null
    },
  }))
  if (!page) throw new Error('Morning page setup did not run')
  return { page, metadata, pageMeta, routeRules }
}

async function renderPage(options = {}) {
  const result = await pageSetup(options)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'index', component: {} },
      { path: '/features', name: 'features', component: {} },
      { path: '/integrations', name: 'integrations', component: {} },
      { path: '/pricing', name: 'pricing', component: {} },
      { path: '/register', name: 'register', component: {} },
      { path: '/login', name: 'login', component: {} },
      { path: '/forms/create', name: 'forms-create', component: {} },
      { path: '/authors/tomer-gal', component: {} },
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
  app.component('UIcon', { props: ['name'], render: () => Vue.h('span') })
  app.component('CaptureSources', CaptureSources)
  app.component('ContentProvenanceNote', { props: ['lastVerified'], render: () => Vue.h('p', `נבדק לאחרונה ${String((result.page as any).verifiedAt)}`) })
  const html = await renderToString(app)
  expect(warnings).toEqual([])
  return { ...result, html }
}

describe('morning integration page', () => {
  it.each([
    [{}, 'register'],
    [{ authenticated: true }, 'register'],
    [{ localActor: true }, 'forms-create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, publicRegistration: true }, 'register'],
  ])('preserves deterministic CTA routing for %j', async (options, routeName) => {
    const { page, html } = await renderPage(options)
    expect(page.primaryCta.value.to).toEqual({ name: routeName, query: { ref: 'features_morning_integration' } })
    expect(page.finalCta.value.to).toEqual({ name: routeName, query: { ref: 'features_morning_integration_final' } })
    expect(html).toContain('?ref=features_morning_integration')
    expect(html).toContain('?ref=features_morning_integration_final')
  })

  it('pins Formy plan availability and the customer switch to configuration', async () => {
    const { html, page } = await renderPage()
    const plans = read('api/config/plans.php')
    const values = [...plans.matchAll(/'morning_integration' => (true|false)/g)].map(match => match[1] === 'true')
    expect(values).toEqual([false, false, true, true, true])
    expect(FALLBACK_PLAN_MATRIX.tiers.basic.features.morning_integration).toBe(true)
    expect(pageData.FORMY_MORNING_TIER).toBe('basic')
    expect(pageData.PRODUCTION_FACTS.partnerCustomersEnabled).toBe(true)
    expect(read('api/config/morning.php')).toContain("'customers_enabled' => (bool) env('MORNING_PARTNER_CUSTOMERS_ENABLED', false)")
    expect(html).toContain(pageData.FORMY_MORNING_PLAN_LIST)
    expect(html).not.toContain('Basic, Pro ו-Enterprise')
    expect(html).toContain('נכון ל-<time datetime="2026-11-15">15 בנובמבר 2026</time>')
  })

  it('matches the connection flow: email, Formy code when needed, Morning approval and sample document', async () => {
    const { html } = await renderPage()
    const flow = read('client/components/morning/MorningConnectFlow.vue')
    const copy = read('client/lib/morning/connect-copy.js')
    const card = read('client/components/morning/MorningConnectionCard.vue')
    const guide = read('docs/morning-integration-admin-guide-he.md')
    expect(flow).toContain('הקוד מהמייל')
    expect(flow).toContain('מורנינג תשלח לכתובת הזו מייל עם בקשה לאשר את החיבור ל-Formy')
    expect(copy).toContain("verified: { label: 'מחובר'")
    expect(copy).toContain('businessFacts')
    expect(card).toContain('MorningSampleLink')
    expect(guide).toContain('המסמך לדוגמה אינו מופק במורנינג')
    expect(html).toContain('בלי מפתחות ובלי העתקות')
    expect(html).toContain('האם צריך להעתיק API key ממורנינג?')
    expect(html).toContain('קוד בן 6 ספרות')
    expect(html).toContain('״מחובר״')
    expect(html).toContain('מסמך לדוגמה')
  })

  it('pins document settings, preview and unsupported fiscal actions to the editor', async () => {
    const { html, page } = await renderPage()
    const integration = read('client/components/open/integrations/MorningIntegration.vue')
    const config = read('api/config/morning.php')
    for (const type of pageData.DOCUMENT_TYPES) {
      expect(integration).toContain(type.ui)
      expect(html).toContain(type.label)
      expect(html).toContain(String(type.value))
    }
    expect(config).toContain("'allowed_document_types' => [10, 300, 305]")
    expect(integration).toContain('שורת ההכנסה')
    expect(integration).toContain('גרסה ראשונה תומכת בשורה אחת')
    expect(integration).toContain('מורנינג תשלח את המסמך ללקוח באימייל')
    expect(integration).toContain('כבוי כברירת מחדל')
    expect(integration).toContain('אין עדיין שליחות שהושלמו בטופס')
    expect(integration).toContain('שום דבר לא נוצר, עודכן או נשלח במורנינג')
    expect(html).toContain('אין קבלות')
    expect(html).toContain('שורת הכנסה אחת')
    expect(html).toContain('תצוגה מקדימה')
    expect(page.notSupported).toContain('קבלות, חשבוניות מס־קבלה, זיכויים או ביטולים')
  })

  it('pins issuance history states and no-edit/no-delete claims', async () => {
    const { html } = await renderPage()
    const history = read('client/components/open/integrations/components/MorningIssuanceHistory.vue')
    const guide = read('docs/morning-integration-admin-guide-he.md')
    const runbook = read('docs/morning-integration-runbook.md')
    for (const state of pageData.ISSUANCE_STATES) {
      expect(history).toContain(state.label)
      expect(html).toContain(state.label)
    }
    expect(history).toContain('can_retry')
    expect(history).toContain('can_reconcile')
    expect(history).toContain('needs_review')
    expect(guide).toContain('Formy אינה יכולה לערוך או למחוק מסמך שהופק')
    expect(runbook).toContain('Formy cannot edit or delete a document issued')
    expect(html).toContain('אי אפשר לערוך או למחוק אותו')
  })

  it('shows Formy\'s own window for Morning in the settings section, as it was captured', async () => {
    const { html, metadata } = await renderPage()
    const shot = pageData.SETTINGS_SCREENSHOT
    const record = (readFeatureCaptures() as Record<string, { capturedAt: string, width: number, height: number }>)['feature-morning-integration-he']
    expect(shot.jpg).toBe('/img/product/feature-morning-integration-he.jpg')
    expect(shot.webp).toBe('/img/product/feature-morning-integration-he.webp')
    expect([shot.width, shot.height]).toEqual([record.width, record.height])
    expect(record.capturedAt.slice(0, 10)).toBe(shot.capturedAt)

    // The figure sits in "מה מגדירים בטופס", as wide as max-w-2xl allows
    // inside the section's px-5 / sm:px-6 padding, and loads lazily.
    const markup = html.replace(/<!--[\s\S]*?-->/g, '')
    const settings = markup.slice(markup.indexOf('id="settings"'), markup.indexOf('id="preview"'))
    const figure = settings.match(/<figure[^>]*data-testid="morning-settings-figure"[^>]*>[\s\S]*?<\/figure>/)?.[0]
    expect(figure).toBeDefined()
    const sizes = '(min-width: 720px) 672px, (min-width: 640px) calc(100vw - 3rem), calc(100vw - 2.5rem)'
    expect(figure).toContain(`<picture>${captureSourcesHtml(shot, sizes)}<img`)
    const img = figure!.match(/<img[^>]*>/)![0]
    for (const attribute of [`src="${shot.jpg}"`, `alt="${escapeHtml(shot.alt)}"`, `width="${shot.width}"`, `height="${shot.height}"`, 'loading="lazy"', 'decoding="async"']) {
      expect(img).toContain(attribute)
    }
    expect(img).not.toContain('fetchpriority')
    expect(figure).toContain(`${escapeHtml(shot.caption)}</figcaption>`)

    // Words the alt text quotes from the window are the editor's own.
    const integration = read('client/components/open/integrations/MorningIntegration.vue')
    for (const words of [
      'מורנינג (חשבונית ירוקה)', 'סוג המסמך והגדרות מס', 'חשבון עסקה / פרופורמה (300)', 'כרגיל — לפי הגדרות העסק במורנינג',
      'המחיר בטופס כולל מע״מ', 'פרטי הלקוח', 'אימייל הלקוח', 'שם הלקוח',
      'נחפש לקוח קיים במורנינג לפי האימייל הזה. אם אין — ייווצר לקוח חדש.',
    ]) {
      expect(shot.alt).toContain(words)
      expect(integration).toContain(words)
    }
    expect(JSON.parse(read('client/data/forms/integrations.json')).morning.name).toBe('מורנינג (חשבונית ירוקה)')
    // The caption says whose window it is, and that no document is issued before the connection is approved and the form is on.
    expect(integration).toContain('שום מסמך לא יופק לפני שהחיבור מאושר והטופס מופעל.')
    expect(shot.caption).toContain('החלון של Formy להגדרת מורנינג')
    expect(shot.caption).toContain('לפני שחובר חשבון מורנינג')
    expect(shot.caption).toContain('שום מסמך לא מופק לפני שהחיבור מאושר והטופס מופעל.')
    expect(shot.caption).toMatch(/נתונים בדויים\.$/)

    const jsonLd = Vue.unref(metadata.extraJsonLd) as any[]
    expect(jsonLd[0].primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: `https://formy.test${shot.jpg}`,
      width: shot.width,
      height: shot.height,
      caption: shot.caption,
    })
  })

  it('keeps Morning plan facts honest and separate from Formy prices', async () => {
    const { html } = await renderPage()
    expect(pageData.MORNING_PRICING_URL).toBe('https://www.greeninvoice.co.il/pricing/')
    expect(pageData.MORNING_PLAN_ROWS.map(row => row.tier)).toEqual(['Basic', 'Best'])
    expect(html).toContain('₪29 לחודש בחיוב שנתי בלבד')
    expect(html).toContain('₪45 לחודש בחיוב שנתי')
    expect(html).toContain('₪54 בחיוב חודשי')
    expect(html).toContain('₪1 לכל מסמך מעבר למכסה')
    expect(html).toContain('המספרים בטבלת מורנינג הם מתוך מחירון מורנינג')
    expect(html).toContain('אינם מחירי Formy')
    expect(html).toContain('מסלול Basic של מורנינג')
    expect(html).toContain('מסלול Best של מורנינג')
    expect(html).toContain('מחירון מורנינג, שנקרא ב-6 בנובמבר 2026')
    expect(html).not.toMatch(/שותפות|פרטנרית|מופיעה במורנינג|צוות Formy מחבר|קבלות נתמכות|חשבונית מס־קבלה נתמכת/)
    // Neither Morning's price list nor its API documentation says whether
    // documents issued through the API count toward the monthly allowance.
    expect(html).toContain('₪29 לחודש בחיוב שנתי בלבד, ₪348 לשנה לפני מע״מ')
    expect(html).toContain('כל מסמך ש-Formy מפיקה נוצר בחשבון המורנינג שלכם, ומחירון מורנינג קובע כמה מסמכים כל מסלול מאפשר להפיק בחודש.')
    expect(html).not.toMatch(/נספרים במכסת המסמכים החודשית/)
  })

  it('links the Morning product pages it relies on, as product sources', async () => {
    const { html } = await renderPage()
    expect(pageData.MORNING_DOCUMENT_TYPES_HELP_URL).toBe('https://www.greeninvoice.co.il/help-center/all-documents-types/')
    expect(pageData.MORNING_API_DOCS_URL).toBe('https://developers.morning.co/')
    expect(html).toContain('href="https://www.greeninvoice.co.il/help-center/all-documents-types/"')
    expect(html).toContain('href="https://developers.morning.co/"')
    expect(html).toContain('כפי שנקראו ב-7 בנובמבר 2026')
    expect(html).toContain('לפני תשלום, כשהעסק מבקש תשלום במסמך שאינו חשבונית מס')
    expect(html).not.toContain('מסמך דרישה')
    expect(html).toContain('הקישור פתוח עד 3 ימים לפי התיעוד של מורנינג')
    expect(pageData.CLAIMS_LEDGER.some(row => row.source.includes('The link expires after 3 days'))).toBe(true)
  })

  it('renders canonical metadata, FAQ schema and visible byline/provenance', async () => {
    const { html, metadata, pageMeta, routeRules, page } = await renderPage()
    expect(pageMeta).toEqual({ middleware: ['root-redirect', 'self-hosted'] })
    expect(routeRules).toEqual({ swr: 3600 })
    expect(page.canonicalUrl.value).toBe('https://formy.test/features/morning-integration')
    expect(Vue.unref(metadata.canonical)).toBe(page.canonicalUrl.value)
    expect(Vue.unref(metadata.title)).toContain('חיבור טופס למורנינג')
    const jsonLd = Vue.unref(metadata.extraJsonLd) as any[]
    expect(jsonLd.map(node => node['@type'])).toEqual(['WebPage', 'HowTo', 'FAQPage'])
    const howTo = jsonLd.find(node => node['@type'] === 'HowTo')
    expect(howTo['@id']).toMatch(/#howto$/)
    expect(howTo.step.map((step: { name: string }) => step.name)).toEqual(pageData.CONNECT_STEPS.map(step => step.title))
    expect(jsonLd[0]).toMatchObject({
      url: page.canonicalUrl.value,
      datePublished: '2026-10-19',
      dateModified: pageData.MORNING_INTEGRATION_UPDATED_AT,
      inLanguage: 'he-IL',
    })
    expect(jsonLd.find(node => node['@type'] === 'FAQPage').mainEntity).toEqual(pageData.FAQ_ITEMS.map(item => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })))
    expect(html).toContain('מאת')
    expect(html).toContain(`עודכן לאחרונה: <time datetime="${pageData.MORNING_INTEGRATION_UPDATED_AT}">${pageData.MORNING_INTEGRATION_UPDATED_LABEL}</time>`)
    expect(html).toContain('נבדק לאחרונה 2026-11-15')
    expect(html).toContain('dir="rtl"')
  })

  it('states the allocation-number rule from the law, and Morning\'s conditions from its help page', async () => {
    const { html } = await renderPage()
    const integration = read('client/components/open/integrations/MorningIntegration.vue')
    const rule = 'מאז 1 ביוני 2026, עסק שקונה מכם יכול לנכות מע״מ תשומות מחשבונית מס שסכומה לפני מע״מ עולה על 5,000 ₪ רק אם יש בה מספר הקצאה מרשות המסים.'
    expect(pageData.ALLOCATION_RULE).toBe(rule)
    expect(html).toContain(rule)
    expect(pageData.ALLOCATION_SOURCES.map(source => source.href)).toEqual([
      'https://www.nevo.co.il/law_html/law00/72813.htm',
      'https://fs.knesset.gov.il/25/law/25_lsr_6133485.pdf',
      'https://www.greeninvoice.co.il/help-center/tax-auth-comp/',
    ])
    for (const source of pageData.ALLOCATION_SOURCES) {
      expect(html).toContain(`<a href="${source.href}" target="_blank" rel="noopener noreferrer"`)
    }
    expect(html).toContain('נוסח עדכני ליום 13.07.2026')
    expect(html).toContain('ספר החוקים 3384')
    expect(html).toContain('מקורות, שנקראו ב-6 בנובמבר 2026:')
    expect(pageData.MORNING_TAX_RULES_READ_AT).toBe('2026-11-06')
    expect(html).toContain('במסלול Basic ומעלה שלה')
    expect(html).toContain('ומספר הקצאה ניתן רק כשמספר הח.פ. של הלקוח מופיע בחשבונית')
    expect(html).toContain('ההרשאה תקפה 3 חודשים, ואז צריך לחדש אותה.')
    expect(html).not.toContain('מחדשים אותה במורנינג')
    expect(html).not.toMatch(/יצירת חיבור|אימות דו־שלבי/)
    expect(integration).toContain('השלמת פרטי לקוח (אופציונלי)')
    expect(integration).toContain("{ key: 'tax_id', label: 'ח.פ. / ע.מ.', dir: 'ltr' }")
    expect(integration).toContain('Formy לעולם לא ידרוס פרט קיים בכרטיס לקוח.')
    expect(html).toContain('תחת ״השלמת פרטי לקוח (אופציונלי)״, ממפים לשדה ״ח.פ. / ע.מ.״')
  })

  it('says that connecting needs a verified Formy email (FORMY-SEC-1c)', async () => {
    const { html } = await renderPage()
    expect(html).toContain('מנהל סביבת העבודה, כשכתובת המייל שלו ב-Formy מאומתת, מקליד את המייל שאיתו נכנסים למורנינג')
    const heLang = JSON.parse(read('client/i18n/lang/he.json'))
    const resendCta = heLang.account_verification.resend.cta
    expect(resendCta).toBeTruthy()
    expect(html).toContain(`חשבון ב-Formy שכתובת המייל שלו עוד לא אומתה מקבל קודם בקשה לאמת אותה, עם כפתור ״${resendCta}״.`)
    expect(pageData.CLAIMS_LEDGER.some(row => row.claim.includes(`עם הכפתור ״${resendCta}״`))).toBe(true)
    expect(pageData.CLAIMS_LEDGER.some(row => row.source.includes('EmailVerificationGate::assertCanConnectMorning'))).toBe(true)
  })

  it('links the quote-to-invoice guide from the allocation FAQ instead of printing its path', async () => {
    const { html } = await renderPage()
    const faq = html.slice(html.indexOf('id="faq"'), html.indexOf('id="about-page"'))
    expect(faq).toContain('פירוט המס נמצא במדריך ״<a href="/guides/quote-to-invoice" class="font-semibold text-brand-700 underline underline-offset-4">מהצעת מחיר לחשבונית</a>״.')
    expect(html).not.toContain('ל/guides/quote-to-invoice')
    const allocationFaq = pageData.FAQ_ITEMS.find(item => item.question === 'איך מטפלים במספרי הקצאה?')
    expect(allocationFaq?.answer).toContain(pageData.ALLOCATION_RULE)
    expect(allocationFaq?.answer).not.toContain('/guides/')
  })
})
