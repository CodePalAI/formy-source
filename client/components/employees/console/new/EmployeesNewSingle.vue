<template>
  <div data-testid="employees-new-single">
    <!-- After creating: the link, how it went out, and where to go next. -->
    <section
      v-if="created"
      ref="successPanel"
      tabindex="-1"
      class="mx-auto max-w-xl rounded-2xl border border-ink-200/70 bg-white p-5 focus:outline-none sm:p-6"
      aria-labelledby="emp-new-success-title"
      data-testid="employees-new-success"
    >
      <span class="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--color-state-done-surface)] text-[var(--color-state-done)]" aria-hidden="true">
        <UIcon name="i-heroicons-check" class="h-5 w-5" />
      </span>
      <h2 id="emp-new-success-title" class="mt-3 text-lg font-semibold text-ink-900">
        {{ t('employees.new.created_title', { name: created.case.full_name }) }}
      </h2>
      <p class="mt-1 text-sm text-ink-600">
        {{ created.send ? t('employees.new.created_sent_body') : t('employees.new.created_draft_body') }}
      </p>
      <EmployeesSendResult v-if="created.send" class="mt-4" :result="created.send" :name="created.case.full_name" />
      <div class="mt-5 flex flex-wrap gap-2">
        <UButton
          :to="{ name: 'employees-id', params: { id: created.case.id } }"
          :label="t('employees.new.open_file')"
          icon="i-heroicons-folder-open"
          data-testid="employees-new-open-file"
        />
        <UButton color="neutral" variant="outline" :label="t('employees.new.another')" icon="i-heroicons-user-plus" @click="reset" />
      </div>
    </section>

    <form
      v-else
      novalidate
      class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]"
      @submit.prevent="submit(true)"
    >
      <div class="min-w-0 space-y-6">
        <!-- 1. Contract type -->
        <fieldset class="rounded-2xl border border-ink-200/70 bg-white p-4 sm:p-5">
          <legend class="sr-only">{{ t('employees.new.contract_legend') }}</legend>
          <h2 class="text-base font-semibold text-ink-900" aria-hidden="true">{{ t('employees.new.contract_legend') }}</h2>
          <p class="mt-0.5 text-sm text-ink-500">{{ t('employees.new.contract_hint') }}</p>

          <div v-if="contractsLoading" class="mt-4 grid gap-2 sm:grid-cols-2" aria-busy="true">
            <USkeleton v-for="n in 4" :key="n" class="h-16 rounded-xl" />
          </div>

          <div v-else-if="!contracts.length" class="mt-4 rounded-xl bg-ink-50/70 px-4 py-4 text-sm text-ink-700">
            <p>{{ t('employees.new.no_contracts') }}</p>
            <UButton
              v-if="can('settings')"
              class="mt-2"
              size="sm"
              color="neutral"
              variant="outline"
              :to="{ name: 'employees-settings', query: { section: 'contracts' } }"
              :label="t('employees.new.no_contracts_cta')"
            />
          </div>

          <div v-else class="mt-4 grid gap-2 sm:grid-cols-2" role="radiogroup" :aria-label="t('employees.new.contract_legend')">
            <label
              v-for="contract in contracts"
              :key="contract.id"
              class="emp-choice relative flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-3 t-fast has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/60"
              :class="String(form.contract_type_id) === String(contract.id)
                ? 'border-brand-500 bg-brand-50/50'
                : 'border-ink-200 hover:border-ink-300 hover:bg-ink-50/50'"
              :data-testid="`employees-new-contract-${contract.id}`"
            >
              <input
                v-model="form.contract_type_id"
                type="radio"
                name="contract_type_id"
                class="sr-only"
                :value="contract.id"
                @change="applyContract(contract)"
              >
              <span
                class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
                :class="String(form.contract_type_id) === String(contract.id) ? 'border-brand-600 bg-brand-600' : 'border-ink-300 bg-white'"
                aria-hidden="true"
              >
                <span class="h-1.5 w-1.5 rounded-full bg-white" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="flex items-center gap-2">
                  <span class="truncate text-sm font-medium text-ink-900">{{ contract.name }}</span>
                  <span v-if="contract.is_sample" class="shrink-0 rounded-md bg-ink-100 px-1.5 py-0.5 text-xs text-ink-600">{{ t('employees.sample_badge') }}</span>
                </span>
                <span class="mt-0.5 block truncate text-xs text-ink-500">
                  {{ [contract.role?.trim() !== contract.name?.trim() ? contract.role : null, contract.hourly_rate != null ? t('employees.new.per_hour', { amount: formatMoney(contract.hourly_rate, locale) }) : null].filter(Boolean).join(' · ') || t('employees.new.no_defaults') }}
                </span>
              </span>
            </label>
          </div>
          <p v-if="errors.contract_type_id" class="mt-2 text-sm text-[var(--color-state-danger)]" role="alert">{{ errors.contract_type_id }}</p>
        </fieldset>

        <!-- 2. Details -->
        <section class="rounded-2xl border border-ink-200/70 bg-white p-4 sm:p-5" aria-labelledby="emp-new-details">
          <h2 id="emp-new-details" class="text-base font-semibold text-ink-900">{{ t('employees.new.details_title') }}</h2>
          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <UFormField :label="t('employees.new.full_name')" name="full_name" required :error="errors.full_name || undefined" class="sm:col-span-2">
              <UInput v-model="form.full_name" :dir="fieldDir(form.full_name)" class="w-full" autocomplete="off" data-testid="employees-new-name" @blur="touched.full_name = true" />
            </UFormField>

            <UFormField :label="t('employees.new.id_number')" name="id_number" required :error="idError || undefined">
              <!-- The wrapper shares the number's direction, so the check sits after the digits, not on them. -->
              <div dir="ltr">
                <UInput
                  v-model="form.id_number"
                  class="w-full"
                  inputmode="numeric"
                  autocomplete="off"
                  maxlength="10"
                  :trailing-icon="idValid ? 'i-heroicons-check-circle' : undefined"
                  :ui="{ trailingIcon: 'text-[var(--color-state-done)]' }"
                  data-testid="employees-new-id"
                  @blur="touched.id_number = true"
                />
              </div>
              <template v-if="duplicateCaseId" #error="{ error }">
                {{ error }}
                <NuxtLink
                  :to="{ name: 'employees-id', params: { id: duplicateCaseId } }"
                  class="ms-1 font-medium text-brand-700 underline underline-offset-2"
                  data-testid="employees-new-existing"
                >
                  {{ t('employees.new.open_existing') }}
                </NuxtLink>
              </template>
            </UFormField>

            <UFormField :label="t('employees.new.start_date')" name="start_date" :error="errors.start_date || undefined">
              <UInput v-model="form.start_date" type="date" dir="ltr" class="w-full" />
            </UFormField>

            <UFormField :label="t('employees.new.phone')" name="phone" :required="needsPhone" :error="phoneError || undefined">
              <UInput v-model="form.phone" type="tel" dir="ltr" inputmode="tel" autocomplete="off" class="w-full" data-testid="employees-new-phone" @blur="touched.phone = true" />
            </UFormField>

            <UFormField :label="t('employees.new.email')" name="email" :required="needsEmail" :error="emailError || undefined">
              <UInput v-model="form.email" type="email" dir="ltr" autocomplete="off" class="w-full" @blur="touched.email = true" />
            </UFormField>

            <UFormField :label="t('employees.new.role')" name="role" :error="errors.role || undefined">
              <UInput v-model="form.role" :dir="fieldDir(form.role)" class="w-full" />
            </UFormField>

            <UFormField :label="t('employees.new.hourly_rate')" name="hourly_rate" :error="rateError || undefined">
              <div dir="ltr">
                <UInput v-model="form.hourly_rate" dir="ltr" inputmode="decimal" class="w-full tabular-nums" autocomplete="off">
                  <template #leading>
                    <span class="text-sm text-ink-500" aria-hidden="true">₪</span>
                  </template>
                </UInput>
              </div>
            </UFormField>

            <UFormField :label="t('employees.new.site')" name="site" :error="errors.site || undefined">
              <UInput v-model="form.site" :dir="fieldDir(form.site)" class="w-full" :list="sitesListId" autocomplete="off" />
              <datalist :id="sitesListId">
                <option v-for="site in sites" :key="site" :value="site" />
              </datalist>
            </UFormField>

            <UFormField v-if="ownerItems.length > 1" :label="t('employees.new.owner')" name="owner_user_id" :error="errors.owner_user_id || undefined">
              <USelectMenu
                v-model="form.owner_user_id"
                :items="ownerItems"
                value-key="value"
                class="w-full"
                :search-input="ownerItems.length > 8 ? { placeholder: t('employees.new.owner_search') } : false"
              />
            </UFormField>

            <UFormField
              v-for="field in summaryFields"
              :key="field.key"
              :label="field.label"
              :name="`extra.${field.key}`"
              :error="errors[`extra.${field.key}`] || undefined"
            >
              <UInput v-model="form.extra[field.key]" :dir="fieldDir(form.extra[field.key])" class="w-full" />
            </UFormField>

            <UFormField :label="t('employees.new.notes')" name="notes" :hint="t('employees.new.notes_hint')" class="sm:col-span-2">
              <UTextarea v-model="form.notes" :dir="fieldDir(form.notes)" :rows="2" autoresize class="w-full" />
            </UFormField>
          </div>
        </section>

        <!-- 3. How to send -->
        <section v-if="can('send')" class="rounded-2xl border border-ink-200/70 bg-white p-4 sm:p-5" aria-labelledby="emp-new-send">
          <h2 id="emp-new-send" class="text-base font-semibold text-ink-900">{{ t('employees.new.send_title') }}</h2>
          <p class="mt-0.5 text-sm text-ink-500">{{ t('employees.new.send_hint') }}</p>
          <div class="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <EmployeesChannelPicker
              v-model="channel"
              :messaging="settings?.messaging ?? {}"
              :legend="t('employees.new.send_title')"
              compact
              testid="employees-new-channel"
            />
            <div class="min-w-0" aria-live="polite">
              <p class="mb-2 text-xs font-medium text-ink-500">{{ t('employees.new.preview_title') }}</p>
              <div v-if="channel === 'email'" class="rounded-xl border border-ink-200 bg-white text-sm">
                <p class="border-b border-ink-100 px-3.5 py-2 font-medium text-ink-900">{{ preview.subject }}</p>
                <p class="whitespace-pre-line px-3.5 py-3 leading-6 text-ink-700">{{ preview.body }}</p>
              </div>
              <div v-else-if="channel === 'copy'" class="rounded-xl bg-ink-50/70 px-3.5 py-3 text-sm leading-6 text-ink-700">
                {{ t('employees.new.preview_copy') }}
              </div>
              <div v-else class="emp-bubble max-w-sm whitespace-pre-line rounded-2xl rounded-ss-md px-3.5 py-2.5 text-sm leading-6">
                {{ preview.body }}
              </div>
            </div>
          </div>
        </section>

        <p v-if="generalError" class="text-sm text-[var(--color-state-danger)]" role="alert">{{ generalError }}</p>

        <div class="flex flex-wrap items-center gap-2">
          <UButton
            type="submit"
            size="lg"
            class="emp-press"
            :label="can('send') && channel ? t(`employees.new.submit.${channel}`) : t('employees.new.submit_create')"
            :loading="submitting === 'send'"
            :disabled="!!submitting"
            data-testid="employees-new-submit"
          />
          <UButton
            v-if="can('send')"
            size="lg"
            color="neutral"
            variant="ghost"
            :label="t('employees.new.submit_draft')"
            :loading="submitting === 'draft'"
            :disabled="!!submitting"
            @click="submit(false)"
          />
        </div>
      </div>

      <!-- The route this contract type will produce, before anything is sent. -->
      <aside class="rounded-2xl border border-ink-200/70 bg-white p-4 lg:sticky lg:top-20" aria-labelledby="emp-new-route">
        <h2 id="emp-new-route" class="text-sm font-semibold text-ink-900">{{ t('employees.new.route_title') }}</h2>
        <p class="mt-0.5 text-xs leading-5 text-ink-500">
          {{ selectedContract ? t('employees.new.route_count', { count: routeStations.length }, routeStations.length) : t('employees.new.route_pick') }}
        </p>
        <div v-if="catalogLoading" class="mt-3 space-y-2" aria-busy="true">
          <USkeleton v-for="n in 5" :key="n" class="h-6 w-full rounded-md" />
        </div>
        <EmployeesRouteLine
          v-else-if="selectedContract && routeStations.length"
          class="mt-3"
          orientation="vertical"
          size="sm"
          :stations="routeStations"
        >
          <template #station="{ station }">
            <span class="block text-sm leading-5 text-ink-800">{{ station.name }}</span>
            <span class="block text-xs text-ink-500">{{ t(`employees.kind.${station.kind}`) }}</span>
          </template>
        </EmployeesRouteLine>
      </aside>
    </form>
  </div>
</template>

<script setup>
/**
 * One new hire. The contract type comes first because it decides the rest:
 * the role and rate it prefills, the extra details it asks for and the route
 * of documents the hire will walk (shown beside the form as it will be). Then
 * how the link goes out, with the message the hire will actually receive.
 */
import { computed, nextTick, reactive, ref, useId, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { fieldDir } from '~/lib/bidi.js'
import { isValidIsraeliId, normalizeIsraeliId } from '~/lib/employees/israeli-id'
import { fillTemplate, firstName, formatMoney, isIsraeliMobile, parseMoney, isolateLtr } from '~/lib/employees/format'
import EmployeesRouteLine from '~/components/employees/EmployeesRouteLine.vue'
import EmployeesChannelPicker from '~/components/employees/console/EmployeesChannelPicker.vue'
import EmployeesSendResult from '~/components/employees/console/EmployeesSendResult.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import {
  useContractTypes,
  useDocumentTypes,
  useEmployeeMembers,
  useEmployeesCache,
  useEmployeesOverview,
  useEmployeesSettings,
} from '~/composables/employees/useEmployeesQueries'
import { errorsMeta, fieldErrors } from '~/composables/employees/serverErrors'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
// Select items cannot carry null or '': "me" needs a value of its own.
const OWNER_ME = '__me__'

const { t, locale } = useI18n()
const route = useRoute()
const { workspaceId, can } = useEmployeesGate()
const cache = useEmployeesCache()
const { data: contractTypes, isLoading: contractsLoading } = useContractTypes()
const { data: documentTypes, isLoading: catalogLoading } = useDocumentTypes()
const { data: settings } = useEmployeesSettings()
const { data: members } = useEmployeeMembers()
const { data: overview } = useEmployeesOverview()

const sitesListId = `emp-sites-${useId()}`

function blankForm() {
  return {
    contract_type_id: null,
    full_name: '',
    id_number: '',
    phone: '',
    email: '',
    start_date: '',
    site: '',
    role: '',
    hourly_rate: '',
    owner_user_id: OWNER_ME,
    notes: '',
    extra: {},
  }
}

const form = reactive(blankForm())
const touched = reactive({})
const serverErrors = ref({})
const duplicateCaseId = ref(null)
const generalError = ref('')
const submitting = ref(null)
const created = ref(null)
const successPanel = ref(null)
const channel = ref(null)

const contracts = computed(() => (contractTypes.value ?? []).filter((type) => !type.archived_at))
const selectedContract = computed(() => contracts.value.find((type) => String(type.id) === String(form.contract_type_id)) ?? null)
const summaryFields = computed(() => selectedContract.value?.summary_fields ?? [])
const sites = computed(() => overview.value?.filters?.sites ?? [])

const ownerItems = computed(() => [
  { label: t('employees.new.owner_me'), value: OWNER_ME },
  ...(members.value ?? []).map((member) => ({ label: member.name, value: member.user_id })),
])

// A contract type chosen from the overview's "new hire" link.
watch(contracts, (list) => {
  const wanted = route.query.contract_type_id
  if (!form.contract_type_id && wanted) {
    const match = list.find((type) => String(type.id) === String(wanted))
    if (match) {
      form.contract_type_id = match.id
      applyContract(match)
    }
  }
}, { immediate: true })

let lastDefaults = { role: '', rate: '' }

/** Prefill role and rate from the contract, unless HR already typed their own. */
function applyContract(contract) {
  const rate = contract.hourly_rate != null ? String(contract.hourly_rate) : ''
  if (!form.role || form.role === lastDefaults.role) form.role = contract.role ?? ''
  if (!form.hourly_rate || form.hourly_rate === lastDefaults.rate) form.hourly_rate = rate
  lastDefaults = { role: contract.role ?? '', rate }
  delete serverErrors.value.contract_type_id
}

// Pick a sensible channel once we know what can be delivered, and never
// leave SMS chosen in a workspace that cannot send it.
const smsOff = computed(() => settings.value?.messaging?.sms === false)
watch([() => Boolean(settings.value?.messaging), smsOff], ([loaded, off]) => {
  if (!loaded) return
  if (!channel.value || (channel.value === 'sms' && off)) channel.value = off ? 'whatsapp' : 'sms'
}, { immediate: true })

const needsPhone = computed(() => submitting.value !== 'draft' && ['sms', 'whatsapp'].includes(channel.value))
const needsEmail = computed(() => submitting.value !== 'draft' && channel.value === 'email')

const idValid = computed(() => isValidIsraeliId(form.id_number))

const idError = computed(() => {
  if (serverErrors.value.id_number) return serverErrors.value.id_number
  const digits = String(form.id_number ?? '').replace(/\D+/g, '')
  if (!touched.id_number && digits.length < 9) return ''
  if (!digits) return touched.id_number ? t('employees.new.errors.id_required') : ''
  return idValid.value ? '' : t('employees.new.errors.id_invalid')
})

const phoneError = computed(() => {
  if (serverErrors.value.phone) return serverErrors.value.phone
  if (!touched.phone) return ''
  if (!form.phone.trim()) return needsPhone.value && touched.submit ? t('employees.new.errors.phone_required') : ''
  return isIsraeliMobile(form.phone) ? '' : t('employees.new.errors.phone_invalid')
})

const emailError = computed(() => {
  if (serverErrors.value.email) return serverErrors.value.email
  if (!touched.email) return ''
  if (!form.email.trim()) return needsEmail.value && touched.submit ? t('employees.new.errors.email_required') : ''
  return EMAIL.test(form.email.trim()) ? '' : t('employees.new.errors.email_invalid')
})

const rateError = computed(() => {
  if (serverErrors.value.hourly_rate) return serverErrors.value.hourly_rate
  if (!String(form.hourly_rate ?? '').trim()) return ''
  return parseMoney(form.hourly_rate) == null ? t('employees.new.errors.rate_invalid') : ''
})

const errors = computed(() => ({
  ...serverErrors.value,
  full_name: serverErrors.value.full_name || (touched.submit && !form.full_name.trim() ? t('employees.new.errors.name_required') : ''),
  contract_type_id: serverErrors.value.contract_type_id || (touched.submit && !form.contract_type_id ? t('employees.new.errors.contract_required') : ''),
}))

// A corrected field drops its server error.
watch(() => form.id_number, () => {
  delete serverErrors.value.id_number
  duplicateCaseId.value = null
})
watch(() => form.phone, () => delete serverErrors.value.phone)
watch(() => form.email, () => delete serverErrors.value.email)
watch(() => form.full_name, () => delete serverErrors.value.full_name)

const preview = computed(() => {
  const templates = settings.value?.message_templates ?? {}
  const values = {
    name: firstName(form.full_name) || t('employees.new.preview_name'),
    org: settings.value?.org_name || t('employees.new.preview_org'),
    link: isolateLtr(t('employees.new.preview_link')),
  }
  return {
    subject: fillTemplate(templates.invite_email_subject, values),
    body: fillTemplate(channel.value === 'email' ? templates.invite_email_body : templates.invite_sms, values),
  }
})

const routeStations = computed(() => {
  const contract = selectedContract.value
  if (!contract) return []
  const extra = (contract.extra_document_type_ids ?? []).map(String)
  return (documentTypes.value ?? [])
    .filter((type) => !type.archived_at)
    .filter((type) => type.required_for === 'all'
      || (type.required_contract_type_ids ?? []).map(String).includes(String(contract.id))
      || extra.includes(String(type.id)))
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || String(a.index_number).localeCompare(String(b.index_number), 'en', { numeric: true }))
    .map((type) => ({ id: type.id, index: type.index_number, name: type.name, kind: type.kind, state: 'missing', required: true }))
})

function clientErrors(send) {
  const found = []
  if (!form.contract_type_id) found.push('contract_type_id')
  if (!form.full_name.trim()) found.push('full_name')
  if (!idValid.value) found.push('id_number')
  if (form.phone.trim() && !isIsraeliMobile(form.phone)) found.push('phone')
  if (send && ['sms', 'whatsapp'].includes(channel.value) && !form.phone.trim()) found.push('phone')
  if (form.email.trim() && !EMAIL.test(form.email.trim())) found.push('email')
  if (send && channel.value === 'email' && !form.email.trim()) found.push('email')
  if (rateError.value) found.push('hourly_rate')
  return found
}

function focusField(name) {
  nextTick(() => {
    document.querySelector(`[data-testid="employees-new-single"] [name="${name}"]`)?.focus?.()
  })
}

function submit(send) {
  const willSend = send && can('send') && !!channel.value
  touched.submit = true
  touched.full_name = true
  touched.id_number = true
  touched.phone = true
  touched.email = true
  generalError.value = ''
  const invalid = clientErrors(willSend)
  if (invalid.length) {
    if (willSend && invalid.includes('phone') && !form.phone.trim()) serverErrors.value.phone = t('employees.new.errors.phone_required')
    if (willSend && invalid.includes('email') && !form.email.trim()) serverErrors.value.email = t('employees.new.errors.email_required')
    focusField(invalid[0])
    return
  }

  const extra = Object.fromEntries(Object.entries(form.extra).filter(([, value]) => String(value ?? '').trim() !== ''))
  const body = {
    full_name: form.full_name.trim(),
    id_number: normalizeIsraeliId(form.id_number),
    phone: form.phone.trim() || null,
    email: form.email.trim() || null,
    contract_type_id: form.contract_type_id,
    role: form.role.trim() || null,
    hourly_rate: parseMoney(form.hourly_rate),
    start_date: form.start_date || null,
    site: form.site.trim() || null,
    owner_user_id: form.owner_user_id === OWNER_ME ? undefined : form.owner_user_id,
    notes: form.notes.trim() || null,
    extra: Object.keys(extra).length ? extra : undefined,
    send: willSend ? channel.value : undefined,
  }

  submitting.value = willSend ? 'send' : 'draft'
  employeesApi.cases.create(workspaceId.value, body)
    .then((response) => {
      created.value = { case: response?.case?.case ?? response?.case ?? {}, send: response?.send ?? null }
      cache.casesChanged()
      nextTick(() => successPanel.value?.focus())
    })
    .catch((error) => {
      const bag = fieldErrors(error, { locale: locale.value })
      if (Object.keys(bag).length) {
        serverErrors.value = bag
        duplicateCaseId.value = errorsMeta(error)?.existing_case_id ?? null
        focusField(Object.keys(bag)[0].split('.')[0])
        return
      }
      generalError.value = readableServerMessage(error, { locale: locale.value }) ?? t('employees.new.errors.create_failed')
    })
    .finally(() => {
      submitting.value = null
    })
}

function reset() {
  const keep = form.contract_type_id
  Object.assign(form, blankForm(), { contract_type_id: keep, extra: {} })
  Object.keys(touched).forEach((key) => delete touched[key])
  serverErrors.value = {}
  duplicateCaseId.value = null
  created.value = null
  const contract = selectedContract.value
  lastDefaults = { role: '', rate: '' }
  if (contract) applyContract(contract)
  focusField('full_name')
}
</script>

<style scoped>
.emp-bubble {
  background: var(--color-ink-100);
  color: var(--color-ink-900);
}

.emp-choice:active,
.emp-press:active {
  transform: scale(0.99);
  transition-duration: 0s;
}
</style>
