<template>
  <div>
    <section class="mx-auto w-full max-w-3xl px-4 pt-10 pb-2 sm:pt-16">
      <p class="text-xs font-semibold uppercase tracking-[0.22em] text-ink-500">
        Formy · בטיחות ותוכן
      </p>
      <h1 class="mt-3 text-3xl font-semibold text-ink-900 sm:text-4xl">
        דיווח על שימוש לרעה
      </h1>
      <p class="mt-4 text-base leading-7 text-ink-700">
        נתקלתם בטופס שמכיל תוכן פוגעני, מטריד, הונאה או כל שימוש לרעה אחר? ספרו לנו.
        אנחנו מתייחסים לכל דיווח ברצינות, בודקים אותו ופועלים בהתאם למדיניות השימוש
        שלנו — לרוב תוך יום עסקים אחד.
      </p>
    </section>

    <div class="mx-auto w-full max-w-3xl px-4 pb-10">
      <AbuseReportForm />
    </div>

    <SiteFooter compact />
  </div>
</template>

<script setup>
import AbuseReportForm from '~/components/pages/AbuseReportForm.vue'

useOpnSeoMeta({
  title: "דיווח על שימוש לרעה",
  robots: 'noindex, nofollow',
})
definePageMeta({
  middleware: ["self-hosted"]
})
defineRouteRules({
  swr: 3600,
})
</script>
