<template>
  <section class="space-y-6" :aria-labelledby="headingId" data-testid="employees-settings-catalog">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 :id="headingId" class="text-lg font-semibold text-ink-900">{{ t('employees.settings.section.catalog') }}</h2>
        <p class="mt-1 max-w-prose text-sm text-ink-600">{{ t('employees.settings.catalog_lede') }}</p>
      </div>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-heroicons-plus"
        :label="t('employees.settings.doc_add')"
        @click="startAdding"
      />
    </div>

    <!-- New station: a name, what kind, and its index number. -->
    <form v-if="adding" class="grid gap-3 rounded-xl bg-ink-50/70 p-3 sm:grid-cols-[7rem_minmax(0,1fr)_12rem_auto] sm:items-end" @submit.prevent="create">
      <UFormField :label="t('employees.index_number')" :error="addErrors.index_number || undefined">
        <UInput v-model="draft.index_number" inputmode="numeric" maxlength="6" dir="ltr" class="w-full tabular-nums" />
      </UFormField>
      <UFormField :label="t('employees.settings.doc_name')" :error="addErrors.name || undefined">
        <UInput ref="addInput" v-model="draft.name" :dir="fieldDir(draft.name)" class="w-full" maxlength="200" :placeholder="t('employees.settings.doc_name_placeholder')" />
      </UFormField>
      <UFormField :label="t('employees.settings.doc_kind')">
        <USelect v-model="draft.kind" :items="kindItems" class="w-full" />
      </UFormField>
      <div class="flex gap-2">
        <UButton type="submit" :label="t('employees.settings.doc_create')" :loading="creating" />
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="adding = false" />
      </div>
    </form>

    <div v-if="isLoading" class="space-y-2" aria-hidden="true">
      <span v-for="n in 6" :key="n" class="block h-14 animate-pulse rounded-xl bg-ink-50" />
    </div>

    <DashboardErrorState
      v-else-if="isError"
      :title="t('employees.settings.catalog_error')"
      :description="t('employees.console.load_error_body')"
      :loading="isFetching"
      @retry="refetch()"
    />

    <template v-else>
      <p v-if="!active.length" class="rounded-xl bg-ink-50/70 px-4 py-5 text-sm leading-6 text-ink-600">
        {{ t('employees.settings.catalog_empty') }}
      </p>

      <ol v-else class="divide-y divide-ink-100 rounded-xl border border-ink-200/80 bg-white" :aria-label="t('employees.settings.catalog_label')">
        <li v-for="type in active" :key="type.id" :data-testid="`employees-doctype-${type.id}`">
          <div class="flex items-center gap-3 px-3 py-2.5 sm:px-4">
            <!-- The index number, edited where it is shown. -->
            <div class="shrink-0">
              <form v-if="editingIndex === type.id" class="flex items-center" @submit.prevent="saveIndex(type)">
                <input
                  :ref="(el) => (indexInput = el)"
                  v-model="indexDraft"
                  inputmode="numeric"
                  maxlength="6"
                  dir="ltr"
                  class="h-8 w-20 rounded-lg border border-ink-300 bg-white px-2 text-center text-sm font-semibold tabular-nums text-ink-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/30"
                  :aria-label="t('employees.settings.index_edit', { name: type.name })"
                  :aria-invalid="indexErrors[type.id] ? 'true' : undefined"
                  :aria-describedby="indexErrors[type.id] ? `emp-index-err-${type.id}` : undefined"
                  @keydown.esc.prevent="cancelIndex"
                  @blur="saveIndex(type)"
                >
              </form>
              <button
                v-else
                type="button"
                class="emp-index-button rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2"
                :aria-label="t('employees.settings.index_edit', { name: type.name })"
                :title="t('employees.settings.index_edit_hint')"
                @click="editIndex(type)"
              >
                <EmployeesStation :index="type.index_number" state="missing" />
              </button>
            </div>

            <button
              type="button"
              class="emp-row-button min-w-0 flex-1 rounded-lg py-1 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
              :aria-expanded="openId === type.id"
              :aria-controls="`emp-doc-panel-${type.id}`"
              @click="toggle(type.id)"
            >
              <span class="block truncate text-sm font-medium text-ink-900">
                {{ type.name }}
                <span v-if="type.is_sample" class="ms-1.5 rounded-full bg-ink-100 px-1.5 py-0.5 text-xs font-normal text-ink-600">{{ t('employees.sample_badge') }}</span>
              </span>
              <span class="block truncate text-xs text-ink-500">{{ rowMeta(type) }}</span>
            </button>
            <span v-if="type.usage_count" class="hidden shrink-0 text-xs tabular-nums text-ink-500 sm:inline">{{ t('employees.settings.doc_usage', { count: type.usage_count }) }}</span>
            <UIcon
              name="i-heroicons-chevron-down"
              class="emp-expand h-4 w-4 shrink-0 text-ink-400"
              :class="openId === type.id ? 'is-open' : ''"
              aria-hidden="true"
            />
          </div>
          <p v-if="indexErrors[type.id]" :id="`emp-index-err-${type.id}`" class="px-4 pb-2 text-sm text-[var(--color-state-danger)]" role="alert">
            {{ indexErrors[type.id] }}
          </p>

          <div v-if="openId === type.id" :id="`emp-doc-panel-${type.id}`" class="border-t border-ink-100 bg-ink-50/30 px-3 py-4 sm:px-4">
            <EmployeesDocTypeEditor :type="type" :contract-types="activeContracts" @archived="openId = null" />
          </div>
        </li>
      </ol>

      <div v-if="archived.length" class="space-y-2">
        <UButton
          color="neutral"
          variant="link"
          size="sm"
          class="px-0"
          :icon="showArchived ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
          :label="t('employees.settings.doc_archived_toggle', { count: archived.length })"
          :aria-expanded="showArchived"
          @click="showArchived = !showArchived"
        />
        <ul v-if="showArchived" class="space-y-1.5 text-sm text-ink-500">
          <li v-for="type in archived" :key="type.id" class="flex items-center gap-3 px-1">
            <span class="w-14 shrink-0 text-center font-medium tabular-nums" dir="ltr">{{ type.index_number }}</span>
            <span class="min-w-0 truncate">{{ type.name }}</span>
          </li>
        </ul>
        <p v-if="showArchived" class="text-xs text-ink-500">{{ t('employees.settings.doc_archived_note') }}</p>
      </div>
    </template>
    <p class="sr-only" aria-live="polite">{{ announcement }}</p>
  </section>
</template>

<script setup>
/**
 * The catalog: every station a hire's route can hold, in index order. Index
 * numbers stay unique for good, archived types included, so a number on an
 * old file never comes to mean something else.
 */
import { computed, nextTick, reactive, ref, useId } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { fieldDir } from '~/lib/bidi.js'
import EmployeesStation from '~/components/employees/EmployeesStation.vue'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import EmployeesDocTypeEditor from '~/components/employees/console/settings/EmployeesDocTypeEditor.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useContractTypes, useDocumentTypes, useEmployeesCache } from '~/composables/employees/useEmployeesQueries'
import { fieldErrors } from '~/composables/employees/serverErrors'

const KINDS = ['fill', 'upload', 'pension', 'contract']
const INDEX = /^\d{1,6}$/

const { t, locale } = useI18n()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const headingId = `emp-set-catalog-${useId()}`

const { data: types, isLoading, isError, isFetching, refetch } = useDocumentTypes()
const { data: contracts } = useContractTypes()

function byOrder(a, b) {
  return (Number(a.position ?? 0) - Number(b.position ?? 0)) || (Number(a.index_number) - Number(b.index_number))
}

const active = computed(() => (types.value ?? []).filter((type) => !type.archived_at).sort(byOrder))
const archived = computed(() => (types.value ?? []).filter((type) => type.archived_at).sort(byOrder))
const activeContracts = computed(() => (contracts.value ?? []).filter((contract) => !contract.archived_at))
const contractNames = computed(() => new Map(activeContracts.value.map((contract) => [String(contract.id), contract.name])))

const kindItems = computed(() => KINDS.map((kind) => ({ label: t(`employees.kind.${kind}`), value: kind })))

function rowMeta(type) {
  const parts = [t(`employees.kind.${type.kind}`)]
  if (type.signature_mode && type.signature_mode !== 'none') parts.push(t(`employees.signature_mode.${type.signature_mode}`))
  if (type.requires_review) parts.push(t('employees.settings.doc_reviewed'))
  if (type.required_for === 'contract_types') {
    const names = (type.required_contract_type_ids ?? []).map((id) => contractNames.value.get(String(id))).filter(Boolean)
    parts.push(names.length ? t('employees.settings.doc_for_contracts', { names: names.join(', ') }) : t('employees.settings.doc_for_none'))
  }
  if (type.kind === 'fill' && type.fields?.length) parts.push(t('employees.settings.fields_count', { count: type.fields.length }))
  return parts.join(' · ')
}

const openId = ref(null)
const showArchived = ref(false)
const announcement = ref('')

function toggle(id) {
  openId.value = openId.value === id ? null : id
}

// Inline index numbers.
const editingIndex = ref(null)
const indexDraft = ref('')
const indexErrors = reactive({})
let indexInput = null
let savingIndex = false

function editIndex(type) {
  editingIndex.value = type.id
  indexDraft.value = String(type.index_number ?? '')
  delete indexErrors[type.id]
  nextTick(() => {
    indexInput?.focus()
    indexInput?.select()
  })
}

function cancelIndex() {
  const id = editingIndex.value
  editingIndex.value = null
  if (id) delete indexErrors[id]
}

function saveIndex(type) {
  if (savingIndex || editingIndex.value !== type.id) return
  const value = indexDraft.value.trim()
  if (value === String(type.index_number)) {
    editingIndex.value = null
    return
  }
  if (!INDEX.test(value)) {
    indexErrors[type.id] = t('employees.settings.index_invalid')
    return
  }
  savingIndex = true
  employeesApi.documentTypes.update(workspaceId.value, type.id, { index_number: value })
    .then(() => cache.catalogChanged())
    .then(() => {
      delete indexErrors[type.id]
      editingIndex.value = null
      announcement.value = t('employees.settings.index_saved', { name: type.name, n: value })
    })
    .catch((error) => {
      indexErrors[type.id] = fieldErrors(error, { locale: locale.value }).index_number
        ?? readableServerMessage(error, { locale: locale.value })
        ?? t('employees.settings.save_error')
      nextTick(() => indexInput?.focus())
    })
    .finally(() => {
      savingIndex = false
    })
}

// New types.
const adding = ref(false)
const creating = ref(false)
const addInput = ref(null)
const draft = reactive({ name: '', kind: 'upload', index_number: '' })
const addErrors = ref({})

/** The next free number past the highest in use, archived ones included, in tens. */
function nextIndex() {
  const highest = Math.max(0, ...(types.value ?? []).map((type) => Number(type.index_number) || 0))
  return String(Math.min(999_999, Math.floor(highest / 10) * 10 + 10))
}

function startAdding() {
  adding.value = !adding.value
  if (!adding.value) return
  draft.name = ''
  draft.kind = 'upload'
  draft.index_number = nextIndex()
  addErrors.value = {}
  nextTick(() => addInput.value?.inputRef?.focus())
}

function create() {
  addErrors.value = {}
  if (draft.name.trim().length < 2) addErrors.value.name = t('employees.settings.doc_name_required')
  if (!INDEX.test(draft.index_number.trim())) addErrors.value.index_number = t('employees.settings.index_invalid')
  if (Object.keys(addErrors.value).length) return
  creating.value = true
  employeesApi.documentTypes.create(workspaceId.value, {
    name: draft.name.trim(),
    kind: draft.kind,
    index_number: draft.index_number.trim(),
    requires_review: true,
    signature_mode: 'none',
    required_for: 'all',
    position: (Math.max(0, ...(types.value ?? []).map((type) => Number(type.position) || 0)) + 10),
  })
    .then((response) => cache.catalogChanged().then(() => response?.data))
    .then((created) => {
      adding.value = false
      if (created?.id) openId.value = created.id
      announcement.value = t('employees.settings.doc_created', { name: draft.name.trim() })
    })
    .catch((error) => {
      const fields = fieldErrors(error, { locale: locale.value })
      addErrors.value = {
        name: fields.name,
        index_number: fields.index_number,
      }
      if (!fields.name && !fields.index_number) {
        addErrors.value.name = readableServerMessage(error, { locale: locale.value }) ?? t('employees.settings.save_error')
      }
    })
    .finally(() => {
      creating.value = false
    })
}
</script>

<style scoped>
.emp-row-button {
  transition: background-color var(--dur-fast) var(--ease-out);
}

.emp-index-button {
  transition: transform 90ms var(--ease-out);
}

.emp-index-button:active {
  transform: scale(0.95);
}

.emp-expand {
  transition: transform var(--dur) var(--ease-out);
}

.emp-expand.is-open {
  transform: rotate(180deg);
}

@media (prefers-reduced-motion: reduce) {
  .emp-index-button:active {
    transform: none;
  }

  .emp-expand {
    transition: none;
  }
}
</style>
