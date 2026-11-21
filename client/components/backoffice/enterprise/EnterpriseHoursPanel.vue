<template>
  <div
    class="space-y-4"
    data-testid="enterprise-hours-panel"
  >
    <EnterpriseNoContract
      v-if="!contract"
      :customer="customer"
    />

    <template v-else>
      <dl class="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <div
          v-for="item in summaryItems"
          :key="item.key"
          class="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800"
          :data-testid="`enterprise-hours-${item.key}`"
        >
          <dt class="text-xs text-neutral-500 dark:text-neutral-400">
            {{ item.label }}
          </dt>
          <dd
            class="mt-1 text-lg font-semibold tabular-nums"
            :class="item.tone"
          >
            {{ item.value }}
          </dd>
        </div>
      </dl>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold">
                {{ t('admin.backoffice.enterprise.hours.title') }}
              </h3>
              <p class="text-xs text-neutral-500">
                {{ t('admin.backoffice.enterprise.hours.description') }}
              </p>
            </div>
            <div class="flex gap-2">
              <UButton
                size="sm"
                color="neutral"
                variant="outline"
                icon="i-heroicons-arrow-down-tray"
                :loading="exporting"
                @click="exportCsv"
              >
                {{ t('admin.backoffice.enterprise.ledger.export') }}
              </UButton>
              <UButton
                size="sm"
                icon="i-heroicons-plus"
                data-testid="enterprise-hours-new"
                @click="openEditor(null)"
              >
                {{ t('admin.backoffice.enterprise.hours.log') }}
              </UButton>
            </div>
          </div>
        </template>

        <div
          v-if="isLoading"
          class="space-y-2"
        >
          <USkeleton
            v-for="index in 3"
            :key="index"
            class="h-12 w-full"
          />
        </div>
        <UAlert
          v-else-if="isError && !data"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="t('admin.backoffice.enterprise.errors.load')"
        />
        <p
          v-else-if="!entries.length"
          class="text-sm text-neutral-500"
        >
          {{ t('admin.backoffice.enterprise.hours.empty') }}
        </p>
        <ul
          v-else
          class="divide-y divide-neutral-100 dark:divide-neutral-800"
        >
          <li
            v-for="entry in entries"
            :key="entry.id"
            class="py-3"
            :data-testid="`enterprise-hours-entry-${entry.id}`"
          >
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0 flex-1">
                <p class="flex flex-wrap items-center gap-2">
                  <span class="min-w-0 font-medium text-neutral-900 [overflow-wrap:anywhere] dark:text-neutral-100">{{ entry.title }}</span>
                  <UBadge
                    :color="hoursStatusColor(entry.status)"
                    variant="subtle"
                    size="sm"
                  >
                    {{ t(`admin.backoffice.enterprise.hours.status.${entry.status}`) }}
                  </UBadge>
                  <UBadge
                    color="neutral"
                    variant="outline"
                    size="sm"
                  >
                    {{ t(`admin.backoffice.enterprise.hours.category.${entry.category}`) }}
                  </UBadge>
                  <span
                    v-if="entry.uses_support_allowance"
                    class="text-sm text-neutral-600"
                  >{{ t('admin.backoffice.enterprise.hours.deduct.support') }}</span>
                  <span
                    v-else-if="!entry.deductible"
                    class="text-xs text-emerald-700 dark:text-emerald-400"
                  >{{ t('admin.backoffice.enterprise.hours.not_deducted') }}</span>
                  <span
                    v-else-if="entry.deduct_from === 'overage'"
                    class="text-xs text-amber-700 dark:text-amber-400"
                  >{{ t('admin.backoffice.enterprise.hours.billed_overage') }}</span>
                </p>
                <p
                  v-if="entry.description"
                  class="mt-0.5 line-clamp-2 text-sm text-neutral-600 dark:text-neutral-400"
                >
                  {{ entry.description }}
                </p>
                <p class="mt-1 flex flex-wrap gap-x-3 text-xs text-neutral-500">
                  <span>{{ t('admin.backoffice.enterprise.hours.estimate_line', { hours: number(entry.estimate_hours, locale) }) }}</span>
                  <span v-if="entry.approved_hours !== null && entry.approved_hours !== undefined">{{ t('admin.backoffice.enterprise.hours.cap_line', { hours: number(entry.approved_hours, locale) }) }}</span>
                  <bdi
                    v-if="entry.deduct_from === 'overage' && entry.approved_hour_rate_agorot != null"
                    dir="ltr"
                  >{{ money(entry.approved_hour_rate_agorot, locale) }} / {{ t('admin.backoffice.enterprise.hours.hours_value', { hours: 1 }) }}</bdi>
                  <span v-if="entry.actual_hours !== null">{{ t('admin.backoffice.enterprise.hours.actual_line', { hours: number(entry.actual_hours, locale) }) }}</span>
                  <span v-if="entry.approved_by_name">
                    {{ t('admin.backoffice.enterprise.hours.approved_line', { name: entry.approved_by_name, date: date(entry.approved_at, locale) }) }}
                    <template v-if="entry.approval_ref">· <bdi>{{ entry.approval_ref }}</bdi></template>
                  </span>
                  <span v-if="entry.workspace"><bdi>{{ entry.workspace.name }}</bdi></span>
                  <a
                    v-if="entry.link"
                    :href="entry.link"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-primary-700 hover:underline dark:text-primary-300"
                  >{{ t('admin.backoffice.enterprise.hours.link') }}</a>
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-1">
                <UButton
                  v-for="next in nextHoursStatuses(entry.status, entry.actual_hours)"
                  :key="next"
                  size="xs"
                  :color="next === 'cancelled' ? 'neutral' : 'primary'"
                  :variant="next === 'cancelled' ? 'ghost' : 'soft'"
                  :data-testid="`enterprise-hours-${entry.id}-to-${next}`"
                  @click="openTransition(entry, next)"
                >
                  {{ t(`admin.backoffice.enterprise.hours.move.${next}`) }}
                </UButton>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-heroicons-pencil-square"
                  :aria-label="t('admin.backoffice.enterprise.actions.edit_named', { name: entry.title })"
                  :data-testid="`enterprise-hours-${entry.id}-edit`"
                  @click="openEditor(entry)"
                />
                <UButton
                  v-if="entry.can_delete !== false"
                  size="xs"
                  color="error"
                  variant="ghost"
                  icon="i-heroicons-trash"
                  :aria-label="t('admin.backoffice.enterprise.actions.delete_named', { name: entry.title })"
                  @click="remove(entry)"
                />
              </div>
            </div>
          </li>
        </ul>
      </UCard>

      <UModal
        v-model:open="editorOpen"
        :title="editing ? t('admin.backoffice.enterprise.hours.edit_title') : t('admin.backoffice.enterprise.hours.new_title')"
        :description="t('admin.backoffice.enterprise.hours.editor_description')"
      >
        <template #body>
          <form
            id="enterprise-hours-form"
            class="grid gap-4 sm:grid-cols-2"
            data-testid="enterprise-hours-form"
            @submit.prevent="saveEntry"
          >
            <UFormField
              :label="t('admin.backoffice.enterprise.hours.fields.title')"
              required
              class="sm:col-span-2"
            >
              <UInput
                v-model="editor.title"
                :dir="fieldDir(editor.title)"
                :disabled="detailsLocked"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :label="t('admin.backoffice.enterprise.hours.fields.description')"
              class="sm:col-span-2"
            >
              <UTextarea
                v-model="editor.description"
                :dir="fieldDir(editor.description)"
                :disabled="detailsLocked"
                :rows="3"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :label="t('admin.backoffice.enterprise.hours.fields.category')"
              required
            >
              <USelect
                v-model="editor.category"
                :disabled="detailsLocked || editing?.accounting_version === 1"
                :items="categoryItems"
                class="w-full"
                @update:model-value="(value) => { editor.deduct_from = defaultDeductFor(value, contract.quotas?.support_hours) }"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.hours.fields.deduct_from')">
              <USelect
                v-model="editor.deduct_from"
                :disabled="detailsLocked || editing?.accounting_version === 1"
                :items="deductItems"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :label="t('admin.backoffice.enterprise.hours.fields.estimate')"
              :error="isHalfHourStep(editor.estimate_hours) ? undefined : t('admin.backoffice.enterprise.hours.half_hours')"
            >
              <UInput
                v-model="editor.estimate_hours"
                :disabled="detailsLocked"
                type="number"
                dir="ltr"
                min="0"
                step="0.5"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-if="editing && ['in_progress', 'done'].includes(editing.status)"
              :label="t('admin.backoffice.enterprise.hours.fields.actual')"
              :required="actualRequired"
              :error="actualError"
            >
              <UInput
                v-model="editor.actual_hours"
                type="number"
                dir="ltr"
                min="0"
                step="0.5"
                class="w-full"
                data-testid="enterprise-hours-edit-actual"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.hours.fields.workspace_id')">
              <UInput
                v-model="editor.workspace_id"
                :disabled="detailsLocked"
                type="number"
                dir="ltr"
                min="1"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :label="t('admin.backoffice.enterprise.hours.fields.link')"
              class="sm:col-span-2"
            >
              <UInput
                v-model="editor.link"
                :disabled="detailsLocked"
                type="url"
                dir="ltr"
                class="w-full"
              />
            </UFormField>
            <UAlert
              v-if="detailsLocked"
              class="sm:col-span-2"
              color="info"
              variant="subtle"
              :title="t('admin.backoffice.enterprise.hours.reapproval_help')"
            />
            <UAlert
              v-if="editorError"
              class="sm:col-span-2"
              color="error"
              variant="subtle"
              icon="i-heroicons-exclamation-triangle"
              :title="editorError"
            />
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              @click="editorOpen = false"
            >
              {{ t('admin.backoffice.enterprise.actions.cancel') }}
            </UButton>
            <UButton
              type="submit"
              form="enterprise-hours-form"
              :loading="savingEntry"
              :disabled="!canSaveEntry"
              data-testid="enterprise-hours-save"
            >
              {{ t('admin.backoffice.enterprise.actions.save') }}
            </UButton>
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="transitionOpen"
        :title="transitionTarget ? t(`admin.backoffice.enterprise.hours.move.${transitionTarget.status}`) : ''"
        :description="transitionTarget ? transitionTarget.entry.title : ''"
      >
        <template #body>
          <div
            v-if="transitionTarget"
            class="space-y-4"
          >
            <template v-if="transitionTarget.status === 'approved'">
              <p class="text-sm text-neutral-600 dark:text-neutral-400">
                {{ t('admin.backoffice.enterprise.hours.approve_help') }}
              </p>
              <p
                v-if="transitionTarget.entry.deduct_from === 'overage'"
                class="text-sm font-medium"
              >
                <bdi dir="ltr">{{ money(contract.hour_rate_agorot, locale) }} / {{ t('admin.backoffice.enterprise.hours.hours_value', { hours: 1 }) }}</bdi>
              </p>
              <UFormField
                :label="t('admin.backoffice.enterprise.hours.fields.approved_by')"
              >
                <UInput
                  v-model="transition.approved_by_name"
                  :dir="fieldDir(transition.approved_by_name)"
                  class="w-full"
                  data-testid="enterprise-hours-approved-by"
                />
              </UFormField>
              <UFormField
                :label="t('admin.backoffice.enterprise.hours.fields.approval_ref')"
                :description="t('admin.backoffice.enterprise.hours.approval_ref_help')"
                :required="transitionTarget.entry.deductible"
              >
                <UInput
                  v-model="transition.approval_ref"
                  :dir="fieldDir(transition.approval_ref)"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                v-if="approvalDocuments.length"
                :label="t('admin.backoffice.enterprise.hours.fields.approval_document')"
              >
                <USelect
                  v-model="transition.approval_document_id"
                  :items="approvalDocuments"
                  class="w-full"
                />
              </UFormField>
            </template>
            <UFormField
              v-else-if="transitionTarget.status === 'done'"
              :label="t('admin.backoffice.enterprise.hours.fields.actual')"
              :description="t('admin.backoffice.enterprise.hours.actual_help')"
              :error="isHalfHourStep(transition.actual_hours) ? undefined : t('admin.backoffice.enterprise.hours.half_hours')"
              required
            >
              <UInput
                v-model="transition.actual_hours"
                type="number"
                dir="ltr"
                min="0"
                step="0.5"
                class="w-full"
                data-testid="enterprise-hours-actual"
              />
            </UFormField>
            <p
              v-else
              class="text-sm text-neutral-600 dark:text-neutral-400"
            >
              {{ t('admin.backoffice.enterprise.hours.confirm_move') }}
            </p>
            <UAlert
              v-if="transitionError"
              color="error"
              variant="subtle"
              icon="i-heroicons-exclamation-triangle"
              :title="transitionError"
            />
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              @click="transitionOpen = false"
            >
              {{ t('admin.backoffice.enterprise.actions.back') }}
            </UButton>
            <UButton
              :loading="transitionHours.isPending.value"
              :disabled="!canTransition"
              data-testid="enterprise-hours-transition-confirm"
              @click="submitTransition"
            >
              {{ t('admin.backoffice.enterprise.actions.confirm') }}
            </UButton>
          </div>
        </template>
      </UModal>
    </template>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { backofficeApi } from '~/api/backoffice'
import { downloadCsv } from '~/composables/useBackofficeExport'
import { useBackofficeEnterpriseHours, useBackofficeEnterpriseMutations } from '~/composables/query/useBackofficeEnterprise.js'
import { fieldDir } from '~/lib/bidi.js'
import {
  HOURS_CATEGORIES,
  HOURS_DEDUCT,
  HOURS_FREE_CATEGORIES,
  csvText,
  date,
  defaultDeductFor,
  hoursStatusColor,
  isHalfHourStep,
  money,
  nextHoursStatuses,
  number,
  stepUpTarget,
} from '~/lib/backoffice/enterprise.js'
import EnterpriseNoContract from './EnterpriseNoContract.vue'

/**
 * The development-hours bank: every request is estimated in writing, approved
 * by the customer, then worked and logged at actual time in half-hour steps.
 * Support has a separate allowance. Additional work needs its own approval.
 */
const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const contractId = computed(() => props.contract?.id || null)

const { data, isLoading, isError } = useBackofficeEnterpriseHours(contractId)
const { addHours, updateHours, transitionHours, removeHours } = useBackofficeEnterpriseMutations()
const { guarded, errorMessage } = useEnterpriseStepUp(computed(() => props.stepUpRequired))

const entries = computed(() => data.value?.data || [])
const summary = computed(() => data.value?.summary || null)

const summaryItems = computed(() => {
  const s = summary.value || {}
  const hours = (value) => t('admin.backoffice.enterprise.hours.hours_value', { hours: number(value ?? 0, locale.value) })
  return [
    { key: 'bank', label: t('admin.backoffice.enterprise.hours.summary.bank'), value: s.bank_hours === null || s.bank_hours === undefined ? '—' : hours(s.bank_hours), tone: '' },
    { key: 'used', label: t('admin.backoffice.enterprise.hours.summary.used'), value: hours(s.used_hours), tone: '' },
    {
      key: 'remaining',
      label: t('admin.backoffice.enterprise.hours.summary.remaining'),
      value: s.remaining_hours === null || s.remaining_hours === undefined ? '—' : hours(s.remaining_hours),
      tone: Number(s.remaining_hours) <= 0 && s.bank_hours ? 'text-red-700 dark:text-red-400' : '',
    },
    { key: 'committed', label: t('admin.backoffice.enterprise.hours.summary.committed'), value: hours(s.committed_hours), tone: '' },
    {
      key: 'overage-committed',
      label: t('admin.backoffice.enterprise.hours.summary.overage_committed'),
      value: s.overage_committed_hours == null ? '—' : number(s.overage_committed_hours, locale.value),
      tone: '',
    },
    { key: 'free', label: t('admin.backoffice.enterprise.hours.summary.free'), value: hours(s.free_hours), tone: '' },
    ...(s.support_hours === null || s.support_hours === undefined ? [] : [
      { key: 'support', label: t('admin.backoffice.enterprise.hours.summary.support'), value: `${hours(s.support_used_hours)} / ${hours(s.support_hours)}`, tone: '' },
      { key: 'support-remaining', label: t('admin.backoffice.enterprise.hours.summary.support_remaining'), value: hours(s.support_remaining_hours), tone: '' },
      { key: 'support-committed', label: t('admin.backoffice.enterprise.hours.summary.support_committed'), value: hours(s.support_committed_hours), tone: '' },
    ]),
    {
      key: 'overage',
      label: t('admin.backoffice.enterprise.hours.summary.overage'),
      value: `${hours(s.overage_hours)} · ${money(s.overage_agorot ?? 0, locale.value)}`,
      tone: Number(s.overage_hours) > 0 ? 'text-amber-700 dark:text-amber-400' : '',
    },
  ]
})

const categoryItems = computed(() => HOURS_CATEGORIES.map((value) => ({ value, label: t(`admin.backoffice.enterprise.hours.category.${value}`) })))
const deductItems = computed(() => HOURS_DEDUCT.filter((value) => {
  if (HOURS_FREE_CATEGORIES.includes(editor.category)) return value === 'none'
  if (value === 'support') return editor.category === 'support' && props.contract?.quotas?.support_hours != null
  if (value === 'none') return !['additional_onboarding', 'additional_training'].includes(editor.category)
    && !(editor.category === 'support' && props.contract?.quotas?.support_hours != null)
  return true
}).map((value) => ({ value, label: t(`admin.backoffice.enterprise.hours.deduct.${value}`) })))

const editorOpen = ref(false)
const editing = ref(null)
const savingEntry = ref(false)
const editorError = ref('')
const editor = reactive({})
const detailsLocked = computed(() => editing.value && editing.value.status !== 'estimate')

function openEditor(entry) {
  editing.value = entry
  Object.assign(editor, {
    title: entry?.title || '',
    description: entry?.description || '',
    category: entry?.category || 'feature',
    deduct_from: entry?.deduct_from || defaultDeductFor(entry?.category || 'feature', props.contract?.quotas?.support_hours),
    estimate_hours: entry?.estimate_hours ?? '',
    actual_hours: entry?.actual_hours ?? '',
    workspace_id: entry?.workspace?.id ?? '',
    link: entry?.link || '',
  })
  editorError.value = ''
  editorOpen.value = true
}

const hoursOrNull = (value) => (value === '' || value === null || value === undefined ? null : Number(value))

const actualRequired = computed(() => editing.value?.status === 'done' || Number(editing.value?.actual_hours) > 0)
const actualError = computed(() => {
  if (!isHalfHourStep(editor.actual_hours)) return t('admin.backoffice.enterprise.hours.half_hours')
  if (actualRequired.value && hoursOrNull(editor.actual_hours) === null) return t('admin.backoffice.enterprise.hours.actual_required')
  if (editing.value?.status === 'in_progress' && hoursOrNull(editor.actual_hours) < editing.value.actual_hours) return t('admin.backoffice.enterprise.hours.reapproval_help')
  if (editing.value?.category !== 'bugfix' && editing.value?.approved_hours != null && hoursOrNull(editor.actual_hours) > editing.value.approved_hours) return t('admin.backoffice.enterprise.hours.actual_help')
  return undefined
})

const canSaveEntry = computed(() => (
  editor.title?.trim()
  && editor.category
  && isHalfHourStep(editor.estimate_hours)
  && (!editing.value || !['in_progress', 'done'].includes(editing.value.status) || !actualError.value)
  && !savingEntry.value
))

function saveEntry() {
  if (!canSaveEntry.value) return
  savingEntry.value = true
  editorError.value = ''
  const payload = {
    title: editor.title.trim(),
    description: editor.description || null,
    category: editor.category,
    deduct_from: editor.deduct_from,
    estimate_hours: hoursOrNull(editor.estimate_hours),
    workspace_id: editor.workspace_id === '' ? null : Number(editor.workspace_id),
    link: editor.link || null,
  }
  if (editing.value && ['in_progress', 'done'].includes(editing.value.status)) {
    payload.actual_hours = hoursOrNull(editor.actual_hours)
  }

  const request = editing.value
    ? updateHours.mutateAsync({ entryId: editing.value.id, data: payload })
    : addHours.mutateAsync({ contractId: props.contract.id, data: payload })

  request
    .then(() => {
      editorOpen.value = false
      alert.success(t('admin.backoffice.enterprise.hours.saved'))
    })
    .catch((error) => {
      editorError.value = errorMessage(error)
    })
    .finally(() => {
      savingEntry.value = false
    })
}

const transitionOpen = ref(false)
const transitionTarget = ref(null)
const transitionError = ref('')
const transition = reactive({ approved_by_name: '', approval_ref: '', approval_document_id: null, actual_hours: '' })

const approvalDocuments = computed(() => (props.customer.documents || [])
  .filter((item) => ['approval', 'other', 'po'].includes(item.kind))
  .map((item) => ({ value: item.id, label: item.title })))

function openTransition(entry, status) {
  transitionTarget.value = { entry, status }
  Object.assign(transition, {
    approved_by_name: '',
    approval_ref: '',
    approval_document_id: null,
    actual_hours: entry.actual_hours ?? entry.estimate_hours ?? '',
  })
  transitionError.value = ''
  transitionOpen.value = true
}

const canTransition = computed(() => {
  const target = transitionTarget.value
  if (!target) return false
  if (target.status === 'approved') {
    const written = transition.approval_ref.trim() !== '' || transition.approval_document_id !== null
    return target.entry.deductible ? written : written || transition.approved_by_name.trim() !== ''
  }
  if (target.status === 'done') return transition.actual_hours !== '' && isHalfHourStep(transition.actual_hours)
    && (target.entry.category === 'bugfix' || target.entry.approved_hours == null || Number(transition.actual_hours) <= target.entry.approved_hours)
  return true
})

function submitTransition() {
  if (!canTransition.value) return
  const { entry, status } = transitionTarget.value
  const payload = { status }
  if (status === 'approved') {
    payload.approved_by_name = transition.approved_by_name.trim()
    payload.approval_scope = entry.approval_scope
    payload.approval_ref = transition.approval_ref || null
    if (transition.approval_document_id) payload.approval_document_id = transition.approval_document_id
  }
  if (status === 'done') payload.actual_hours = Number(transition.actual_hours)

  transitionError.value = ''
  transitionHours.mutateAsync({ entryId: entry.id, data: payload })
    .then(() => {
      transitionOpen.value = false
      alert.success(t('admin.backoffice.enterprise.hours.moved'))
    })
    .catch((error) => {
      transitionError.value = errorMessage(error)
    })
}

function remove(entry) {
  alert.confirm(
    t('admin.backoffice.enterprise.hours.delete_confirm', { title: entry.title }),
    () => {
      guarded('enterprise.destructive', stepUpTarget('hours', entry.id), {}, (body) => removeHours.mutateAsync({ entryId: entry.id, data: body }))
        .then(() => alert.success(t('admin.backoffice.enterprise.hours.deleted')))
        .catch((error) => alert.error(errorMessage(error)))
    },
    null,
    10000,
    { color: 'error', successLabel: t('admin.backoffice.enterprise.actions.delete') },
  )
}

const exporting = ref(false)
function exportCsv() {
  exporting.value = true
  backofficeApi.enterprise.hoursCsv(props.contract.id)
    .then((body) => downloadCsv(csvText(body), `${props.customer.slug}-hours.csv`))
    .catch(() => alert.error(t('admin.backoffice.enterprise.errors.export')))
    .finally(() => {
      exporting.value = false
    })
}
</script>
