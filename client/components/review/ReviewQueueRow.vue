<template>
  <li>
    <NuxtLink
      :to="{ name: 'review-id', params: { id: item.id } }"
      class="row"
      :class="{ 'row--live': processing }"
      :data-testid="`review-queue-row-${item.id}`"
    >
      <span class="thumbs" aria-hidden="true">
        <span
          v-for="page in shownPages"
          :key="page.index"
          class="thumb"
          :class="{ 'thumb--reading': item.stage === 'checking' && !read.has(page.index) }"
        >
          <img v-if="thumbFor(item, page.index)" :src="thumbFor(item, page.index)" alt="" loading="lazy" draggable="false">
          <span v-if="marks[page.index]?.blocking" class="dot bg-red-600" />
          <span v-else-if="marks[page.index]?.review" class="dot bg-amber-600" />
        </span>
        <span v-if="!shownPages.length" class="thumb thumb--blank" />
        <bdi v-if="morePages" dir="ltr" class="more">+{{ morePages }}</bdi>
      </span>

      <span class="min-w-0 flex-1">
        <span class="flex items-center gap-2">
          <template v-if="processing">
            <span class="live-dot" aria-hidden="true" />
            <span class="truncate text-sm font-semibold text-ink-800">{{ t(stage.key, stage.values) }}</span>
          </template>
          <span v-else-if="item.status === 'failed'" class="truncate text-sm font-semibold text-red-700">
            {{ t('review.verdict.failed') }}<span class="font-normal text-ink-600"> — <ReviewBidi :text="item.error?.message_he" /></span>
          </span>
          <span v-else class="text-[0.9375rem] font-bold sm:truncate" :class="verdictClass">{{ item.verdict_he }}</span>
          <span v-if="item.version > 1" class="version">{{ t('review.queue.version', { version: item.version }) }}</span>
        </span>
        <span class="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-600">
          <ReviewFormChip v-if="!processing || formKnown" :form="item.form" :pages="item.file?.pages" :processing="processing" />
          <span v-if="names" class="truncate">{{ names }}</span>
          <span v-if="item.agent?.name" class="truncate text-ink-500">{{ t('review.queue.agent', { name: item.agent.name }) }}</span>
          <span class="truncate text-ink-500" dir="auto">{{ item.file?.name }}</span>
        </span>
      </span>

      <span class="flex shrink-0 items-center gap-2 text-xs text-ink-500">
        <time :datetime="item.created_at">{{ when }}</time>
        <UIcon name="i-heroicons-chevron-left" class="h-4 w-4 text-ink-300 ltr:rotate-180" aria-hidden="true" />
      </span>
    </NuxtLink>
    <div v-if="processing && share !== null" class="mx-4 h-px overflow-hidden bg-ink-100" aria-hidden="true">
      <div class="progress h-full bg-brand-500" :style="{ transform: `scaleX(${share})` }" />
    </div>
  </li>
</template>

<script setup>
/**
 * One proposal in the queue: a strip of its pages with red and amber dots
 * where findings are, the verdict sentence (or the real stage while it is
 * checked), the form, the people, the agent, when.
 */
import { computed } from 'vue'
import ReviewBidi from '~/components/review/ReviewBidi.vue'
import ReviewFormChip from '~/components/review/ReviewFormChip.vue'
import { formParts, isProcessing, liveStage, peopleChips, relativeTime } from '~/lib/review/format'

const props = defineProps({
  item: { type: Object, required: true },
  thumbFor: { type: Function, required: true },
  now: { type: Number, default: () => Date.now() },
})

const { t, locale } = useI18n()
const MAX_THUMBS = 6

const processing = computed(() => isProcessing(props.item))
const stage = computed(() => liveStage(props.item))
const pages = computed(() => props.item.pages || [])
const marks = computed(() => props.item.page_marks || {})
const read = computed(() => new Set(props.item.progress?.pages_read || []))
const marked = computed(() => pages.value.filter((page) => marks.value[page.index]))
// Pages with findings first in the strip, then the rest, in page order.
const shownPages = computed(() => {
  const first = marked.value.slice(0, MAX_THUMBS)
  const rest = pages.value.filter((page) => !marks.value[page.index]).slice(0, MAX_THUMBS - first.length)
  return [...first, ...rest].sort((a, b) => a.index - b.index)
})
const morePages = computed(() => Math.max(0, pages.value.length - shownPages.value.length))
const names = computed(() => peopleChips(props.item.people, 3).map((person) => person.name).join(' · '))
const when = computed(() => relativeTime(props.item.created_at, locale.value, props.now))
const verdictClass = computed(() => ({ blocked: 'text-red-700', review: 'text-amber-800', ready: 'text-emerald-700' }[props.item.verdict] || 'text-ink-900'))
const formKnown = computed(() => formParts(props.item.form, props.item.file?.pages).known)
// A bar only where there is a real fraction: pages read out of pages.
const share = computed(() => {
  const total = Number(props.item.progress?.pages_total) || 0
  if (!total || props.item.stage !== 'checking') return null
  return Math.min(1, (Number(props.item.progress?.pages_done) || 0) / total)
})
</script>

<style scoped>
.row {
  display: flex;
  align-items: center;
  gap: 16px;
  border-radius: var(--radius-lg);
  padding: 14px 16px;
  transition: background-color 120ms ease-out;
}

@media (hover: hover) and (pointer: fine) {
  .row:hover {
    background: var(--color-surface-sunken);
  }
}

.row:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: -2px;
}

.thumbs {
  display: flex;
  width: 168px;
  flex: none;
  align-items: flex-end;
  gap: 4px;
}

.thumb {
  position: relative;
  width: 24px;
  height: 34px;
  overflow: hidden;
  border-radius: 0;
  background: #fff;
  box-shadow: 0 0 0 1px rgb(198 212 229 / 0.95);
}

.thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.thumb--blank {
  background: var(--color-surface-sunken);
}

.thumb--reading::after {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 1px;
  background: var(--color-brand-500);
  animation: thumb-scan 1.8s cubic-bezier(0.45, 0, 0.55, 1) infinite;
}

@keyframes thumb-scan {
  to {
    transform: translateY(34px);
  }
}

.dot {
  position: absolute;
  top: 3px;
  inset-inline-end: 3px;
  width: 6px;
  height: 6px;
  border-radius: var(--radius-full);
  box-shadow: 0 0 0 1.5px #fff;
}

.more {
  align-self: center;
  font-size: 0.75rem;
  color: var(--color-ink-500);
}

.version {
  flex: none;
  border-radius: var(--radius-full);
  background: var(--color-ink-50);
  padding: 0 8px;
  font-size: 0.75rem;
  line-height: 18px;
  color: var(--color-ink-600);
}

.live-dot {
  width: 7px;
  height: 7px;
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

@media (max-width: 639px) {
  .row {
    align-items: flex-start;
    gap: 12px;
    padding: 12px;
  }

  .thumbs {
    width: auto;
  }

  .thumb:nth-child(n + 3) {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .thumb--reading::after,
  .live-dot {
    animation: none;
  }
}
</style>
