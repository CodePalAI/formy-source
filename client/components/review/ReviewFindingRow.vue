<template>
  <li>
    <button
      type="button"
      class="row group"
      :class="{ 'is-active': active, 'is-seen': finding.seen, 'is-dismissed': finding.status === 'dismissed' }"
      :data-finding-row="finding.id"
      :aria-describedby="metaId"
      @click="emit('open', finding)"
      @mouseenter="emit('hover', finding.id)"
      @mouseleave="emit('hover', null)"
      @focus="emit('hover', finding.id)"
      @blur="emit('hover', null)"
    >
      <span class="finding-tag" :class="[`finding-tag--${finding.severity === 'blocking' ? 'blocking' : finding.severity === 'note' ? 'note' : 'review'}`, { 'is-seen': finding.seen }]">
        <span class="sr-only">{{ t(`review.severity.${finding.severity}`) }}</span>{{ finding.number }}
      </span>
      <span class="min-w-0 flex-1">
        <ReviewBidi class="title" :text="finding.title_he" />
        <span :id="metaId" class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-500">
          <ReviewBidi v-if="finding.person_he" class="truncate" :text="finding.person_he" />
          <span v-if="finding.person_he" aria-hidden="true">·</span>
          <span>{{ t(`review.owner.${finding.owner || 'agent'}`) }}</span>
          <span v-if="finding.verified" class="inline-flex items-center gap-0.5 text-emerald-700" :title="t('review.detail.verified')">
            <span aria-hidden="true">·</span>
            <UIcon name="i-heroicons-magnifying-glass-plus" class="h-3.5 w-3.5" aria-hidden="true" />
            <span class="sr-only">{{ t('review.detail.verified') }}</span>
          </span>
          <span v-if="places > 1" class="places">{{ t('review.row.places', { count: places }, places) }}</span>
          <span v-if="change === 'remaining'" class="change change--remaining">{{ t('review.compare.remaining') }}</span>
          <span v-else-if="change === 'new'" class="change change--new">{{ t('review.compare.new') }}</span>
          <span v-if="finding.seen" class="sr-only">{{ t('review.detail.seen_on') }}</span>
        </span>
      </span>
      <span v-if="evidence && finding.page && finding.bbox" class="block w-24 shrink-0 self-center">
        <ReviewEvidence
          compact
          :page="finding.page"
          :bbox="finding.bbox"
          :page-meta="pageMeta"
          :severity="finding.severity"
          :pdf-ready="pdfReady"
          :render="render"
        />
      </span>
    </button>
  </li>
</template>

<script setup>
/**
 * One finding in the course card, paired 1:1 with its mark on the table:
 * hovering either brightens the other. Handled findings punch their tag and
 * strike softly through; the row stays readable.
 */
import { computed } from 'vue'
import ReviewBidi from '~/components/review/ReviewBidi.vue'
import ReviewEvidence from '~/components/review/ReviewEvidence.vue'
import { placesOf } from '~/lib/review/format'

const props = defineProps({
  finding: { type: Object, required: true },
  active: { type: Boolean, default: false },
  change: { type: String, default: null },
  evidence: { type: Boolean, default: false },
  pageMeta: { type: Object, default: () => ({ width: 595, height: 842 }) },
  pdfReady: { type: Boolean, default: false },
  render: { type: Function, default: null },
})

const emit = defineEmits(['open', 'hover'])
const { t } = useI18n()
const metaId = computed(() => `finding-meta-${props.finding.id}`)
const places = computed(() => placesOf(props.finding).length)
</script>

<style scoped>
.row {
  display: flex;
  width: 100%;
  min-height: 44px;
  align-items: flex-start;
  gap: 10px;
  border-radius: var(--radius-md);
  padding: 8px 10px;
  text-align: start;
  transition: background-color 120ms ease-out, transform 120ms ease-out;
}

@media (hover: hover) and (pointer: fine) {
  .row:hover {
    background: var(--color-ink-50);
  }
}

.row.is-active {
  background: var(--color-ink-50);
}

.row:active {
  transform: scale(0.99);
}

.row:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 1px;
}

.title {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font-size: 0.9375rem;
  font-weight: 500;
  line-height: 20px;
  color: var(--color-ink-900);
  text-decoration: line-through;
  text-decoration-color: transparent;
  transition: color 160ms ease-out, text-decoration-color 160ms ease-out;
}

.is-seen .title {
  color: var(--color-ink-500);
  text-decoration-color: var(--color-ink-300);
}

.is-dismissed .title {
  color: var(--color-ink-500);
  text-decoration-color: var(--color-ink-400);
}

.finding-tag {
  display: inline-flex;
  min-width: 22px;
  height: 22px;
  flex: none;
  align-items: center;
  justify-content: center;
  margin-top: -1px;
  padding: 0 5px;
  border: 1.5px solid currentColor;
  border-radius: var(--radius-full);
  background: #fff;
  font-size: 0.75rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  transition: background-color 160ms ease-out, color 160ms ease-out;
}

.finding-tag--blocking { color: var(--color-red-600); }
.finding-tag--review { color: var(--color-amber-700); }
.finding-tag--note { color: var(--color-ink-600); }
.finding-tag--note.is-seen { background: var(--color-ink-500); color: #fff; border-color: var(--color-ink-500); }
.finding-tag--blocking.is-seen { background: var(--color-red-600); color: #fff; border-color: var(--color-red-600); }
.finding-tag--review.is-seen { background: var(--color-amber-700); color: #fff; border-color: var(--color-amber-700); }

.places {
  border-radius: var(--radius-full);
  background: var(--color-ink-50);
  padding: 0 8px;
  font-size: 0.75rem;
  line-height: 18px;
  color: var(--color-ink-700);
}

.change {
  border-radius: var(--radius-full);
  padding: 0 6px;
  font-size: 0.75rem;
  line-height: 18px;
}

.change--remaining {
  background: var(--color-amber-50);
  color: var(--color-amber-800);
}

.change--new {
  background: var(--color-brand-50);
  color: var(--color-brand-700);
}
</style>
