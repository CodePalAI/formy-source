<template>
  <!-- First-screen answer for the rental guide. Its searchers ask for the נספח as a file
       ('… word', '… pdf'), so both blank files are plain <a download> links that work
       without JavaScript and appear in the crawled HTML. The digital path sits beside
       them, not instead of them, and says up front that it needs an account. -->
  <div
    class="rounded-xl border border-ink-200 bg-white p-4 shadow-sm sm:p-5"
    data-testid="rental-extension-quick-start"
  >
    <h2 class="sr-only">הורדת הנספח או חתימה דיגיטלית</h2>
    <p class="text-sm font-semibold text-ink-900">
      נספח ריק להורדה, בלי הרשמה:
    </p>
    <div class="mt-3 grid grid-cols-2 gap-2.5">
      <a
        :href="RENTAL_EXTENSION_WORD_PATH"
        :download="RENTAL_EXTENSION_WORD_DOWNLOAD_NAME"
        type="application/msword"
        class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-3 py-3 text-base font-bold text-white shadow-sm t-fast hover:brightness-105"
        data-testid="rental-quick-start-word"
        @click="journey.record('tool_download_requested', { placement: 'hero', output_format: 'word' })"
      >
        <UIcon name="i-lucide-file-text" class="h-5 w-5 shrink-0" aria-hidden="true" />
        הורדה כ-Word
      </a>
      <a
        :href="RENTAL_EXTENSION_PDF_PATH"
        :download="RENTAL_EXTENSION_PDF_DOWNLOAD_NAME"
        type="application/pdf"
        class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-brand-300 bg-white px-3 py-3 text-base font-bold text-brand-700 t-fast hover:bg-brand-50"
        data-testid="rental-quick-start-pdf"
        @click="journey.record('tool_download_requested', { placement: 'hero', output_format: 'pdf_blank' })"
      >
        <UIcon name="i-lucide-file-down" class="h-5 w-5 shrink-0" aria-hidden="true" />
        הורדה כ-PDF
      </a>
    </div>
    <a
      href="#rental-extension-appendix"
      class="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-brand-700 underline decoration-brand-300 underline-offset-4 hover:text-brand-800"
    >
      רוצים נספח עם הפרטים כבר בפנים? מלאו אותם במחולל
      <UIcon name="i-lucide-arrow-down" class="h-4 w-4 shrink-0" aria-hidden="true" />
    </a>

    <NuxtLink
      ref="signCta"
      :to="rentalExtensionSignLink(RENTAL_EXTENSION_SIGN_REFS.hero)"
      class="group mt-3 flex min-h-11 items-center gap-3 rounded-lg border border-brand-200 bg-brand-50/70 p-3.5 t-fast hover:border-brand-300 hover:bg-brand-50"
      data-testid="rental-quick-start-sign"
    >
      <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white text-brand-700 shadow-sm" aria-hidden="true">
        <UIcon name="i-lucide-smartphone" class="h-5 w-5" />
      </span>
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="text-base font-bold leading-6 text-ink-950">מלאו וחתמו דיגיטלית — שני הצדדים מהנייד</span>
        <span class="text-sm leading-6 text-ink-600">המשכיר ממלא וחותם, והשוכר מקבל קישור אישי וחותם מהטלפון. דורש הרשמה ל-Formy.</span>
      </span>
      <UIcon name="i-lucide-arrow-left" class="h-5 w-5 shrink-0 text-brand-700 t-fast group-hover:-translate-x-0.5 motion-reduce:transform-none" aria-hidden="true" />
    </NuxtLink>
  </div>
</template>

<script setup>
import {
  RENTAL_EXTENSION_PDF_DOWNLOAD_NAME,
  RENTAL_EXTENSION_PDF_PATH,
  RENTAL_EXTENSION_SIGN_REFS,
  RENTAL_EXTENSION_WORD_DOWNLOAD_NAME,
  RENTAL_EXTENSION_WORD_PATH,
  rentalExtensionSignLink,
} from '~/data/seo/rental-extension-appendix.js'

const journey = useJourneyAnalytics('rental_extension')
const signCta = ref(null)
useJourneyCta(signCta, { tool_id: 'rental_extension', workflow_id: 'rental_paperwork', placement: 'hero' })
</script>
