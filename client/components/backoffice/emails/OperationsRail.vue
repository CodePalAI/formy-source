<template>
  <aside
    class="min-w-0 space-y-3 xl:border-s xl:border-neutral-200 xl:ps-4 dark:xl:border-neutral-800"
    :aria-label="t('admin.backoffice.email_workbench.actions')"
    data-testid="email-operations-rail"
  >
    <div class="flex gap-2 xl:block">
      <UButton
        to="/admin/emails/broadcasts/new"
        color="primary"
        icon="i-heroicons-pencil-square"
        class="min-h-11 flex-1 justify-center xl:w-full"
        data-testid="emails-compose"
      >{{ t('admin.backoffice.email_workbench.compose') }}</UButton>
      <UButton
        :color="hasFailures ? 'warning' : 'neutral'"
        variant="outline"
        :icon="hasFailures ? 'i-heroicons-exclamation-triangle' : 'i-heroicons-user-group'"
        class="min-h-11 xl:hidden"
        :aria-expanded="expanded"
        :aria-describedby="hasFailures && !expanded ? 'email-targeting-errors' : undefined"
        aria-controls="email-targeting-tools"
        data-testid="emails-targeting-toggle"
        @click="expanded = !expanded"
      >{{ t('admin.backoffice.email_workbench.choose_audience') }}</UButton>
    </div>

    <div v-if="hasFailures && !expanded" id="email-targeting-errors" class="flex items-center gap-3 text-xs text-amber-800 xl:hidden dark:text-amber-300" role="alert" data-testid="emails-rail-errors">
      <div class="min-w-0 flex-1 space-y-1">
        <p v-if="presetsError">{{ t('admin.backoffice.email_workbench.catalogue_error') }}</p>
        <p v-if="summaryError">{{ t('admin.backoffice.email_workbench.campaign_error') }}</p>
      </div>
      <UButton color="neutral" variant="outline" class="min-h-11 shrink-0" :loading="presetsLoading || summaryLoading" :aria-label="t('admin.backoffice.email_workbench.retry_tools')" data-testid="emails-rail-retry" @click="retryFailures">{{ t('admin.backoffice.list.retry') }}</UButton>
    </div>

    <div id="email-targeting-tools" :class="expanded ? 'block' : 'hidden xl:block'" class="space-y-4">
      <section>
        <h2 class="mb-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.email_workbench.start_with_audience') }}
        </h2>
        <p class="mb-3 text-xs text-neutral-600 dark:text-neutral-400">
          {{ t('admin.backoffice.email_workbench.presets_hint') }}
        </p>
        <div v-if="presetsError" role="alert" class="space-y-2 text-sm text-red-700 dark:text-red-300">
          <p>{{ t('admin.backoffice.email_workbench.options_error') }}</p>
          <UButton color="neutral" variant="outline" size="sm" @click="$emit('retry-options')">
            {{ t('admin.backoffice.list.retry') }}
          </UButton>
        </div>
        <div v-else-if="presetsLoading" class="space-y-2" aria-busy="true">
          <USkeleton v-for="row in 4" :key="row" class="h-11 w-full" />
        </div>
        <ul v-else class="divide-y divide-neutral-100 dark:divide-neutral-800">
          <li v-for="preset in railPresets" :key="preset.key">
            <NuxtLink
              :to="{ path: '/admin/emails/broadcasts/new', query: { audience: preset.key } }"
              class="group flex min-h-11 items-start gap-2 rounded-md px-2 py-2.5 text-start transition-colors hover:bg-neutral-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:hover:bg-neutral-800"
              :data-testid="`emails-cohort-${preset.key}`"
            >
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium text-neutral-800 dark:text-neutral-100">
                  {{ t(`admin.backoffice.email_workbench.cohorts.${preset.key}.label`, preset.label) }}
                </span>
                <span class="mt-0.5 block text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {{ t(`admin.backoffice.email_workbench.cohorts.${preset.key}.description`, preset.description) }}
                </span>
              </span>
              <UIcon :name="forwardIcon" class="mt-0.5 size-4 shrink-0 text-neutral-500" aria-hidden="true" />
            </NuxtLink>
          </li>
        </ul>
        <UButton to="/admin/emails/segments" color="neutral" variant="link" class="mt-2 min-h-11 p-0 text-xs sm:min-h-8">
          {{ t('admin.backoffice.email_workbench.manage_audiences') }}
        </UButton>
      </section>

      <section class="border-t border-neutral-200 pt-4 dark:border-neutral-800">
        <h2 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.email_workbench.campaign_work') }}
        </h2>
        <p class="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
          {{ t('admin.backoffice.email_workbench.campaign_scope') }}
        </p>
        <div v-if="summaryError" role="alert" class="mt-3 space-y-2 text-sm text-red-700 dark:text-red-300">
          <p>{{ t('admin.backoffice.email_workbench.campaign_error') }}</p>
          <UButton color="neutral" variant="outline" size="sm" @click="$emit('retry-summary')">
            {{ t('admin.backoffice.list.retry') }}
          </UButton>
        </div>
        <USkeleton v-else-if="summaryLoading" class="mt-3 h-24 w-full" />
        <dl v-else-if="summary" class="mt-2 divide-y divide-neutral-100 text-sm dark:divide-neutral-800">
          <div v-for="item in campaignItems" :key="item.status" class="flex items-center justify-between gap-2 py-2">
            <dt>
              <NuxtLink :to="{ path: '/admin/emails/broadcasts', query: { status: item.status } }" class="text-neutral-700 underline-offset-4 hover:underline dark:text-neutral-200">
                {{ item.label }}
              </NuxtLink>
            </dt>
            <dd class="font-semibold text-neutral-900 dark:text-neutral-100">{{ count(item.value) }}</dd>
          </div>
        </dl>
        <p v-if="!summaryError && summary?.overdue > 0" class="mt-2 text-xs text-amber-800 dark:text-amber-300">
          {{ t('admin.backoffice.email_workbench.overdue', { count: count(summary.overdue) }) }}
        </p>
        <UButton to="/admin/emails/broadcasts" color="neutral" variant="link" class="mt-2 min-h-11 p-0 text-xs sm:min-h-8">
          {{ t('admin.backoffice.email_workbench.all_campaigns') }}
        </UButton>
      </section>
    </div>
  </aside>
</template>

<script setup>
import { emailCount } from '~/lib/backoffice/emails.js'

const props = defineProps({
  presets: { type: Array, default: () => [] },
  presetsLoading: { type: Boolean, default: false },
  presetsError: { type: [Object, Boolean], default: null },
  summary: { type: Object, default: null },
  summaryLoading: { type: Boolean, default: false },
  summaryError: { type: [Object, Boolean], default: null },
})

const emit = defineEmits(['retry-options', 'retry-summary'])

const { t, locale } = useI18n()
const { forwardIcon } = useAppDirection()
const expanded = ref(false)
const hasFailures = computed(() => Boolean(props.presetsError || props.summaryError))
function retryFailures() {
  if (props.presetsError) emit('retry-options')
  if (props.summaryError) emit('retry-summary')
}
const count = value => emailCount(value, locale.value)
// The rail is a narrow column, and the preset catalogue is deliberately long.
// Only the featured few belong here; the rest are searchable in the campaign
// editor. An unflagged catalogue still renders rather than showing nothing.
const railPresets = computed(() => {
  const featured = props.presets.filter(preset => preset.featured)
  return featured.length ? featured : props.presets
})
const campaignItems = computed(() => [
  { status: 'draft', label: t('admin.backoffice.email_broadcasts.status.draft'), value: props.summary?.by_status?.draft },
  { status: 'sending', label: t('admin.backoffice.email_broadcasts.in_flight'), value: props.summary?.in_flight },
  { status: 'scheduled', label: t('admin.backoffice.email_broadcasts.status.scheduled'), value: props.summary?.by_status?.scheduled },
  { status: 'paused', label: t('admin.backoffice.email_broadcasts.status.paused'), value: props.summary?.by_status?.paused },
])
</script>
