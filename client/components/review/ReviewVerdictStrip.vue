<template>
  <header class="strip" data-testid="review-verdict-strip">
    <!-- Start: what this is — the form as identified, the people in it (the file name heads the trail above) -->
    <div class="min-w-0 flex-1">
      <h1 class="flex min-w-0 items-baseline gap-2 text-base font-semibold leading-7" data-testid="review-form-title">
        <template v-if="form.known">
          <span class="truncate text-ink-900">{{ [form.carrier, form.product].filter(Boolean).join(' · ') }}</span>
        </template>
        <span v-else-if="processing" class="truncate text-ink-500">{{ t('review.form.identifying') }}</span>
        <span v-else class="truncate text-amber-800">{{ t('review.form.unknown') }}</span>
        <span v-if="form.pages" class="shrink-0 text-sm font-normal text-ink-500">{{ t('review.form.pages', { count: form.pages }, form.pages) }}</span>
      </h1>
      <p v-if="mobile" class="truncate text-xs text-ink-500" dir="auto">{{ document.file?.name }}</p>
      <div v-if="people.length" class="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5">
        <span v-for="person in people" :key="`${person.role}-${person.index}-${person.name}`" class="person-chip">
          <span class="truncate font-medium text-ink-800">{{ person.name }}</span>
          <span v-if="person.role_he" class="shrink-0 text-ink-500">{{ person.role_he }}</span>
          <bdi v-if="person.id_masked" dir="ltr" class="shrink-0 text-ink-500">{{ person.id_masked }}</bdi>
        </span>
        <span v-if="morePeople" class="text-xs text-ink-500">{{ t('review.workspace.more_people', { count: morePeople }) }}</span>
      </div>
    </div>

    <!-- End: the answer, or the real stage while it is being reached -->
    <div class="flex shrink-0 items-center gap-4 max-md:w-full max-md:flex-wrap max-md:justify-between">
      <div class="verdict-block" aria-live="polite">
        <template v-if="processing">
          <p class="flex items-center gap-2 text-base font-semibold text-ink-800" data-testid="review-live-stage">
            <span class="live-dot" aria-hidden="true" />
            {{ t(stage.key, stage.values) }}
          </p>
          <div v-if="progressShare !== null" class="mt-2 h-0.5 w-56 max-w-full overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
            <div class="progress h-full bg-brand-500" :style="{ transform: `scaleX(${progressShare})` }" />
          </div>
        </template>
        <template v-else-if="document.status === 'failed'">
          <p class="text-xl font-extrabold leading-7 text-red-700">{{ t('review.verdict.failed') }}</p>
          <p class="mt-0.5 text-sm text-ink-600"><ReviewBidi :text="document.error?.message_he" /></p>
        </template>
        <template v-else>
          <p class="verdict text-xl font-extrabold leading-7" :class="verdictClass" data-testid="review-verdict">{{ document.verdict_he || t(verdictKey(document.verdict)) }}</p>
          <p class="mt-0.5 text-sm tabular-nums text-ink-600">
            <span v-if="counts.blocking" class="text-red-700">{{ t('review.counts.blocking', { count: counts.blocking }, counts.blocking) }}</span>
            <span v-if="counts.blocking && (counts.review || counts.note || counts.passed)" aria-hidden="true"> · </span>
            <span v-if="counts.review" class="text-amber-800">{{ t('review.counts.review', { count: counts.review }, counts.review) }}</span>
            <span v-if="counts.review && (counts.note || counts.passed)" aria-hidden="true"> · </span>
            <span v-if="counts.note" class="text-ink-600">{{ t('review.counts.note', { count: counts.note }, counts.note) }}</span>
            <span v-if="counts.note && counts.passed" aria-hidden="true"> · </span>
            <span v-if="counts.passed">{{ t('review.counts.passed', { count: counts.passed }, counts.passed) }}</span>
          </p>
        </template>
      </div>

      <div class="flex items-center gap-1.5">
        <UButton
          v-if="!processing && document.status === 'done'"
          color="primary"
          icon="i-heroicons-paper-airplane"
          class="min-h-11"
          :label="t('review.actions.message')"
          data-testid="review-open-message"
          @click="emit('message')"
        />
        <UButton
          v-if="canWrite && canCheck && !processing"
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-path-rounded-square"
          class="min-h-11"
          :label="t('review.actions.recheck')"
          :loading="rechecking"
          data-testid="review-recheck"
          @click="emit('recheck')"
        />
        <UDropdownMenu :items="menu" :content="{ align: 'end' }">
          <UButton color="neutral" variant="ghost" icon="i-heroicons-ellipsis-horizontal" class="min-h-11 min-w-11 justify-center" :aria-label="t('review.actions.more')" />
        </UDropdownMenu>
      </div>
    </div>
  </header>
</template>

<script setup>
/**
 * The verdict strip across the top of a review: at the start the file, the
 * identified form and the people in it; at the end the verdict as a sentence
 * in heavy ink (never a banner) with its counts and the actions. While the
 * check runs the same place shows the real stage it is in, then resolves
 * into the verdict.
 */
import { computed } from 'vue'
import ReviewBidi from '~/components/review/ReviewBidi.vue'
import { formParts, isProcessing, liveStage, peopleChips, verdictKey } from '~/lib/review/format'

const props = defineProps({
  document: { type: Object, required: true },
  canWrite: { type: Boolean, default: true },
  // May start a check: false while Studio's power switch is off.
  canCheck: { type: Boolean, default: true },
  rechecking: { type: Boolean, default: false },
  mobile: { type: Boolean, default: false },
})

const emit = defineEmits(['message', 'recheck', 'retry', 'delete', 'original'])
const { t } = useI18n()

const processing = computed(() => isProcessing(props.document))
const stage = computed(() => liveStage(props.document))
const form = computed(() => formParts(props.document.form, props.document.page_count || props.document.file?.pages))
const people = computed(() => peopleChips(props.document.people, 3))
const morePeople = computed(() => Math.max(0, peopleChips(props.document.people, 20).length - people.value.length))
const counts = computed(() => props.document.counts || {})

// A bar only where there is a real fraction: pages read out of pages.
const progressShare = computed(() => {
  const total = Number(props.document.progress?.pages_total) || 0
  if (!total || props.document.stage !== 'checking') return null
  return Math.min(1, (Number(props.document.progress?.pages_done) || 0) / total)
})

const verdictClass = computed(() => ({
  blocked: 'text-red-700',
  review: 'text-amber-800',
  ready: 'text-emerald-700',
}[props.document.verdict] || 'text-ink-900'))

const menu = computed(() => {
  const items = []
  if (props.document.file_url) {
    items.push({ label: t('review.actions.original'), icon: 'i-heroicons-document-arrow-down', onSelect: () => emit('original') })
  }
  if (props.canWrite && props.canCheck && props.document.status === 'failed') {
    items.push({ label: t('review.actions.retry'), icon: 'i-heroicons-arrow-path', onSelect: () => emit('retry') })
  }
  if (props.canWrite) {
    items.push({ label: t('review.actions.delete'), icon: 'i-heroicons-trash', color: 'error', onSelect: () => emit('delete') })
  }
  return [items]
})
</script>

<style scoped>
.strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 24px;
  border-bottom: 1px solid var(--color-ink-100);
  background: #fff;
  padding: 14px 20px;
}

.person-chip {
  display: inline-flex;
  max-width: 300px;
  align-items: center;
  gap: 6px;
  border-radius: var(--radius-full);
  padding: 1px 10px;
  font-size: 0.75rem;
  line-height: 20px;
  color: var(--color-ink-700);
  box-shadow: inset 0 0 0 1px rgb(198 212 229 / 0.8);
}

.verdict-block {
  min-width: 0;
  text-align: start;
}

.verdict {
  animation: verdict-in 240ms cubic-bezier(0.23, 1, 0.32, 1) both;
}

@keyframes verdict-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
}

.live-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: var(--radius-full);
  background: var(--color-brand-500);
  animation: live 1.6s ease-in-out infinite;
}

@keyframes live {
  50% {
    opacity: 0.35;
  }
}

.progress {
  transform-origin: right;
  transition: transform 600ms cubic-bezier(0.23, 1, 0.32, 1);
}

[dir='ltr'] .progress {
  transform-origin: left;
}

@media (prefers-reduced-motion: reduce) {
  .live-dot,
  .verdict {
    animation: none;
  }
}
</style>
