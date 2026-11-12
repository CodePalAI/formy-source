<template>
  <!-- A hub no template carries today. Its old links still reach it, so in
       place of an empty grid it sends the reader to the whole gallery, or to
       a blank form. -->
  <div
    class="mx-auto max-w-2xl rounded-2xl border border-ink-100 bg-surface-muted px-6 py-10 text-center sm:px-10"
    data-testid="template-hub-empty"
  >
    <h2 class="text-balance text-xl font-bold tracking-tight text-ink-900 sm:text-2xl">
      {{ heading }}
    </h2>
    <p class="mx-auto mt-3 max-w-xl text-pretty text-base leading-relaxed text-ink-600">
      במאגר התבניות המלא אפשר לחפש לפי מילה ולסנן לפי סוג טופס ותחום. אם אין שם תבנית שמתאימה, אפשר לבנות טופס חדש מאפס.
    </p>
    <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
      <NuxtLink
        to="/templates"
        class="inline-flex items-center justify-center rounded-full bg-brand-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors duration-200 hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
      >
        לכל התבניות
      </NuxtLink>
      <NuxtLink
        to="/forms/create/guest"
        class="inline-flex items-center justify-center rounded-full border border-ink-200 bg-white px-6 py-3 text-sm font-semibold text-ink-800 transition-colors duration-200 hover:border-brand-300 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
      >
        יצירת טופס חדש
      </NuxtLink>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  categoryKind: {
    type: String,
    default: 'type',
    validator: (value) => ['type', 'industry'].includes(value),
  },
})

const heading = computed(() => (props.categoryKind === 'industry'
  ? 'אין כרגע תבניות בתחום הזה'
  : 'אין כרגע תבניות מהסוג הזה'))
</script>
