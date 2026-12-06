<template>
  <section
    class="rounded-2xl border border-ink-200/70 bg-white"
    :aria-labelledby="headingId"
    data-testid="employees-setup"
  >
    <header class="flex flex-wrap items-start gap-3 border-b border-ink-100 px-5 py-4 sm:px-6">
      <div class="min-w-0 flex-1">
        <h2 :id="headingId" class="text-lg font-semibold text-ink-900">{{ t('employees.setup.title') }}</h2>
        <p class="mt-1 max-w-xl text-sm leading-6 text-ink-600">{{ t('employees.setup.lede') }}</p>
      </div>
      <UButton
        color="neutral"
        variant="ghost"
        size="sm"
        :label="t('employees.setup.skip')"
        :loading="finishing && skipping"
        :disabled="finishing"
        data-testid="employees-setup-skip"
        @click="finish(true)"
      />
    </header>

    <div class="grid gap-0 md:grid-cols-[13rem_minmax(0,1fr)]">
      <!-- The four steps, drawn as a short route of their own. -->
      <nav class="border-b border-ink-100 px-5 py-4 md:border-b-0 md:border-e md:py-6" :aria-label="t('employees.setup.steps_aria')">
        <ol class="flex gap-4 overflow-x-auto md:flex-col md:gap-0">
          <li v-for="(step, i) in STEPS" :key="step" class="relative md:pb-5 last:pb-0">
            <span
              v-if="i < STEPS.length - 1"
              class="absolute start-[14px] top-8 hidden h-[calc(100%-1.75rem)] w-px md:block"
              :class="i < current ? 'bg-[var(--color-state-done)]' : 'bg-ink-200'"
              aria-hidden="true"
            />
            <button
              type="button"
              class="flex items-center gap-2.5 rounded-lg p-0.5 text-start text-sm t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 disabled:cursor-default"
              :class="i === current ? 'font-semibold text-ink-900' : i < current ? 'text-ink-700 hover:text-ink-900' : 'text-ink-400'"
              :aria-current="i === current ? 'step' : undefined"
              :disabled="i > reached"
              @click="current = i"
            >
              <EmployeesStation :index="i + 1" :state="i < current ? 'approved' : 'missing'" :current="i === current" size="md" />
              <span class="whitespace-nowrap">{{ t(`employees.setup.step.${step}`) }}</span>
            </button>
          </li>
        </ol>
      </nav>

      <div class="min-w-0 px-5 py-5 sm:px-6 md:py-6">
        <Transition :name="direction === 'forward' ? 'emp-step-fwd' : 'emp-step-back'" mode="out-in">
          <!-- 1. Organisation -->
          <form v-if="STEPS[current] === 'org'" key="org" class="max-w-md space-y-4" @submit.prevent="saveOrg">
            <p class="text-sm leading-6 text-ink-600">{{ t('employees.setup.org_body') }}</p>
            <UFormField :label="t('employees.setup.org_name')" name="org_name" required :error="orgError || undefined">
              <UInput v-model="orgName" :dir="fieldDir(orgName)" class="w-full" autocomplete="organization" :placeholder="t('employees.setup.org_name_placeholder')" />
            </UFormField>
            <div class="flex items-center gap-3">
              <span class="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-ink-50 ring-1 ring-inset ring-ink-200">
                <img v-if="logoPreview" :src="logoPreview" alt="" class="h-full w-full object-contain">
                <UIcon v-else name="i-heroicons-photo" class="h-5 w-5 text-ink-300" aria-hidden="true" />
              </span>
              <div class="min-w-0">
                <UButton
                  color="neutral"
                  variant="outline"
                  size="sm"
                  :label="logoPreview ? t('employees.setup.logo_replace') : t('employees.setup.logo_add')"
                  :loading="logoBusy"
                  @click="logoInput?.click()"
                />
                <p class="mt-1 text-xs text-ink-500">{{ t('employees.setup.logo_hint') }}</p>
              </div>
              <input ref="logoInput" type="file" class="sr-only" tabindex="-1" aria-hidden="true" accept="image/png,image/jpeg,image/webp" @change="pickLogo">
            </div>
            <div class="flex justify-end pt-1">
              <UButton type="submit" :label="t('employees.setup.continue')" :loading="saving" />
            </div>
          </form>

          <!-- 2. Contract types -->
          <div v-else-if="STEPS[current] === 'contracts'" key="contracts" class="space-y-4">
            <p class="max-w-xl text-sm leading-6 text-ink-600">{{ t('employees.setup.contracts_body') }}</p>
            <EmployeesContractDrop compact @uploaded="onContractsUploaded" />
            <div class="flex flex-wrap items-center gap-3 rounded-xl bg-ink-50/70 px-4 py-3">
              <UIcon name="i-heroicons-beaker" class="h-5 w-5 shrink-0 text-ink-400" aria-hidden="true" />
              <p class="min-w-0 flex-1 text-sm text-ink-700">{{ t('employees.setup.sample_body') }}</p>
              <UButton
                color="neutral"
                variant="outline"
                size="sm"
                :label="setup.sample_loaded ? t('employees.setup.sample_loaded') : t('employees.setup.sample_cta')"
                :icon="setup.sample_loaded ? 'i-heroicons-check' : undefined"
                :disabled="setup.sample_loaded"
                :loading="sampleBusy"
                data-testid="employees-setup-sample"
                @click="loadSample"
              />
            </div>
            <p v-if="contractCount" class="text-sm text-ink-600" aria-live="polite">
              {{ t('employees.setup.contracts_count', { count: contractCount }, contractCount) }}
            </p>
            <div class="flex justify-between gap-3 pt-1">
              <UButton color="neutral" variant="ghost" :label="t('employees.setup.back')" @click="go(current - 1)" />
              <UButton :label="contractCount ? t('employees.setup.continue') : t('employees.setup.later')" :color="contractCount ? 'primary' : 'neutral'" :variant="contractCount ? 'solid' : 'outline'" @click="go(current + 1)" />
            </div>
          </div>

          <!-- 3. Catalog -->
          <div v-else-if="STEPS[current] === 'catalog'" key="catalog" class="space-y-4">
            <p class="max-w-xl text-sm leading-6 text-ink-600">{{ t('employees.setup.catalog_body') }}</p>
            <div v-if="catalogLoading" class="space-y-2" aria-busy="true">
              <USkeleton v-for="n in 6" :key="n" class="h-8 w-full max-w-sm rounded-lg" />
            </div>
            <ol v-else class="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
              <li v-for="type in catalog" :key="type.id" class="flex min-w-0 items-center gap-2.5 py-1">
                <EmployeesStation :index="type.index_number" state="missing" size="sm" />
                <span class="min-w-0 truncate text-sm text-ink-800">{{ type.name }}</span>
                <UIcon :name="KIND_ICON[type.kind] ?? 'i-heroicons-document'" class="ms-auto h-4 w-4 shrink-0 text-ink-300" aria-hidden="true" />
              </li>
            </ol>
            <p class="text-xs text-ink-500">{{ t('employees.setup.catalog_hint') }}</p>
            <div class="flex justify-between gap-3 pt-1">
              <UButton color="neutral" variant="ghost" :label="t('employees.setup.back')" @click="go(current - 1)" />
              <UButton :label="t('employees.setup.continue')" @click="go(current + 1)" />
            </div>
          </div>

          <!-- 4. Done -->
          <div v-else key="done" class="max-w-md space-y-4">
            <p class="text-base font-medium text-ink-900">{{ t('employees.setup.done_title') }}</p>
            <p class="text-sm leading-6 text-ink-600">{{ t('employees.setup.done_body') }}</p>
            <div class="flex flex-wrap gap-2 pt-1">
              <UButton :label="t('employees.setup.done_cta')" :loading="finishing && !skipping" data-testid="employees-setup-finish" @click="finish(false)" />
              <UButton color="neutral" variant="ghost" :label="t('employees.setup.back')" @click="go(current - 1)" />
            </div>
          </div>
        </Transition>
      </div>
    </div>
  </section>
</template>

<script setup>
/**
 * First run, inside the overview: name the organisation, bring the contract
 * types (or start from the sample set), look over the document catalog that
 * was seeded, done. Each step is a station of its own, so the setup already
 * speaks the language of the product it sets up. Skippable at any point.
 */
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { fieldDir } from '~/lib/bidi.js'
import { KIND_ICON } from '~/lib/employees/status'
import EmployeesStation from '~/components/employees/EmployeesStation.vue'
import EmployeesContractDrop from '~/components/employees/console/EmployeesContractDrop.vue'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useDocumentTypes, useEmployeesCache, useEmployeesSettings } from '~/composables/employees/useEmployeesQueries'

const STEPS = ['org', 'contracts', 'catalog', 'done']

const props = defineProps({
  setup: { type: Object, required: true },
})

const emit = defineEmits(['finished'])

const { t, locale } = useI18n()
const alert = useAlert()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const { data: settings } = useEmployeesSettings()
const { data: documentTypes, isLoading: catalogLoading } = useDocumentTypes()

const headingId = `emp-setup-${useId()}`

function firstStep() {
  if (!props.setup.org_name) return 0
  if (!props.setup.contract_types) return 1
  return 2
}

const current = ref(firstStep())
const reached = ref(current.value)
const direction = ref('forward')

function go(step) {
  const next = Math.max(0, Math.min(STEPS.length - 1, step))
  direction.value = next >= current.value ? 'forward' : 'back'
  current.value = next
  reached.value = Math.max(reached.value, next)
}

// 1. Organisation
const orgName = ref(props.setup.org_name ?? '')
const orgError = ref('')
const saving = ref(false)
const logoInput = ref(null)
const logoBusy = ref(false)
const logoPreview = ref(null)
let logoObjectUrl = null

watch(() => settings.value?.logo_url, (url) => {
  if (url && !logoObjectUrl) logoPreview.value = url
}, { immediate: true })

watch(() => settings.value?.org_name, (name) => {
  if (name && !orgName.value) orgName.value = name
}, { immediate: true })

function pickLogo(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  if (file.size > 1024 * 1024) {
    alert.error(t('employees.setup.logo_too_large'))
    return
  }
  logoBusy.value = true
  employeesApi.settings.logo(workspaceId.value, file)
    .then(() => {
      if (logoObjectUrl) URL.revokeObjectURL(logoObjectUrl)
      logoObjectUrl = URL.createObjectURL(file)
      logoPreview.value = logoObjectUrl
      cache.settingsChanged()
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.setup.logo_error'))
    })
    .finally(() => {
      logoBusy.value = false
    })
}

function saveOrg() {
  const name = orgName.value.trim()
  if (!name) {
    orgError.value = t('employees.setup.org_name_required')
    return
  }
  orgError.value = ''
  saving.value = true
  employeesApi.settings.update(workspaceId.value, { org_name: name })
    .then(() => {
      cache.settingsChanged()
      go(1)
    })
    .catch((error) => {
      orgError.value = readableServerMessage(error, { locale: locale.value }) ?? t('employees.setup.save_error')
    })
    .finally(() => {
      saving.value = false
    })
}

// 2. Contract types
const uploadedCount = ref(0)
const contractCount = computed(() => Math.max(Number(props.setup.contract_types ?? 0), uploadedCount.value))
const sampleBusy = ref(false)

function onContractsUploaded(types) {
  uploadedCount.value += types.length
  cache.everything()
}

function loadSample() {
  sampleBusy.value = true
  employeesApi.sample.load(workspaceId.value)
    .then((response) => {
      uploadedCount.value = Math.max(uploadedCount.value, Number(response?.contract_types ?? 0))
      cache.everything()
      alert.success(t('employees.setup.sample_ready'))
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.setup.sample_error'))
    })
    .finally(() => {
      sampleBusy.value = false
    })
}

// 3. Catalog
const catalog = computed(() => (documentTypes.value ?? []).filter((type) => !type.archived_at))

// 4. Done
const finishing = ref(false)
const skipping = ref(false)

function finish(skip) {
  finishing.value = true
  skipping.value = skip
  employeesApi.settings.update(workspaceId.value, { setup_completed: true })
    .then(() => {
      cache.everything()
      emit('finished')
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('employees.setup.save_error'))
    })
    .finally(() => {
      finishing.value = false
      skipping.value = false
    })
}

onBeforeUnmount(() => {
  if (logoObjectUrl) URL.revokeObjectURL(logoObjectUrl)
})
</script>

<style scoped>
.emp-step-fwd-enter-active,
.emp-step-fwd-leave-active,
.emp-step-back-enter-active,
.emp-step-back-leave-active {
  transition: opacity var(--dur-fast) var(--ease-out), transform var(--dur) var(--ease-out);
}

.emp-step-fwd-enter-from,
.emp-step-back-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

.emp-step-fwd-leave-to,
.emp-step-back-enter-from {
  opacity: 0;
  transform: translateY(-6px);
}

@media (prefers-reduced-motion: reduce) {
  .emp-step-fwd-enter-from,
  .emp-step-fwd-leave-to,
  .emp-step-back-enter-from,
  .emp-step-back-leave-to {
    transform: none;
  }
}
</style>
