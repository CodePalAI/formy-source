<template>
  <section class="min-w-0 space-y-4" :data-testid="`${testidPrefix}-audience-inspection`">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{{ t('admin.backoffice.email_workbench.audience_check') }}</h3>
      <UButton v-if="!readOnly" color="neutral" variant="outline" size="sm" class="min-h-11" icon="i-heroicons-arrow-path" :loading="loading" :disabled="disabled" :data-testid="`${testidPrefix}-preview-refresh`" @click="request(1)">
        {{ t('admin.backoffice.email_workbench.check_audience') }}
      </UButton>
    </div>

    <UAlert v-if="error" color="error" variant="subtle" :title="t('admin.backoffice.email_workbench.audience_error')" :description="error" :data-testid="`${testidPrefix}-preview-error`" />
    <div v-if="loading" class="space-y-3" aria-busy="true">
      <USkeleton class="h-16 w-full" />
      <USkeleton class="h-32 w-full" />
    </div>
    <template v-else-if="matched !== null && !error">
      <dl class="grid grid-cols-3 gap-3 border-y border-neutral-200 py-3 dark:border-neutral-800">
        <div>
          <dt class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.matched') }}</dt>
          <dd class="mt-1 text-xl font-semibold" :data-testid="`${testidPrefix}-preview-count`">{{ number(matched) }}</dd>
        </div>
        <div>
          <dt class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.eligible') }}</dt>
          <dd class="mt-1 text-xl font-semibold" :data-testid="`${testidPrefix}-eligible-count`">{{ number(preview.eligible_count) }}</dd>
        </div>
        <div>
          <dt class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.excluded') }}</dt>
          <dd class="mt-1 text-xl font-semibold" :data-testid="`${testidPrefix}-excluded-count`">{{ number(preview.excluded_count) }}</dd>
        </div>
      </dl>
      <p class="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        {{ knownEligibility ? t('admin.backoffice.email_workbench.eligibility_scope') : t('admin.backoffice.email_workbench.eligibility_unknown') }}
      </p>
      <p v-if="knownEligibility && preview.eligible_count === 0" class="text-sm text-amber-800 dark:text-amber-300" role="status">
        {{ t('admin.backoffice.email_workbench.no_eligible') }}
      </p>
      <details v-if="knownEligibility && exclusions.length" class="text-sm">
        <summary class="min-h-11 cursor-pointer py-2.5 font-medium text-neutral-800 underline-offset-4 hover:underline dark:text-neutral-200">
          {{ t('admin.backoffice.email_workbench.exclusion_reasons') }}
        </summary>
        <dl class="space-y-2 pb-3">
          <div v-for="[reason, count] in exclusions" :key="reason" class="flex justify-between gap-3 text-xs">
            <dt>{{ exclusionLabel(reason) }}</dt>
            <dd class="font-semibold">{{ number(count) }}</dd>
          </div>
        </dl>
      </details>

      <form v-if="!readOnly && preview.recipients" class="relative grid grid-cols-[minmax(0,1fr)_auto] gap-2" @submit.prevent="request(1)">
        <UInput v-model="query" :dir="fieldDir(query)" class="w-full" icon="i-heroicons-magnifying-glass" :placeholder="t('admin.backoffice.email_workbench.search_audience')" :aria-label="t('admin.backoffice.email_workbench.search_audience')" :data-testid="`${testidPrefix}-audience-search`" />
        <UButton type="submit" color="neutral" variant="outline" :disabled="disabled" class="min-h-11">{{ t('admin.backoffice.email_workbench.search') }}</UButton>
        <USelect v-model="eligibility" class="col-span-2 w-full" :items="eligibilityItems" :disabled="!knownEligibility || disabled" :aria-label="t('admin.backoffice.email_workbench.eligibility_filter')" :data-testid="`${testidPrefix}-audience-status`" @update:model-value="request(1)" />
      </form>

      <div>
        <h4 class="text-xs font-medium text-neutral-600 dark:text-neutral-400">
          {{ readOnly ? t('admin.backoffice.email_workbench.recipient_sample', { count: rows.length }) : t('admin.backoffice.email_workbench.inspect_targets') }}
        </h4>
        <ul v-if="rows.length" class="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800" :data-testid="`${testidPrefix}-preview-sample`">
          <li v-for="person in rows" :key="person.id || person.email" class="flex min-w-0 items-start gap-2 py-2.5">
            <div class="min-w-0 flex-1">
              <p class="break-words text-sm font-medium text-neutral-800 dark:text-neutral-100">{{ person.name || t('admin.backoffice.email_workbench.unnamed_account') }}</p>
              <p class="break-all text-xs text-neutral-600 dark:text-neutral-400" dir="ltr">{{ person.email || '—' }}</p>
              <p v-if="person.eligible === false" class="mt-1 text-xs text-amber-800 dark:text-amber-300">{{ exclusionLabel(person.exclusion_reason) }}</p>
            </div>
            <UBadge v-if="person.eligible === true" color="success" variant="subtle" size="sm">{{ t('admin.backoffice.email_workbench.eligible_short') }}</UBadge>
            <UButton v-if="!readOnly && person.id" :to="{ path: '/admin/emails', query: { user_id: String(person.id), view: 'journey' } }" target="_blank" rel="noopener" color="neutral" variant="ghost" icon="i-heroicons-clock" class="min-h-11 min-w-11 justify-center" :aria-label="t('admin.backoffice.email_workbench.person_history', { name: person.name || person.email })" />
          </li>
        </ul>
        <p v-else class="py-4 text-sm text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.no_inspection_results') }}</p>
      </div>
      <div v-if="!readOnly && preview.recipients?.last_page > 1" class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.inspection_results', { count: number(preview.recipients.total) }) }}</p>
        <UPagination :page="preview.recipients.current_page" :total="preview.recipients.total" :items-per-page="preview.recipients.per_page" :sibling-count="0" :data-testid="`${testidPrefix}-audience-pagination`" @update:page="request" />
      </div>
      <p v-if="preview.read_at" class="text-xs text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.email_workbench.read_at') }} <BackofficeTimeAgo :value="preview.read_at" />
      </p>
    </template>
    <p v-else-if="!error" class="py-2 text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
      {{ t('admin.backoffice.email_workbench.audience_unchecked') }}
    </p>
  </section>
</template>

<script setup>
import { emailCount } from '~/lib/backoffice/emails.js'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  preview: { type: Object, default: () => ({}) },
  loading: { type: Boolean, default: false },
  error: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false },
  testidPrefix: { type: String, default: 'broadcast' },
})
const emit = defineEmits(['refresh'])
const { t, locale } = useI18n()
const query = ref('')
const eligibility = ref('all')
const matched = computed(() => props.preview.matched_count ?? props.preview.count ?? null)
const knownEligibility = computed(() => Number.isInteger(props.preview.eligible_count))
const rows = computed(() => {
  const people = props.preview.recipients?.data || props.preview.sample || []
  return props.readOnly ? people.slice(0, 10) : people
})
const exclusions = computed(() => Object.entries(props.preview.excluded_by_reason || {}).filter(([, count]) => count > 0))
const eligibilityItems = computed(() => ['all', 'eligible', 'excluded'].map(value => ({
  value, label: t(`admin.backoffice.email_workbench.inspection_filter.${value}`),
})))
const number = value => value === null || value === undefined ? '—' : emailCount(value, locale.value)
const exclusionLabel = reason => t(`admin.backoffice.email_workbench.exclusion.${reason}`, String(reason || '—'))

watch([() => props.preview.read_at, () => props.loading, () => props.error], () => {
  if (!props.preview.read_at && !props.loading && !props.error) {
    query.value = ''
    eligibility.value = 'all'
  }
})
function request(page = 1) {
  if (props.disabled || props.loading) return
  emit('refresh', { page, per_page: 10, q: query.value.trim(), eligibility: eligibility.value })
}
</script>
