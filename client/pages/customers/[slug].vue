<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-8 sm:px-6 sm:pb-14 sm:pt-12 lg:px-10">
      <div class="mx-auto max-w-4xl">
        <nav aria-label="פירורי לחם" class="text-sm text-ink-600">
          <ol class="flex flex-wrap items-center gap-x-2">
            <li><NuxtLink to="/" class="inline-flex min-h-11 items-center hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">{{ breadcrumbLabel }}</li>
          </ol>
        </nav>

        <p class="mt-3 text-sm font-semibold text-brand-700">
          סיפור לקוח
        </p>
        <h1 class="mt-2 text-balance text-3xl font-bold text-ink-950 sm:text-4xl lg:text-5xl lg:leading-tight">
          {{ story.story.title }}
        </h1>
        <p class="mt-5 max-w-3xl text-pretty text-base leading-8 text-ink-700 sm:text-lg" data-testid="customer-story-summary">
          {{ story.story.summary }}
        </p>

        <div class="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-600">
          <span class="inline-flex items-center gap-2" data-testid="customer-story-byline">
            <picture class="flex shrink-0">
              <source :srcset="publicAssetUrl(author.photo.avatarWebp)" type="image/webp">
              <img
                :src="publicAssetUrl(author.photo.avatarJpg)"
                alt=""
                width="24"
                height="24"
                class="h-6 w-6 rounded-full object-cover"
                decoding="async"
                fetchpriority="low"
              >
            </picture>
            <span>
              מאת
              <NuxtLink
                :to="author.path"
                rel="author"
                class="font-semibold text-ink-700 underline-offset-4 hover:text-brand-700 hover:underline"
              >{{ author.name }}</NuxtLink>, {{ author.role }}
            </span>
          </span>
          <span aria-hidden="true">•</span>
          <span>פורסם ב-<time :datetime="story.publishedAt">{{ formatStoryDay(story.publishedAt) }}</time></span>
          <template v-if="story.updatedAt">
            <span aria-hidden="true">•</span>
            <span>עודכן לאחרונה ב-<time :datetime="story.updatedAt">{{ formatStoryDay(story.updatedAt) }}</time></span>
          </template>
        </div>

        <div class="mt-8 flex flex-wrap items-center gap-5 rounded-2xl border border-ink-100 bg-white p-5" data-testid="customer-story-card">
          <img
            v-if="customer.logo"
            :src="publicAssetUrl(customer.logo.src)"
            :alt="customer.logo.alt"
            :width="customer.logo.width"
            :height="customer.logo.height"
            class="h-14 w-auto max-w-[10rem] object-contain"
            decoding="async"
          >
          <dl class="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
            <div>
              <dt class="text-ink-600">
                העסק
              </dt>
              <dd class="font-semibold text-ink-950">
                {{ customer.name }}
              </dd>
            </div>
            <div>
              <dt class="text-ink-600">
                תחום
              </dt>
              <dd class="font-semibold text-ink-950">
                {{ customer.field }}
              </dd>
            </div>
            <div v-if="customer.customerSince">
              <dt class="text-ink-600">
                משתמשים ב-Formy מאז
              </dt>
              <dd class="font-semibold text-ink-950">
                {{ formatStoryMonth(customer.customerSince) }}
              </dd>
            </div>
            <div v-if="customer.website">
              <dt class="text-ink-600">
                האתר שלהם
              </dt>
              <dd>
                <a
                  :href="customer.website"
                  rel="nofollow noopener"
                  dir="ltr"
                  class="font-semibold text-brand-700 underline-offset-4 hover:underline"
                >{{ websiteLabel }}</a>
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </section>

    <article class="px-5 py-10 sm:px-6 lg:px-10">
      <div class="mx-auto max-w-3xl">
        <section id="who" class="scroll-mt-24" aria-labelledby="who-heading">
          <h2 id="who-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            מי הם
          </h2>
          <p v-for="(paragraph, index) in customer.about" :key="`about-${index}`" class="mt-4 text-base leading-8 text-ink-700">
            {{ paragraph }}
          </p>
        </section>

        <section id="before" class="mt-12 scroll-mt-24" aria-labelledby="before-heading">
          <h2 id="before-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            איך זה עבד לפני
          </h2>
          <p v-for="(paragraph, index) in story.story.before" :key="`before-${index}`" class="mt-4 text-base leading-8 text-ink-700">
            {{ paragraph }}
          </p>
        </section>

        <section id="built" class="mt-12 scroll-mt-24" aria-labelledby="built-heading">
          <h2 id="built-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            מה בנו ב-Formy
          </h2>
          <p v-for="(paragraph, index) in story.story.built.text" :key="`built-${index}`" class="mt-4 text-base leading-8 text-ink-700">
            {{ paragraph }}
          </p>
          <div v-if="capabilities.length" class="mt-6 rounded-2xl border border-ink-100 bg-white p-5">
            <h3 class="text-base font-semibold text-ink-900">
              היכולות של Formy שהם משתמשים בהן
            </h3>
            <ul class="mt-3 space-y-2 text-base leading-7" data-testid="customer-story-capabilities">
              <li v-for="capability in capabilities" :key="capability.id">
                <NuxtLink
                  v-if="capability.owner"
                  :to="capability.owner.path"
                  class="text-brand-700 underline-offset-4 hover:underline"
                >{{ capability.name }}</NuxtLink>
                <span v-else>{{ capability.name }}</span>
              </li>
            </ul>
          </div>
          <div v-if="templates.length" class="mt-4 rounded-2xl border border-ink-100 bg-white p-5">
            <h3 class="text-base font-semibold text-ink-900">
              התבניות שמהן התחילו
            </h3>
            <ul class="mt-3 space-y-2 text-base leading-7" data-testid="customer-story-templates">
              <li v-for="template in templates" :key="template.slug">
                <NuxtLink :to="template.path" class="text-brand-700 underline-offset-4 hover:underline">
                  {{ template.name }}
                </NuxtLink>
              </li>
            </ul>
          </div>
        </section>

        <section id="after" class="mt-12 scroll-mt-24" aria-labelledby="after-heading">
          <h2 id="after-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            מה השתנה
          </h2>
          <p v-for="(paragraph, index) in story.story.after" :key="`after-${index}`" class="mt-4 text-base leading-8 text-ink-700">
            {{ paragraph }}
          </p>
          <div v-if="story.metrics.length" class="mt-6 overflow-x-auto rounded-2xl border border-ink-100" tabindex="0">
            <table class="w-full border-collapse text-start text-sm" data-testid="customer-story-metrics">
              <caption class="p-3 text-start text-sm font-semibold text-ink-900">
                המספרים כפי שמסר העסק
              </caption>
              <thead>
                <tr class="bg-surface-sunken/70 text-ink-600">
                  <th scope="col" class="p-3 text-start font-semibold">
                    מה נמדד
                  </th>
                  <th scope="col" class="p-3 text-start font-semibold">
                    הנתון
                  </th>
                  <th scope="col" class="p-3 text-start font-semibold">
                    תקופה
                  </th>
                  <th scope="col" class="p-3 text-start font-semibold">
                    איך העסק מדד
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="metric in story.metrics" :key="metric.label" class="border-t border-ink-100 align-top text-ink-700">
                  <th scope="row" class="p-3 text-start font-semibold text-ink-900">
                    {{ metric.label }}
                  </th>
                  <td class="p-3 tabular-nums">
                    {{ metric.value }}
                  </td>
                  <td class="p-3">
                    {{ metric.period }}
                  </td>
                  <td class="p-3">
                    {{ metric.source }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section v-if="story.quote" id="quote" class="mt-12 scroll-mt-24" aria-labelledby="quote-heading">
          <h2 id="quote-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
            במילים שלהם
          </h2>
          <figure class="mt-5 rounded-2xl border border-ink-100 bg-white p-6">
            <blockquote class="text-lg leading-8 text-ink-900" data-testid="customer-story-quote">
              <p>“{{ story.quote.text }}”</p>
            </blockquote>
            <figcaption class="mt-3 text-sm text-ink-600">
              {{ story.quote.by.name }}, {{ story.quote.by.role }}, {{ customer.name }}
            </figcaption>
          </figure>
        </section>

        <section id="how-written" class="mt-12 scroll-mt-24 rounded-2xl border border-ink-100 bg-surface-sunken/60 p-6" aria-labelledby="how-written-heading" data-testid="customer-story-disclosure">
          <h2 id="how-written-heading" class="text-xl font-bold text-ink-950">
            איך נכתב הסיפור הזה
          </h2>
          <ul class="mt-4 list-disc space-y-2 ps-6 text-base leading-7 text-ink-700">
            <li>
              הסיפור מבוסס על ראיון עם {{ customer.name }} {{ INTERVIEW_METHOD_LABELS[story.interview.method] }}, ב-<time :datetime="story.interview.on">{{ formatStoryDay(story.interview.on) }}</time>.
              העובדות והמספרים הם של העסק, במילים שלו.
            </li>
            <li>
              {{ story.consent.grantedBy.name }}, {{ story.consent.grantedBy.role }}, אישר/ה בכתב את הנוסח שמופיע כאן ב-<time :datetime="story.consent.textApprovedOn">{{ formatStoryDay(story.consent.textApprovedOn) }}</time>,
              ואת פרסום {{ allowedParts }}.
            </li>
            <li>
              העסק לא קיבל תשלום, הנחה או כל טובת הנאה אחרת בעבור הסיפור, ולא הובטחו לו כאלה.
            </li>
            <li v-if="story.disclosure.relationship" data-testid="customer-story-relationship">
              קשר נוסף ל-Formy, מעבר להיותם לקוחות: {{ story.disclosure.relationship }}
            </li>
            <li>
              התוצאות כאן הן של העסק הזה. אצל עסק אחר הן תלויות בתהליך, בטפסים ובאנשים, ואינן הבטחה.
            </li>
            <li>
              מצאתם טעות? כתבו ל-<a href="mailto:support@formy.co.il" class="text-brand-700 underline-offset-4 hover:underline">support@formy.co.il</a>.
              איך אנחנו כותבים: <NuxtLink to="/editorial-policy" class="text-brand-700 underline-offset-4 hover:underline">מדיניות התוכן</NuxtLink>.
            </li>
          </ul>
        </section>

        <section class="mt-12 rounded-2xl border border-brand-100 bg-brand-50/40 p-6" aria-labelledby="cta-heading">
          <h2 id="cta-heading" class="text-xl font-bold text-ink-950">
            לבנות תהליך דומה בעסק שלכם
          </h2>
          <p class="mt-3 text-base leading-7 text-ink-700">
            {{ ctaLead }}
          </p>
          <NuxtLink
            :to="cta.to"
            class="mt-5 inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            {{ cta.label }}
          </NuxtLink>
        </section>

        <ContentProvenanceNote byline class="mt-10 text-ink-600" :last-verified="story.provenance.lastVerified" />
      </div>
    </article>
  </div>
</template>

<script setup>
// A customer story (SEO + GEO plan item #40): /customers/<slug>, rendered only
// from a committed entry in data/customers/index.js that passes every rule in
// lib/customers/customer-story.js: the business's signed consent, a scope for
// each part shown (name, logo, quote, metrics), and its written approval of
// this exact text. Any other slug is a 404, so no story page exists until a
// real business has approved one (docs/customers/README.md).
//
// Structured data describes only what the page shows: an Article about the
// business. Never Review, AggregateRating or rating markup: a story on our own
// site is not an independent review (Google's review-snippet guidelines).
import { computed } from 'vue'
import { getAuthor, authorPersonJsonLd } from '~/data/authors.js'
import { getCustomerStory } from '~/data/customers/index.js'
import { CAPABILITY_ROWS } from '~/data/seo/capability-directory.js'
import {
  INTERVIEW_METHOD_LABELS,
  customerStoryPath,
  customerStoryRef,
  formatStoryDay,
  formatStoryMonth,
} from '~/lib/customers/customer-story.js'
import { resolveOwner } from '~/lib/seo/capability-directory.js'
import { loadTemplateCardIndex } from '~/lib/templates/template-card-index.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()

const slug = String(Array.isArray(route.params.slug) ? route.params.slug[0] : route.params.slug || '')
const story = getCustomerStory(slug)

if (!story) {
  throw createError({ statusCode: 404, message: 'הסיפור לא נמצא' })
}

const customer = story.customer
const author = getAuthor(story.provenance.author)
const breadcrumbLabel = `סיפור לקוח: ${customer.name}`
const websiteLabel = customer.website ? customer.website.replace(/^https:\/\//, '').replace(/\/$/, '') : ''

// "שם העסק, הלוגו, ציטוט ומספרים": what the business allowed, in its words.
const SCOPE_WORDS = { name: 'שם העסק', logo: 'הלוגו', quote: 'הציטוט', metrics: 'המספרים' }
const allowedParts = (() => {
  const parts = Object.entries(SCOPE_WORDS).filter(([key]) => story.consent.scope[key]).map(([, words]) => words)
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ו${parts.at(-1)}` : parts[0]
})()

const capabilityRows = new Map(CAPABILITY_ROWS.map((row) => [row.id, row]))
const capabilities = story.story.built.capabilities
  .map((id) => capabilityRows.get(id))
  .filter(Boolean)
  .map((row) => ({ id: row.id, name: row.name, owner: resolveOwner(row.owners) }))

const templateSlugs = story.story.built.templates ?? []
const { data: templateNames } = await useAsyncData(
  `customer-story-templates-${slug}`,
  () => (templateSlugs.length
    ? loadTemplateCardIndex().then((index) => Object.fromEntries(templateSlugs.map((templateSlug) => [templateSlug, index.ownHe?.[templateSlug]?.name || null])))
    : Promise.resolve({})),
  { default: () => ({}) },
)
const templates = computed(() => templateSlugs.map((templateSlug) => ({
  slug: templateSlug,
  path: `/templates/${templateSlug}`,
  name: templateNames.value?.[templateSlug] || templateSlug,
})))

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
const ctaTemplate = templateSlugs[0] ?? null
const ctaLead = ctaTemplate
  ? `${customer.name} התחילו מתבנית של Formy. אפשר לפתוח אותה, להתאים לעסק שלכם ולשלוח.`
  : 'אפשר לפתוח חשבון ב-Formy, לבנות טופס ולשלוח אותו ללקוחות שלכם.'
const cta = computed(() => {
  const query = { ref: customerStoryRef(story.slug), ...(ctaTemplate ? { template: ctaTemplate } : {}) }
  if (shouldGoDashboard.value) return { to: { name: 'forms-create', query }, label: ctaTemplate ? 'פתיחת התבנית' : 'יצירת טופס חדש' }
  if (isSelfHosted.value) return { to: { name: 'login', query }, label: 'כניסה ל-Formy' }
  return { to: { name: 'register', query }, label: ctaTemplate ? 'פתיחת חשבון בחינם והתחלה מהתבנית' : 'פתיחת חשבון בחינם' }
})

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => `${seoOrigin.value}${customerStoryPath(story.slug)}`)
const seoTitle = computed(() => `${story.story.title} | ${appName.value}`)
const seoDescription = story.story.description
const modified = story.updatedAt || story.publishedAt

const articleJsonLd = computed(() => ({
  '@type': 'Article',
  '@id': `${canonicalUrl.value}#article`,
  headline: story.story.title,
  description: seoDescription,
  inLanguage: 'he-IL',
  url: canonicalUrl.value,
  datePublished: story.publishedAt,
  dateModified: modified,
  author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }),
  publisher: { '@id': `${seoOrigin.value}/#organization` },
  isPartOf: { '@id': `${seoOrigin.value}/#website` },
  mainEntityOfPage: canonicalUrl.value,
  about: {
    '@type': 'Organization',
    name: customer.name,
    ...(customer.website ? { url: customer.website } : {}),
    ...(customer.logo ? { logo: `${seoOrigin.value}${customer.logo.src}` } : {}),
  },
}))

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'article',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  articlePublishedTime: story.publishedAt,
  articleModifiedTime: modified,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: breadcrumbLabel, url: customerStoryPath(story.slug) },
  ],
  extraJsonLd: [articleJsonLd],
})
</script>
