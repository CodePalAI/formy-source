<template>
  <section class="space-y-6" :aria-labelledby="headingId" data-testid="employees-settings-org">
    <div>
      <h2 :id="headingId" class="text-lg font-semibold text-ink-900">{{ t('employees.settings.section.org') }}</h2>
      <p class="mt-1 text-sm text-ink-600">{{ t('employees.settings.org_lede') }}</p>
    </div>

    <div v-if="loading" class="space-y-4" aria-hidden="true">
      <span v-for="n in 4" :key="n" class="block h-10 animate-pulse rounded-xl bg-ink-50" />
    </div>

    <form v-else class="space-y-6" @submit.prevent="save">
      <!-- Logo -->
      <div class="flex flex-wrap items-center gap-4">
        <span class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-ink-50 ring-1 ring-inset ring-ink-200">
          <img v-if="settings?.logo_url" :src="settings.logo_url" :alt="t('employees.settings.logo_alt')" class="max-h-full max-w-full object-contain">
          <UIcon v-else name="i-heroicons-building-office-2" class="h-7 w-7 text-ink-400" aria-hidden="true" />
        </span>
        <div class="min-w-0 space-y-1">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-arrow-up-tray"
            :label="settings?.logo_url ? t('employees.setup.logo_replace') : t('employees.setup.logo_add')"
            :loading="logoBusy"
            @click="logoInput?.click()"
          />
          <p class="text-xs text-ink-500">{{ t('employees.setup.logo_hint') }}</p>
          <p v-if="logoError" class="text-xs text-[var(--color-state-danger)]" role="alert">{{ logoError }}</p>
        </div>
        <input ref="logoInput" type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" tabindex="-1" aria-hidden="true" @change="uploadLogo">
      </div>

      <UFormField :label="t('employees.setup.org_name')" name="org_name" :error="errors.org_name || undefined" class="max-w-md">
        <UInput v-model="form.org_name" :dir="fieldDir(form.org_name)" name="org_name" class="w-full" :placeholder="t('employees.setup.org_name_placeholder')" />
      </UFormField>

      <div class="grid max-w-md gap-4 sm:grid-cols-2">
        <UFormField :label="t('employees.settings.link_ttl')" :help="t('employees.settings.link_ttl_help')" name="link_ttl_days" :error="errors.link_ttl_days || undefined">
          <UInput v-model.number="form.link_ttl_days" name="link_ttl_days" type="number" min="1" max="90" dir="ltr" class="w-full tabular-nums" />
        </UFormField>
        <UFormField :label="t('employees.settings.stall_days')" :help="t('employees.settings.stall_days_help')" name="stall_days" :error="errors.stall_days || undefined">
          <UInput v-model.number="form.stall_days" name="stall_days" type="number" min="1" max="60" dir="ltr" class="w-full tabular-nums" />
        </UFormField>
      </div>

      <!-- Up to two details asked on every hire, beside the contract's own. -->
      <fieldset class="max-w-md space-y-2">
        <legend class="text-sm font-medium text-ink-800">{{ t('employees.settings.summary_fields') }}</legend>
        <p class="text-xs text-ink-500">{{ t('employees.settings.summary_fields_help') }}</p>
        <div v-for="(field, i) in form.summary_fields" :key="i" class="flex items-center gap-2">
          <UInput
            v-model="field.label"
            :dir="fieldDir(field.label)"
            class="flex-1"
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

      <div class="flex items-center gap-3 border-t border-ink-100 pt-4">
        <UButton type="submit" :label="t('common.save')" :loading="state === 'saving'" data-testid="employees-settings-org-save" />
        <EmployeesSaveState :state="state" :error-text="errorText" />
      </div>
    </form>
  </section>
</template>

<script setup>
/** The organisation as the hire sees it: name, logo, and how links and nudges behave. */
import { reactive, ref, useId, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { fieldDir } from '~/lib/bidi.js'
import EmployeesSaveState from '~/components/employees/console/settings/EmployeesSaveState.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesCache } from '~/composables/employees/useEmployeesQueries'
import { fieldErrors } from '~/composables/employees/serverErrors'

const MAX_LOGO = 1024 * 1024

const props = defineProps({
  settings: { type: Object, default: null },
  loading: { type: Boolean, default: false },
})

const { t, locale } = useI18n()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const headingId = `emp-set-org-${useId()}`

const form = reactive({ org_name: '', link_ttl_days: 14, stall_days: 3, summary_fields: [] })
const errors = ref({})
const state = ref('idle')
const errorText = ref('')
const logoInput = ref(null)
const logoBusy = ref(false)
const logoError = ref('')

watch(() => props.settings, (settings) => {
  if (!settings || state.value === 'saving') return
  form.org_name = settings.org_name ?? ''
  form.link_ttl_days = settings.link_ttl_days ?? 14
  form.stall_days = settings.stall_days ?? 3
  form.summary_fields = (settings.summary_fields ?? []).map((field) => ({ ...field }))
}, { immediate: true })

/** A key from the label: letters, digits, `_`, `.` and `-`, as the server allows. */
function keyFor(label, index) {
  const key = String(label ?? '').trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_.-]/gu, '').slice(0, 60)
  return key || `field_${index + 1}`
}

function save() {
  errors.value = {}
  state.value = 'saving'
  const summaryFields = form.summary_fields
    .filter((field) => field.label.trim())
    .map((field, i) => ({ key: field.key || keyFor(field.label, i), label: field.label.trim() }))
  employeesApi.settings.update(workspaceId.value, {
    org_name: form.org_name.trim() || null,
    link_ttl_days: Number(form.link_ttl_days) || 14,
    stall_days: Number(form.stall_days) || 3,
    summary_fields: summaryFields,
  })
    .then(() => {
      state.value = 'saved'
      return cache.settingsChanged()
    })
    .catch((error) => {
      const fields = fieldErrors(error, { locale: locale.value })
      errors.value = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key.split('.')[0], value]))
      errorText.value = Object.keys(fields).length ? '' : (readableServerMessage(error, { locale: locale.value }) ?? '')
      state.value = 'error'
    })
}

function uploadLogo(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  logoError.value = ''
  if (file.size > MAX_LOGO) {
    logoError.value = t('employees.setup.logo_too_large')
    return
  }
  logoBusy.value = true
  employeesApi.settings.logo(workspaceId.value, file)
    .then(() => cache.settingsChanged())
    .catch((error) => {
      logoError.value = readableServerMessage(error, { locale: locale.value }) ?? t('employees.setup.logo_error')
    })
    .finally(() => {
      logoBusy.value = false
    })
}
</script>
