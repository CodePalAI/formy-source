<template>
  <section class="space-y-6" :aria-labelledby="headingId" data-testid="employees-settings-sample">
    <div>
      <h2 :id="headingId" class="text-lg font-semibold text-ink-900">{{ t('employees.settings.section.sample') }}</h2>
      <p class="mt-1 max-w-prose text-sm text-ink-600">{{ t('employees.settings.sample_lede') }}</p>
    </div>

    <div v-if="loading" class="h-24 animate-pulse rounded-xl bg-ink-50" aria-hidden="true" />

    <div v-else class="flex flex-wrap items-center gap-4 rounded-xl border border-ink-200 px-4 py-4">
      <span
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
        :class="loaded ? 'bg-[var(--color-state-review-surface)] text-[var(--color-state-review-ink)]' : 'bg-ink-50 text-ink-500'"
        aria-hidden="true"
      >
        <UIcon :name="loaded ? 'i-heroicons-beaker' : 'i-heroicons-sparkles'" class="h-5 w-5" />
      </span>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-medium text-ink-900">{{ loaded ? t('employees.settings.sample_on') : t('employees.settings.sample_off') }}</p>
        <p class="text-sm text-ink-600">{{ loaded ? t('employees.settings.sample_on_body') : t('employees.settings.sample_off_body') }}</p>
      </div>
      <UButton
        v-if="loaded"
        color="neutral"
        variant="outline"
        icon="i-heroicons-trash"
        :label="t('employees.settings.sample_remove')"
        :loading="busy"
        data-testid="employees-settings-sample-remove"
        @click="remove"
      />
      <UButton
        v-else
        icon="i-heroicons-sparkles"
        :label="t('employees.setup.sample_cta')"
        :loading="busy"
        data-testid="employees-settings-sample-load"
        @click="load"
      />
    </div>
    <p v-if="error" class="text-sm text-[var(--color-state-danger)]" role="alert">{{ error }}</p>
    <p class="sr-only" aria-live="polite">{{ announcement }}</p>
  </section>
</template>

<script setup>
/** Sample hires to look around with; always labelled, removable in one step. */
import { computed, ref, useId } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'
import { useEmployeesCache } from '~/composables/employees/useEmployeesQueries'

const props = defineProps({
  settings: { type: Object, default: null },
  loading: { type: Boolean, default: false },
})

const { t, locale } = useI18n()
const { workspaceId } = useEmployeesGate()
const cache = useEmployeesCache()
const headingId = `emp-set-sample-${useId()}`

const busy = ref(false)
const error = ref('')
const announcement = ref('')
const loaded = computed(() => props.settings?.sample_loaded === true)

function run(request, done, failed) {
  busy.value = true
  error.value = ''
  request()
    .then(() => cache.everything())
    .then(() => {
      announcement.value = t(done)
    })
    .catch((err) => {
      error.value = readableServerMessage(err, { locale: locale.value }) ?? t(failed)
    })
    .finally(() => {
      busy.value = false
    })
}

function load() {
  run(() => employeesApi.sample.load(workspaceId.value), 'employees.setup.sample_loaded', 'employees.setup.sample_error')
}

function remove() {
  run(() => employeesApi.sample.remove(workspaceId.value), 'employees.setup.sample_removed', 'employees.setup.sample_remove_error')
}
</script>
