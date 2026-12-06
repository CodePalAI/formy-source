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
              מרכז העזרה
            </li>
          </ol>
        </nav>
        <h1 class="mt-3 text-balance text-3xl font-bold tracking-tight text-ink-950 sm:text-4xl lg:text-5xl">
          מרכז העזרה של Formy
        </h1>
        <p class="mt-4 max-w-3xl text-pretty text-base leading-8 text-ink-700 sm:text-lg">
          מדריכים קצרים בעברית לעבודה ב-Formy, משימה אחת בכל מדריך: שלב אחר שלב, בשמות הכפתורים כפי שהם מופיעים במסך, עם מה שבודקים בסוף, מה עושים כשמשהו לא עובד, ובאיזה מסלול זה זמין. כל המדריכים נבדקו מול המוצר ב-<time :datetime="verifiedAt">{{ verifiedLabel }}</time>.
        </p>

        <form
          role="search"
          class="mt-8 max-w-2xl"
          @submit.prevent
        >
          <label
            for="help-search"
            class="text-sm font-semibold text-ink-800"
          >חיפוש במדריכים</label>
          <div class="formy-field-root relative mt-2">
            <UIcon
              name="i-lucide-search"
              class="pointer-events-none absolute inset-y-0 start-3 my-auto h-5 w-5 text-ink-400"
              aria-hidden="true"
            />
            <input
              id="help-search"
              v-model="query"
              type="search"
              :dir="fieldDir(query)"
              autocomplete="off"
              placeholder="למשל: אקסל, סיסמה, סבב חתימות, Google Drive"
              aria-describedby="help-search-hint"
              class="min-h-12 w-full rounded-lg border border-ink-200 bg-white py-3 pe-4 ps-10 text-base text-ink-900 shadow-sm placeholder:text-ink-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-200"
            >
          </div>
          <p
            id="help-search-hint"
            class="mt-2 text-xs text-ink-500"
          >
            {{ entries.length }} מדריכים ומדריכי חיבור. החיפוש נעשה בדפדפן שלכם.
          </p>
        </form>
      </div>
    </section>

    <section
      v-if="searching"
      class="px-5 py-10 sm:px-6 lg:px-10"
      aria-labelledby="help-results-heading"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          id="help-results-heading"
          class="text-xl font-bold text-ink-950"
          aria-live="polite"
        >
          {{ results.length ? `${results.length} תוצאות` : 'לא מצאנו מדריך שמתאים לחיפוש' }}
        </h2>
        <ul
          v-if="results.length"
          class="mt-6 grid gap-4 md:grid-cols-2"
        >
          <li
            v-for="entry in results"
            :key="entry.to"
          >
            <HelpEntryCard
              :entry="entry"
              show-category
            />
          </li>
        </ul>
        <p
          v-else
          class="mt-3 max-w-2xl leading-7 text-ink-700"
        >
          נסו מילה אחרת, או עברו על הנושאים למטה. אפשר גם לחפש ב<NuxtLink
            to="/features"
            class="font-semibold text-brand-700 underline underline-offset-2"
          >רשימת היכולות של Formy</NuxtLink>, או לכתוב ל-<a
            href="mailto:support@formy.co.il"
            class="font-semibold text-brand-700 underline underline-offset-2"
            dir="ltr"
          >support@formy.co.il</a>.
        </p>
      </div>
    </section>

    <section
      v-for="(group, groupIndex) in groups"
      :id="group.id"
      :key="group.id"
      :class="['scroll-mt-24 px-5 py-10 sm:px-6 sm:py-12 lg:px-10', groupIndex % 2 ? 'bg-white' : '']"
      :aria-labelledby="`help-group-${group.id}`"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          :id="`help-group-${group.id}`"
          class="text-2xl font-bold text-ink-950"
        >
          {{ group.title }}
        </h2>
        <p class="mt-2 max-w-3xl leading-7 text-ink-600">
          {{ group.description }}
        </p>
        <ul class="mt-6 grid gap-4 md:grid-cols-2">
          <li
            v-for="entry in group.entries"
            :key="entry.to"
          >
            <HelpEntryCard :entry="entry" />
          </li>
        </ul>
        <template v-if="group.guides.length">
          <h3 class="mt-10 text-lg font-bold text-ink-950">
            מדריכי חיבור לכלים אחרים
          </h3>
          <p class="mt-1 text-sm leading-6 text-ink-600">
            המדריכים האלה נמצאים בעמודי האינטגרציות של Formy. כל החיבורים, עם המסלול של כל אחד, ב<NuxtLink
              to="/integrations"
              class="font-semibold text-brand-700 underline underline-offset-2"
            >מדריך האינטגרציות</NuxtLink>.
          </p>
          <ul class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <li
              v-for="entry in group.guides"
              :key="entry.to"
            >
              <HelpEntryCard
                :entry="entry"
                compact
              />
            </li>
          </ul>
        </template>
      </div>
    </section>

    <section
      class="border-t border-ink-100 px-5 py-10 sm:px-6 lg:px-10"
      aria-labelledby="help-more-heading"
    >
      <div class="mx-auto max-w-5xl">
        <h2
          id="help-more-heading"
          class="text-xl font-bold text-ink-950"
        >
          עוד דרכים ללמוד את Formy
        </h2>
        <ul class="mt-4 space-y-2 leading-7 text-ink-700">
          <li>
            <NuxtLink
              to="/videos"
              class="font-semibold text-brand-700 underline underline-offset-2"
            >סרטוני הדרכה בעברית</NuxtLink>: משימות שלמות במסך האמיתי, עם כתוביות ותמליל.
          </li>
          <li>
            <NuxtLink
              to="/features"
              class="font-semibold text-brand-700 underline underline-offset-2"
            >כל היכולות של Formy</NuxtLink>: מה כל יכולת עושה ובאיזה מסלול היא זמינה.
          </li>
          <li>
            <NuxtLink
              to="/templates"
              class="font-semibold text-brand-700 underline underline-offset-2"
            >תבניות טפסים</NuxtLink>: נקודת התחלה מוכנה לרוב המשימות במדריכים.
          </li>
        </ul>

        <div class="mt-10 rounded-lg border border-ink-100 bg-white p-6">
          <h2 class="text-lg font-bold text-ink-950">
            מי כותב את המדריכים
          </h2>
          <p class="mt-2 text-sm leading-7 text-ink-700">
            <picture class="me-2 inline-flex shrink-0 align-middle">
              <source :srcset="publicAssetUrl(author.photo.avatarWebp)" type="image/webp">
              <img
                :src="publicAssetUrl(author.photo.avatarJpg)"
                alt=""
                width="24"
                height="24"
                class="h-6 w-6 rounded-full object-cover"
                decoding="async"
                loading="lazy"
                fetchpriority="low"
              >
            </picture>
            את המדריכים כותב
            <NuxtLink
              :to="author.path"
              rel="author"
              class="font-semibold text-brand-700 underline underline-offset-2"
            >{{ author.name }}</NuxtLink>, {{ author.role }}, לפי המוצר כפי שהוא עובד ב-formy.co.il: כל כפתור וכל הודעה מועתקים מהממשק, וכל מגבלה ממסלולי Formy. מדריך שמשהו בו כבר לא תואם למסך מתעדכן.
          </p>
          <ContentProvenanceNote
            byline
            :last-verified="verifiedAt"
            class="mt-3 text-ink-500"
          />
        </div>

        <div class="mt-8 flex flex-wrap items-center gap-3">
          <NuxtLink
            :to="cta.to"
            class="inline-flex min-h-11 items-center justify-center rounded-full bg-brand-gradient-strong px-6 py-3 text-sm font-semibold text-white shadow-glow-brand t-fast hover:brightness-105"
          >
            {{ cta.label }}
          </NuxtLink>
          <a
            href="mailto:support@formy.co.il"
            class="inline-flex min-h-11 items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 hover:bg-ink-50"
          >כתיבה לתמיכה</a>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import HelpEntryCard from '~/components/pages/help/HelpEntryCard.vue'
import ContentProvenanceNote from '~/components/global/ContentProvenanceNote.vue'
import {
  HELP_CENTER_PATH,
  HELP_CENTER_PUBLISHED_AT,
  HELP_CENTER_VERIFIED_AT,
  helpArticlePath,
  helpArticles,
} from '~/data/help/catalog.js'
import { HELP_CATEGORIES } from '~/data/help/categories.js'
import integrationMetaHe from '~/data/integrations/meta.he.js'
import { PUBLISHED_INTEGRATION_SLUGS } from '~/lib/seo/indexability-contract.js'
import { searchHelpEntries } from '~/lib/help/search.js'
import { TOMER_GAL, authorPersonJsonLd } from '~/data/authors.js'
import { hebrewDateLabel } from '~/lib/seo/content-provenance-note.js'
import { fieldDir } from '~/lib/bidi.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const runtimeConfig = useRuntimeConfig()
const seoOrigin = computed(() => String(runtimeConfig.public.appUrl || '').replace(/\/$/, ''))
const canonicalUrl = computed(() => (seoOrigin.value ? `${seoOrigin.value}${HELP_CENTER_PATH}` : HELP_CENTER_PATH))
const author = TOMER_GAL
const publicAssetUrl = usePublicAssetUrl()
const verifiedAt = HELP_CENTER_VERIFIED_AT
const verifiedLabel = hebrewDateLabel(HELP_CENTER_VERIFIED_AT)

const articleEntry = (article, categoryTitle) => ({
  to: helpArticlePath(article.slug),
  title: article.title,
  summary: article.summary,
  category: categoryTitle,
  terms: article.terms,
})

// A setup guide under /integrations, listed while it is published.
const guideEntry = (slug, categoryTitle) => {
  const meta = integrationMetaHe[slug]
  if (!meta || !PUBLISHED_INTEGRATION_SLUGS.includes(slug)) return null
  return {
    to: `/integrations/${slug}`,
    title: meta.card_title || meta.h1,
    summary: meta.description,
    category: categoryTitle,
    terms: [meta.h1],
    guide: true,
  }
}

const groups = HELP_CATEGORIES
  .map((category) => ({
    ...category,
    entries: helpArticles
      .filter((article) => article.category === category.id)
      .map((article) => articleEntry(article, category.title)),
    guides: (category.guides || []).map((slug) => guideEntry(slug, category.title)).filter(Boolean),
  }))
  .filter((group) => group.entries.length || group.guides.length)

const entries = groups.flatMap((group) => [...group.entries, ...group.guides])

const query = ref('')
const searching = computed(() => query.value.trim().length > 1)
const results = computed(() => searchHelpEntries(entries, query.value))

const { isAuthenticated, isLocalActorMode } = useCurrentActor()
const shouldGoDashboard = useMarketingCtaAuth({ isAuthenticated, isLocalActorMode })
const isSelfHosted = computed(() => !!useFeatureFlag('self_hosted', false) && !useFeatureFlag('allow_public_registration', false))
const cta = computed(() => {
  if (shouldGoDashboard.value) return { to: { name: 'home' }, label: 'מעבר לטפסים שלי' }
  if (isSelfHosted.value) return { to: { name: 'login', query: { ref: 'help' } }, label: 'כניסה ל-Formy' }
  return { to: { name: 'register', query: { ref: 'help' } }, label: 'פתיחת חשבון בחינם' }
})

const seoTitle = 'מרכז העזרה: מדריכים שלב אחר שלב | Formy'
const seoDescription = 'מדריכים קצרים לעבודה ב-Formy: סבב חתימות, שדה מחושב, קישור עם מילוי מראש, הטמעה באתר, ייצוא לאקסל, Google Drive, התראות SMS ועוד. שלב אחר שלב, עם פתרון בעיות.'

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  canonical: canonicalUrl,
  ogLocale: 'he_IL',
  ogImage: '/img/social-preview.jpg',
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: 'מרכז העזרה', url: HELP_CENTER_PATH },
  ],
  extraJsonLd: computed(() => [
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      '@id': `${canonicalUrl.value}#collection`,
      url: canonicalUrl.value,
      name: 'מרכז העזרה של Formy',
      description: seoDescription,
      inLanguage: 'he-IL',
      datePublished: HELP_CENTER_PUBLISHED_AT,
      author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' }),
      ...(seoOrigin.value
        ? {
            isPartOf: { '@id': `${seoOrigin.value}/#website` },
            publisher: { '@id': `${seoOrigin.value}/#organization` },
          }
        : {}),
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: helpArticles.length,
        itemListElement: groups
          .flatMap((group) => group.entries)
          .map((entry, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: entry.title,
            url: seoOrigin.value ? `${seoOrigin.value}${entry.to}` : entry.to,
          })),
      },
    },
  ]),
})
</script>
