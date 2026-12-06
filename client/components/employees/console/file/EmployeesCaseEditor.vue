<template>
  <USlideover
    :open="open"
    :side="isRtl ? 'left' : 'right'"
    :title="t('employees.file.edit_title')"
    :description="t('employees.file.edit_description')"
    :content="{ dir: direction }"
    @update:open="(value) => $emit('update:open', value)"
  >
    <template #body>
      <form :id="formId" class="space-y-4" data-testid="employees-case-editor" @submit.prevent="save">
        <UFormField :label="t('employees.new.full_name')" name="full_name" required :error="errors.full_name || undefined">
          <UInput v-model="form.full_name" :dir="fieldDir(form.full_name)" name="full_name" autocomplete="off" class="w-full" />
        </UFormField>
        <UFormField :label="t('employees.new.id_number')" name="id_number" required :error="errors.id_number || undefined">
          <UInput v-model="form.id_number" name="id_number" dir="ltr" inputmode="numeric" autocomplete="off" class="w-full tabular-nums" />
        </UFormField>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField :label="t('employees.new.phone')" name="phone" :error="errors.phone || undefined">
            <UInput v-model="form.phone" name="phone" dir="ltr" type="tel" inputmode="tel" autocomplete="off" class="w-full tabular-nums" />
          </UFormField>
          <UFormField :label="t('employees.new.email')" name="email" :error="errors.email || undefined">
            <UInput v-model="form.email" name="email" dir="ltr" type="email" autocomplete="off" class="w-full" />
          </UFormField>
        </div>
        <UFormField
          :label="t('employees.new.contract_legend')"
          name="contract_type_id"
          :help="contractChanged ? t('employees.file.edit_contract_warning') : undefined"
          :error="errors.contract_type_id || undefined"
        >
          <USelect v-model="form.contract_type_id" :items="contractItems" class="w-full" />
        </UFormField>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField :label="t('employees.new.role')" name="role" :error="errors.role || undefined">
            <UInput v-model="form.role" :dir="fieldDir(form.role)" name="role" class="w-full" />
          </UFormField>
          <UFormField :label="t('employees.new.hourly_rate')" name="hourly_rate" :error="errors.hourly_rate || undefined">
            <div dir="ltr">
              <UInput v-model="form.hourly_rate" name="hourly_rate" dir="ltr" inputmode="decimal" class="w-full tabular-nums">
                <template #leading><span class="text-sm text-ink-500" aria-hidden="true">₪</span></template>
              </UInput>
            </div>
          </UFormField>
          <UFormField :label="t('employees.new.start_date')" name="start_date" :error="errors.start_date || undefined">
            <UInput v-model="form.start_date" name="start_date" dir="ltr" type="date" class="w-full" />
          </UFormField>
          <UFormField :label="t('employees.new.site')" name="site" :error="errors.site || undefined">
            <UInput v-model="form.site" :dir="fieldDir(form.site)" name="site" class="w-full" />
          </UFormField>
        </div>
        <UFormField :label="t('employees.new.owner')" name="owner_user_id">
          <USelect v-model="form.owner_user_id" :items="ownerItems" class="w-full" />
        </UFormField>
        <UFormField
          v-for="field in summaryFields"
          :key="field.key"
          :label="field.label"
          :name="`extra.${field.key}`"
          :error="errors[`extra.${field.key}`] || undefined"
        >
          <UInput v-model="form.extra[field.key]" :dir="fieldDir(form.extra[field.key])" :name="`extra.${field.key}`" class="w-full" />
        </UFormField>
        <UFormField :label="t('employees.new.notes')" name="notes" :error="errors.notes || undefined">
          <UTextarea v-model="form.notes" :dir="fieldDir(form.notes)" name="notes" :rows="3" autoresize class="w-full" />
        </UFormField>
        <p v-if="generalError" class="text-sm text-[var(--color-state-danger)]" role="alert">{{ generalError }}</p>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="$emit('update:open', false)" />
        <UButton type="submit" :form="formId" :label="t('common.save')" :loading="saving" data-testid="employees-case-save" />
      </div>
    </template>
  </USlideover>
</template>

<script setup>
/** The case's own details, edited in a drawer beside the file. */
import { computed, reactive, ref, useId, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { fieldDir } from '~/lib/bidi.js'
import { isValidIsraeliId, normalizeIsraeliId } from '~/lib/employees/israeli-id'
import { isIsraeliMobile, parseMoney } from '~/lib/employees/format'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useContractTypes, useEmployeeMembers, useEmployeesCache } from '~/composables/employees/useEmployeesQueries'
import { fieldErrors } from '~/composables/employees/serverErrors'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const NO_OWNER = '__none__'

const props = defineProps({
  open: { type: Boolean, default: false },
  caseRow: { type: Object, required: true },
})

const emit = defineEmits(['update:open'])

const { t, locale } = useI18n()
const alert = useAlert()
const { direction, isRtl } = useAppDirection()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const { data: contractTypes } = useContractTypes()
const { data: members } = useEmployeeMembers()

const formId = `emp-case-edit-${useId()}`
const saving = ref(false)
const generalError = ref('')
const serverErrors = ref({})
const clientErrors = ref({})

const form = reactive({})

function reset() {
  const row = props.caseRow
  Object.assign(form, {
    full_name: row.full_name ?? '',
    id_number: row.id_number ?? '',
    phone: row.phone ?? '',
    email: row.email ?? '',
    contract_type_id: row.contract_type?.id ?? null,
    role: row.role ?? '',
    hourly_rate: row.hourly_rate != null ? String(row.hourly_rate) : '',
    start_date: row.start_date ?? '',
    site: row.site ?? '',
    owner_user_id: row.owner?.id ?? NO_OWNER,
    notes: row.notes ?? '',
    extra: { ...(row.extra ?? {}) },
  })
  serverErrors.value = {}
  clientErrors.value = {}
  generalError.value = ''
}

watch(() => props.open, (open) => {
  if (open) reset()
}, { immediate: true })

const contractItems = computed(() => (contractTypes.value ?? [])
  .filter((type) => !type.archived_at || String(type.id) === String(props.caseRow.contract_type?.id))
  .map((type) => ({ label: type.name, value: type.id })))

const ownerItems = computed(() => [
  { label: t('employees.file.owner_none'), value: NO_OWNER },
  ...(members.value ?? []).map((member) => ({ label: member.name, value: member.user_id })),
])

const contractChanged = computed(() => String(form.contract_type_id ?? '') !== String(props.caseRow.contract_type?.id ?? ''))
const summaryFields = computed(() => (contractTypes.value ?? []).find((type) => String(type.id) === String(form.contract_type_id))?.summary_fields ?? [])
const errors = computed(() => ({ ...clientErrors.value, ...serverErrors.value }))

function validate() {
  const found = {}
  if (!form.full_name.trim()) found.full_name = t('employees.new.errors.name_required')
  if (!isValidIsraeliId(form.id_number)) found.id_number = t('employees.new.errors.id_invalid')
  if (form.phone.trim() && !isIsraeliMobile(form.phone)) found.phone = t('employees.new.errors.phone_invalid')
  if (form.email.trim() && !EMAIL.test(form.email.trim())) found.email = t('employees.new.errors.email_invalid')
  if (String(form.hourly_rate).trim() && parseMoney(form.hourly_rate) == null) found.hourly_rate = t('employees.new.errors.rate_invalid')
  if (!form.contract_type_id) found.contract_type_id = t('employees.new.errors.contract_required')
  clientErrors.value = found
  return Object.keys(found)
}

function save() {
  serverErrors.value = {}
  generalError.value = ''
  const invalid = validate()
  if (invalid.length) {
    document.querySelector(`#${formId} [name="${invalid[0]}"]`)?.focus?.()
    return
  }
  saving.value = true
  const extra = Object.fromEntries(Object.entries(form.extra).filter(([, value]) => String(value ?? '').trim() !== ''))
  employeesApi.cases.update(workspaceId.value, props.caseRow.id, {
    full_name: form.full_name.trim(),
    id_number: normalizeIsraeliId(form.id_number),
    phone: form.phone.trim() || null,
    email: form.email.trim() || null,
    contract_type_id: form.contract_type_id,
    role: form.role.trim() || null,
    hourly_rate: String(form.hourly_rate).trim() ? parseMoney(form.hourly_rate) : null,
    start_date: form.start_date || null,
    site: form.site.trim() || null,
    owner_user_id: form.owner_user_id === NO_OWNER ? null : form.owner_user_id,
    notes: form.notes.trim() || null,
    extra,
  })
    .then((response) => {
      const row = response?.case?.case ?? response?.case
      if (row) cache.patchCase(props.caseRow.id, { case: row })
      cache.caseChanged(props.caseRow.id)
      alert.success(t('employees.file.edit_saved'))
      emit('update:open', false)
    })
    .catch((error) => {
      const fields = fieldErrors(error, { locale: locale.value })
      if (Object.keys(fields).length) {
        serverErrors.value = fields
        return
      }
      generalError.value = readableServerMessage(error, { locale: locale.value }) ?? t('employees.file.edit_error')
    })
    .finally(() => {
      saving.value = false
    })
}
</script>
