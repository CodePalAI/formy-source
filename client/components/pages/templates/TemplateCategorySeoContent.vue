<template>
  <!--
    Only what was written for this category: its sections and its questions.
    The intro repeated the hero's description, the "recommended" list repeated
    six cards from the grid right above it, and the "what every template
    includes" bullets were the same on every hub, so none of them is here.
  -->
  <section
    v-if="hasOwnContent"
    class="border-t border-ink-100 bg-white px-4 py-12 sm:px-6 sm:py-16 lg:px-8"
  >
    <div class="mx-auto max-w-5xl">
      <div
        v-if="seoSections.length > 0"
        class="max-w-3xl"
      >
        <p class="text-sm font-semibold text-brand-600">
          {{ categoryKindLabel }} · {{ templatesCountLabel }}
        </p>
        <h2 class="mt-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          איך משתמשים ב{{ categoryName }} ב-Formy
        </h2>
      </div>

      <div
        v-if="seoSections.length > 0"
        class="mt-10 max-w-3xl space-y-10"
      >
        <article
          v-for="(seoSection, index) in seoSections"
          :key="`seo-section-${index}`"
        >
          <h3 class="text-lg font-semibold tracking-tight text-ink-900 sm:text-xl">
            {{ seoSection.heading }}
          </h3>
          <p
            v-for="(paragraph, pIndex) in seoSection.paragraphs"
            :key="`seo-section-${index}-p-${pIndex}`"
            class="mt-3 text-base leading-relaxed text-ink-600"
          >
            {{ paragraph }}
          </p>
          <ul
            v-if="Array.isArray(seoSection.list) && seoSection.list.length > 0"
            class="mt-4 space-y-3 text-sm leading-relaxed text-ink-600 sm:text-base"
          >
            <li
              v-for="(listItem, lIndex) in seoSection.list"
              :key="`seo-section-${index}-li-${lIndex}`"
              class="flex gap-3"
            >
              <span class="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500 forced-colors:bg-[CanvasText]" aria-hidden="true" />
              <span>{{ listItem }}</span>
            </li>
          </ul>
        </article>
      </div>

      <div
        v-if="faqItems.length > 0"
        :class="seoSections.length > 0 ? 'mt-14 max-w-3xl' : 'max-w-3xl'"
      >
        <component
          :is="faqHeadingTag"
          class="text-xl font-bold tracking-tight text-ink-900 sm:text-2xl"
        >
          שאלות נפוצות על {{ categoryName }}
        </component>
        <ul class="mt-6 space-y-3 sm:space-y-4">
          <li
            v-for="(faq, index) in faqItems"
            :key="`faq-${index}`"
            class="tpl-cat-faq rounded-2xl border border-ink-100 bg-white t-default hover:border-brand-200 hover:shadow-sm"
          >
            <details class="group">
              <summary
                class="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5"
              >
                <component
                  :is="faqQuestionTag"
                  class="text-base font-semibold tracking-tight text-ink-900 sm:text-lg"
                >
                  {{ faq.question }}
                </component>
                <span
                  aria-hidden="true"
                  class="ms-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600 t-default group-open:rotate-45 group-open:bg-brand-600 group-open:text-white"
                >
                  <svg viewBox="0 0 20 20" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M10 4v12M4 10h12" />
                  </svg>
                </span>
              </summary>
              <div class="-mt-1 px-5 pb-5 text-sm leading-relaxed text-ink-700 sm:px-6 sm:pb-6 sm:text-base">
                {{ faq.answer }}
              </div>
            </details>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<script setup>
const props = defineProps({
  category: {
    type: Object,
    required: true,
  },
  templates: {
    type: Array,
    default: () => [],
  },
  categoryKind: {
    type: String,
    default: 'type',
    validator: (value) => ['type', 'industry'].includes(value),
  },
})

const categoryName = computed(() => props.category?.name || 'הקטגוריה הזו')
const categoryKindLabel = computed(() => (props.categoryKind === 'industry' ? 'תחום פעילות' : 'סוג טופס'))
const templatesCountLabel = computed(() => {
  const count = props.templates.length
  if (count === 1) return 'תבנית אחת'
  return `${count} תבניות`
})

const seoSections = computed(() => (Array.isArray(props.category?.seo_sections) ? props.category.seo_sections : []))

const faqItems = computed(() => (Array.isArray(props.category?.faqs)
  ? props.category.faqs.filter((faq) => faq && faq.question && faq.answer)
  : []))

const hasOwnContent = computed(() => seoSections.value.length > 0 || faqItems.value.length > 0)

// Without the sections' h2 above it, the questions start the outline at h2.
const faqHeadingTag = computed(() => (seoSections.value.length > 0 ? 'h3' : 'h2'))
const faqQuestionTag = computed(() => (seoSections.value.length > 0 ? 'h4' : 'h3'))
</script>

<style scoped>
@reference '~/css/app.css';

/* Smooth open/close where supported (Safari 17+, Chromium 131+); older
   browsers fall back to the native instant <details> toggle. */
.tpl-cat-faq details::details-content {
  transition: block-size 220ms ease, content-visibility 220ms allow-discrete;
  block-size: 0;
  overflow: hidden;
}

.tpl-cat-faq details[open]::details-content {
  block-size: auto;
}

.tpl-cat-faq summary::-webkit-details-marker {
  display: none;
}
</style>