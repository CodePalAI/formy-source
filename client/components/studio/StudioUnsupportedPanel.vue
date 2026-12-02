<template>
  <section
    v-if="parts.length"
    class="rounded-2xl border border-ink-200/80 bg-white p-4 sm:p-5"
    :aria-labelledby="titleId"
    data-testid="studio-unsupported"
  >
    <h2 :id="titleId" class="flex items-center gap-2 text-base font-semibold text-ink-900">
      <UIcon name="i-heroicons-hand-raised" class="h-5 w-5 shrink-0 text-ink-500" aria-hidden="true" />
      {{ title || t('studio.unsupported.title') }}
    </h2>
    <p v-if="hint" class="mt-1 text-sm leading-6 text-ink-600">{{ hint }}</p>
    <ul class="mt-3 flex flex-col gap-2">
      <li
        v-for="(part, index) in parts"
        :key="`${part.text}-${index}`"
        class="rounded-xl bg-ink-50/70 px-3.5 py-3 ring-1 ring-inset ring-ink-200/70"
      >
        <p class="text-sm font-medium text-ink-900" dir="auto">{{ part.text }}</p>
        <p v-if="part.reason" class="mt-0.5 text-sm leading-6 text-ink-600" dir="auto">{{ part.reason }}</p>
        <p v-if="part.alternative" class="mt-1.5 flex items-start gap-1.5 text-sm leading-6 text-brand-800" dir="auto">
          <UIcon name="i-heroicons-light-bulb" class="mt-0.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
          <span><span class="sr-only">{{ t('studio.unsupported.alternative') }}: </span>{{ part.alternative }}</span>
        </p>
      </li>
    </ul>
  </section>
</template>

<script setup>
/**
 * What the studio will not do automatically, said plainly: each part of the
 * request, why, and the nearest thing it can do instead. Used for the parts of
 * a mixed request on the plan, and for a request it cannot do at all.
 */
import { useId } from 'vue'

defineProps({
  /** `[{ text, reason, alternative }]` */
  parts: { type: Array, default: () => [] },
  hint: { type: String, default: '' },
  /** The list's own name where it is shown; the plain one otherwise */
  title: { type: String, default: '' },
})

const { t } = useI18n()
const titleId = `studio-unsupported-${useId()}`
</script>
