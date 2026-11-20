<template>
  <section :aria-labelledby="headingId" data-testid="review-checklist">
    <button
      :id="headingId"
      type="button"
      class="flex min-h-11 w-full items-center gap-2 rounded-md text-start text-sm font-semibold text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
      :aria-expanded="open"
      :aria-controls="panelId"
      @click="open = !open"
    >
      <UIcon name="i-heroicons-check-badge" class="h-4 w-4 text-emerald-700" aria-hidden="true" />
      {{ t('review.checklist.title', { count: passed }) }}
      <UIcon name="i-heroicons-chevron-down" class="ms-auto h-4 w-4 text-ink-500 transition-transform duration-200" :class="{ 'rotate-180': open }" aria-hidden="true" />
    </button>

    <div v-show="open" :id="panelId" class="mt-1 space-y-4">
      <div v-for="group in sections" :key="group.section">
        <h4 class="text-xs font-semibold text-ink-500">
          {{ group.section || t('review.checklist.other') }}
          <span class="font-normal text-ink-500">· <bdi dir="ltr">{{ group.passed }}/{{ group.checks.length }}</bdi></span>
        </h4>
        <ul class="mt-1.5 space-y-1">
          <li v-for="check in group.checks" :key="check.rule_id" class="flex items-start gap-2 text-sm leading-5">
            <UIcon :name="icons[check.status] || icons.na" class="mt-0.5 h-4 w-4 shrink-0" :class="tones[check.status] || tones.na" aria-hidden="true" />
            <span class="min-w-0">
              <span class="sr-only">{{ t(`review.checklist.status.${check.status}`) }}: </span>
              <ReviewBidi :class="check.status === 'na' ? 'text-ink-500' : 'text-ink-700'" :text="check.title_he" />
              <ReviewBidi v-if="check.note_he" class="block text-xs text-ink-500" :text="check.note_he" />
            </span>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<script setup>
/**
 * What was checked and passed, folded by section: the proof that a quiet
 * page is quiet because it was read, not skipped. Failures and review points
 * are listed first inside each section; "not relevant" is said, not hidden.
 */
import { computed, ref } from 'vue'
import ReviewBidi from '~/components/review/ReviewBidi.vue'
import { checksBySection } from '~/lib/review/format'

const props = defineProps({
  checks: { type: Array, default: () => [] },
})

const { t } = useI18n()
const open = ref(false)
const headingId = 'review-checklist-title'
const panelId = 'review-checklist-panel'

const sections = computed(() => checksBySection(props.checks))
const passed = computed(() => props.checks.filter((check) => check.status === 'pass').length)

const icons = {
  pass: 'i-heroicons-check',
  review: 'i-heroicons-exclamation-circle',
  fail: 'i-heroicons-x-circle',
  na: 'i-heroicons-minus',
}

const tones = {
  pass: 'text-emerald-700',
  review: 'text-amber-700',
  fail: 'text-red-700',
  na: 'text-ink-500',
}
</script>
