<template>
  <div
    dir="rtl"
    class="min-h-full bg-surface text-ink-800"
  >
    <header class="border-b border-ink-100 bg-gradient-to-b from-white to-surface-sunken/70 px-5 pb-10 pt-8 sm:px-6 sm:pb-14 sm:pt-10 lg:px-10">
      <div class="mx-auto max-w-3xl">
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
              {{ REPORTS_HUB_NAME }}
            </li>
          </ol>
        </nav>
        <h1 class="mt-4 text-balance text-3xl font-bold leading-tight text-ink-950 sm:text-4xl">
          דוחות נתונים של Formy
        </h1>
        <p class="mt-5 text-pretty text-lg leading-8 text-ink-700">
          נתונים מקוריים על האופן שבו עסקים וארגונים עובדים עם טפסים וחתימות ב-Formy, מתוך רשומות המערכת בלבד. כל דוח
          מפרסם את השיטה, את מה שהוסתר ולמה, ואת הנתונים עצמם להורדה. אין בהם הערכות, ואין בהם שום פרט על עסק מסוים.
        </p>
      </div>
    </header>

    <div class="px-5 py-10 sm:px-6 sm:py-14 lg:px-10">
      <div class="mx-auto max-w-3xl">
        <h2 class="sr-only">
          כל הדוחות
        </h2>
        <ol
          class="divide-y divide-ink-100 border-y border-ink-100"
          data-testid="reports-list"
        >
          <li
            v-for="item in items"
            :key="item.to"
            class="py-6"
          >
            <h3 class="text-xl font-semibold leading-8 text-ink-950">
              <NuxtLink
                :to="item.to"
                class="underline-offset-4 hover:text-brand-700 hover:underline"
              >
                {{ item.title }}
              </NuxtLink>
            </h3>
            <p class="mt-1 text-sm text-ink-600">
              {{ item.period }} • פורסם ב-<time :datetime="item.publishedAt">{{ item.publishedLabel }}</time>
            </p>
            <p
              v-if="item.finding"
              class="mt-3 text-base leading-8 text-ink-700"
            >
              {{ item.finding }}
            </p>
          </li>
        </ol>
        <p class="mt-8 text-sm leading-7 text-ink-600">
          איך הנתונים נאספים ומה מותר לפרסם מהם:
          <NuxtLink
            to="/privacy-policy"
            class="text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-700"
          >מדיניות הפרטיות</NuxtLink>,
          ואיך אנחנו כותבים את התוכן באתר:
          <NuxtLink
            to="/editorial-policy"
            class="text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-700"
          >מדיניות התוכן</NuxtLink>.
        </p>
      </div>
    </div>
  </div>
</template>

<script setup>
// The index of Formy's original data reports (data/reports/index.js), newest
// first. With no published report it is a 404, like every report slug, so it
// exists only once there is something to list.
import { computed } from 'vue'
import { publishedReports } from '~/data/reports/index.js'
import {
  REPORTS_HUB_NAME,
  REPORTS_PATH,
  formatDay,
  headlineFinding,
  periodLabel,
  reportHeading,
  reportPath,
} from '~/lib/reports/signing-report.js'

definePageMeta({
  middleware: ['root-redirect', 'self-hosted'],
})

defineRouteRules({
  swr: 3600,
})

const reports = [...publishedReports()].sort((a, b) => b.dataset.period.to_exclusive.localeCompare(a.dataset.period.to_exclusive))

if (!reports.length) {
  throw createError({ statusCode: 404, statusMessage: 'אין עדיין דוחות' })
}

const items = reports.map((report) => ({
  to: reportPath(report.dataset.slug),
  title: reportHeading(report.dataset),
  period: periodLabel(report.dataset.period),
  publishedAt: report.publishedAt,
  publishedLabel: formatDay(report.publishedAt),
  finding: headlineFinding(report.dataset)?.text ?? null,
}))

const runtimeConfig = useRuntimeConfig()
const appName = computed(() => runtimeConfig.public.appName || 'Formy')
const seoOrigin = String(runtimeConfig.public.appUrl || '').replace(/\/$/, '')
const canonicalUrl = `${seoOrigin}${REPORTS_PATH}`
const seoTitle = computed(() => `דוחות נתונים על חתימות וטפסים | ${appName.value}`)
const seoDescription = 'נתונים מקוריים של Formy על האופן שבו עסקים חותמים על טפסים: מכשיר, ימים ושעות, זמן עד חתימה ותבניות, עם השיטה המלאה והנתונים להורדה.'

const catalogJsonLd = {
  '@type': 'DataCatalog',
  '@id': `${canonicalUrl}#catalog`,
  name: `${REPORTS_HUB_NAME} של Formy`,
  description: seoDescription,
  inLanguage: 'he-IL',
  url: canonicalUrl,
  publisher: { '@id': `${seoOrigin}/#organization` },
  dataset: reports.map((report) => ({ '@id': `${seoOrigin}${reportPath(report.dataset.slug)}#dataset` })),
}

useOpnSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: 'website',
  ogLocale: 'he_IL',
  ogSiteName: () => appName.value,
  ogUrl: canonicalUrl,
  breadcrumbs: [
    { name: 'בית', url: '/' },
    { name: REPORTS_HUB_NAME, url: REPORTS_PATH },
  ],
  extraJsonLd: [catalogJsonLd],
})
</script>
