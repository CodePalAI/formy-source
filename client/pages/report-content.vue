<template>
  <div>
    <section class="mx-auto w-full max-w-3xl px-4 pt-10 pb-2 sm:pt-16">
      <p class="text-xs font-semibold uppercase tracking-[0.22em] text-ink-500">
        Formy · בטיחות ותוכן
      </p>
      <h1 class="mt-3 text-3xl font-semibold text-ink-900 sm:text-4xl">
        דיווח על תוכן פוגעני
      </h1>
      <p class="mt-4 text-base leading-7 text-ink-700">
        נתקלתם בטופס שמכיל תוכן פוגעני, מטריד, הונאה או כל שימוש לרעה אחר? ספרו לנו.
        אנחנו מתייחסים לכל דיווח ברצינות, בודקים אותו ופועלים בהתאם למדיניות השימוש
        שלנו — לרוב תוך יום עסקים אחד.
      </p>

      <!-- Reported-form context: the form footer links here with ?form=<slug>,
           so the reporter (and our moderation team) can see exactly which form
           is being flagged. -->
      <div
        v-if="reportedFormUrl"
        class="mt-5 rounded-xl border border-ink-100 bg-surface-sunken/60 p-4 text-sm text-ink-700"
      >
        <span class="font-medium text-ink-900">הטופס שעליו מדווחים:</span>
        <a
          :href="reportedFormUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="ms-1 break-all text-brand-600 hover:text-brand-800"
        >{{ reportedFormUrl }}</a>
        <p class="mt-1 text-xs text-ink-500">
          כבר מילאנו עבורכם את הכתובת בטופס הדיווח למטה — נותר רק לפרט מה הבעיה.
        </p>
      </div>

      <!-- What counts as reportable content -->
      <ul class="mt-6 grid gap-2 text-sm text-ink-700 sm:grid-cols-2">
        <li
          v-for="item in reportableExamples"
          :key="item"
          class="flex items-start gap-2"
        >
          <span
            aria-hidden="true"
            class="mt-0.5 text-brand-500"
          >•</span>
          <span>{{ item }}</span>
        </li>
      </ul>
    </section>

    <div class="mx-auto w-full max-w-3xl px-4 pb-10">
      <AbuseReportForm :reported-url="reportedFormUrl || ''" />
    </div>

    <SiteFooter compact />
  </div>
</template>

<script setup>
import AbuseReportForm from '~/components/pages/AbuseReportForm.vue'

const route = useRoute()
const runtimeConfig = useRuntimeConfig()

const reportableExamples = [
  'הסתה, גזענות או דברי שנאה',
  'הטרדה, בריונות או איומים',
  'תוכן מיני או פגיעה בקטינים',
  'הונאה, פישינג או ניסיון לגניבת פרטים',
  'הפרת זכויות יוצרים או פגיעה בפרטיות',
  'ספאם או שימוש לרעה בשירות',
]

// Build the reported-form URL from the ?form=<slug> query param. Validate the
// slug shape before echoing it into an href/text to avoid reflecting arbitrary
// user input (defense in depth against reflected-content injection).
const reportedFormUrl = computed(() => {
  const slug = route.query.form
  if (typeof slug !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(slug)) {
    return null
  }
  const base = (runtimeConfig.public.appUrl || 'https://formy.co.il').replace(/\/+$/, '')
  return `${base}/forms/${slug}`
})

useOpnSeoMeta({
  title: 'דיווח על תוכן פוגעני',
  description:
    'דיווח על טופס שמכיל תוכן פוגעני, מטריד, הונאה או שימוש לרעה ב-Formy. כל דיווח נבדק ומטופל בהתאם למדיניות השימוש.',
  robots: 'noindex, nofollow',
})
definePageMeta({
  middleware: ['self-hosted'],
})
defineRouteRules({
  swr: 3600,
})
</script>
