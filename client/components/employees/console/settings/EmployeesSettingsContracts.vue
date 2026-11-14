<template>
  <section class="space-y-6" :aria-labelledby="headingId" data-testid="employees-settings-contracts">
    <EmployeesContractEditor
      v-if="selected"
      :key="selected.id"
      :contract="selected"
      :document-types="documentTypes ?? []"
      :settings="settings"
      @close="select(null)"
    />

    <template v-else>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 :id="headingId" class="text-lg font-semibold text-ink-900">{{ t('employees.settings.section.contracts') }}</h2>
          <p class="mt-1 max-w-prose text-sm text-ink-600">{{ t('employees.settings.contracts_lede') }}</p>
        </div>
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-plus"
          :label="t('employees.settings.contract_add')"
          @click="adding = !adding"
        />
      </div>

      <form v-if="adding" class="flex flex-wrap items-end gap-2 rounded-xl bg-ink-50/70 p-3" @submit.prevent="create">
        <UFormField :label="t('employees.settings.contract_name')" :error="addError || undefined" class="min-w-[14rem] flex-1">
          <UInput ref="addInput" v-model="newName" :dir="fieldDir(newName)" class="w-full" maxlength="200" :placeholder="t('employees.settings.contract_name_placeholder')" />
        </UFormField>
        <UButton type="submit" :label="t('employees.settings.contract_create')" :loading="creating" />
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" @click="adding = false" />
      </form>

      <EmployeesContractDrop :compact="active.length > 0" @uploaded="onUploaded" />

      <div v-if="isLoading" class="space-y-2" aria-hidden="true">
        <span v-for="n in 3" :key="n" class="block h-14 animate-pulse rounded-xl bg-ink-50" />
      </div>

      <DashboardErrorState
        v-else-if="isError"
        :title="t('employees.settings.contracts_error')"
        :description="t('employees.console.load_error_body')"
        :loading="isFetching"
        @retry="refetch()"
      />

      <template v-else>
        <!-- Proposals read from uploaded files wait for a person. -->
        <div v-if="pending.length" class="space-y-2">
          <h3 class="text-sm font-semibold text-ink-900">
            {{ t('employees.settings.contracts_pending', { count: pending.length }) }}
          </h3>
          <TransitionGroup tag="ul" name="emp-row" class="divide-y divide-[var(--color-state-review-edge)] overflow-hidden rounded-xl border border-[var(--color-state-review-edge)] bg-[var(--color-state-review-surface)]">
            <li v-for="contract in pending" :key="contract.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-ink-900">{{ contract.proposed?.name || contract.name }}</p>
                <p class="truncate text-xs text-ink-600">
                  <bdi v-if="contract.file">{{ contract.file.name }}</bdi>
                  <template v-if="proposalLine(contract)"> · {{ proposalLine(contract) }}</template>
                </p>
              </div>
              <div class="flex shrink-0 gap-2">
                <UButton
                  size="sm"
                  icon="i-heroicons-check"
                  :label="t('employees.settings.proposal_accept')"
                  :loading="accepting[contract.id]"
                  @click="accept(contract)"
                />
                <UButton size="sm" color="neutral" variant="outline" :label="t('employees.settings.proposal_edit')" @click="select(contract.id)" />
              </div>
            </li>
          </TransitionGroup>
        </div>

        <ul v-if="ready.length" class="divide-y divide-ink-100 rounded-xl border border-ink-200/80 bg-white" :aria-label="t('employees.settings.contracts_label')">
          <li v-for="contract in ready" :key="contract.id">
            <button
              type="button"
              class="emp-row-button flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500"
              @click="select(contract.id)"
            >
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-medium text-ink-900">
                  {{ contract.name }}
                  <span v-if="contract.is_sample" class="ms-1.5 rounded-full bg-ink-100 px-1.5 py-0.5 text-xs font-normal text-ink-600">{{ t('employees.sample_badge') }}</span>
                </span>
                <span class="block truncate text-xs text-ink-500">
                  {{ [contract.role, contract.hourly_rate != null ? t('employees.settings.rate_per_hour', { rate: formatMoney(contract.hourly_rate, locale) }) : null].filter(Boolean).join(' · ') || t('employees.settings.contract_no_details') }}
                </span>
              </span>
              <span class="shrink-0 text-xs tabular-nums text-ink-500">
                <template v-if="contract.status === 'processing'">{{ t('employees.settings.contract_status.processing') }}</template>
                <template v-else-if="contract.status === 'failed'"><span class="text-[var(--color-state-danger)]">{{ t('employees.settings.contract_status.failed') }}</span></template>
                <template v-else-if="!contract.file">{{ t('employees.settings.contract_no_file') }}</template>
                <template v-else-if="contract.has_pages">{{ t('employees.settings.spots_count', { count: contract.fields?.length ?? 0 }) }}</template>
                <template v-else>{{ t('employees.settings.contract_word') }}</template>
              </span>
              <span v-if="contract.cases_count" class="shrink-0 text-xs tabular-nums text-ink-500">{{ t('employees.settings.contract_cases', { count: contract.cases_count }) }}</span>
              <UIcon name="i-heroicons-chevron-left" class="emp-chevron h-4 w-4 shrink-0 text-ink-400" aria-hidden="true" />
            </button>
          </li>
        </ul>

        <p v-if="!active.length" class="rounded-xl bg-ink-50/70 px-4 py-5 text-sm leading-6 text-ink-600">
          {{ t('employees.settings.contracts_empty') }}
        </p>
      </template>
      <p class="sr-only" aria-live="polite">{{ announcement }}</p>
    </template>
  </section>
</template>

<script setup>
/** Contract types: drop the organisation's contracts, approve what was read, place the spots. */
import { computed, nextTick, onBeforeUnmount, reactive, ref, useId, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { fieldDir } from '~/lib/bidi.js'
import { formatMoney } from '~/lib/employees/format'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import EmployeesContractDrop from '~/components/employees/console/EmployeesContractDrop.vue'
import EmployeesContractEditor from '~/components/employees/console/settings/EmployeesContractEditor.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useContractTypes, useDocumentTypes, useEmployeesCache } from '~/composables/employees/useEmployeesQueries'
import { fieldErrors } from '~/composables/employees/serverErrors'

defineProps({
  settings: { type: Object, default: null },
})

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const alert = useAlert()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const headingId = `emp-set-contracts-${useId()}`

const { data: contracts, isLoading, isError, isFetching, refetch } = useContractTypes()
const { data: documentTypes } = useDocumentTypes()

const active = computed(() => (contracts.value ?? []).filter((contract) => !contract.archived_at))
const pending = computed(() => active.value.filter((contract) => contract.status === 'needs_review'))
const ready = computed(() => active.value.filter((contract) => contract.status !== 'needs_review'))

const selectedId = computed(() => (typeof route.query.contract === 'string' ? route.query.contract : null))
const selected = computed(() => (selectedId.value ? active.value.find((contract) => String(contract.id) === selectedId.value) ?? null : null))

function select(id) {
  const query = { ...route.query }
  if (id) query.contract = String(id)
  else delete query.contract
  router.push({ query })
}

// Files still being read: look again shortly.
let pollTimer = null
watch(() => active.value.some((contract) => contract.status === 'processing'), (processing) => {
  clearInterval(pollTimer)
  if (processing) pollTimer = setInterval(() => refetch(), 3000)
}, { immediate: true })
onBeforeUnmount(() => clearInterval(pollTimer))

function proposalLine(contract) {
  const proposed = contract.proposed ?? {}
  return [
    proposed.role,
    proposed.hourly_rate != null ? t('employees.settings.rate_per_hour', { rate: formatMoney(proposed.hourly_rate, locale.value) }) : null,
    proposed.spots?.length ? t('employees.settings.spots_count', { count: proposed.spots.length }) : null,
  ].filter(Boolean).join(' · ')
}

const accepting = reactive({})
const announcement = ref('')

function accept(contract) {
  const proposed = contract.proposed ?? {}
  accepting[contract.id] = true
  const body = { status: 'ready' }
  if (proposed.name) body.name = proposed.name
  if (proposed.role) body.role = proposed.role
  if (proposed.hourly_rate != null) body.hourly_rate = proposed.hourly_rate
  if (proposed.spots?.length) body.fields = proposed.spots
  employeesApi.contractTypes.update(workspaceId.value, contract.id, body)
    .then(() => cache.contractTypesChanged())
    .then(() => {
      announcement.value = t('employees.settings.proposal_accepted', { name: body.name ?? contract.name })
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.settings.save_error'))
    })
    .finally(() => {
      accepting[contract.id] = false
    })
}

function onUploaded(created) {
  announcement.value = t('employees.settings.contracts_uploaded', { count: created.length })
}

// Manual add: a type with no file yet, opened straight away.
const adding = ref(false)
const newName = ref('')
const addError = ref('')
const creating = ref(false)
const addInput = ref(null)

watch(adding, (open) => {
  if (!open) return
  newName.value = ''
  addError.value = ''
  nextTick(() => addInput.value?.inputRef?.focus())
})

function create() {
  addError.value = ''
  if (newName.value.trim().length < 2) {
    addError.value = t('employees.settings.contract_name_required')
    return
  }
  creating.value = true
  employeesApi.contractTypes.create(workspaceId.value, { name: newName.value.trim() })
    .then((response) => cache.contractTypesChanged().then(() => response?.data))
    .then((created) => {
      adding.value = false
      if (created?.id) select(created.id)
    })
    .catch((error) => {
      addError.value = fieldErrors(error, { locale: locale.value }).name
        ?? readableServerMessage(error, { locale: locale.value })
        ?? t('employees.settings.save_error')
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

.emp-row-button:hover {
  background: var(--color-ink-50);
}

.emp-row-button:active {
  background: var(--color-ink-100);
}

:dir(ltr) .emp-chevron {
  transform: scaleX(-1);
}

.emp-row-leave-active {
  transition: opacity var(--dur) var(--ease-out);
}

.emp-row-leave-to {
  opacity: 0;
}
</style>
