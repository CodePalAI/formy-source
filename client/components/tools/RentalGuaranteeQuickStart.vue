<template>
  <!-- First-screen answer for the guarantor guide. Its searchers ask for the כתב ערבות as
       a file, so both blank files are plain <a download> links that work without
       JavaScript and appear in the crawled HTML. -->
  <div
    class="rounded-xl border border-ink-200 bg-white p-4 shadow-sm sm:p-5"
    data-testid="rental-guarantee-quick-start"
  >
    <h2 class="sr-only">הורדת כתב הערבות</h2>
    <p class="text-sm font-semibold text-ink-900">
      כתב ערבות ריק להורדה, בלי הרשמה:
    </p>
    <div class="mt-3 grid grid-cols-2 gap-2.5">
      <a
        :href="RENTAL_GUARANTEE_WORD_PATH"
        :download="RENTAL_GUARANTEE_WORD_DOWNLOAD_NAME"
        type="application/msword"
        class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-brand-gradient-strong px-3 py-3 text-base font-bold text-white shadow-sm t-fast hover:brightness-105"
        data-testid="rental-guarantee-quick-start-word"
        @click="journey.record('tool_download_requested', { placement: 'hero', output_format: 'word' })"
      >
        <UIcon name="i-lucide-file-text" class="h-5 w-5 shrink-0" aria-hidden="true" />
        הורדה כ-Word
      </a>
      <a
        :href="RENTAL_GUARANTEE_PDF_PATH"
        :download="RENTAL_GUARANTEE_PDF_DOWNLOAD_NAME"
        type="application/pdf"
        class="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg border border-brand-300 bg-white px-3 py-3 text-base font-bold text-brand-700 t-fast hover:bg-brand-50"
        data-testid="rental-guarantee-quick-start-pdf"
        @click="journey.record('tool_download_requested', { placement: 'hero', output_format: 'pdf_blank' })"
      >
        <UIcon name="i-lucide-file-down" class="h-5 w-5 shrink-0" aria-hidden="true" />
        הורדה כ-PDF
      </a>
    </div>
    <a
      href="#rental-guarantee-letter"
      class="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-brand-700 underline decoration-brand-300 underline-offset-4 hover:text-brand-800"
    >
      רוצים כתב ערבות עם הפרטים, הסכום והתקופה כבר בפנים? מלאו אותם במחולל
      <UIcon name="i-lucide-arrow-down" class="h-4 w-4 shrink-0" aria-hidden="true" />
    </a>
  </div>
</template>

<script setup>
import {
  RENTAL_GUARANTEE_PDF_DOWNLOAD_NAME,
  RENTAL_GUARANTEE_PDF_PATH,
  RENTAL_GUARANTEE_WORD_DOWNLOAD_NAME,
  RENTAL_GUARANTEE_WORD_PATH,
} from '~/data/seo/rental-guarantee-letter.js'

const journey = useJourneyAnalytics('rental_guarantor')
</script>
