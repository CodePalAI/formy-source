<template>
  <div dir="rtl" class="min-h-full bg-surface text-ink-800">
    <section class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-8 sm:px-6 sm:pb-14 sm:pt-12 lg:px-10">
      <div class="mx-auto max-w-5xl">
        <nav aria-label="פירורי לחם" class="text-sm text-ink-600">
          <ol class="flex flex-wrap items-center gap-x-2">
            <li><NuxtLink to="/" class="inline-flex min-h-11 items-center hover:text-brand-700">בית</NuxtLink></li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" class="font-semibold text-ink-700">מה חדש</li>
          </ol>
        </nav>

        <h1 class="mt-3 max-w-4xl text-balance text-3xl font-bold text-ink-950 sm:text-4xl lg:text-5xl lg:leading-tight">
          מה חדש ב-Formy: יומן השינויים במוצר
        </h1>
        <p class="mt-5 max-w-3xl text-pretty text-base leading-8 text-ink-700 sm:text-lg">
          כאן מתועדים השינויים ב-Formy שלקוחות רואים: יכולות חדשות, שיפורים ותיקונים, מאוגוסט 2026. ליד כל עדכון כתוב באיזה יום הוא עלה לאוויר ב-formy.co.il, מה הוא נותן, באיזה מסלול הוא זמין היום ואיפה יש עליו הסבר מלא. {{ totalLabel }} עד עכשיו, בסיכום נפרד לכל חודש.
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
          <span>עודכן לאחרונה ב-<time :datetime="updatedAt">{{ updatedLabel }}</time></span>
          <span aria-hidden="true">•</span>
          <a :href="feedPath" class="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800">עדכונים ב-RSS</a>
        </div>
      </div>
    </section>

    <section class="px-5 py-10 sm:px-6 sm:py-14 lg:px-10" aria-labelledby="latest-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="latest-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
          העדכונים האחרונים
        </h2>
        <ul class="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          <li
            v-for="entry in latest"
            :key="entry.id"
            class="flex flex-col rounded-2xl border border-ink-100 bg-white p-5 shadow-sm"
          >
            <p class="text-sm text-ink-600">
              <time :datetime="entry.date">{{ entry.dateLabel }}</time>
            </p>
            <h3 class="mt-1 text-lg font-bold leading-snug text-ink-950">
              <NuxtLink
                :to="entryPath(entry.month, entry)"
                class="hover:text-brand-700 hover:underline hover:decoration-brand-300 hover:underline-offset-4"
              >{{ entry.title }}</NuxtLink>
            </h3>
            <p v-if="entry.availability" class="mt-2 text-xs font-semibold text-brand-800">
              {{ availabilityPrefix }} {{ availabilityText(entry.availability) }}
            </p>
            <p class="mt-3 text-sm leading-7 text-ink-700">
              {{ entry.summary }}
            </p>
            <p v-if="entry.links.length" class="mt-auto pt-3 text-sm">
              <NuxtLink
                :to="entry.links[0].to"
                class="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800"
              >
                {{ entry.links[0].label }}
                <LandingIcon name="arrowLeft" class="h-4 w-4" />
              </NuxtLink>
            </p>
          </li>
        </ul>
      </div>
    </section>

    <section class="border-t border-ink-100 bg-white px-5 py-10 sm:px-6 sm:py-14 lg:px-10" aria-labelledby="by-month-heading">
      <div class="mx-auto max-w-5xl">
        <h2 id="by-month-heading" class="text-2xl font-bold text-ink-950 sm:text-3xl">
          כל העדכונים לפי חודש
        </h2>
        <div class="mt-8 space-y-12">
          <section v-for="month in months" :key="month.slug" :aria-labelledby="`month-${month.slug}-heading`">
            <h3 :id="`month-${month.slug}-heading`" class="text-xl font-bold text-ink-950 sm:text-2xl">
              <NuxtLink
                :to="monthPath(month.slug)"
                class="text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800"
              >{{ month.title }}</NuxtLink>
            </h3>
            <p class="mt-2 max-w-3xl text-pretty text-base leading-7 text-ink-700">
              {{ month.summary }}
            </p>
            <ol class="mt-4 divide-y divide-ink-100 overflow-hidden rounded-xl border border-ink-100">
              <li
                v-for="entry in month.entries"
                :key="entry.id"
                class="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4"
              >
                <time :datetime="entry.date" class="w-36 shrink-0 text-sm text-ink-600">{{ entry.dateLabel }}</time>
                <NuxtLink
                  :to="entryPath(month.slug, entry)"
                  class="font-medium text-ink-900 hover:text-brand-700 hover:underline hover:decoration-brand-300 hover:underline-offset-4"
                >{{ entry.title }}</NuxtLink>
                <span v-if="entry.availability" class="text-xs font-semibold text-ink-600 sm:ms-auto sm:shrink-0">{{ availabilityText(entry.availability) }}</span>
              </li>
            </ol>
            <p class="mt-3 text-sm">
              <NuxtLink
                :to="monthPath(month.slug)"
                class="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800"
              >
                הסיכום המלא של {{ month.title }}, עם צילומי מסך
                <LandingIcon name="arrowLeft" class="h-4 w-4" />
              </NuxtLink>
            </p>
          </section>
        </div>

        <ChangelogMethod class="mt-14" :last-verified="lastVerified" />
      </div>
    </section>

    <section class="bg-ink-950 px-5 py-12 text-white sm:px-6 lg:px-10" aria-labelledby="changelog-cta-heading">
      <div class="mx-auto flex max-w-5xl flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div class="max-w-2xl">
          <h2 id="changelog-cta-heading" class="text-2xl font-bold text-white">
            לנסות את Formy על טופס שלכם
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
// Formy's public changelog (SEO + GEO plan item #33): every customer-visible
// change, dated by the day it went live, newest first, with a digest page per
// month (pages/changelog/[month].vue) and an RSS feed. The entries and the
// rules for adding one are in client/data/changelog/.
import { computed } from 'vue'
import LandingIcon from '~/components/landing/LandingIcon.vue'
import ChangelogMethod from '~/components/pages/changelog/ChangelogMethod.vue'
import { getAuthor } from '~/data/authors.js'
import { CHANGELOG_AUTHOR_ID } from '~/data/changelog/index.js'
import { CHANGELOG_PROVENANCE } from '~/data/seo/changelog-provenance.js'
import {
  AVAILABILITY_PREFIX,
  CHANGELOG_FEED_PATH,
  CHANGELOG_PATH,
  availabilityText,
  buildChangelogIndexJsonLd,
  changelogEntries,
  changelogMonths,
  changelogUpdatedAt,
  entryPath,
  hebrewDate,
  hebrewMonth,
  monthPath,
  resolveChangelogEntry,
} from '~/lib/changelog.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const LATEST_COUNT = 6

const runtimeConfig = useRuntimeConfig()
const publicAssetUrl = usePublicAssetUrl()
const { isAuthenticated, isLocalActorMode } = useCurrentActor()

// Plan lines follow the same live plan matrix and switches as /features; both
// are loaded during SSR and carried in the payload.
const featureFlags = useState('featureFlags', () => ({}))
const { matrix } = usePlanMatrix()
const resolveOptions = computed(() => ({ matrix: matrix.value, flags: featureFlags.value || {} }))

const months = computed(() => changelogMonths().map((month) => ({
  ...month,
  title: hebrewMonth(month.slug),
  entries: month.entries.map((entry) => resolveChangelogEntry(entry, resolveOptions.value)),
})))
const latest = computed(() => changelogEntries()
  .slice(0, LATEST_COUNT)
  .map((entry) => resolveChangelogEntry(entry, resolveOptions.value)))

const totalCount = changelogEntries().length
const totalLabel = `${totalCount} עדכונים`
const author = getAuthor(CHANGELOG_AUTHOR_ID)
const lastVerified = CHANGELOG_PROVENANCE[CHANGELOG_PATH]?.lastVerified ?? null
const updatedAt = changelogUpdatedAt()
const updatedLabel = hebrewDate(updatedAt)
const availabilityPrefix = AVAILABILITY_PREFIX
const feedPath = CHANGELOG_FEED_PATH

const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => `${seoOrigin.value}${CHANGELOG_PATH}`)
const seoTitle = computed(() => `מה חדש: עדכוני המוצר לפי תאריך | ${appName.value}`)
const seoDescription = 'השינויים ב-Formy שלקוחות רואים, מאוגוסט 2026: יכולות חדשות, שיפורים ותיקונים, עם היום שבו עלו לאוויר, המסלול שבו הם זמינים היום והסבר מלא.'

const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const isSelfHosted = computed(
  () => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false)
)
const signupRef = 'changelog_index'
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
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  twitterCard: 'summary_large_image',
  twitterTitle: seoTitle,
  twitterDescription: seoDescription,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'מה חדש', url: CHANGELOG_PATH },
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
    key: 'changelog-index-jsonld',
    innerHTML: computed(() => JSON.stringify(buildChangelogIndexJsonLd({
      origin: seoOrigin.value,
      name: seoTitle.value,
      description: seoDescription,
    }))),
  }],
})
</script>
