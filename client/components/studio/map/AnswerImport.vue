<template>
  <section
    ref="rootEl"
    class="answer-import"
    :class="{ 'is-docked': docked }"
    :aria-labelledby="docked ? titleId : undefined"
    :aria-label="docked ? undefined : t('studio.online_form.title')"
    data-testid="studio-answer-import"
  >
    <template v-if="docked">
      <h2 :id="titleId" class="import-title">
        <UIcon name="i-heroicons-document-arrow-up" class="h-4 w-4 text-brand-600" aria-hidden="true" />
        {{ t('studio.online_form.title') }}
      </h2>
      <!-- What an import makes; the answer line above already said which forms -->
      <p class="import-intro">{{ t('studio.online_form.intro') }}</p>
    </template>
    <DocumentConversionNote
      v-if="startable.length"
      :limits="aiLimits?.document_conversion"
      studio
    />

    <!-- The way on: each form (or the selection) imported as a draft, right here -->
    <div v-if="startable.length" class="import-starts">
      <UButton
        v-for="alternative in startable"
        :key="alternative.label"
        color="primary"
        variant="soft"
        size="sm"
        class="text-brand-700"
        :class="{ 'w-full justify-center': docked }"
        icon="i-heroicons-document-arrow-up"
        :label="alternative.label"
        :disabled="!canWrite"
        data-testid="studio-answer-import-start"
        @click="start(alternative)"
      />
    </div>

    <p v-if="refusalText" class="import-refusal" role="alert" data-testid="studio-answer-import-refusal">
      <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-4 w-4 shrink-0 text-ink-500" aria-hidden="true" />
      <span>{{ refusalText }}</span>
    </p>

    <!-- Each form on its row, until its draft can be opened -->
    <ul v-if="rows.length" class="import-rows" :aria-label="t('studio.online_form.rows_aria')">
      <li
        v-for="row in rows"
        :key="row.documentId"
        class="import-row"
        tabindex="-1"
        :data-status="row.status"
        :data-testid="`studio-answer-import-row-${row.documentId}`"
      >
        <UIcon
          :name="iconOf(row)"
          class="mt-0.5 h-4 w-4 shrink-0"
          :class="isWorking(row) ? 'text-brand-600 motion-safe:animate-spin' : (row.status === 'done' ? 'text-brand-600' : 'text-ink-400')"
          aria-hidden="true"
        />
        <span class="import-label" dir="auto">{{ row.label || t('studio.read.untitled') }}</span>
        <span class="import-state">
          <template v-if="isWorking(row)">{{ t('studio.online_form.reading') }}</template>
          <span v-if="row.status === 'done' && row.report" class="block" data-testid="studio-answer-import-partial">
            {{ t('dashboard.import.partial', { read: row.report.pages_read, total: row.report.pages_total }) }}
          </span>
          <UButton
            v-if="row.status === 'done'"
            color="primary"
            variant="link"
            size="xs"
            class="p-0 font-semibold"
            :trailing-icon="forwardIcon"
            :to="{ name: 'forms-slug-edit', params: { slug: row.form.slug } }"
            :label="t('studio.online_form.open')"
            :data-testid="`studio-answer-import-open-${row.documentId}`"
          />
          <span v-else-if="row.status === 'failed'" dir="auto">{{ row.error }}</span>
          <template v-else-if="row.status === 'skipped'">{{ t('studio.online_form.skipped') }}</template>
        </span>
      </li>
    </ul>
    <p class="sr-only" role="status">{{ liveText }}</p>
  </section>
</template>

<script setup>
/**
 * "הפכו את טופס 972 לטופס מקוון": the answer offers to import the form (or the
 * selection) as an online form. Started from here, each form is read and built
 * as a draft in Formy, its row saying so until the draft opens in the editor.
 * Beside the map it takes the checks' place, as a document's quotes and an
 * answer's folders do; on a narrower screen it follows the answer. The imports
 * are kept for the page's life (see `useStudioFormImport`).
 */
import { computed, nextTick, ref, useId } from 'vue'
import { useStudioFormImport } from '~/composables/studio/useStudioFormImport'
import { useAiQuota } from '~/composables/forms/useAiQuota'
import DocumentConversionNote from '~/components/pages/forms/create/DocumentConversionNote.vue'

const props = defineProps({
  workspaceId: { type: [String, Number], default: null },
  /** The answer this import belongs to (its message id): a refusal stays with it. */
  answerId: { type: [String, Number], default: null },
  /** The answer's `import_form` alternatives (normalised). */
  alternatives: { type: Array, required: true },
  /** What the answer says about importing, shown under the heading beside the map. */
  /** A library form's name by id ("טופס 972"), when the library knows it. */
  documentLabel: { type: Function, default: null },
  canWrite: { type: Boolean, default: true },
  /** In the side column beside the map, under its own heading. */
  docked: { type: Boolean, default: false },
})

const { t } = useI18n()
const { forwardIcon } = useAppDirection()
const imports = useStudioFormImport()
const { limits: aiLimits, refresh: refreshLimits } = useAiQuota({ workspaceId: () => props.workspaceId })
onMounted(refreshLimits)
const titleId = `studio-answer-import-${useId()}`
const rootEl = ref(null)

const ids = computed(() => [...new Set(props.alternatives.flatMap(alternative => alternative.documentIds))])

/** This answer's refusal, if one stands: the AI allowance hides the buttons, AI being down does not. */
const refusalHere = computed(() => (String(imports.refusal.value?.answerId) === String(props.answerId) ? imports.refusal.value : null))

/**
 * The answer's forms on their way, done or failed; under the AI allowance's
 * refusal, every form of the answer not started is said too ("לא יובא").
 */
const rows = computed(() => {
  const own = imports.rows.value.filter(row => String(row.workspaceId) === String(props.workspaceId) && ids.value.includes(row.documentId))
  if (refusalHere.value?.kind !== 'plan_limit') return own
  const shown = new Set(own.map(row => row.documentId))
  const unstarted = ids.value
    .filter(id => !shown.has(id))
    .map(id => ({ documentId: id, label: props.documentLabel?.(id) ?? '', status: 'skipped' }))
  return [...own, ...unstarted]
})

/** An alternative with a form not yet on its way can still be started. */
const startable = computed(() => {
  if (refusalHere.value?.kind === 'plan_limit') return []
  return props.alternatives.filter(alternative => alternative.documentIds.some(id => !imports.isActive(props.workspaceId, id)))
})

const refusalText = computed(() => {
  const kind = refusalHere.value?.kind
  if (!kind) return ''
  // "שאר" only when some of the answer's forms had already gone through.
  const someWent = rows.value.some(row => ['reading', 'done'].includes(row.status))
  if (someWent) return t(`studio.online_form.${kind}_rest`)
  const skipped = Math.max(1, rows.value.filter(row => row.status === 'skipped').length)
  return t(`studio.online_form.${kind}`, skipped)
})

function start(alternative) {
  if (!props.workspaceId) return
  const started = imports.add(props.workspaceId, alternative.documentIds.map(id => ({ id, label: props.documentLabel?.(id) ?? '' })), props.answerId)
  // The button that was pressed may be gone: focus goes to the first form now on its way.
  nextTick(() => rootEl.value?.querySelector(`[data-testid="studio-answer-import-row-${started[0]}"]`)?.focus())
}

function isWorking(row) {
  return ['queued', 'starting', 'reading'].includes(row.status)
}

function iconOf(row) {
  if (isWorking(row)) return 'i-heroicons-arrow-path'
  if (row.status === 'done') return 'i-heroicons-check-circle'
  if (row.status === 'failed') return 'i-heroicons-exclamation-circle'
  return 'i-heroicons-minus-circle'
}

/** Said when the work starts and when it ends, not at every look. */
const liveText = computed(() => {
  if (!rows.value.length) return ''
  const working = rows.value.filter(isWorking).length
  if (working) return t('studio.online_form.live_working', { count: working }, working)
  const done = rows.value.filter(row => row.status === 'done').length
  return done ? t('studio.online_form.summary', { count: done }, done) : t('studio.online_form.summary_none')
})
</script>

<style scoped>
.answer-import {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.5rem;
}

.import-title {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--color-ink-900);
}

.import-intro {
  font-size: 0.75rem;
  line-height: 1.25rem;
  color: var(--color-ink-600);
  text-wrap: pretty;
}

.import-starts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.answer-import.is-docked .import-starts {
  flex-direction: column;
  align-items: stretch;
}

.import-refusal {
  display: flex;
  align-items: flex-start;
  gap: 0.375rem;
  font-size: 0.8125rem;
  line-height: 1.25rem;
  color: var(--color-ink-800);
}

.import-rows {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.import-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  column-gap: 0.5rem;
  row-gap: 0.125rem;
  border-radius: var(--ui-radius);
  font-size: 0.8125rem;
  line-height: 1.25rem;
}

.import-row:focus-visible {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.import-label {
  font-weight: 600;
  color: var(--color-ink-900);
}

.import-state {
  color: var(--color-ink-600);
}

.import-row[data-status='failed'] .import-state {
  color: var(--color-ink-800);
}
</style>
