<template>
  <!--
    LandingFaq — Hebrew-first FAQ accordion. Two roles:

    1) On-page conversion content — answers the highest-intent objections
       just before the final CTA section, so visitors who scroll past
       pricing without clicking still get a chance to convert.
    2) Source for the FAQPage JSON-LD emitted from pages/index.vue.
       Per Google's structured-data policy the answers MUST be visibly
       rendered on the page (not hidden in JSON-LD only), which is why
       we use native <details>/<summary> — accessible by default, no JS
       needed for SSR, and progressively enhanced.
  -->
  <section
    id="faq"
    class="lp-faq scroll-mt-24 px-5 py-20 sm:px-6 sm:py-24 lg:px-10 lg:py-28"
    aria-labelledby="lp-faq-heading"
  >
    <div class="mx-auto max-w-4xl">
      <div class="mx-auto max-w-2xl text-center">
        <h2
          id="lp-faq-heading"
          class="text-2xl md:text-4xl font-bold text-ink-900"
        >
          שאלות נפוצות
        </h2>
        <p class="mt-4 text-base md:text-lg text-ink-600 leading-relaxed">
          התשובות הקצרות לשאלות שמגיעות אלינו הכי הרבה לפני ההרשמה.
        </p>
      </div>

      <ul class="mt-10 space-y-3 sm:mt-12 sm:space-y-4">
        <li
          v-for="item in items"
          :key="item.key"
          class="lp-faq-item rounded-2xl border border-ink-100 bg-white t-default hover:border-brand-200 hover:shadow-sm"
        >
          <details class="group">
            <summary
              class="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5"
              :aria-controls="`lp-faq-${item.key}`"
            >
              <h3 class="text-base sm:text-lg font-semibold text-ink-900">
                {{ item.question }}
              </h3>
              <span
                aria-hidden="true"
                class="ms-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600 t-default group-open:rotate-45 group-open:bg-brand-600 group-open:text-white"
              >
                <svg viewBox="0 0 20 20" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M10 4v12M4 10h12" />
                </svg>
              </span>
            </summary>
            <div
              :id="`lp-faq-${item.key}`"
              class="px-5 pb-5 sm:px-6 sm:pb-6 -mt-1 text-sm sm:text-base text-ink-700 leading-relaxed"
            >
              <p data-faq-answer>{{ item.answer }}</p>
              <p
                v-if="item.link"
                class="mt-3"
              >
                <NuxtLink
                  :to="item.link.to"
                  class="font-semibold text-brand-700 underline underline-offset-4 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 rounded-sm"
                >
                  {{ item.link.label }}
                </NuxtLink>
              </p>
            </div>
          </details>
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup>
defineProps({
  items: {
    type: Array,
    required: true,
  },
})
</script>

<style scoped>
@reference '~/css/app.css';

/* Smooth open/close on browsers that support details::details-content
   (Safari 17+, Chromium 131+). Older browsers fall back to instant
   toggle, which is the native <details> behaviour. */
.lp-faq-item details::details-content {
  transition: block-size 220ms ease, content-visibility 220ms allow-discrete;
  block-size: 0;
  overflow: hidden;
}

.lp-faq-item details[open]::details-content {
  block-size: auto;
}

/* Remove the default disclosure triangle in Safari without losing the
   accessibility semantics of <summary>. */
.lp-faq-item summary::-webkit-details-marker {
  display: none;
}
</style>
