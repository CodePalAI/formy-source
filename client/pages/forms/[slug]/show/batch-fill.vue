<template>
  <div
    class="batch-fill-tab flex flex-col gap-4 pb-2"
    data-testid="batch-fill-tab"
  >
    <h2 class="sr-only">
      {{ $t('batch_fill.title') }}
    </h2>

    <!-- Loading: the shape of the tab, not a spinner in the middle of it. -->
    <div
      v-if="bench.stateQuery.isLoading.value"
      class="flex flex-col gap-4"
      aria-busy="true"
      :aria-label="$t('batch_fill.loading')"
    >
      <USkeleton class="h-16 w-full rounded-xl" />
      <USkeleton class="h-11 w-2/3 rounded-full" />
      <div class="flex flex-col gap-2 rounded-xl border border-ink-100 p-3">
        <USkeleton
          v-for="n in 8"
          :key="n"
          class="h-8 w-full"
        />
      </div>
    </div>

    <UAlert
      v-else-if="bench.stateQuery.isError.value"
      color="error"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="$t('batch_fill.load_failed_title')"
      :description="$t('batch_fill.load_failed_body')"
      :actions="[{ label: $t('batch_fill.retry'), color: 'error', variant: 'outline', onClick: () => bench.stateQuery.refetch() }]"
    />

    <BatchFillBlocked
      v-else-if="state && !state.enabled"
      kind="disabled"
      :form-slug="form.slug"
    />

    <BatchFillBlocked
      v-else-if="state && !state.entitled && !bench.hasList.value"
      :kind="state.plan?.trial_withheld ? 'trial' : 'plan'"
      :target-plan="state.plan?.target_plan || 'lite'"
      :form-slug="form.slug"
      @upgrade="requestUpgrade"
    />

    <BatchFillBlocked
      v-else-if="state && !eligible && !bench.hasList.value"
      kind="ineligible"
      :blockers="state.eligibility?.blockers ?? []"
      :form-slug="form.slug"
    />

    <template v-else-if="state">
      <!-- The list cannot be used here right now, but it stays readable. -->
      <UAlert
        v-if="!eligible"
        color="warning"
        variant="subtle"
        icon="i-heroicons-no-symbol"
        :title="$t('batch_fill.notices.ineligible_title')"
        :description="ineligibleSummary"
        data-testid="batch-fill-notice-ineligible"
      />
      <UAlert
        v-else-if="!state.entitled"
        color="info"
        variant="subtle"
        icon="i-heroicons-lock-closed"
        :title="$t('batch_fill.notices.plan_title', { plan: planLabel })"
        :description="$t('batch_fill.notices.plan_body')"
        :actions="[{ label: $t('batch_fill.blocked.plan_cta', { plan: planLabel }), color: 'primary', onClick: requestUpgrade }]"
      />

      <UAlert
        v-if="missingColumns.length"
        color="warning"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="$t('batch_fill.notices.missing_columns_title')"
        :description="$t('batch_fill.notices.missing_columns_body', { count: missingColumns.length }, missingColumns.length)"
      />

      <UAlert
        v-if="bench.conflict.value"
        color="warning"
        variant="subtle"
        icon="i-heroicons-users"
        :title="$t('batch_fill.notices.conflict_title')"
        :description="conflictBody"
        :actions="[
          { label: $t('batch_fill.notices.conflict_load'), color: 'neutral', variant: 'outline', onClick: () => bench.reloadAfterConflict() },
          { label: $t('batch_fill.notices.conflict_keep'), color: 'warning', onClick: () => saveList({ force: true }) },
        ]"
        data-testid="batch-fill-conflict"
      />

      <BatchFillIntro
        v-if="!bench.hasList.value && !bench.editing.value"
        :columns="introColumns"
        :locked="!canEdit"
        @paste="openImport('paste', $event)"
        @import="openImport($event)"
        @manual="startManual"
      />

      <template v-else>
        <!-- The list's own line: what it is, and the deliberate way to change it. -->
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div class="min-w-0 flex-1">
            <p class="text-sm font-semibold text-ink-900">
              {{ bench.editing.value ? $t('batch_fill.header.editing') : $t('batch_fill.header.list') }}
              <span class="font-normal text-ink-500">· {{ $t('batch_fill.header.rows', { count: bench.rows.value.length }, bench.rows.value.length) }}</span>
            </p>
            <p
              v-if="!bench.editing.value && savedLine"
              class="text-xs text-ink-500"
            >
              {{ savedLine }}
            </p>
            <p
              v-else-if="bench.editing.value"
              class="text-xs text-ink-500"
            >
              {{ $t('batch_fill.header.editing_hint') }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <template v-if="bench.editing.value">
              <BatchFillColumns
                :fields="bench.writableFields.value"
                :selected="bench.draft.columns"
                :max="state.limits?.max_list_columns ?? 30"
                @update:selected="bench.setColumns($event)"
              />
              <UButton
                color="neutral"
                variant="outline"
                class="batch-fill-press min-h-11"
                icon="i-heroicons-plus"
                :label="$t('batch_fill.header.add_row')"
                data-testid="batch-fill-add-row"
                @click="addManualRow"
              />
              <UButton
                color="neutral"
                variant="outline"
                class="batch-fill-press min-h-11"
                icon="i-heroicons-arrow-down-on-square-stack"
                :label="$t('batch_fill.header.import')"
                @click="openImport('paste')"
              />
            </template>
            <template v-else-if="mode === 'round'">
              <UButton
                v-if="canEdit"
                color="neutral"
                variant="outline"
                class="batch-fill-press min-h-11"
                icon="i-heroicons-pencil-square"
                :label="$t('batch_fill.header.edit_list')"
                data-testid="batch-fill-edit-list"
                @click="bench.startEditing()"
              />
              <UDropdownMenu
                :items="menuItems"
                :content="{ align: 'end' }"
              >
                <UButton
                  color="neutral"
                  variant="ghost"
                  class="batch-fill-press min-h-11 min-w-11"
                  icon="i-heroicons-ellipsis-horizontal"
                  :aria-label="$t('batch_fill.header.more')"
                />
              </UDropdownMenu>
            </template>
          </div>
        </div>

        <BatchFillRunStrip
          v-if="mode === 'run'"
          :run="bench.run.value"
          :form-slug="form.slug"
          :zip-busy="zipExport.busy.value"
          :zip-error="zipErrorText"
          :retrying="bench.retrying.value"
          @zip="downloadZip"
          @retry-failed="retryFailed"
        />

        <BatchFillSharedPanel
          v-if="mode === 'round'"
          :fields="bench.sharedFields.value"
          :automatic-fields="bench.automaticFields.value"
          :running-number="state.fields?.running_number ?? null"
          :values="bench.sharedValues.value"
          :origins="bench.sharedOrigins.value"
          :suggestions="bench.suggestions.value"
          :errors="sharedErrors"
          :default-open="!isMobile"
          @update="(id, value) => bench.setShared(id, value)"
          @use-suggestion="bench.useSuggestion"
        />

        <BatchFillToolbar
          v-if="mode !== 'run'"
          v-model:filter-on="bench.filter.on"
          v-model:since="bench.filter.since"
          v-model:search="bench.filter.search"
          :visible-count="bench.visibleRows.value.length"
          :total="bench.rows.value.length"
          :selected-count="bench.selectedCount.value"
          :selectable="mode === 'round' && canRun"
          @select-shown="bench.selectAllVisible()"
          @clear-selection="bench.clearSelection()"
        />

        <div
          v-if="mode === 'edit' && bench.rows.value.length === 0"
          class="rounded-xl border border-dashed border-ink-200 px-6 py-10 text-center"
        >
          <p class="text-sm font-medium text-ink-800">
            {{ $t('batch_fill.empty.edit_title') }}
          </p>
          <p class="mt-1 text-sm text-ink-500">
            {{ $t('batch_fill.empty.edit_body') }}
          </p>
        </div>

        <div
          v-else-if="displayRows.length === 0"
          class="rounded-xl border border-dashed border-ink-200 px-6 py-10 text-center"
          data-testid="batch-fill-empty-filter"
        >
          <p class="text-sm font-medium text-ink-800">
            {{ bench.filter.search ? $t('batch_fill.empty.search_title') : $t('batch_fill.empty.filter_title', { date: sinceLabel }) }}
          </p>
          <UButton
            class="batch-fill-press mt-3"
            color="neutral"
            variant="outline"
            :label="$t('batch_fill.empty.show_all')"
            @click="showAll"
          />
        </div>

        <template v-else>
          <BatchFillGrid
            v-if="!isMobile"
            ref="gridRef"
            :rows="displayRows"
            :columns="bench.columns.value"
            :shared-fields="bench.sharedFields.value"
            :mode="mode"
            :selected="bench.selected.value"
            :effective-value="bench.effectiveValue"
            :is-overridden="bench.isOverridden"
            :errors-by-row="errorsByRow"
            :run-items="bench.runItems.value"
            :current-key="currentKey"
            :expected-numbers="expectedNumbers"
            :form-slug="form.slug"
            :pdf-pending-ids="pdfPendingIds"
            :locked="mode === 'run' || !canEdit"
            :label="$t('batch_fill.grid.label')"
            @toggle="bench.toggleRow"
            @toggle-visible="toggleVisible"
            @edit-cell="onEditCell"
            @clear-cell="onClearCell"
            @paste="onGridPaste"
            @remove-row="removeRow"
            @undo="bench.undo()"
            @redo="bench.redo()"
            @pdf="downloadRowPdf"
            @fix="openFix"
          />
          <BatchFillCardList
            v-else
            :rows="displayRows"
            :columns="bench.columns.value"
            :shared-fields="bench.sharedFields.value"
            :mode="mode"
            :selected="bench.selected.value"
            :effective-value="bench.effectiveValue"
            :is-overridden="bench.isOverridden"
            :errors-by-row="errorsByRow"
            :run-items="bench.runItems.value"
            :current-key="currentKey"
            :expected-numbers="expectedNumbers"
            :form-slug="form.slug"
            :pdf-pending-ids="pdfPendingIds"
            :label="$t('batch_fill.grid.label')"
            @toggle="bench.toggleRow"
            @open="openSheet"
          />
        </template>

        <BatchFillBar
          :mode="mode"
          :selected-count="bench.selectedCount.value"
          :hidden-count="bench.hiddenSelectedCount.value"
          :totals="bench.totals.value"
          :error-rows="errorRowCount"
          :checking="bench.checking.value"
          :plan-locked="!state.entitled"
          :dirty="bench.dirty.value"
          :can-undo="bench.canUndo.value"
          :can-redo="bench.canRedo.value"
          :saving="bench.savingList.value"
          :run="bench.run.value"
          :reconnecting="bench.runReconnecting.value"
          @preview="openPreview()"
          @check="runCheck"
          @upgrade="requestUpgrade"
          @jump-error="jumpToFirstError"
          @cancel-run="cancelRun"
          @resume-run="resumeRun"
          @new-round="bench.newRound()"
          @save="saveList()"
          @discard="discardEdits"
          @undo="bench.undo()"
          @redo="bench.redo()"
        />
      </template>
    </template>

    <BatchFillImport
      v-model:open="importOpen"
      :fields="bench.writableFields.value"
      :columns="bench.columnIds.value"
      :existing-rows="bench.editing.value ? bench.draft.rows.length : bench.rows.value.length"
      :max-rows="state?.limits?.max_list_rows ?? 1000"
      :workspace-id="form.workspace_id"
      :normalize="normalizeCells"
      :is-mobile="isMobile"
      :initial-text="importText"
      @import="onImport"
    />

    <BatchFillConfirm
      v-model:open="confirmOpen"
      v-model:messages="messages"
      v-model:acknowledge-morning="acknowledgeMorning"
      :summary="bench.checkResult.value?.summary ?? null"
      :form-title="form.title"
      :shared-fields="bench.sharedFields.value"
      :shared-values="bench.sharedValues.value"
      :totals="bench.totals.value"
      :override-count="overrideCount"
      :pdf-enabled="!!form.pdf_settings?.enabled"
      :starting="bench.starting.value"
      :is-mobile="isMobile"
      @confirm="startRun"
    />

    <BatchFillPreview
      v-model:open="previewOpen"
      v-model:index="previewIndex"
      :form="form"
      :rows="previewRows"
      :answers-for="answersFor"
      :expected-for="row => expectedNumbers.get(row.key) ?? null"
      :title-for="rowTitle"
      :is-mobile="isMobile"
    />

    <BatchFillRowSheet
      v-model:open="sheetOpen"
      :row="sheetRow"
      :mode="mode"
      :columns="bench.columns.value"
      :shared-fields="bench.sharedFields.value"
      :effective-value="bench.effectiveValue"
      :is-overridden="bench.isOverridden"
      :errors="sheetRow ? errorsByRow.get(sheetRow.key) ?? null : null"
      :item="sheetRow ? bench.runItems.value.get(sheetRow.key) ?? null : null"
      :form-slug="form.slug"
      :pdf-pending="false"
      @set-value="onSheetValue"
      @clear-override="id => bench.clearOverride(sheetRow.key, id)"
      @apply-to-list="applyToList"
      @preview="openPreview(sheetRow?.key)"
      @remove="removeRow(sheetRow?.key)"
      @pdf="downloadRowPdf"
    />

    <UModal
      v-model:open="deleteOpen"
      :title="$t('batch_fill.delete.title')"
      :description="$t('batch_fill.delete.body', { count: bench.rows.value.length }, bench.rows.value.length)"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            :label="$t('batch_fill.delete.cancel')"
            @click="deleteOpen = false"
          />
          <UButton
            color="error"
            :loading="deleting"
            :label="$t('batch_fill.delete.confirm')"
            @click="deleteList"
          />
        </div>
      </template>
    </UModal>

    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ announcement }}
    </p>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, toRef, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import BatchFillBar from '~/components/batch-fill/BatchFillBar.vue'
import BatchFillBlocked from '~/components/batch-fill/BatchFillBlocked.vue'
import BatchFillCardList from '~/components/batch-fill/BatchFillCardList.vue'
import BatchFillColumns from '~/components/batch-fill/BatchFillColumns.vue'
import BatchFillConfirm from '~/components/batch-fill/BatchFillConfirm.vue'
import BatchFillGrid from '~/components/batch-fill/BatchFillGrid.vue'
import BatchFillImport from '~/components/batch-fill/BatchFillImport.vue'
import BatchFillIntro from '~/components/batch-fill/BatchFillIntro.vue'
import BatchFillPreview from '~/components/batch-fill/BatchFillPreview.vue'
import BatchFillRowSheet from '~/components/batch-fill/BatchFillRowSheet.vue'
import BatchFillRunStrip from '~/components/batch-fill/BatchFillRunStrip.vue'
import BatchFillSharedPanel from '~/components/batch-fill/BatchFillSharedPanel.vue'
import BatchFillToolbar from '~/components/batch-fill/BatchFillToolbar.vue'
import { useBatchFillWorkbench } from '~/composables/batch-fill/useBatchFillWorkbench'
import { useSubmissionExport } from '~/composables/useSubmissionExport'
import { useSubmissionPdf } from '~/composables/useSubmissionPdf'
import { handlePlanLimitError, openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { formPlanWorkspace, trialWithheldCopy } from '~/lib/plan/feature-gates'
import { readableServerMessage } from '~/lib/server-message.js'
import { applyBlockToShown, newRowKey } from '~/lib/batch-fill/grid-model.js'
import { createdSubmissionIds, isRunActive, runProgress } from '~/lib/batch-fill/runs.js'
import { listToCsv } from '~/lib/batch-fill/parse.js'

definePageMeta({
  middleware: ['auth', 'readonly-block'],
})

const props = defineProps({
  form: { type: Object, required: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const formRef = toRef(props, 'form')
const bench = useBatchFillWorkbench(formRef)
const state = computed(() => bench.state.value)
const isMobile = useMediaQuery('(max-width: 639px)')

useOpnSeoMeta({
  title: computed(() => `${t('batch_fill.title')} · ${props.form?.title ?? ''}`),
})

// ---- plan ---------------------------------------------------------------------

const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))

/**
 * Batch fill is sold on bulk send's plan feature (planFeatureFor). The server
 * says whether this workspace has it (`entitled`) and why not; the prompt
 * names batch fill, and in a trial explains that it waits for a subscription.
 */
function requestUpgrade() {
  const plan = state.value?.plan ?? {}
  const trial = plan.trial_withheld ? trialWithheldCopy(t, 'batch_fill') : null
  return openPlanLimitUpgrade(
    { type: 'plan_limit', code: 'batch_fill', feature: 'batch_fill', target_plan: plan.target_plan ?? null },
    {
      modal_title: trial?.title,
      modal_description: trial?.description,
      ...(trial ? { recommendedPlan: planWorkspace.value?.plan_tier } : {}),
      workspaceId: planWorkspace.value?.id,
    },
  )
}
const planLabel = computed(() => t(`plan_limits.plan_labels.${state.value?.plan?.target_plan || 'lite'}`))

const eligible = computed(() => state.value?.eligibility?.eligible !== false)
const canEdit = computed(() => !!state.value?.entitled && eligible.value)
const canRun = computed(() => canEdit.value && bench.hasList.value)

const ineligibleSummary = computed(() => (state.value?.eligibility?.blockers ?? [])
  .map(blocker => t(`batch_fill.blocked.reasons.${blocker.code}`))
  .join(' '))

function fail(error, fallback = 'batch_fill.errors.generic') {
  if (handlePlanLimitError(error)) return
  alert.error(readableServerMessage(error, { locale: locale.value }) || t(fallback))
}

// ---- modes ----------------------------------------------------------------------

const mode = computed(() => {
  if (bench.editing.value) return 'edit'
  if (bench.runUuid.value && bench.run.value) return 'run'
  return 'round'
})

const displayRows = computed(() => {
  if (mode.value === 'run') {
    const items = bench.runItems.value
    return bench.rows.value
      .filter(row => items.has(row.key))
      .sort((a, b) => items.get(a.key).position - items.get(b.key).position)
  }
  return bench.visibleRows.value
})

const missingColumns = computed(() => bench.list.value?.missing_columns ?? [])

const savedLine = computed(() => {
  const list = bench.list.value
  if (!list?.updated_at) return ''
  const when = new Intl.DateTimeFormat(locale.value === 'he' ? 'he-IL' : 'en-GB', {
    dateStyle: 'medium', timeZone: 'Asia/Jerusalem',
  }).format(new Date(list.updated_at))
  return list.updated_by?.name
    ? t('batch_fill.header.saved_by', { date: when, name: list.updated_by.name })
    : t('batch_fill.header.saved', { date: when })
})

const sinceLabel = computed(() => {
  const [year, month, day] = String(bench.filter.since).split('-')
  return year ? `${Number(day)}.${Number(month)}.${year}` : ''
})

function showAll() {
  bench.filter.on = false
  bench.filter.search = ''
}

/** The columns a new list starts with, so the example matches what a paste maps to. */
const introColumns = computed(() => bench.defaultColumns()
  .map(id => bench.fieldsById.value.get(id))
  .filter(Boolean))

// ---- editing the list -------------------------------------------------------------

function startManual() {
  bench.startEditing()
  addManualRow()
}

function addManualRow() {
  const row = bench.addRow({}, 'manual')
  if (isMobile.value) openSheet(row.key)
  else setTimeout(() => gridRef.value?.focusCell(row.key, bench.columnIds.value[0]), 0)
}

function removeRow(key) {
  if (!key) return
  bench.removeRows([key])
  sheetOpen.value = false
  announce(t('batch_fill.announce.row_removed'))
}

function onEditCell({ key, field, value }) {
  if (mode.value === 'edit') {
    bench.setCell(key, field, value)
    return
  }
  const row = bench.rows.value.find(candidate => candidate.key === key)
  if (!row) return
  const inherited = bench.columnIds.value.includes(field) ? row.values?.[field] : bench.sharedValues.value[field]
  if (String(inherited ?? '') === String(value ?? '')) bench.clearOverride(key, field)
  else bench.setOverride(key, field, value)
}

function onClearCell({ key, field }) {
  if (mode.value === 'edit') bench.setCell(key, field, null)
  else bench.clearOverride(key, field)
}

function onGridPaste({ start, block, columnIds }) {
  if (mode.value === 'edit') {
    const { changed, overflow } = applyBlockToShown(displayRows.value, start, block, columnIds)
    bench.setCells(changed)
    if (overflow > 0) {
      // Rows past the end of the list are added, not dropped: the owner
      // pasted them on purpose, into a list being edited.
      const extra = block.slice(block.length - overflow).map(cells => ({
        values: Object.fromEntries(cells.map((cell, index) => [columnIds[start.col + index], cell]).filter(([id, cell]) => id && cell !== '')),
        source: 'paste',
      }))
      bench.addRows(extra)
    }
    announce(t('batch_fill.announce.pasted', { count: changed.length }, changed.length))
    return
  }
  const rows = displayRows.value
  let count = 0
  block.forEach((cells, r) => {
    const row = rows[start.row + r]
    if (!row) return
    cells.forEach((cell, c) => {
      const field = columnIds[start.col + c]
      if (!field) return
      onEditCell({ key: row.key, field, value: cell })
      count += 1
    })
  })
  announce(t('batch_fill.announce.pasted', { count }, count))
}

function saveList(options = {}) {
  return bench.saveList(options)
    .then(() => {
      alert.success(t('batch_fill.saved'))
      announce(t('batch_fill.saved'))
    })
    .catch((error) => {
      if (bench.conflict.value) return
      fail(error, 'batch_fill.errors.save')
    })
}

const overlay = useOverlay()
const ConfirmationModal = defineAsyncComponent(() => import('~/components/global/ConfirmationModal.vue'))

/** A modal question for a step that cannot be taken back. */
function ask({ title, message, success, color = 'primary' }) {
  return overlay.create(ConfirmationModal, { destroyOnClose: true }).open({
    title,
    message,
    successLabel: success,
    failureLabel: t('batch_fill.keep_going'),
    color,
  }).then(answer => answer === true)
}

function discardEdits() {
  if (!bench.dirty.value) {
    bench.stopEditing()
    return
  }
  ask({ title: t('batch_fill.discard.title'), message: t('batch_fill.discard.body'), success: t('batch_fill.discard.confirm'), color: 'error' })
    .then((yes) => { if (yes) bench.stopEditing() })
}

const deleteOpen = ref(false)
const deleting = ref(false)

function deleteList() {
  deleting.value = true
  bench.deleteList()
    .then(() => {
      deleteOpen.value = false
      alert.success(t('batch_fill.delete.done'))
    })
    .catch(error => fail(error))
    .finally(() => { deleting.value = false })
}

function downloadList() {
  const fields = bench.columns.value
  const blob = new Blob([listToCsv(fields, bench.rows.value)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${props.form.slug || 'form'}-${t('batch_fill.list_filename')}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const menuItems = computed(() => [[
  { label: t('batch_fill.header.import'), icon: 'i-heroicons-arrow-down-on-square-stack', disabled: !canEdit.value, onSelect: () => { bench.startEditing(); openImport('paste') } },
  { label: t('batch_fill.header.download'), icon: 'i-heroicons-arrow-down-tray', onSelect: downloadList },
], [
  { label: t('batch_fill.header.delete'), icon: 'i-heroicons-trash', color: 'error', onSelect: () => { deleteOpen.value = true } },
]])

// ---- importing ---------------------------------------------------------------------

const importOpen = ref(false)
const importText = ref('')

function openImport(source = 'paste', text = '') {
  importText.value = source === 'paste' ? text : ''
  importOpen.value = true
}

const normalizeMutation = bench.api.normalize()

function normalizeCells(payload) {
  return normalizeMutation.mutateAsync(payload)
}

function onImport({ rows, columns, replace }) {
  const wasEditing = bench.editing.value
  if (!wasEditing) bench.startEditing()
  bench.addRows(rows, { replace, columns })
  if (wasEditing) {
    importOpen.value = false
    announce(t('batch_fill.announce.imported', { count: rows.length }, rows.length))
    return Promise.resolve()
  }
  // From the tab itself the preview was the review: save straight away.
  return bench.saveList()
    .then(() => {
      importOpen.value = false
      alert.success(t('batch_fill.import.added', { count: rows.length }, rows.length))
    })
    .catch((error) => {
      importOpen.value = false
      fail(error, 'batch_fill.errors.save')
    })
}

// ---- the round ---------------------------------------------------------------------

const gridRef = ref(null)
const messages = ref({ owner_email: true, respondent_copy: true, sms: true })
const acknowledgeMorning = ref(false)
const confirmOpen = ref(false)
const idempotencyKey = ref(null)

// The check's errors, and during a run a failed row's own: its cells say
// which field the form refused, not only the status cell.
const errorsByRow = computed(() => {
  const map = new Map(bench.errorsByRow.value)
  if (mode.value !== 'run') return map
  for (const [key, item] of bench.runItems.value) {
    if (item?.status !== 'failed' || !item.errors) continue
    const fieldErrors = Object.fromEntries(Object.entries(item.errors).filter(([id]) => id !== '_row'))
    if (Object.keys(fieldErrors).length) map.set(key, { ...(map.get(key) ?? {}), ...fieldErrors })
  }
  return map
})
const errorRowCount = computed(() => errorsByRow.value.size)
const sharedErrors = computed(() => bench.checkResult.value?.shared_errors ?? {})
const overrideCount = computed(() => Object.keys(bench.overrides.value)
  .filter(key => bench.selected.value.has(key)).length)

/**
 * The number each ticked row is expected to get, in list order, as the form
 * stores it. The server sends the next numbers already formatted (prefix,
 * padding), and the check sends them fresh; nothing is formatted here.
 */
const expectedNumbers = computed(() => {
  const map = new Map()
  if (mode.value !== 'round') return map
  const upcoming = bench.checkResult.value?.summary?.numbers?.values
    ?? state.value?.fields?.running_number?.upcoming
    ?? []
  if (!upcoming.length) return map
  let index = 0
  for (const row of bench.rows.value) {
    if (!bench.selected.value.has(row.key)) continue
    if (index >= upcoming.length) break
    map.set(row.key, upcoming[index])
    index += 1
  }
  return map
})

function toggleVisible() {
  const visible = displayRows.value.map(row => row.key)
  const allSelected = visible.length > 0 && visible.every(key => bench.selected.value.has(key))
  if (allSelected) {
    const next = new Set(bench.selected.value)
    visible.forEach(key => next.delete(key))
    bench.selected.value = next
  } else {
    bench.selectAllVisible()
  }
}

function runCheck() {
  if (!state.value?.entitled) return requestUpgrade()
  return bench.check({ messages: messages.value })
    .then((result) => {
      if (result.ok) {
        idempotencyKey.value = newRowKey()
        acknowledgeMorning.value = false
        confirmOpen.value = true
        return
      }
      if (result.summary?.capacity?.remaining !== null && result.summary?.capacity?.remaining < result.summary?.count) {
        alert.warning(t('batch_fill.errors.capacity', { remaining: result.summary.capacity.remaining }))
      }
      announce(t('batch_fill.announce.errors', { count: result.rows_with_errors }, result.rows_with_errors))
      jumpToFirstError()
    })
    .catch(error => fail(error, 'batch_fill.errors.check'))
}

function jumpToFirstError() {
  const first = bench.rows.value.find(row => errorsByRow.value.has(row.key))
  if (!first) return
  const fieldId = Object.keys(errorsByRow.value.get(first.key))[0]
  if (!displayRows.value.some(row => row.key === first.key)) showAll()
  if (isMobile.value) openSheet(first.key)
  else setTimeout(() => gridRef.value?.focusCell(first.key, fieldId), 0)
}

function startRun() {
  bench.startRun({
    idempotencyKey: idempotencyKey.value,
    messages: messages.value,
    acknowledgeMorning: acknowledgeMorning.value,
  })
    .then(() => {
      confirmOpen.value = false
      announce(t('batch_fill.announce.started'))
    })
    .catch((error) => {
      const code = error?.data?.code ?? error?.response?._data?.code
      if (code === 'list_conflict' || code === 'form_revision_conflict') {
        confirmOpen.value = false
        bench.stateQuery.refetch()
      }
      fail(error, 'batch_fill.errors.start')
    })
}

// ---- the run -------------------------------------------------------------------------

const currentKey = computed(() => {
  const run = bench.run.value
  if (!run || run.status !== 'running') return null
  const pending = (run.items ?? []).filter(item => item.status === 'pending').sort((a, b) => a.position - b.position)
  return pending[0]?.row_key ?? null
})

function cancelRun() {
  ask({ title: t('batch_fill.stop.title'), message: t('batch_fill.stop.body'), success: t('batch_fill.stop.confirm'), color: 'error' })
    .then((yes) => { if (yes) return bench.cancelRun() })
    .catch(error => fail(error))
}

function resumeRun() {
  bench.resumeRun().catch(error => fail(error))
}

function retryFailed() {
  const failed = (bench.run.value?.items ?? []).filter(item => item.status === 'failed')
  const items = failed.map(item => ({ id: item.id, overrides: bench.overrides.value[item.row_key] ?? {} }))
  bench.retryFailed(items).catch(error => fail(error))
}

/**
 * A failed row is corrected in its sheet, on every screen: the grid is locked
 * during a run, and the sheet both names what failed and takes a value for
 * this round only, which "retry" then sends.
 */
function openFix(row) {
  openSheet(row.key)
}

// Progress said aloud at milestones, not on every row.
let lastAnnounced = -1
watch(() => runProgress(bench.run.value).done, (done) => {
  const run = bench.run.value
  if (!run) return
  const { total } = runProgress(run)
  const milestone = Math.floor((done / Math.max(1, total)) * 4)
  if (!isRunActive(run)) {
    announce(t('batch_fill.announce.finished', { created: runProgress(run).created }, runProgress(run).created))
    lastAnnounced = -1
  } else if (milestone !== lastAnnounced) {
    lastAnnounced = milestone
    announce(t('batch_fill.bar.running', { created: runProgress(run).created, total }, runProgress(run).created))
  }
})

// ---- PDFs ------------------------------------------------------------------------

const { download: downloadSubmissionPdf, isPending: isPdfPending } = useSubmissionPdf()
// The grid and the cards take a set of response ids; the composable answers
// per id, reactively, so this run's created responses are asked one by one.
const pdfPendingIds = computed(() => new Set(
  [...bench.runItems.value.values()]
    .map(item => item?.submission_id)
    .filter(id => id && isPdfPending(id)),
))

function downloadRowPdf(item) {
  if (!item?.submission_id) return
  downloadSubmissionPdf(props.form, { id: item.submission_id }).catch(error => fail(error, 'batch_fill.errors.pdf'))
}

const zipExport = useSubmissionExport({ downloadPdf: () => Promise.resolve('download') })
const zipErrorText = computed(() => (zipExport.error.value ? t('batch_fill.errors.zip') : ''))

function downloadZip() {
  const ids = createdSubmissionIds(bench.run.value)
  if (!ids.length) return
  zipExport.start({
    context: { form: props.form, columns: {}, selectedIds: ids },
    format: 'pdf_zip',
    // Files named by receipt number and payer, not one folder per response id.
    payload: { format: 'pdf_zip', columns: {}, submissionIds: ids, pdf_names: 'readable' },
  })
}

// ---- preview, sheet ----------------------------------------------------------------

const previewOpen = ref(false)
const previewIndex = ref(0)
const previewRows = computed(() => {
  const selected = bench.rows.value.filter(row => bench.selected.value.has(row.key))
  return selected.length ? selected : displayRows.value.slice(0, 1)
})

function openPreview(key = null) {
  const index = key ? previewRows.value.findIndex(row => row.key === key) : 0
  previewIndex.value = Math.max(0, index)
  sheetOpen.value = false
  previewOpen.value = true
}

function answersFor(row) {
  const answers = {}
  for (const field of [...bench.columns.value, ...bench.sharedFields.value]) {
    const value = bench.effectiveValue(row, field.id)
    if (value !== undefined && value !== null && value !== '') answers[field.id] = value
  }
  return answers
}

function rowTitle(row) {
  const first = bench.columns.value[0]
  return first ? String(bench.effectiveValue(row, first.id) ?? '') : ''
}

const sheetOpen = ref(false)
const sheetKey = ref(null)
const sheetRow = computed(() => bench.rows.value.find(row => row.key === sheetKey.value) ?? null)

function openSheet(key) {
  sheetKey.value = key
  sheetOpen.value = true
}

function onSheetValue(fieldId, value) {
  if (!sheetRow.value) return
  onEditCell({ key: sheetRow.value.key, field: fieldId, value })
}

function applyToList(fieldId) {
  if (!sheetRow.value) return
  bench.applyOverrideToList(sheetRow.value.key, fieldId)
    .then(() => alert.success(t('batch_fill.saved')))
    .catch(error => fail(error, 'batch_fill.errors.save'))
}

// ---- conflict, announcements ---------------------------------------------------------

const conflictBody = computed(() => {
  const conflict = bench.conflict.value
  if (!conflict) return ''
  return conflict.updated_by?.name
    ? t('batch_fill.notices.conflict_body_named', { name: conflict.updated_by.name })
    : t('batch_fill.notices.conflict_body')
})

const announcement = ref('')
function announce(text) {
  announcement.value = ''
  setTimeout(() => { announcement.value = text }, 30)
}

onBeforeRouteLeave(() => {
  if (!bench.dirty.value) return true
  return ask({ title: t('batch_fill.discard.title'), message: t('batch_fill.discard.body'), success: t('batch_fill.discard.leave'), color: 'error' })
})
</script>

<style>
/* Press feedback for every control on the tab; scoped to it, off under reduced motion. */
.batch-fill-tab .batch-fill-press {
  transition: transform var(--dur-fast) var(--ease-out);
}
.batch-fill-tab .batch-fill-press:active {
  transform: scale(0.98);
}
@media (prefers-reduced-motion: reduce) {
  .batch-fill-tab .batch-fill-press,
  .batch-fill-tab .batch-fill-press:active {
    transition: none;
    transform: none;
  }
}
</style>
