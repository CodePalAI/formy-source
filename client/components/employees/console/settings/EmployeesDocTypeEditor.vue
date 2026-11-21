<template>
  <form class="space-y-6" :aria-label="t('employees.settings.doc_editor_label', { name: type.name })" data-testid="employees-doctype-editor" @submit.prevent="save">
    <div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
      <UFormField :label="t('employees.settings.doc_name')" name="name" required :error="errors.name || undefined">
        <UInput v-model="form.name" :dir="fieldDir(form.name)" name="name" class="w-full" maxlength="200" />
      </UFormField>
      <UFormField
        :label="t('employees.settings.doc_kind')"
        name="kind"
        :help="kindLocked ? t('employees.settings.doc_kind_locked', { count: type.usage_count }) : undefined"
        :error="errors.kind || undefined"
      >
        <USelect v-model="form.kind" :items="kindItems" :disabled="kindLocked" class="w-full" />
      </UFormField>
    </div>

    <p v-if="form.kind === 'contract' || form.kind === 'pension'" class="rounded-xl bg-ink-50/70 px-4 py-3 text-sm text-ink-600">
      {{ t(`employees.settings.doc_kind_note.${form.kind}`) }}
    </p>

    <UFormField :label="t('employees.settings.doc_instructions')" :help="t('employees.settings.doc_instructions_help')" :error="errors.instructions || undefined">
      <UTextarea v-model="form.instructions" :dir="fieldDir(form.instructions)" class="w-full" :rows="3" autoresize maxlength="3000" />
    </UFormField>
    <UFormField v-if="form.kind === 'upload'" :label="t('employees.settings.doc_example')" :help="t('employees.settings.doc_example_help')" :error="errors.example || undefined">
      <UInput v-model="form.example" :dir="fieldDir(form.example)" class="w-full" maxlength="3000" />
    </UFormField>

    <div class="grid gap-6 md:grid-cols-2">
      <fieldset class="space-y-2">
        <legend class="text-sm font-medium text-ink-800">{{ t('employees.settings.doc_signature') }}</legend>
        <URadioGroup v-model="form.signature_mode" :items="signatureItems" />
      </fieldset>
      <fieldset class="space-y-2">
        <legend class="text-sm font-medium text-ink-800">{{ t('employees.settings.doc_required_for') }}</legend>
        <URadioGroup v-model="form.required_for" :items="requiredItems" />
        <div v-if="form.required_for === 'contract_types'" class="space-y-1.5 ps-6">
          <p v-if="!contractTypes.length" class="text-sm text-ink-500">{{ t('employees.settings.doc_no_contracts') }}</p>
          <UCheckbox
            v-for="contract in contractTypes"
            :key="contract.id"
            :model-value="form.contracts.includes(String(contract.id))"
            :label="contract.name"
            @update:model-value="(on) => toggleContract(contract.id, on)"
          />
        </div>
      </fieldset>
    </div>

    <UFormField
      v-if="form.signature_mode !== 'none'"
      :label="t('employees.settings.doc_consent')"
      :help="t('employees.settings.doc_consent_help')"
      :error="errors.consent_text || undefined"
    >
      <UTextarea v-model="form.consent_text" :dir="fieldDir(form.consent_text)" class="w-full" :rows="2" autoresize maxlength="3000" />
    </UFormField>

    <div class="flex flex-wrap items-end gap-x-8 gap-y-4">
      <USwitch v-model="form.requires_review" :label="t('employees.settings.doc_requires_review')" :description="t('employees.settings.doc_requires_review_help')" />
      <div class="flex flex-wrap items-end gap-2">
        <UFormField :label="t('employees.settings.doc_due')" class="w-52">
          <USelect v-model="form.due_type" :items="dueItems" class="w-full" />
        </UFormField>
        <UFormField v-if="form.due_type === 'before_start'" :label="t('employees.settings.doc_due_days')" class="w-28" :error="errors.due_rule || undefined">
          <UInput v-model.number="form.due_days" type="number" min="0" max="365" dir="ltr" class="w-full tabular-nums" />
        </UFormField>
        <UFormField v-if="form.due_type === 'monthly'" :label="t('employees.settings.doc_due_day')" class="w-28" :error="errors.due_rule || undefined">
          <UInput v-model.number="form.due_day" type="number" min="1" max="28" dir="ltr" class="w-full tabular-nums" />
        </UFormField>
      </div>
    </div>

    <!-- Upload: the parts a hire photographs or attaches, e.g. an ID's front and its appendix. -->
    <fieldset v-if="form.kind === 'upload'" class="space-y-2">
      <legend class="text-sm font-medium text-ink-800">{{ t('employees.settings.doc_parts') }}</legend>
      <p class="text-xs text-ink-500">{{ t('employees.settings.doc_parts_help') }}</p>
      <div v-for="(part, i) in form.parts" :key="part.uid" class="flex flex-wrap items-center gap-2">
        <UInput
          v-model="part.label"
          :dir="fieldDir(part.label)"
          class="min-w-[12rem] flex-1"
          maxlength="100"
          :aria-label="t('employees.settings.doc_part_label', { n: i + 1 })"
          :placeholder="t('employees.settings.doc_part_placeholder')"
        />
        <USelect v-model="part.capture" :items="captureItems" class="w-40" :aria-label="t('employees.settings.doc_part_capture', { n: i + 1 })" />
        <UButton color="neutral" variant="ghost" icon="i-heroicons-x-mark" :aria-label="t('employees.settings.remove')" @click="form.parts.splice(i, 1)" />
      </div>
      <UButton
        v-if="form.parts.length < 6"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-heroicons-plus"
        :label="t('employees.settings.doc_part_add')"
        @click="addPart"
      />
      <p v-if="errors.parts" class="text-xs text-[var(--color-state-danger)]">{{ errors.parts }}</p>
    </fieldset>

    <!-- Fill: the questions, written here or read from the organisation's own form. -->
    <section v-if="form.kind === 'fill'" class="space-y-3" :aria-labelledby="fieldsHeadingId">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h4 :id="fieldsHeadingId" class="text-sm font-semibold text-ink-900">{{ t('employees.settings.fields_title') }}</h4>
        <div class="flex items-center gap-2">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-document-arrow-up"
            :label="t('employees.settings.import_from_file')"
            :loading="importing"
            @click="importInput?.click()"
          />
          <input ref="importInput" type="file" accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" class="sr-only" tabindex="-1" aria-hidden="true" @change="importFile">
        </div>
      </div>
      <p v-if="importing" class="flex items-center gap-2 text-sm text-ink-600" role="status">
        <span class="h-1.5 w-1.5 rounded-full bg-primary-500 motion-safe:animate-pulse" aria-hidden="true" />
        {{ t('employees.settings.import_reading') }}
      </p>
      <p v-else-if="importNote" class="text-sm" :class="importFailed ? 'text-[var(--color-state-danger)]' : 'text-ink-600'" role="status">{{ importNote }}</p>
      <p v-else-if="type.source_file_name" class="text-xs text-ink-500">
        {{ t('employees.settings.import_source') }} <bdi>{{ type.source_file_name }}</bdi>
      </p>
      <EmployeesFieldEditor v-model="form.fields" />
      <p v-if="errors.fields" class="text-xs text-[var(--color-state-danger)]">{{ errors.fields }}</p>
    </section>

    <div class="flex flex-wrap items-center gap-3 border-t border-ink-100 pt-4">
      <UButton type="submit" :label="t('common.save')" :loading="state === 'saving'" data-testid="employees-doctype-save" />
      <EmployeesSaveState :state="state" :error-text="errorText" />
      <span v-if="dirty && state !== 'saving'" class="text-xs text-ink-500">{{ t('employees.settings.unsaved') }}</span>
      <UButton
        class="ms-auto"
        color="error"
        variant="ghost"
        size="sm"
        icon="i-heroicons-archive-box"
        :label="t('employees.settings.doc_archive')"
        @click="archiveOpen = true"
      />
    </div>

    <UModal
      v-model:open="archiveOpen"
      :title="t('employees.settings.doc_archive_title', { name: type.name })"
      :description="t('employees.settings.doc_archive_body', { n: type.index_number })"
      :content="{ dir: direction }"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('common.cancel')" :disabled="archiving" @click="archiveOpen = false" />
          <UButton color="error" :label="t('employees.settings.archive_confirm')" :loading="archiving" @click="archive" />
        </div>
      </template>
    </UModal>
  </form>
</template>

<script setup>
/** One station of the catalog: what it asks for, of whom, by when, and how it is signed. */
import { computed, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { fieldDir } from '~/lib/bidi.js'
import EmployeesSaveState from '~/components/employees/console/settings/EmployeesSaveState.vue'
import EmployeesFieldEditor from '~/components/employees/console/settings/EmployeesFieldEditor.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesCache } from '~/composables/employees/useEmployeesQueries'
import { fieldErrors } from '~/composables/employees/serverErrors'

const KINDS = ['fill', 'upload', 'pension', 'contract']
const NO_DUE = '__none__'
const IMPORT_MAX = 20 * 1024 * 1024
const IMPORT_POLL_MS = 2000
const IMPORT_POLL_LIMIT = 90

const props = defineProps({
  type: { type: Object, required: true },
  contractTypes: { type: Array, default: () => [] },
})

const emit = defineEmits(['archived'])

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const fieldsHeadingId = `emp-doc-fields-${useId()}`

let partSeq = 0
const form = reactive({
  name: '',
  kind: 'upload',
  instructions: '',
  example: '',
  consent_text: '',
  signature_mode: 'none',
  requires_review: true,
  required_for: 'all',
  contracts: [],
  due_type: NO_DUE,
  due_days: 0,
  due_day: 28,
  parts: [],
  fields: [],
})
const baseline = ref('')
const errors = ref({})
const state = ref('idle')
const errorText = ref('')

const kindLocked = computed(() => Number(props.type.usage_count ?? 0) > 0)

const kindItems = computed(() => KINDS.map((kind) => ({ label: t(`employees.kind.${kind}`), value: kind })))
const signatureItems = computed(() => ['none', 'confirm', 'draw'].map((mode) => ({ label: t(`employees.signature_mode.${mode}`), value: mode })))
const requiredItems = computed(() => [
  { label: t('employees.settings.doc_required_all'), value: 'all' },
  { label: t('employees.settings.doc_required_contracts'), value: 'contract_types' },
])
const dueItems = computed(() => [
  { label: t('employees.settings.doc_due_none'), value: NO_DUE },
  { label: t('employees.settings.doc_due_before_start'), value: 'before_start' },
  { label: t('employees.settings.doc_due_monthly'), value: 'monthly' },
])
const captureItems = computed(() => ['any', 'camera', 'file'].map((capture) => ({ label: t(`employees.settings.capture.${capture}`), value: capture })))

function snapshot() {
  return JSON.stringify({ ...form, parts: form.parts.map(({ uid: _uid, ...part }) => part) })
}

function load(type) {
  form.name = type.name ?? ''
  form.kind = type.kind ?? 'upload'
  form.instructions = type.instructions ?? ''
  form.example = type.example ?? ''
  form.consent_text = type.consent_text ?? ''
  form.signature_mode = type.signature_mode ?? 'none'
  form.requires_review = type.requires_review !== false
  form.required_for = type.required_for ?? 'all'
  form.contracts = (type.required_contract_type_ids ?? []).map(String)
  form.due_type = type.due_rule?.type ?? NO_DUE
  form.due_days = type.due_rule?.days ?? 0
  form.due_day = type.due_rule?.day ?? 28
  form.parts = (type.parts ?? []).map((part) => ({ ...part, capture: part.capture ?? 'any', uid: ++partSeq }))
  form.fields = JSON.parse(JSON.stringify(type.fields ?? []))
  baseline.value = snapshot()
}

const dirty = computed(() => snapshot() !== baseline.value)

watch(() => props.type, (type, previous) => {
  if (state.value === 'saving') return
  if (previous && previous.id === type.id && dirty.value) return
  load(type)
}, { immediate: true })

function toggleContract(id, on) {
  const key = String(id)
  form.contracts = on ? [...new Set([...form.contracts, key])] : form.contracts.filter((entry) => entry !== key)
}

function addPart() {
  form.parts.push({ key: '', label: '', capture: 'any', uid: ++partSeq })
}

/** Part keys are short ASCII handles the server checks; existing ones are kept. */
function partsBody() {
  const used = new Set(form.parts.map((part) => part.key).filter(Boolean))
  let n = 1
  return form.parts
    .filter((part) => part.label.trim())
    .map((part) => {
      let key = part.key
      if (!key) {
        while (used.has(`part_${n}`)) n += 1
        key = `part_${n}`
        used.add(key)
      }
      return { key, label: part.label.trim(), capture: part.capture || 'any' }
    })
}

function dueRule() {
  if (form.due_type === 'before_start') return { type: 'before_start', days: Number(form.due_days) || 0 }
  if (form.due_type === 'monthly') return { type: 'monthly', day: Math.min(28, Math.max(1, Number(form.due_day) || 28)) }
  return null
}

function save() {
  errors.value = {}
  errorText.value = ''
  if (form.name.trim().length < 2) {
    errors.value = { name: t('employees.settings.doc_name_required') }
    state.value = 'error'
    return
  }
  state.value = 'saving'
  const body = {
    name: form.name.trim(),
    instructions: form.instructions.trim() || null,
    example: form.example.trim() || null,
    consent_text: form.consent_text.trim() || null,
    signature_mode: form.signature_mode,
    requires_review: form.requires_review,
    required_for: form.required_for,
    required_contract_type_ids: form.required_for === 'contract_types' ? form.contracts.map(Number) : [],
    due_rule: dueRule(),
    parts: form.kind === 'upload' ? partsBody() : [],
  }
  if (form.kind !== props.type.kind) body.kind = form.kind
  if (form.kind === 'fill') body.fields = form.fields
  employeesApi.documentTypes.update(workspaceId.value, props.type.id, body)
    .then(() => {
      baseline.value = snapshot()
      state.value = 'saved'
      return cache.catalogChanged()
    })
    .catch((error) => {
      const fields = fieldErrors(error, { locale: locale.value })
      errors.value = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key.split('.')[0], value]))
      const shown = ['name', 'kind', 'instructions', 'example', 'consent_text', 'due_rule', 'parts', 'fields']
      errorText.value = Object.keys(errors.value).some((key) => shown.includes(key))
        ? ''
        : (Object.values(fields)[0] ?? readableServerMessage(error, { locale: locale.value }) ?? '')
      state.value = 'error'
    })
}

// Import: the server reads the organisation's own form into fields.
const importInput = ref(null)
const importing = ref(false)
const importNote = ref('')
const importFailed = ref(false)
let importTimer = null
let importPolls = 0

function finishImport(result) {
  importing.value = false
  if (result?.import_status === 'ready' && Array.isArray(result.fields)) {
    form.fields = result.fields
    if (!form.name.trim() && result.name) form.name = result.name
    importFailed.value = false
    importNote.value = t('employees.settings.import_done', { count: result.fields.length })
  } else {
    importFailed.value = true
    importNote.value = t('employees.settings.import_failed')
  }
}

function pollImport() {
  importTimer = setTimeout(() => {
    importPolls += 1
    employeesApi.documentTypes.importStatus(workspaceId.value, props.type.id)
      .then((result) => {
        if (result?.import_status === 'processing' && importPolls < IMPORT_POLL_LIMIT) pollImport()
        else finishImport(result)
      })
      .catch(() => finishImport(null))
  }, IMPORT_POLL_MS)
}

function importFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  importNote.value = ''
  importFailed.value = false
  if (file.size > IMPORT_MAX) {
    importFailed.value = true
    importNote.value = t('employees.settings.import_too_large')
    return
  }
  importing.value = true
  importPolls = 0
  employeesApi.documentTypes.importFile(workspaceId.value, props.type.id, file)
    .then((result) => {
      if (result?.import_status === 'processing') pollImport()
      else finishImport(result)
    })
    .catch((error) => {
      importing.value = false
      importFailed.value = true
      importNote.value = readableServerMessage(error, { locale: locale.value }) ?? t('employees.settings.import_failed')
    })
}

onBeforeUnmount(() => clearTimeout(importTimer))

const archiveOpen = ref(false)
const archiving = ref(false)

function archive() {
  archiving.value = true
  employeesApi.documentTypes.archive(workspaceId.value, props.type.id)
    .then(() => cache.catalogChanged())
    .then(() => {
      archiveOpen.value = false
      emit('archived')
    })
    .catch((error) => {
      archiveOpen.value = false
      errorText.value = readableServerMessage(error, { locale: locale.value }) ?? t('employees.settings.save_error')
      state.value = 'error'
    })
    .finally(() => {
      archiving.value = false
    })
}
</script>
