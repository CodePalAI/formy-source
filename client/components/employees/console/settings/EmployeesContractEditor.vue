<template>
  <div class="space-y-6" data-testid="employees-contract-editor">
    <div class="flex flex-wrap items-start gap-3">
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-heroicons-arrow-right"
        class="emp-back -ms-2"
        :label="t('employees.settings.contracts_back')"
        @click="$emit('close')"
      />
      <div class="flex w-full flex-wrap items-center gap-x-3 gap-y-1">
        <h3 class="min-w-0 text-xl font-semibold text-ink-900">{{ contract.name }}</h3>
        <span class="rounded-full px-2 py-0.5 text-xs font-medium" :class="statusTone">{{ t(`employees.settings.contract_status.${contract.status}`) }}</span>
        <span v-if="contract.is_sample" class="rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-600">{{ t('employees.sample_badge') }}</span>
        <span v-if="contract.cases_count" class="text-sm tabular-nums text-ink-500">{{ t('employees.settings.contract_cases', { count: contract.cases_count }) }}</span>
      </div>
    </div>

    <!-- What Formy read from the file, to take as is or correct. -->
    <div
      v-if="contract.status === 'needs_review' && contract.proposed"
      class="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--color-state-review-edge)] bg-[var(--color-state-review-surface)] px-4 py-3 text-sm"
    >
      <UIcon name="i-heroicons-sparkles" class="h-5 w-5 shrink-0 text-[var(--color-state-review-ink)]" aria-hidden="true" />
      <p class="min-w-0 flex-1 text-[var(--color-state-review-ink)]">
        {{ t('employees.settings.proposal_read') }}
        <span class="font-medium">{{ proposalSummary }}</span>
      </p>
      <UButton size="sm" color="neutral" variant="outline" :label="t('employees.settings.proposal_use')" @click="useProposal" />
    </div>

    <div class="grid gap-8 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      <!-- Details -->
      <form class="space-y-5" :aria-label="t('employees.settings.contract_details')" @submit.prevent="save">
        <UFormField :label="t('employees.settings.contract_name')" name="name" required :error="errors.name || undefined">
          <UInput v-model="form.name" :dir="fieldDir(form.name)" name="name" class="w-full" maxlength="200" />
        </UFormField>
        <UFormField :label="t('employees.settings.contract_role')" name="role" :error="errors.role || undefined">
          <UInput v-model="form.role" :dir="fieldDir(form.role)" name="role" class="w-full" maxlength="200" :placeholder="t('employees.settings.contract_role_placeholder')" />
        </UFormField>
        <UFormField :label="t('employees.settings.contract_rate')" name="hourly_rate" :error="errors.hourly_rate || undefined">
          <div dir="ltr">
            <UInput v-model="form.hourly_rate" name="hourly_rate" inputmode="decimal" dir="ltr" class="w-full tabular-nums" :placeholder="t('employees.settings.contract_rate_placeholder')">
              <template #leading>
                <span class="text-sm text-ink-500" aria-hidden="true">₪</span>
              </template>
            </UInput>
          </div>
        </UFormField>

        <fieldset class="space-y-2">
          <legend class="text-sm font-medium text-ink-800">{{ t('employees.settings.contract_extra_docs') }}</legend>
          <p class="text-xs text-ink-500">{{ t('employees.settings.contract_extra_docs_help') }}</p>
          <p v-if="!optionalTypes.length" class="text-sm text-ink-500">{{ t('employees.settings.contract_extra_docs_none') }}</p>
          <ul v-else class="space-y-1.5">
            <li v-for="type in optionalTypes" :key="type.id">
              <UCheckbox
                :model-value="viaType(type) || form.extra.includes(String(type.id))"
                :disabled="viaType(type)"
                :label="`${type.index_number} · ${type.name}`"
                :description="viaType(type) ? t('employees.settings.contract_extra_via_type') : undefined"
                @update:model-value="(on) => toggleExtra(type.id, on)"
              />
            </li>
          </ul>
        </fieldset>

        <fieldset class="space-y-2">
          <legend class="text-sm font-medium text-ink-800">{{ t('employees.settings.summary_fields') }}</legend>
          <p class="text-xs text-ink-500">{{ t('employees.settings.contract_summary_help') }}</p>
          <div v-for="(field, i) in form.summary_fields" :key="i" class="flex items-center gap-2">
            <UInput
              v-model="field.label"
              :dir="fieldDir(field.label)"
              class="flex-1"
              maxlength="100"
              :aria-label="t('employees.settings.summary_field_label', { n: i + 1 })"
              :placeholder="t('employees.settings.summary_field_placeholder')"
            />
            <UButton color="neutral" variant="ghost" icon="i-heroicons-x-mark" :aria-label="t('employees.settings.remove')" @click="form.summary_fields.splice(i, 1)" />
          </div>
          <UButton
            v-if="form.summary_fields.length < 2"
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-plus"
            :label="t('employees.settings.add_summary_field')"
            @click="form.summary_fields.push({ key: '', label: '' })"
          />
          <p v-if="errors.summary_fields" class="text-xs text-[var(--color-state-danger)]">{{ errors.summary_fields }}</p>
        </fieldset>

        <div class="space-y-2 border-t border-ink-100 pt-4">
          <p class="text-sm font-medium text-ink-800">{{ t('employees.settings.contract_file') }}</p>
          <p v-if="contract.file" class="flex items-center gap-2 text-sm text-ink-600">
            <UIcon name="i-heroicons-document-text" class="h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
            <bdi class="min-w-0 truncate">{{ contract.file.name }}</bdi>
            <span v-if="contract.file.page_count" class="shrink-0 tabular-nums text-ink-500">· {{ t('employees.settings.pages_count', { count: contract.file.page_count }) }}</span>
          </p>
          <p v-else class="text-sm text-ink-500">{{ t('employees.settings.contract_no_file') }}</p>
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-arrow-up-tray"
            :label="contract.file ? t('employees.settings.contract_replace') : t('employees.settings.contract_upload')"
            :loading="replacing"
            @click="fileInput?.click()"
          />
          <input ref="fileInput" type="file" accept=".pdf,.doc,.docx,application/pdf" class="sr-only" tabindex="-1" aria-hidden="true" @change="replaceFile">
          <p v-if="fileError" class="text-xs text-[var(--color-state-danger)]" role="alert">{{ fileError }}</p>
        </div>

        <div class="border-t border-ink-100 pt-4">
          <UButton
            color="error"
            variant="ghost"
            size="sm"
            icon="i-heroicons-archive-box"
            :label="t('employees.settings.contract_archive')"
            @click="archiveOpen = true"
          />
        </div>
      </form>

      <!-- Spots -->
      <section class="min-w-0 space-y-2" :aria-labelledby="mapperHeadingId">
        <h4 :id="mapperHeadingId" class="text-base font-semibold text-ink-900">{{ t('employees.settings.spot_title') }}</h4>
        <p class="text-sm text-ink-600">{{ t('employees.settings.spot_lede') }}</p>
        <EmployeesSpotMapper
          v-if="contract.has_pages || fileQuery.isLoading.value"
          v-model="form.spots"
          :pages="filePages"
          :fields="spotFields"
          :loading="fileQuery.isLoading.value"
        />
        <p v-else class="rounded-xl bg-ink-50/70 px-4 py-6 text-center text-sm text-ink-600">
          {{ contract.file ? t('employees.settings.spot_no_pages') : t('employees.settings.spot_needs_file') }}
        </p>
      </section>
    </div>

    <!-- Save stays in reach while the pages scroll. -->
    <div class="emp-savebar sticky bottom-0 z-10 flex flex-wrap items-center gap-3 border-t border-ink-100 py-3">
      <UButton
        :label="contract.status === 'needs_review' ? t('employees.settings.contract_approve') : t('common.save')"
        :loading="state === 'saving'"
        data-testid="employees-contract-save"
        @click="save"
      />
      <EmployeesSaveState :state="state" :error-text="errorText" />
      <span v-if="dirty && state !== 'saving'" class="ms-auto text-xs text-ink-500">{{ t('employees.settings.unsaved') }}</span>
    </div>

    <UModal
      v-model:open="archiveOpen"
      :title="t('employees.settings.contract_archive_title', { name: contract.name })"
      :description="contract.cases_count ? t('employees.settings.contract_archive_body_used', { count: contract.cases_count }) : t('employees.settings.contract_archive_body')"
      :content="{ dir: direction }"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" :disabled="archiving" @click="archiveOpen = false" />
          <UButton color="error" :label="t('employees.settings.archive_confirm')" :loading="archiving" @click="archive" />
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
/**
 * One contract type: its details, the extra documents it asks for, and the
 * spots its values fill on the contract's pages. Saving a proposal Formy
 * read from the file approves it (`status: ready`).
 */
import { computed, reactive, ref, useId, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { fieldDir } from '~/lib/bidi.js'
import { SPOT_FIELDS } from '~/lib/employees/contract-spots'
import { formatMoney, parseMoney } from '~/lib/employees/format'
import EmployeesSaveState from '~/components/employees/console/settings/EmployeesSaveState.vue'
import EmployeesSpotMapper from '~/components/employees/console/settings/EmployeesSpotMapper.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useContractFile, useEmployeesCache } from '~/composables/employees/useEmployeesQueries'
import { fieldErrors } from '~/composables/employees/serverErrors'
import { CONTRACT_MAX_BYTES, appendContractParts, prepareContractFile } from '~/composables/employees/contractPrep'

const props = defineProps({
  contract: { type: Object, required: true },
  documentTypes: { type: Array, default: () => [] },
  settings: { type: Object, default: null },
})

const emit = defineEmits(['close'])

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const mapperHeadingId = `emp-mapper-${useId()}`

const fileQuery = useContractFile(computed(() => props.contract.id), { enabled: computed(() => props.contract.has_pages === true) })
const filePages = computed(() => fileQuery.data.value?.pages ?? [])

const form = reactive({ name: '', role: '', hourly_rate: '', extra: [], summary_fields: [], spots: [] })
const baseline = ref('')
const errors = ref({})
const state = ref('idle')
const errorText = ref('')
const fileInput = ref(null)
const replacing = ref(false)
const fileError = ref('')
const archiveOpen = ref(false)
const archiving = ref(false)

function snapshot() {
  return JSON.stringify([form.name, form.role, String(form.hourly_rate ?? ''), [...form.extra].sort(), form.summary_fields, form.spots])
}

function load(contract) {
  form.name = contract.name ?? ''
  form.role = contract.role ?? ''
  form.hourly_rate = contract.hourly_rate != null ? String(contract.hourly_rate) : ''
  form.extra = (contract.extra_document_type_ids ?? []).map(String)
  form.summary_fields = (contract.summary_fields ?? []).map((field) => ({ ...field }))
  form.spots = (contract.fields?.length ? contract.fields : contract.proposed?.spots ?? []).map((spot) => ({ ...spot }))
  baseline.value = snapshot()
}

const dirty = computed(() => snapshot() !== baseline.value)

watch(() => props.contract, (contract, previous) => {
  if (state.value === 'saving') return
  // Keep edits in progress when the list refetches the same contract.
  if (previous && previous.id === contract.id && dirty.value) return
  load(contract)
}, { immediate: true })


const statusTone = computed(() => ({
  ready: 'bg-[var(--color-state-done-surface)] text-[var(--color-state-done)]',
  needs_review: 'bg-[var(--color-state-review-surface)] text-[var(--color-state-review-ink)]',
  failed: 'bg-[var(--color-state-danger-surface)] text-[var(--color-state-danger)]',
}[props.contract.status] ?? 'bg-ink-100 text-ink-600'))

const proposalSummary = computed(() => {
  const proposed = props.contract.proposed ?? {}
  return [
    proposed.name,
    proposed.role,
    proposed.hourly_rate != null ? t('employees.settings.rate_per_hour', { rate: formatMoney(proposed.hourly_rate, locale.value) }) : null,
    proposed.spots?.length ? t('employees.settings.spots_count', { count: proposed.spots.length }) : null,
  ].filter(Boolean).join(' · ')
})

function useProposal() {
  const proposed = props.contract.proposed ?? {}
  if (proposed.name) form.name = proposed.name
  if (proposed.role) form.role = proposed.role
  if (proposed.hourly_rate != null) form.hourly_rate = String(proposed.hourly_rate)
  if (proposed.spots?.length) form.spots = proposed.spots.map((spot) => ({ ...spot }))
}

/** Types not asked of everyone: the ones a contract can add. */
const optionalTypes = computed(() => props.documentTypes
  .filter((type) => !type.archived_at && type.required_for !== 'all'))

function viaType(type) {
  return type.required_for === 'contract_types'
    && (type.required_contract_type_ids ?? []).map(String).includes(String(props.contract.id))
}

function toggleExtra(id, on) {
  const key = String(id)
  form.extra = on ? [...new Set([...form.extra, key])] : form.extra.filter((entry) => entry !== key)
}

function keyFor(label, index) {
  const key = String(label ?? '').trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_.-]/gu, '').slice(0, 60)
  return key || `field_${index + 1}`
}

const summaryFields = computed(() => form.summary_fields
  .filter((field) => field.label?.trim())
  .map((field, i) => ({ key: field.key || keyFor(field.label, i), label: field.label.trim() })))

/** The chips: the hire's standard details, then this contract's and the organisation's extra ones. */
const spotFields = computed(() => {
  const extra = [...summaryFields.value, ...(props.settings?.summary_fields ?? [])]
  const seen = new Set()
  return [
    ...SPOT_FIELDS.map((key) => ({ key, label: t(`employees.settings.spot_field.${key}`) })),
    ...extra
      .filter((field) => field.key && !seen.has(field.key) && seen.add(field.key))
      .map((field) => ({ key: `extra.${field.key}`, label: field.label })),
  ]
})

function save() {
  errors.value = {}
  errorText.value = ''
  if (!form.name.trim()) {
    errors.value = { name: t('employees.settings.contract_name_required') }
    state.value = 'error'
    return
  }
  const rate = String(form.hourly_rate ?? '').trim() ? parseMoney(form.hourly_rate) : null
  if (String(form.hourly_rate ?? '').trim() && (rate === null || rate < 0 || rate > 100000)) {
    errors.value = { hourly_rate: t('employees.settings.contract_rate_invalid') }
    state.value = 'error'
    return
  }
  state.value = 'saving'
  const body = {
    name: form.name.trim(),
    role: form.role.trim() || null,
    hourly_rate: rate,
    extra_document_type_ids: form.extra.map(Number),
    summary_fields: summaryFields.value,
  }
  if (props.contract.has_pages || form.spots.length) body.fields = form.spots
  if (props.contract.status === 'needs_review') body.status = 'ready'
  employeesApi.contractTypes.update(workspaceId.value, props.contract.id, body)
    .then(() => {
      baseline.value = snapshot()
      state.value = 'saved'
      return cache.contractTypesChanged()
    })
    .catch((error) => {
      const fields = fieldErrors(error, { locale: locale.value })
      errors.value = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key.split('.')[0], value]))
      const shown = ['name', 'role', 'hourly_rate', 'summary_fields']
      errorText.value = Object.keys(errors.value).some((key) => shown.includes(key))
        ? ''
        : (Object.values(fields)[0] ?? readableServerMessage(error, { locale: locale.value }) ?? '')
      state.value = 'error'
    })
}

function replaceFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  fileError.value = ''
  if (file.size > CONTRACT_MAX_BYTES) {
    fileError.value = t('employees.settings.contract_file_too_large')
    return
  }
  replacing.value = true
  prepareContractFile(file)
    .then((prep) => employeesApi.contractTypes.replaceFile(workspaceId.value, props.contract.id, appendContractParts(new FormData(), prep, 0)))
    .then((response) => {
      const updated = response?.data
      const spots = updated?.fields?.length ? updated.fields : updated?.proposed?.spots
      if (spots?.length) form.spots = spots.map((spot) => ({ ...spot }))
      return Promise.all([cache.contractTypesChanged(), cache.contractFileChanged(props.contract.id)])
    })
    .catch((error) => {
      fileError.value = readableServerMessage(error, { locale: locale.value }) ?? t('employees.settings.contracts_upload_error')
    })
    .finally(() => {
      replacing.value = false
    })
}

function archive() {
  archiving.value = true
  employeesApi.contractTypes.archive(workspaceId.value, props.contract.id)
    .then(() => cache.contractTypesChanged())
    .then(() => {
      archiveOpen.value = false
      emit('close')
    })
    .catch((error) => {
      errorText.value = readableServerMessage(error, { locale: locale.value }) ?? t('employees.settings.save_error')
      state.value = 'error'
      archiveOpen.value = false
    })
    .finally(() => {
      archiving.value = false
    })
}
</script>

<style scoped>
.emp-savebar {
  background: var(--color-surface-glass);
  backdrop-filter: saturate(1.6) blur(14px);
  -webkit-backdrop-filter: saturate(1.6) blur(14px);
}

@media (prefers-reduced-transparency: reduce) {
  .emp-savebar {
    background: var(--color-surface);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
  }
}

/* The back arrow points toward the start of the line. */
:dir(ltr) .emp-back :deep(svg) {
  transform: scaleX(-1);
}
</style>
