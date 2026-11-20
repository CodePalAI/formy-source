<template>
 <div class="flex min-h-full flex-col">
 <section class="border-b border-ink-100/80 bg-gradient-to-b from-white/96 to-surface-sunken/70 py-12 sm:py-16">
 <div class="px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto">
 <div class="text-center max-w-2xl mx-auto">
 <h1 class="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-ink-900">
 מפת אתר
 </h1>
 <p class="mt-4 text-lg font-normal text-ink-600">
 רשימת כל הדפים הציבוריים של Formy: היכולות, הפתרונות, התבניות, מרכז העזרה, המדריכים, הסרטונים, ההשוואות, הכלים והאינטגרציות.
 </p>
 <nav class="mt-6 flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm">
 <a
 v-for="section in sectionNav"
 :key="section.id"
 :href="`#${section.id}`"
 class="text-blue-600 hover:text-blue-800 underline-offset-2 hover:underline"
 >
 {{ section.title }} ({{ section.count }})
 </a>
 </nav>
 </div>
 </div>
 </section>

 <div class="px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto py-10 sm:py-12 w-full">
 <section
 v-for="section in sections"
 :id="section.id"
 :key="section.id"
 class="mb-12 last:mb-0"
 >
 <h2 class="text-2xl font-bold text-ink-900 mb-4 border-b border-ink-100 pb-2">
 {{ section.title }}
 <span class="text-sm font-normal text-ink-500">({{ section.entries.length }})</span>
 </h2>
 <ul class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2">
 <li
 v-for="entry in section.entries"
 :key="entry.url"
 class="text-sm"
 >
 <NuxtLink
 :to="entry.url"
 class="text-blue-600 hover:text-blue-800 underline-offset-2 hover:underline break-words"
 >
 {{ entry.label }}
 </NuxtLink>
 </li>
 </ul>
 </section>
 </div>
 </div>
</template>

<script setup>
// Phase 5b: human + crawler-readable HTML sitemap. Mirrors the entries
// produced by client/sitemap.js (the XML sitemap), so any URL Google can
// discover via /sitemap.xml is also discoverable via a real crawl path
// from this page, and nothing the XML sitemap leaves out (a pruned or
// redirected hub, an unlisted template) is linked from here: every family
// goes through the same indexability contract (test/nuxt/html-sitemap.spec.ts
// holds the two lists equal). Integration URLs are the committed published
// set, with anchor text from the Hebrew metadata map that /integrations also
// renders. The static pages are split by job (plan item #11): the hubs, the
// capabilities, the free tools, and the company and policy pages.
import templateIndustries from '~/data/forms/templates/industries.json'
import templateTypes from '~/data/forms/templates/types.json'
import templateMetaHe from '~/data/forms/templates/meta.he.js'
import integrationMetaHe from '~/data/integrations/meta.he.js'
import { buildTemplateSitemapEntries } from '~/lib/templates/template-sitemap-entries.js'
import { loadTemplateCardIndex } from '~/lib/templates/template-card-index.js'
import { solutionPages } from '~/data/seo/solution-pages.js'
import { comparisonPages } from '~/data/seo/comparison-pages.js'
import { blogPosts } from '~/data/seo/blog-posts.js'
import { howToVideos } from '~/data/seo/how-to-videos'
import { helpArticles } from '~/data/help/catalog.js'
import { publishedCustomerStories } from '~/data/customers/index.js'
import { customerStoryPath } from '~/lib/customers/customer-story.js'
import { guides } from '~/data/guides/catalog.js'
import { developerDocs } from '~/data/developers/catalog.js'
import { changelogMonths, hebrewMonthIn, monthPath } from '~/lib/changelog.js'
import { publishedReports } from '~/data/reports/index.js'
import { REPORTS_PATH, reportPath, reportShortTitle } from '~/lib/reports/signing-report.js'
import {
 PUBLISHED_INTEGRATION_SLUGS,
 STATIC_MARKETING_SITEMAP_ENTRIES,
 pathIsInSitemapExclude,
} from '~/lib/seo/indexability-contract.js'

const runtimeConfig = useRuntimeConfig()
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}/sitemap` : '/sitemap'))

definePageMeta({
 middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
 swr: 3600,
})

const STATIC_LABELS = {
 '/': 'דף הבית',
 '/features': 'יכולות Formy',
 '/features/ai-form-builder': 'בנאי טפסים מבוסס AI בעברית',
 '/features/ai-form-assistant': 'עוזר AI לעריכת טופס קיים בצ׳אט',
 '/features/ai-assistants': 'חיבור ChatGPT ו-Claude לטפסים (MCP)',
 '/features/paper-form-to-digital': 'המרת טופס נייר לטופס דיגיטלי',
 '/features/document-studio': 'סטודיו מסמכים: שינויים גורפים בטפסים להדפסה',
 '/features/digital-signature': 'חתימה דיגיטלית בעברית',
 '/features/send-for-signature': 'שליחת מסמך לחתימה מרחוק',
 '/features/quote-acceptance': 'אישור הצעת מחיר בחתימה דיגיטלית',
 '/features/file-upload': 'העלאת קבצים בטפסים',
 '/features/hebrew-rtl-forms': 'טפסים בעברית מלאה',
 '/features/multi-step-forms': 'טפסים מרובי עמודים בעברית',
 '/features/repeatable-items': 'רשימת פריטים בטופס ושורה לכל פריט',
 '/features/conditional-logic': 'לוגיקה מותנית בטפסים',
 '/features/pdf-export': 'ייצוא טפסים ל-PDF בעברית',
 '/features/payment-forms': 'טופס תשלום בעברית',
 '/features/embed-forms': 'הטמעת טופס באתר',
 '/features/conversion-tracking': 'מעקב המרות בטופס: Google Analytics, פיקסל מטא ו-GTM',
 '/features/responses-and-exports': 'ניהול תגובות לטופס וייצוא לאקסל, CSV ו-PDF',
 '/features/calculated-fields': 'שדה מחושב וטופס עם חישוב אוטומטי',
 '/features/prefilled-links': 'טופס ממולא מראש וקישור אישי לכל לקוח',
 '/features/form-access-controls': 'טופס עם סיסמה, סגירה בתאריך ומגבלת נרשמים',
 '/features/barcode-scanner-field': 'סריקת ברקוד ו-QR בטופס מהטלפון',
 '/features/form-templates': 'מאגר תבניות טפסים בעברית',
 '/features/appointment-booking': 'טופס קביעת תור אונליין בעברית',
 '/features/accessibility': 'נגישות טפסים בעברית ותקן 5568',
 '/features/anti-spam-captcha': 'הגנה מספאם וקפצ\'ה בטפסים',
 '/features/webhooks': 'Webhooks לטפסים',
 '/features/monday-integration': 'שליחת טפסים ל-monday.com דרך Webhook או Make',
 '/features/crm-integration': 'חיבור טפסים ל-CRM דרך Webhook או Make',
 '/features/unlimited-responses': 'טפסים ללא הגבלת תגובות',
 '/features/approval-workflow': 'תהליך אישור מסמכים',
 '/features/white-label': 'White Label לטפסים — מיתוג והסרת קרדיט',
 '/features/form-branding': 'מיתוג טפסים בעברית',
 '/features/email-notifications': 'התראות מייל אוטומטיות לטפסים',
 '/features/sms-notifications': 'התראות SMS לטפסים',
 '/features/custom-domain': 'דומיין מותאם לטפסים',
 '/features/zapier-make-integration': 'חיבור טפסים ל-Zapier, Make ו-n8n',
 '/features/slack-integration': 'אינטגרציית Slack לטפסים',
 '/features/notion-integration': 'חיבור טפסים ל-Notion דרך Webhook',
 '/features/google-sheets-integration': 'אינטגרציה ל-Google Sheets לטפסים בעברית',
 '/features/google-drive-integration': 'שמירת קבצים מטופס ב-Google Drive, תיקייה לכל לקוח',
 '/features/morning-integration': 'חיבור טופס למורנינג (חשבונית ירוקה)',
 '/features/qr-code-forms': 'QR code לטופס דיגיטלי',
 '/features/form-analytics': 'אנליטיקה לטפסים בעברית',
 '/features/quiz-builder': 'בנאי בוחן וטריוויה בעברית',
 '/features/save-and-resume': 'שמירת טיוטה והמשך מילוי מאוחר',
 '/features/team-collaboration': 'עבודת צוות והרשאות בטפסים',
 '/features/privacy-compliance': 'פרטיות, חוק הגנת הפרטיות ו-GDPR',
 '/pricing': 'מחירים',
 '/templates': 'תבניות',
 '/templates/israeli-government-forms': 'מאגר טפסים ממשלתיים',
 '/templates/survey-templates': 'תבניות סקר ודוגמאות לסקרים בעברית',
 '/tools': 'כלים ומחשבונים חינם',
 '/tools/signature-maker': 'מחולל חתימה גרפית',
 '/tools/signature-verification': 'בדיקת חתימה דיגיטלית',
 '/tools/tax-credit-points-calculator': 'מחשבון נקודות זיכוי 2026',
 '/tools/work-hours-calculator': 'מחשבון שעות עבודה ושעות נוספות',
 '/tools/price-quote-generator': 'מחולל הצעת מחיר',
 '/integrations': 'אינטגרציות',
 '/compare': 'השוואות מול כלים אחרים',
 '/solutions': 'פתרונות לפי ענף ולפי משימה',
 '/blog': 'הבלוג — מדריכים לטפסים',
 '/videos': 'סרטוני הדרכה בעברית',
 '/help': 'מרכז העזרה: מדריכים שלב אחר שלב',
 '/changelog': 'מה חדש ב-Formy: יומן השינויים במוצר',
 '/guides': 'מדריכי תהליך: עבודה מקצה לקצה',
 '/developers': 'תיעוד למפתחים: API, Webhooks ו-MCP (באנגלית)',
 '/about': 'אודות Formy',
 '/sitemap': 'מפת אתר',
 '/privacy-policy': 'מדיניות פרטיות',
 '/terms-conditions': 'תנאי שימוש',
 '/refund-policy': 'מדיניות החזרים',
 '/accessibility-statement': 'הצהרת נגישות',
 '/security-policy': 'מדיניות אבטחה ודיווח על חולשות',
 '/editorial-policy': 'מדיניות תוכן: מי כותב, איך ולמה',
 '/partners': 'תוכנית השותפים של Formy',
 '/partners/terms': 'תנאי תוכנית השותפים',
 '/authors/tomer-gal': 'תומר גל, כותב המדריכים וההשוואות',
}

// Hebrew labels for the type/industry catalogs live in meta.he.js keyed
// by slug; types.json/industries.json only carry the upstream English
// names. Fall back to the English `name` if no translation exists yet so
// we never render an empty entry.
const HE_TYPE_LABELS = templateMetaHe?.types || {}
const HE_INDUSTRY_LABELS = templateMetaHe?.industries || {}

// The company, author and policy pages: what a reader looks for about Formy
// rather than in it.
const COMPANY_PATHS = new Set([
 '/about',
 '/authors/tomer-gal',
 '/editorial-policy',
 '/partners',
 '/partners/terms',
 '/privacy-policy',
 '/terms-conditions',
 '/refund-policy',
 '/accessibility-statement',
 '/security-policy',
])

const isFeaturePage = (url) => url.startsWith('/features/')
const isToolPage = (url) => url.startsWith('/tools/')
const isCompanyPage = (url) => COMPANY_PATHS.has(url)
// Everything else is a hub: the home page, pricing and the indexes of each
// family. This page itself is not listed on itself.
const isHubPage = (url) => url !== '/sitemap' && !isFeaturePage(url) && !isToolPage(url) && !isCompanyPage(url)

function makeStaticEntries(belongs) {
 return STATIC_MARKETING_SITEMAP_ENTRIES
 .filter((entry) => belongs(entry.url))
 .map((entry) => ({
 url: entry.url,
 label: STATIC_LABELS[entry.url] || entry.url,
 }))
}

// A solution page the audit noindexed (NOINDEXED_MARKETING_PAGES) is out of
// /sitemap.xml, and out of this list too.
function makeSolutionEntries() {
 return solutionPages
 .map((p) => ({
 url: `/solutions/${p.slug}`,
 label: p.title || p.metaTitle || p.slug,
 }))
 .filter((entry) => !pathIsInSitemapExclude(entry.url))
 .sort((a, b) => a.label.localeCompare(b.label, 'he'))
}

function makeComparisonEntries() {
 return comparisonPages
 .map((p) => ({
 url: `/compare/${p.slug}`,
 label: `Formy מול ${p.competitor}`,
 }))
 .sort((a, b) => a.label.localeCompare(b.label, 'he'))
}

function makeBlogEntries() {
 return blogPosts
 .map((p) => ({
 url: `/blog/${p.slug}`,
 label: p.title || p.slug,
 }))
 .sort((a, b) => a.label.localeCompare(b.label, 'he'))
}

function makeVideoEntries() {
 return howToVideos.map((video) => ({ url: video.path, label: video.title }))
}

function makeGuideEntries() {
 return guides.map((guide) => ({ url: `/guides/${guide.slug}`, label: guide.title }))
}

// The developer docs are English; the HTML sitemap names each one in Hebrew.
function makeDeveloperEntries() {
 return developerDocs.map((doc) => ({ url: `/developers/${doc.slug}`, label: doc.sitemapLabel }))
}

function makeHelpEntries() {
 return helpArticles.map((article) => ({ url: `/help/${article.slug}`, label: article.title }))
}

// Published customer stories (data/customers/index.js), as client/sitemap.js emits them.
function makeCustomerStoryEntries() {
 return publishedCustomerStories().map((story) => ({ url: customerStoryPath(story.slug), label: `סיפור לקוח: ${story.customer.name}` }))
}

// One digest per month with entries, newest first, as client/sitemap.js emits them.
function makeChangelogEntries() {
 return changelogMonths().map((month) => ({
 url: monthPath(month.slug),
 label: `מה חדש ב-Formy ${hebrewMonthIn(month.slug)}`,
 }))
}

// Published data reports (data/reports/index.js), as client/sitemap.js emits them.
function makeReportEntries() {
 const reports = publishedReports().map((report) => ({
 url: reportPath(report.dataset.slug),
 label: reportShortTitle(report.dataset),
 }))
 return reports.length ? [{ url: REPORTS_PATH, label: 'כל דוחות הנתונים' }, ...reports] : reports
}

// The pruned hubs (PRUNED_TEMPLATE_TYPE_SLUGS, PRUNED_TEMPLATE_INDUSTRY_SLUGS)
// are noindexed and out of /sitemap.xml, and a redirected one is a hop; the
// contract's exclude list drops both here as it does there.
function makeTypeEntries() {
 return Object.values(templateTypes)
 .map((t) => ({
 url: `/templates/types/${t.slug}`,
 label: HE_TYPE_LABELS[t.slug]?.name || t.name || t.slug,
 }))
 .filter((entry) => !pathIsInSitemapExclude(entry.url))
 .sort((a, b) => a.label.localeCompare(b.label, 'he'))
}

function makeIndustryEntries() {
 return Object.values(templateIndustries)
 .map((t) => ({
 url: `/templates/industries/${t.slug}`,
 label: HE_INDUSTRY_LABELS[t.slug]?.name || t.name || t.slug,
 }))
 .filter((entry) => !pathIsInSitemapExclude(entry.url))
 .sort((a, b) => a.label.localeCompare(b.label, 'he'))
}

// Each template's own Hebrew name, from the card index. The entries travel in
// the payload, so the browser hydrates the list without loading the index.
const { data: templateEntries } = await useAsyncData(
 'html-sitemap-templates',
 () => loadTemplateCardIndex().then((index) => buildTemplateSitemapEntries({ templateContent: index.ownHe })),
 { default: () => [] },
)

// Every integration guide is bundled with the app, so the committed
// PUBLISHED_INTEGRATION_SLUGS is the whole list, the same one /sitemap.xml
// emits. Labels come from the Hebrew card titles shown on /integrations.
const integrationsList = PUBLISHED_INTEGRATION_SLUGS
 .map((slug) => {
 const meta = integrationMetaHe[slug] || {}
 return {
 url: `/integrations/${slug}`,
 label: meta.card_title || meta.h1 || slug,
 }
 })
 .sort((a, b) => a.label.localeCompare(b.label, 'he'))

// The hubs first, then each family; the long template list near the end,
// and the company and policy pages last, where a footer keeps them.
const sections = computed(() => [
 { id: 'main', title: 'דפים ראשיים', entries: makeStaticEntries(isHubPage) },
 { id: 'features', title: 'יכולות', entries: makeStaticEntries(isFeaturePage) },
 { id: 'solutions', title: 'פתרונות', entries: makeSolutionEntries() },
 { id: 'industries', title: 'תבניות לפי תחום', entries: makeIndustryEntries() },
 { id: 'types', title: 'תבניות לפי סוג', entries: makeTypeEntries() },
 { id: 'help', title: 'מרכז העזרה', entries: makeHelpEntries() },
 { id: 'guides', title: 'מדריכי תהליך', entries: makeGuideEntries() },
 { id: 'videos', title: 'סרטוני הדרכה', entries: makeVideoEntries() },
 { id: 'blog', title: 'בלוג', entries: makeBlogEntries() },
 { id: 'comparisons', title: 'השוואות', entries: makeComparisonEntries() },
 { id: 'customers', title: 'סיפורי לקוחות', entries: makeCustomerStoryEntries() },
 { id: 'tools', title: 'כלים ומחשבונים', entries: makeStaticEntries(isToolPage) },
 { id: 'integrations', title: 'אינטגרציות', entries: integrationsList },
 { id: 'developers', title: 'תיעוד למפתחים (באנגלית)', entries: makeDeveloperEntries() },
 { id: 'changelog', title: 'מה חדש לפי חודש', entries: makeChangelogEntries() },
 { id: 'reports', title: 'דוחות נתונים', entries: makeReportEntries() },
 { id: 'templates', title: 'תבניות טפסים', entries: templateEntries.value },
 { id: 'company', title: 'אודות, מדיניות ותנאים', entries: makeStaticEntries(isCompanyPage) },
].filter((s) => s.entries.length > 0))

const sectionNav = computed(() => sections.value.map((s) => ({
 id: s.id,
 title: s.title,
 count: s.entries.length,
})))

const totalCount = computed(() => sections.value.reduce((n, s) => n + s.entries.length, 0))

useOpnSeoMeta({
 title: 'מפת אתר Formy — כל הדפים, התבניות והאינטגרציות',
 description: () => `רשימה מלאה של כל ${totalCount.value} הדפים הציבוריים ב-Formy: יכולות, פתרונות, תבניות טפסים, מרכז העזרה, מדריכים, סרטונים, השוואות, כלים ואינטגרציות.`,
 breadcrumbs: () => [
 { name: 'מפת אתר', url: '/sitemap' },
 ],
})

useHead({
 script: [
 {
 type: 'application/ld+json',
 key: 'sitemap-page-jsonld',
 innerHTML: computed(() => JSON.stringify({
 '@context': 'https://schema.org',
 '@type': 'CollectionPage',
 '@id': `${canonicalUrl.value}#webpage`,
 url: canonicalUrl.value,
 name: 'מפת אתר Formy',
 inLanguage: 'he-IL',
 isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
 })),
 },
 ],
})
</script>
