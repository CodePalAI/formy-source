<template>
  <div
    dir="rtl"
    class="min-h-full bg-surface text-ink-800"
  >
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-8 sm:px-6 sm:pb-14 sm:pt-12 lg:px-10">
      <div class="mx-auto max-w-5xl">
        <nav
          aria-label="פירורי לחם"
          class="text-sm text-ink-600"
        >
          <ol class="flex flex-wrap items-center gap-x-2">
            <li>
              <NuxtLink
                to="/"
                class="inline-flex min-h-11 items-center hover:text-brand-700"
              >
                בית
              </NuxtLink>
            </li>
            <li aria-hidden="true">
              /
            </li>
            <li
              aria-current="page"
              class="font-semibold text-ink-700"
            >
              {{ GUIDES_HUB_NAME }}
            </li>
          </ol>
        </nav>
        <h1 class="mt-3 text-balance text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl">
          מדריכי תהליך: עבודה מקצה לקצה ב-Formy
        </h1>
        <p
          class="mt-4 max-w-3xl text-pretty text-base leading-8 text-ink-700 sm:text-lg"
          data-testid="guides-answer"
        >
          כל מדריך כאן מלווה תהליך עסקי שלם, ולא יכולת אחת: אילו טפסים צריך, באיזה סדר, מי פועל בכל שלב, מה נשמר איפה, כמה זה עולה בכל מסלול ומה Formy לא עושה בתהליך. השלבים כתובים בשמות הכפתורים כפי שהם במסך, עם צילומי מסך אמיתיים, והמדריכים נבדקו מול המוצר ב-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>.
        </p>
        <div class="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-600">
          <span
            class="inline-flex items-center gap-2"
            data-testid="guides-byline"
          >
            <picture class="flex shrink-0">
              <source
                :srcset="publicAssetUrl(author.photo.avatarWebp)"
                type="image/webp"
              >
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
                class="font-semibold text-ink-800 underline-offset-4 hover:text-brand-700 hover:underline"
              >{{ author.name }}</NuxtLink>, {{ author.role }}
            </span>
          </span>
          <span aria-hidden="true">•</span>
          <span>פורסם ב-<time :datetime="GUIDES_PUBLISHED_AT">{{ publishedLabel }}</time></span>
        </div>
        <ContentProvenanceNote
          :last-verified="GUIDES_VERIFIED_AT"
          author="tomer-gal"
          class="mt-3 text-ink-500"
        />
      </div>
    </section>

    <section
      class="px-5 py-10 sm:px-6 sm:py-12 lg:px-10"
      aria-labelledby="guides-list-heading"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          id="guides-list-heading"
          class="text-2xl font-bold text-ink-950"
        >
          המדריכים
        </h2>
        <ul class="mt-6 grid gap-4 md:grid-cols-2">
          <li
            v-for="guide in guides"
            :key="guide.slug"
            class="flex flex-col rounded-xl border border-ink-200 bg-white p-6 shadow-sm"
          >
            <p class="text-xs font-semibold text-brand-700">
              {{ guide.eyebrow }}
            </p>
            <h3 class="mt-2 text-lg font-bold leading-7 text-ink-950">
              <NuxtLink
                :to="guidePath(guide.slug)"
                class="hover:text-brand-700 hover:underline"
              >
                {{ guide.title }}
              </NuxtLink>
            </h3>
            <p class="mt-3 flex-1 text-sm leading-6 text-ink-700">
              {{ guide.summary }}
            </p>
            <p class="mt-3 text-xs leading-5 text-ink-500">
              למי: {{ guide.reader }}
            </p>
            <NuxtLink
              :to="guidePath(guide.slug)"
              class="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
            >
              למדריך {{ guide.breadcrumb }}
            </NuxtLink>
          </li>
        </ul>
      </div>
    </section>

    <section
      class="border-t border-ink-100 bg-white px-5 py-10 sm:px-6 sm:py-12 lg:px-10"
      aria-labelledby="guides-how-heading"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          id="guides-how-heading"
          class="text-2xl font-bold text-ink-950"
        >
          מה יש בכל מדריך
        </h2>
        <ul class="mt-5 grid gap-x-8 gap-y-3 leading-7 text-ink-700 sm:grid-cols-2">
          <li
            v-for="item in howItems"
            :key="item.title"
          >
            <span class="font-semibold text-ink-900">{{ item.title }}.</span>
            {{ item.text }}
          </li>
        </ul>
        <p class="mt-8 max-w-3xl leading-7 text-ink-700">
          מחפשים פעולה אחת במסך, ולא תהליך שלם? המדריכים הקצרים נמצאים ב<NuxtLink
            to="/help"
            class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >מרכז העזרה</NuxtLink>. מה כל יכולת עושה ולמי היא מתאימה, ב<NuxtLink
            to="/features"
            class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >רשימת היכולות של Formy</NuxtLink>, ותבניות לפי ענף ב<NuxtLink
            to="/solutions"
            class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
          >עמודי הפתרונות</NuxtLink>.
        </p>
      </div>
    </section>

    <section
      class="px-5 py-12 sm:px-6 lg:px-10"
      aria-labelledby="guides-cta-heading"
    >
      <div class="mx-auto max-w-3xl rounded-lg border border-ink-100 bg-white px-6 py-8 text-center shadow-sm">
        <h2
          id="guides-cta-heading"
          class="text-xl font-bold text-ink-950"
        >
          {{ shouldGoDashboard ? 'ממשיכים ב-Formy' : 'מתחילים בחינם' }}
        </h2>
        <p class="mx-auto mt-2 max-w-xl text-sm leading-6 text-ink-600">
          {{ shouldGoDashboard ? 'הטפסים שלכם מחכים במסך הטפסים.' : 'טפסים ותגובות בלי חתימה לא מוגבלים גם במסלול החינמי, ויש בו 5 מסמכים חתומים בחודש.' }}
        </p>
        <NuxtLink
          :to="cta.to"
          class="mt-5 inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
        >
          {{ cta.label }}
        </NuxtLink>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import {
  GUIDES_HUB_NAME,
  GUIDES_PATH,
  GUIDES_PUBLISHED_AT,
  GUIDES_VERIFIED_AT,
  guidePath,
  guides,
} from '~/data/guides/catalog.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { hebrewDateLabel } from '~/lib/seo/content-provenance-note.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${GUIDES_PATH}` : GUIDES_PATH))
const author = TOMER_GAL
const verifiedAt = GUIDES_VERIFIED_AT
const verifiedLabel = hebrewDateLabel(GUIDES_VERIFIED_AT)
const publishedLabel = hebrewDateLabel(GUIDES_PUBLISHED_AT)

const howItems = [
  { title: 'התהליך במבט אחד', text: 'טבלה של כל השלבים: מי פועל, מה קורה ב-Formy ובאיזה מסלול.' },
  { title: 'ההקשר הישראלי', text: 'מה החוק ורשויות המדינה מבקשים בתהליך, עם קישור למקור הרשמי ולתאריך שבו נקרא.' },
  { title: 'שלב אחר שלב', text: 'בשמות הכפתורים במסך, עם צילומי מסך אמיתיים וקישור למדריך המלא במרכז העזרה.' },
  { title: 'מה נשמר איפה', text: 'מה נשאר ב-Formy, מה עובר ל-Google Drive, ל-Morning או למייל, ומה לא עובר.' },
  { title: 'מסלולים ועלות', text: 'טבלה שמחושבת ממטריצת המסלולים של Formy, עם מה שנספר במכסה ומה לא.' },
  { title: 'מה התהליך לא עושה', text: 'הגבולות, בלי ניסוחים מעורפלים: מה צריך לעשות במערכת אחרת או בעצמכם.' },
]

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
const cta = computed(() => {
  if (shouldGoDashboard.value) return { to: { name: 'home' }, label: 'מעבר לטפסים שלי' }
  if (isSelfHosted.value) return { to: { name: 'login', query: { ref: 'guides' } }, label: 'כניסה ל-Formy' }
  return { to: { name: 'register', query: { ref: 'guides' } }, label: 'פתיחת חשבון בחינם' }
})

const seoTitle = 'מדריכי תהליך: קליטת עובד, שכירות והצעות מחיר | Formy'
const seoDescription = 'מדריכי תהליך של Formy: ארבעה תהליכים עסקיים מקצה לקצה, שלב אחר שלב. קליטת עובד חדש, השכרת דירה, מהצעת מחיר לחשבונית ודוח ביקורת בשטח, עם המסלולים והמגבלות.'

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  canonical: canonicalUrl,
  ogLocale: 'he_IL',
  ogImage: '/img/social-preview.jpg',
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: GUIDES_HUB_NAME, url: GUIDES_PATH },
  ],
  extraJsonLd: computed(() => [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      '@id': `${canonicalUrl.value}#collection`,
      url: canonicalUrl.value,
      name: GUIDES_HUB_NAME,
      description: seoDescription,
      inLanguage: 'he-IL',
      datePublished: GUIDES_PUBLISHED_AT,
      author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }),
      ...(seoOrigin.value
        ? {
            isPartOf: { '@id': `${seoOrigin.value}/#website` },
            publisher: { '@id': `${seoOrigin.value}/#organization` },
          }
        : {}),
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: guides.length,
        itemListElement: guides.map((guide, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: guide.title,
          url: seoOrigin.value ? `${seoOrigin.value}${guidePath(guide.slug)}` : guidePath(guide.slug),
        })),
      },
    },
  ]),
})
</script>
