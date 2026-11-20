<template>
  <section
    class="rounded-2xl border border-ink-200/80 bg-white"
    aria-labelledby="studio-preview-title"
    data-testid="studio-preview"
  >
    <div class="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
      <div class="min-w-0">
        <h2 id="studio-preview-title" class="text-base font-semibold text-ink-900">{{ t('studio.plan.preview.title', { count: scope.count }, scope.count) }}</h2>
        <p class="mt-0.5 max-w-2xl text-sm leading-6 text-ink-600">{{ t(`studio.plan.preview.${scope.bodyKey}`) }}</p>
      </div>
      <UButton
        :color="items.length ? 'neutral' : 'primary'"
        :variant="items.length ? 'outline' : 'soft'"
        :class="items.length ? '' : 'text-brand-700'"
        :icon="items.length ? 'i-heroicons-arrow-path' : 'i-heroicons-eye'"
        :loading="running"
        :disabled="disabled"
        :label="running ? t('studio.plan.preview.running', { count: scope.count }, scope.count) : (items.length ? t('studio.plan.preview.rerun') : t('studio.plan.preview.run', { count: scope.count }, scope.count))"
        data-testid="studio-preview-run"
        @click="emit('run')"
      />
    </div>

    <p
      v-if="stale && items.length && !running"
      class="mx-4 mb-3 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-200 sm:mx-5"
      role="status"
    >
      <UIcon name="i-heroicons-arrow-path" class="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
      {{ t('studio.plan.preview.stale') }}
    </p>

    <p v-if="error && !running" class="mx-4 mb-3 text-sm text-red-700 sm:mx-5" role="alert">{{ error }}</p>

    <div v-if="running" class="flex flex-col gap-3 border-t border-ink-100 p-4 sm:p-5" aria-busy="true" role="status" :aria-label="t('studio.plan.preview.running', { count: scope.count }, scope.count)">
      <div v-for="n in scope.count" :key="n" class="flex flex-col gap-2.5 rounded-xl border border-ink-100 p-3.5">
        <USkeleton class="h-4 w-1/2" />
        <div class="grid grid-cols-2 gap-3">
          <USkeleton class="h-24 w-full rounded-md" />
          <USkeleton class="h-24 w-full rounded-md" />
        </div>
      </div>
    </div>

    <ul v-else-if="items.length" class="flex flex-col gap-3 border-t border-ink-100 p-4 sm:p-5">
      <li v-for="(item, index) in items" :key="item.id" class="min-w-0">
        <button
          type="button"
          class="group flex w-full flex-col gap-3 rounded-xl border border-ink-200/80 bg-white p-3.5 text-start t-fast hover:border-brand-300 hover:shadow-sm"
          :aria-label="t('studio.plan.preview.open', { title: item.document?.title ?? '' })"
          :data-testid="`studio-preview-item-${index}`"
          @click="emit('open', index)"
        >
          <span class="flex w-full flex-wrap items-center justify-between gap-2">
            <span class="flex min-w-0 items-baseline gap-2">
              <span class="truncate text-sm font-semibold text-ink-900" dir="auto" :title="item.document?.title">{{ item.document?.title }}</span>
              <bdi v-if="item.document?.form_code" class="shrink-0 text-xs tabular-nums text-ink-500">{{ item.document.form_code }}</bdi>
            </span>
            <GradeBadge :grade="item.grade" />
          </span>

          <span class="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
            <span v-for="side in ['before', 'after']" :key="side" class="flex min-w-0 flex-col gap-1">
              <span class="flex items-center gap-1.5 text-xs font-semibold" :class="side === 'before' ? 'text-amber-800' : 'text-brand-700'">
                <span class="h-2 w-2 rounded-full" :class="side === 'before' ? 'bg-amber-500' : 'bg-brand-500'" aria-hidden="true" />
                {{ t(`studio.plan.preview.${side}`) }}
              </span>
              <span class="relative block overflow-hidden rounded-md bg-white ring-1 ring-ink-200" :style="crop(item).frame">
                <span class="block" :style="crop(item).image">
                  <PageImage
                    :src="item.pages[0]?.[side]"
                    :boxes="item.pages[0]?.boxes ?? []"
                    :tone="side"
                    alt=""
                  />
                </span>
              </span>
            </span>
          </span>

          <span v-if="item.reasons.length" class="flex items-start gap-1.5 text-xs leading-5 text-amber-900">
            <UIcon name="i-heroicons-information-circle" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
            {{ item.reasons[0] }}
          </span>
          <span v-else-if="item.grade === 'unchanged'" class="text-xs text-ink-500">{{ t('studio.plan.preview.no_change') }}</span>
          <span v-if="item.notes?.length" class="flex items-start gap-1.5 text-xs leading-5 text-ink-500">
            <UIcon name="i-heroicons-information-circle" class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden="true" />
            <span><span class="sr-only">{{ t('studio.results.note') }}</span> {{ item.notes.join(' · ') }}</span>
          </span>

          <span class="inline-flex items-center gap-1 text-xs font-medium text-brand-700 group-hover:underline">
            <UIcon name="i-heroicons-arrows-pointing-out" class="h-3.5 w-3.5" aria-hidden="true" />
            {{ t('studio.results.compare') }}
          </span>
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup>
/**
 * The plan run on three sample documents, before anything is saved. Each card
 * zooms into the first change on page one — usually the name and the logo —
 * and opens the full viewer for the rest.
 */
import { computed } from 'vue'
import GradeBadge from '~/components/studio/GradeBadge.vue'
import PageImage from '~/components/studio/PageImage.vue'
import { focusRegion, regionStyles } from '~/lib/studio/crop'
import { previewScope } from '~/lib/studio/plan'

const props = defineProps({
  items: { type: Array, default: () => [] },
  running: { type: Boolean, default: false },
  stale: { type: Boolean, default: false },
  error: { type: String, default: null },
  disabled: { type: Boolean, default: false },
  /** The forms in the request's scope: the check runs on as many, at most three, and says so. */
  documentCount: { type: Number, default: null },
})

const emit = defineEmits(['run', 'open'])

const { t } = useI18n()

const scope = computed(() => previewScope(props.documentCount))

/** The first changed area of page one, padded for context: the card's whole job. */
function crop(item) {
  const page = item.pages[0]
  const aspect = page?.width && page?.height ? page.height / page.width : 1.414
  return regionStyles(focusRegion(page?.boxes ?? []), aspect)
}
</script>
