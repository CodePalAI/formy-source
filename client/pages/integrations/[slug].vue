<template>
  <div class="relative">
    <div
      v-if="bodyComponent"
      class="w-full flex justify-center"
      :dir="direction"
      lang="he-IL"
    >
      <div
        class="w-full md:max-w-3xl md:mx-auto px-4 pt-8 md:pt-16 pb-10"
        dir="rtl"
        lang="he"
      >
        <p class="mb-4 text-sm">
          <UButton
            :to="{ name: 'integrations' }"
            variant="ghost"
            color="neutral"
            class="mb-4"
            :icon="backIcon"
          >
            אינטגרציות נוספות
          </UButton>
        </p>
        <h1 class="mb-2 text-balance text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl">
          <template
            v-for="(part, index) in integrationH1Parts"
            :key="index"
          >
            <span
              v-if="part.keep"
              class="whitespace-nowrap"
            >{{ part.text }}</span>
            <template v-else>{{ part.text }}</template>
          </template>
        </h1>
        <p
          class="mb-2 flex items-center gap-2 text-sm text-ink-500"
          data-testid="integration-byline"
        >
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
              class="font-semibold text-ink-700 underline decoration-ink-300 underline-offset-4 hover:text-brand-700"
            >{{ author.name }}</NuxtLink>, {{ author.role }}
          </span>
        </p>
        <ContentProvenanceNote
          :last-verified="guideProvenance?.lastVerified ?? null"
          :author="author.id"
          class="mb-6 text-ink-500"
        />
        <component :is="bodyComponent" />
        <p class="mt-6 text-sm">
          <NuxtLink
            :to="{ name: 'integrations' }"
            class="inline-flex items-center gap-1 font-medium text-brand-600 transition-colors hover:text-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 rounded"
          >
            גלו את שאר האינטגרציות שלנו
          </NuxtLink>
        </p>
      </div>
    </div>
    <div
      v-else
      class="mx-auto w-full max-w-3xl px-4 pt-12 pb-16 text-center md:pt-20"
    >
      <div class="pointer-events-none absolute inset-x-0 top-0 -z-10 h-72 bg-brand-gradient opacity-[0.05] blur-3xl" aria-hidden="true" />
      <div class="mx-auto mb-6 inline-flex items-center justify-center rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700 ring-1 ring-inset ring-brand-200">
        404
      </div>
      <h1 class="text-balance text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl">
        העמוד לא נמצא
      </h1>
      <p class="mx-auto mt-3 max-w-md text-pretty text-base leading-relaxed text-ink-500">
        ייתכן שהאינטגרציה שחיפשתם הוסרה או שהקישור שגוי.
      </p>
      <UButton
        :to="{ name: 'index' }"
        class="mt-6"
        size="lg"
        label="חזרה לדף הבית"
      />
    </div>
  </div>
</template>

<script setup>
import DiscordIntegrationBody from '~/components/pages/integrations/DiscordIntegrationBody.vue'
import EmailConfirmationIntegrationBody from '~/components/pages/integrations/EmailConfirmationIntegrationBody.vue'
import GoogleSheetsIntegrationBody from '~/components/pages/integrations/GoogleSheetsIntegrationBody.vue'
import MakeIntegrationBody from '~/components/pages/integrations/MakeIntegrationBody.vue'
import MondayIntegrationBody from '~/components/pages/integrations/MondayIntegrationBody.vue'
import SlackIntegrationBody from '~/components/pages/integrations/SlackIntegrationBody.vue'
import StripePaymentIntegrationBody from '~/components/pages/integrations/StripePaymentIntegrationBody.vue'
import TelegramIntegrationBody from '~/components/pages/integrations/TelegramIntegrationBody.vue'
import WebhookIntegrationBody from '~/components/pages/integrations/WebhookIntegrationBody.vue'
import ZapierIntegrationBody from '~/components/pages/integrations/ZapierIntegrationBody.vue'
import integrationMetaHe from '~/data/integrations/meta.he.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { INTEGRATION_GUIDE_PROVENANCE } from '~/data/seo/integration-guide-provenance.js'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import { getIntegrationFaqs } from '~/data/seo/integration-faqs.js'
import { OG_CARD_HEIGHT, OG_CARD_WIDTH, ogCardPath } from '~/data/seo/og-cards.js'
import { splitHebrewPrefixedLatin, stripBidiMarks } from '~/lib/bidi.js'
import { normalizeIntegrationSlug } from '~/lib/integrations/catalog.js'
import { sitemapEntryDay } from '~/lib/seo/page-dates.js'

// The named author of every integration guide: the byline under the H1 and the
// TechArticle `author` (data/authors.js).
const author = TOMER_GAL
const publicAssetUrl = usePublicAssetUrl()
const { direction, isRtl } = useAppDirection()
const backIcon = computed(() => isRtl.value ? 'i-heroicons-arrow-right' : 'i-heroicons-arrow-left')

// Slug → Hebrew article body. Every guide ships in the bundle: the body is one
// of these components and the heading and SEO copy come from meta.he.js, so the
// page renders without fetching anything. A slug missing from either is not a
// page and answers 404. The page-level header, breadcrumb, footer and SEO
// metadata are owned by this file. The card order lives in
// lib/integrations/catalog.js. An `unlisted` guide renders here too, marked
// `noindex, follow`, with no card and no sitemap entry.
const integrationBodies = {
  'how-to-add-a-payment-field-and-start-accepting-payments-with-stripe': StripePaymentIntegrationBody,
  'how-to-enable-discord-notifications-for-your-form': DiscordIntegrationBody,
  'how-to-integrate-google-sheets-with-your-form': GoogleSheetsIntegrationBody,
  'how-to-enable-slack-notifications-on-your-form': SlackIntegrationBody,
  'how-to-receive-form-submissions-in-telegram': TelegramIntegrationBody,
  'how-to-trigger-a-webhook-on-a-new-form-submission': WebhookIntegrationBody,
  'how-to-connect-your-form-with-zapier': ZapierIntegrationBody,
  'how-to-connect-your-form-with-make': MakeIntegrationBody,
  'how-to-send-an-email-submission-confirmation-to-form-respondents': EmailConfirmationIntegrationBody,
  'how-to-connect-your-form-with-monday': MondayIntegrationBody,
}
const route = useRoute()
const routeSlugKey = computed(() => normalizeIntegrationSlug(route.params.slug))
const integrationOverride = computed(() => integrationMetaHe[routeSlugKey.value] || null)
// The guide's provenance record (data/seo/integration-guide-provenance.js): its
// check date prints in the "how this page was made" note under the byline.
const guideProvenance = computed(() => INTEGRATION_GUIDE_PROVENANCE[`/integrations/${routeSlugKey.value}`] || null)
const bodyComponent = computed(() => (integrationOverride.value && integrationBodies[routeSlugKey.value]) || null)
const runtimeConfig = useRuntimeConfig()
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => {
  const cleanSlug = routeSlugKey.value
  if (!cleanSlug) return seoOrigin.value ? `${seoOrigin.value}/integrations` : '/integrations'
  return seoOrigin.value ? `${seoOrigin.value}/integrations/${cleanSlug}` : `/integrations/${cleanSlug}`
})

const responseStatus = computed(() => (bodyComponent.value ? 200 : 404))
const isIntegrationNotFound = computed(() => responseStatus.value === 404)

// Hebrew SEO + H1 for the published guides. See
// client/data/integrations/meta.he.js for the length budget.
const integrationH1 = computed(() => integrationOverride.value?.h1 || '')
// A Hebrew prefix stays on the line of the Latin word it is attached to:
// "ל-" stranded at the end of a heading line reads as a typo.
const integrationH1Parts = computed(() => splitHebrewPrefixedLatin(integrationH1.value))
const integrationDescription = computed(() =>
  integrationOverride.value?.description
  ?? 'מדריך מהיר לחיבור Formy לכלים שאתם אוהבים - בלי קוד, בלחיצה אחת.',
)
const integrationSeoTitle = computed(() => integrationOverride.value?.meta_title || 'שילוב Formy')
// A branded share card, when meta.he.js names one; otherwise the site default.
const integrationOgImage = computed(() => {
  const card = integrationOverride.value?.og_card
  return card && !isIntegrationNotFound.value ? ogCardPath(card) : null
})

if (import.meta.server && isIntegrationNotFound.value) {
  const event = useRequestEvent()
  if (event) {
    setResponseStatus(event, 404, 'Integration Not Found')
  }
}

defineRouteRules({
  swr: 3600
})
definePageMeta({
  stickyNavbar: true,
  middleware: ['root-redirect','self-hosted']
})

useOpnSeoMeta({
  canonical: canonicalUrl,
  title: () => (isIntegrationNotFound.value ? 'שילוב Formy' : integrationSeoTitle.value),
  description: () => integrationDescription.value,
  // An `unlisted` article (meta.he.js) is reviewable at its URL but kept out
  // of the index until it is ready to be listed; `follow` keeps its links
  // crawlable meanwhile.
  robots: () => {
    if (isIntegrationNotFound.value) return 'noindex, nofollow'
    return integrationOverride.value?.unlisted ? 'noindex, follow' : null
  },
  ogImage: () => integrationOgImage.value,
  ogImageAlt: () => (integrationOgImage.value ? integrationH1.value : null),
  ogImageWidth: () => (integrationOgImage.value ? OG_CARD_WIDTH : null),
  ogImageHeight: () => (integrationOgImage.value ? OG_CARD_HEIGHT : null),
  // Phase 5c: BreadcrumbList JSON-LD so the integration detail surfaces a
  // crawlable trail (Integrations → <integration name>) in addition to
  // the TechArticle entity below.
  breadcrumbs: () => {
    const title = integrationH1.value
    if (isIntegrationNotFound.value || !title) return []
    return [
      { name: 'בית', url: '/' },
      { name: 'אינטגרציות', url: '/integrations' },
      { name: title, url: `/integrations/${routeSlugKey.value}` },
    ]
  },
})

const integrationArticleJsonLd = computed(() => {
  const title = integrationH1.value
  if (isIntegrationNotFound.value || !title) return ''
  // Optional per-article extras from meta.he.js: publication dates and the
  // third-party products an article is about, so answer engines can tie the
  // article to those entities rather than guess from the prose.
  const extras = integrationOverride.value?.schema || {}
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    '@id': `${canonicalUrl.value}#article`,
    headline: title,
    description: integrationDescription.value,
    inLanguage: 'he-IL',
    mainEntityOfPage: canonicalUrl.value,
    isPartOf: seoOrigin.value ? { '@id': `${seoOrigin.value}/#website` } : undefined,
    datePublished: extras.datePublished,
    // Without a declared date, the sitemap's own lastmod for this guide.
    dateModified: extras.dateModified ?? sitemapEntryDay(`/integrations/${routeSlugKey.value}`) ?? undefined,
    about: extras.about,
    mentions: extras.mentions,
    author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }),
    publisher: seoOrigin.value
      ? { '@id': `${seoOrigin.value}/#organization` }
      : { '@type': 'Organization', name: appName.value },
  })
})

// The curated Hebrew bodies render their FAQ as static <dl> markup, so the
// question/answer strings live in data/seo/integration-faqs.js and are pinned to
// that markup by test/unit/integration-faq-schema-contract.test.ts. Only emit
// FAQPage for slugs whose answers are actually on the page.
const integrationFaqJsonLd = computed(() => {
  if (isIntegrationNotFound.value) return ''
  const faqs = getIntegrationFaqs(routeSlugKey.value)
  if (!faqs.length) return ''
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${canonicalUrl.value}#faq`,
    inLanguage: 'he-IL',
    ...(seoOrigin.value ? { isPartOf: { '@id': `${seoOrigin.value}/#website` } } : {}),
    // The answers keep their bidi marks on screen; structured data gets none.
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: stripBidiMarks(faq.question),
      acceptedAnswer: {
        '@type': 'Answer',
        text: stripBidiMarks(faq.answer),
      },
    })),
  })
})

useHead({
  // Entries are filtered on innerHTML so a block with nothing to say is dropped
  // rather than emitted as an empty application/ld+json script tag, which
  // structured-data parsers report as a syntax error.
  script: computed(() => [
    { key: 'integration-detail-jsonld', innerHTML: integrationArticleJsonLd.value },
    { key: 'integration-faq-jsonld', innerHTML: integrationFaqJsonLd.value },
  ].filter((entry) => entry.innerHTML).map((entry) => ({
    type: 'application/ld+json',
    ...entry,
  }))),
})

</script>

<style scoped>
.integration-article {
  direction: rtl;
  text-align: start;
}
</style>
