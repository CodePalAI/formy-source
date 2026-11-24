<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-8 sm:px-6 sm:pb-14 sm:pt-12 lg:px-10">
      <div class="mx-auto max-w-4xl">
        <nav aria-label="פירורי לחם" class="text-sm text-ink-600">
          <ol class="flex flex-wrap items-center gap-x-2">
            <li><NuxtLink to="/" class="inline-flex min-h-11 items-center hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li><NuxtLink to="/changelog" class="inline-flex min-h-11 items-center hover:text-brand-700">מה חדש</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">{{ monthTitle }}</li>
          </ol>
        </nav>

        <h1 class="mt-3 text-balance text-3xl font-bold text-ink-950 sm:text-4xl lg:text-5xl lg:leading-tight">
          {{ heading }}
        </h1>
        <p class="mt-5 max-w-3xl text-pretty text-base leading-8 text-ink-700 sm:text-lg">
          {{ month.summary }}
        </p>

        <div class="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-600">
          <span class="inline-flex items-center gap-2" data-testid="changelog-byline">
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
          <span>פורסם ב-<time :datetime="month.publishedAt">{{ publishedLabel }}</time></span>
          <template v-if="month.updatedAt !== month.publishedAt">
            <span aria-hidden="true">•</span>
            <span>עודכן לאחרונה ב-<time :datetime="month.updatedAt">{{ updatedLabel }}</time></span>
          </template>
          <span aria-hidden="true">•</span>
          <span>{{ countLabel }}</span>
        </div>
        <p v-if="backfillNote" class="mt-4 max-w-3xl rounded-lg bg-white/80 px-4 py-3 text-sm leading-6 text-ink-700 ring-1 ring-ink-100">
          {{ backfillNote }}
        </p>
      </div>
    </section>

    <div class="mx-auto max-w-4xl px-5 py-10 sm:px-6 sm:py-14 lg:px-10">
      <nav aria-labelledby="month-contents-heading" class="rounded-2xl border border-ink-100 bg-surface-muted p-5 sm:p-6">
        <h2 id="month-contents-heading" class="text-lg font-bold text-ink-950">
          העדכונים {{ monthIn }}
        </h2>
        <ol class="mt-3 space-y-1.5">
          <li v-for="entry in entries" :key="entry.id" class="flex flex-wrap gap-x-3 text-base leading-7">
            <time :datetime="entry.date" class="w-28 shrink-0 text-sm leading-7 text-ink-600">{{ entry.dateLabel }}</time>
            <a :href="`#${entry.id}`" class="font-medium text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800">{{ entry.title }}</a>
          </li>
        </ol>
      </nav>

      <div class="mt-10 space-y-8">
        <ChangelogEntry v-for="entry in entries" :key="entry.id" :entry="entry" heading-level="h2" />
      </div>

      <nav aria-label="חודשים נוספים ביומן השינויים" class="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-ink-100 pt-8 text-base">
        <NuxtLink
          v-if="neighbours.older"
          :to="monthPath(neighbours.older.slug)"
          class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800"
        >
          החודש הקודם: {{ hebrewMonth(neighbours.older.slug) }}
        </NuxtLink>
        <NuxtLink
          to="/changelog"
          class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800"
        >
          כל העדכונים לפי חודש
        </NuxtLink>
        <NuxtLink
          v-if="neighbours.newer"
          :to="monthPath(neighbours.newer.slug)"
          class="inline-flex min-h-11 items-center font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800"
        >
          החודש הבא: {{ hebrewMonth(neighbours.newer.slug) }}
        </NuxtLink>
      </nav>

      <ChangelogMethod class="mt-12" :last-verified="lastVerified" />
    </div>

    <section class="bg-ink-950 px-5 py-12 text-white sm:px-6 lg:px-10" aria-labelledby="changelog-month-cta-heading">
      <div class="mx-auto flex max-w-4xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div class="max-w-2xl">
          <h2 id="changelog-month-cta-heading" class="text-2xl font-bold text-white">
            לנסות את זה על טופס שלכם
          </h2>
          <p class="mt-2 text-base leading-7 text-white/75">
            מתחילים מתבנית, מטופס ריק או מתיאור קצר בעברית. במסלול החינמי אין מכסת תגובות לטפסים בלי חתימה.
          </p>
        </div>
        <NuxtLink
          :to="primaryCta.to"
          class="inline-flex min-h-12 shrink-0 items-center justify-center rounded-lg bg-white px-6 py-3 text-base font-bold text-ink-950 t-fast hover:bg-brand-50 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950"
        >
          {{ primaryCta.label }}
        </NuxtLink>
      </div>
    </section>
  </div>
</template>

<script setup>
// A month of Formy's public changelog (plan item #33): /changelog/<yyyy-mm>,
// one page per month with entries (client/data/changelog). Any other month is
// a 404, so there is no thin or empty digest.
import { computed } from 'vue'
import ChangelogEntry from '~/components/pages/changelog/ChangelogEntry.vue'
import ChangelogMethod from '~/components/pages/changelog/ChangelogMethod.vue'
import { getAuthor } from '~/data/authors.js'
import { CHANGELOG_AUTHOR_ID } from '~/data/changelog/index.js'
import { CHANGELOG_PROVENANCE } from '~/data/seo/changelog-provenance.js'
import {
  CHANGELOG_FEED_PATH,
  buildDigestJsonLd,
  getChangelogMonth,
  hebrewDate,
  hebrewMonth,
  hebrewMonthIn,
  monthImage,
  monthPath,
  neighbourMonths,
  resolveChangelogEntry,
} from '~/lib/changelog.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const route = useRoute()
const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

const slug = String(Array.isArray(route.params.month) ? route.params.month[0] : route.params.month || '')
const month = getChangelogMonth(slug)

if (!month) {
  throw createError({ statusCode: 404, statusMessage: 'אין עדכונים לחודש הזה' })
}

// Plan lines follow the same live plan matrix and switches as /features; both
// are loaded during SSR and carried in the payload.
const featureFlags = useState('featureFlags', () => ({}))
const { matrix } = usePlanMatrix()
const entries = computed(() => month.entries.map((entry) => resolveChangelogEntry(entry, {
  matrix: matrix.value,
  flags: featureFlags.value || {},
})))

const author = getAuthor(CHANGELOG_AUTHOR_ID)
const lastVerified = CHANGELOG_PROVENANCE[monthPath(month.slug)]?.lastVerified ?? null
const neighbours = neighbourMonths(month.slug)

const monthTitle = hebrewMonth(month.slug)
const monthIn = hebrewMonthIn(month.slug)
const heading = `מה חדש ב-Formy ${monthIn}`
const publishedLabel = hebrewDate(month.publishedAt)
const updatedLabel = hebrewDate(month.updatedAt)
const countLabel = month.entries.length === 1 ? 'עדכון אחד' : `${month.entries.length} עדכונים`

// Entries that went live before the month's page was written were written
// after the fact; say so, and what their dates mean.
const backfillNote = (() => {
  if (!month.backfilledOn) return ''
  const earlier = month.entries.filter((entry) => entry.date < month.backfilledOn).length
  if (!earlier) return ''
  const written = hebrewDate(month.backfilledOn)
  const which = earlier === month.entries.length
    ? `את העדכונים של ${monthTitle} כתבנו בדיעבד ב-${written}`
    : `את העדכונים שעלו לאוויר לפני ${written} כתבנו בדיעבד באותו יום`
  return `${which}, לפי היסטוריית הקוד וההעלאות לאוויר של formy.co.il. לכן כל עדכון מתוארך ביום שבו השינוי עלה לאוויר, ולא ביום שבו נכתב.`
})()

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
// The URL the page's <img> loads (the asset CDN in production), made absolute,
// so an ImageObject names the image the reader sees (docs/seo/images/README.md).
const absoluteAsset = (assetPath) => {
  const url = publicAssetUrl(assetPath)
  return /^https?:\/\//.test(url) ? url : (seoOrigin.value ? `${seoOrigin.value}${url}` : url)
}
const canonicalUrl = computed(() => `${seoOrigin.value}${monthPath(month.slug)}`)
const seoTitle = computed(() => `${heading}: ${countLabel} במוצר | ${appName.value}`)
const seoDescription = month.metaDescription

const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const signupRef = `changelog_${month.slug.replace('-', '_')}`
const primaryCta = computed(() => {
  if (shouldGoDashboard.value) return { to: { name: 'forms-create', query: { ref: signupRef } }, label: 'יצירת טופס' }
  if (isSelfHosted.value) return { to: { name: 'login', query: { ref: signupRef } }, label: 'כניסה ליצירת טופס' }
  return { to: { name: 'register', query: { ref: signupRef } }, label: 'פתיחת חשבון ב-Formy' }
})

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'article',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  articlePublishedTime: month.publishedAt,
  articleModifiedTime: month.updatedAt,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'מה חדש', url: '/changelog' },
    { name: monthTitle, url: monthPath(month.slug) },
  ],
})

useHead({
  link: [{
    rel: 'alternate',
    type: 'application/rss+xml',
    title: 'מה חדש ב-Formy',
    href: computed(() => `${seoOrigin.value}${CHANGELOG_FEED_PATH}`),
    key: 'changelog-feed',
  }],
  script: [{
    type: 'application/ld+json',
    key: 'changelog-month-jsonld',
    // The BlogPosting's image is the month's first screenshot, named by the
    // URL the page loads it from rather than on the site origin.
    innerHTML: computed(() => {
      const digest = buildDigestJsonLd(month, {
        origin: seoOrigin.value,
        headline: heading,
        description: seoDescription,
      })
      const image = monthImage(month)
      return JSON.stringify(image ? { ...digest, image: absoluteAsset(image.jpg) } : digest)
    }),
  }],
})
</script>
