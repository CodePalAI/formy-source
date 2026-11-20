<template>
  <div class="course" data-testid="review-course">
    <!-- Still checking: what is known so far, never a guess at the answer -->
    <section v-if="processing" class="px-5 py-5">
      <h2 class="text-sm font-semibold text-ink-900">{{ t('review.course.title') }}</h2>
      <p class="mt-1.5 text-sm leading-6 text-ink-600">{{ t('review.course.while_checking') }}</p>
      <p v-if="leads" class="mt-3 flex items-center gap-2 text-sm text-ink-700">
        <span class="lead-swatch" aria-hidden="true" />
        {{ t('review.course.leads', { count: leads }, leads) }}
      </p>
    </section>

    <!-- The check failed: said plainly, with the one thing that helps -->
    <section v-else-if="document.status === 'failed'" class="px-5 py-5">
      <h2 class="text-sm font-semibold text-red-700">{{ t('review.course.failed_title') }}</h2>
      <p class="mt-1.5 text-sm leading-6 text-ink-700"><ReviewBidi :text="document.error?.message_he || t('review.course.failed_body')" /></p>
      <UButton
        v-if="canWrite && canCheck"
        class="mt-3"
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-path"
        :loading="retrying"
        :label="t('review.actions.retry')"
        @click="emit('retry')"
      />
    </section>

    <template v-else>
      <section class="px-3 pb-3 pt-4" :aria-labelledby="'review-course-title'">
        <div class="flex items-baseline gap-2 px-2">
          <h2 id="review-course-title" class="text-sm font-semibold text-ink-900">{{ t('review.course.title') }}</h2>
          <span v-if="open.length" class="ms-auto text-xs tabular-nums text-ink-500" data-testid="review-seen-count">
            {{ t('review.course.seen', { seen: seenCount, total: open.length }) }}
          </span>
        </div>

        <!-- A corrected version: what the previous one asked for and what is left -->
        <div v-if="comparison" class="mx-2 mt-3 rounded-lg border border-ink-200/80 px-3 py-2.5" data-testid="review-comparison">
          <p class="text-sm font-semibold text-ink-900">
            {{ t('review.compare.title', { version: document.version }) }}
          </p>
          <p class="mt-0.5 text-sm text-ink-700">
            <span class="font-semibold text-emerald-700">{{ t('review.compare.resolved', { resolved: comparison.resolved.length, total: comparison.previous_total }) }}</span>
            <template v-if="comparison.new.length"> · {{ t('review.compare.new_count', { count: comparison.new.length }, comparison.new.length) }}</template>
          </p>
          <div class="mt-2 h-1 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
            <div class="h-full rounded-full bg-emerald-600" :style="{ width: `${comparisonShare}%` }" />
          </div>
          <details v-if="comparison.resolved.length" class="mt-2 text-sm">
            <summary class="cursor-pointer text-ink-600">{{ t('review.compare.show_resolved') }}</summary>
            <ul class="mt-1.5 space-y-1">
              <li v-for="item in comparison.resolved" :key="item.previous_id" class="flex items-start gap-1.5 text-ink-500">
                <UIcon name="i-heroicons-check" class="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <ReviewBidi class="line-through decoration-ink-300" :text="item.title_he" />
              </li>
            </ul>
          </details>
          <NuxtLink
            v-if="comparison.previous_id"
            :to="{ name: 'review-id', params: { id: comparison.previous_id } }"
            class="mt-2 inline-block text-xs font-medium text-brand-700 hover:underline"
          >
            {{ t('review.compare.previous', { version: comparison.previous_version }) }}
          </NuxtLink>
        </div>

        <!-- Plain notes: what this answer could not cover -->
        <p v-if="document.partial" class="mx-2 mt-3 flex items-start gap-1.5 text-sm leading-6 text-amber-800">
          <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
          {{ t('review.course.partial') }}
        </p>

        <p v-if="!open.length" class="mx-2 mt-3 text-sm leading-6 text-ink-600">{{ t('review.course.none') }}</p>

        <div v-for="group in groups" :key="group.page ?? 'general'" class="mt-3">
          <h3 class="px-2">
            <button
              v-if="group.page"
              type="button"
              class="inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-xs font-semibold text-ink-600 t-fast hover:text-ink-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
              @click="emit('page', group.page)"
            >
              {{ t('review.table.page', { page: group.page }) }}
              <UIcon name="i-heroicons-arrows-pointing-out" class="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
            </button>
            <span v-else class="inline-flex min-h-11 items-center px-1 text-xs font-semibold text-ink-600">{{ t('review.course.general') }}</span>
          </h3>
          <ul class="space-y-0.5">
            <ReviewFindingRow
              v-for="finding in group.findings"
              :key="finding.id"
              :finding="finding"
              :active="finding.id === activeId"
              :change="changeOf(finding)"
              :evidence="mobile"
              :page-meta="pageMeta(finding.page)"
              :pdf-ready="pdfReady"
              :render="render"
              @open="emit('open', $event)"
              @hover="emit('hover', $event)"
            />
          </ul>
        </div>

        <!-- Notes: never change the verdict; folded until asked for, and only then marked on the pages -->
        <section v-if="notes.length" class="mx-2 mt-4" data-testid="review-notes">
          <button
            type="button"
            class="flex min-h-11 w-full items-center gap-2 rounded-md text-start text-sm text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
            :aria-expanded="showNotes"
            aria-controls="review-notes-list"
            @click="emit('notes', !showNotes)"
          >
            <UIcon name="i-heroicons-chevron-down" class="h-4 w-4 text-ink-500 transition-transform duration-200" :class="{ 'rotate-180': showNotes }" aria-hidden="true" />
            <span class="font-semibold">{{ t('review.course.notes', { count: notes.length }) }}</span>
            <span class="text-xs text-ink-500">{{ t('review.course.notes_hint') }}</span>
          </button>
          <ul v-show="showNotes" id="review-notes-list" class="mt-1 space-y-0.5">
            <ReviewFindingRow
              v-for="finding in notes"
              :key="finding.id"
              :finding="finding"
              :active="finding.id === activeId"
              :evidence="mobile"
              :page-meta="pageMeta(finding.page)"
              :pdf-ready="pdfReady"
              :render="render"
              @open="emit('open', $event)"
              @hover="emit('hover', $event)"
            />
          </ul>
        </section>

        <details v-if="dismissed.length" class="mx-2 mt-4 text-sm">
          <summary class="flex min-h-9 cursor-pointer items-center text-ink-500">
            {{ t('review.course.dismissed', { count: dismissed.length }) }}
          </summary>
          <ul class="mt-1 space-y-0.5">
            <ReviewFindingRow
              v-for="finding in dismissed"
              :key="finding.id"
              :finding="finding"
              :page-meta="pageMeta(finding.page)"
              @open="emit('open', $event)"
            />
          </ul>
        </details>
      </section>

      <section v-if="document.summary_he" class="border-t border-ink-100 px-5 py-4" aria-labelledby="review-summary-title">
        <h3 id="review-summary-title" class="text-sm font-semibold text-ink-900">{{ t('review.course.summary') }}</h3>
        <p class="mt-1.5 text-sm leading-6 text-ink-700"><ReviewBidi :text="document.summary_he" /></p>
      </section>

      <div class="border-t border-ink-100 px-5 py-4">
        <ReviewAgentMessage
          ref="message"
          :message="document.agent_message_he || ''"
          :subject="messageSubject"
          :can-write="canWrite"
          :save="saveMessage"
        />
      </div>

      <div v-if="(document.checks || []).length" class="border-t border-ink-100 px-5 py-3">
        <ReviewChecklist :checks="document.checks" />
      </div>

      <p class="border-t border-ink-100 px-5 py-3 text-xs leading-5 text-ink-500">
        {{ t('review.course.retention', { date: expiresOn }) }}
      </p>
    </template>
  </div>
</template>

<script setup>
/**
 * The course card: the numbered findings paired 1:1 with the marks on the
 * table, by page in reading order; then the summary, the agent message and
 * what was checked and passed. Docked at the start edge of the workspace.
 */
import { computed, ref } from 'vue'
import ReviewAgentMessage from '~/components/review/ReviewAgentMessage.vue'
import ReviewBidi from '~/components/review/ReviewBidi.vue'
import ReviewChecklist from '~/components/review/ReviewChecklist.vue'
import ReviewFindingRow from '~/components/review/ReviewFindingRow.vue'
import { groupByPage, isNote, isProcessing, openFindings } from '~/lib/review/format'

const props = defineProps({
  document: { type: Object, required: true },
  activeId: { type: String, default: null },
  canWrite: { type: Boolean, default: true },
  // May start a check: false while Studio's power switch is off.
  canCheck: { type: Boolean, default: true },
  retrying: { type: Boolean, default: false },
  mobile: { type: Boolean, default: false },
  pdfReady: { type: Boolean, default: false },
  render: { type: Function, default: null },
  saveMessage: { type: Function, required: true },
  showNotes: { type: Boolean, default: false },
})

const emit = defineEmits(['open', 'hover', 'page', 'retry', 'notes'])
const { t, locale } = useI18n()
const message = ref(null)

const processing = computed(() => isProcessing(props.document))
const leads = computed(() => (props.document.progress?.leads || []).length)
const findings = computed(() => props.document.findings || [])
// The numbered list is what blocks or must be confirmed; notes are listed apart.
const open = computed(() => openFindings(findings.value).filter((finding) => !isNote(finding)))
const notes = computed(() => openFindings(findings.value).filter(isNote))
const dismissed = computed(() => findings.value.filter((finding) => finding.status === 'dismissed'))
const groups = computed(() => groupByPage(open.value))
const seenCount = computed(() => open.value.filter((finding) => finding.seen).length)
const comparison = computed(() => props.document.comparison || null)
const comparisonShare = computed(() => {
  const total = comparison.value?.previous_total || 0
  return total ? Math.round((comparison.value.resolved.length / total) * 100) : 100
})

const messageSubject = computed(() => {
  const name = (props.document.people || []).find((person) => person.name)?.name
  const form = [props.document.form?.carrier_he, props.document.form?.product_he].filter(Boolean).join(' · ')
  return [t('review.message.subject'), form, name].filter(Boolean).join(' — ')
})

const expiresOn = computed(() => {
  if (!props.document.expires_at) return ''
  return new Date(props.document.expires_at).toLocaleDateString(locale.value === 'he' ? 'he-IL' : 'en-GB', { day: 'numeric', month: 'long' })
})

function changeOf(finding) {
  if (!comparison.value) return null
  if (comparison.value.new.includes(finding.id)) return 'new'
  if (comparison.value.remaining.some((item) => item.id === finding.id)) return 'remaining'
  return null
}

function pageMeta(index) {
  return (props.document.pages || []).find((page) => page.index === index) || { width: 595, height: 842 }
}

defineExpose({ revealMessage: () => message.value?.reveal() })
</script>

<style scoped>
.lead-swatch {
  width: 14px;
  height: 10px;
  border: 1px dashed var(--color-amber-600);
  border-radius: var(--radius-sm);
}

details > summary {
  list-style: none;
}

details > summary::-webkit-details-marker {
  display: none;
}
</style>
