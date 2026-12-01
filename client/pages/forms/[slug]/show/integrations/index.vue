<template>
  <div class="p-4 pb-10">
    <div class="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <!-- ============ Header ============ -->
      <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div class="min-w-0">
          <h1 class="text-lg font-semibold text-ink-900">
            {{ t('forms.integrations.page_title') }}
          </h1>
          <p class="mt-1 text-sm leading-relaxed text-ink-500">
            {{ t('forms.integrations.page_description') }}
          </p>
        </div>
        <UButton
          v-if="hasIntegrations"
          color="primary"
          icon="i-heroicons-plus"
          class="flex-shrink-0"
          :label="t('forms.integrations.add_button')"
          @click="showCatalog = true"
        />
      </div>

      <UAlert
        v-if="isIntegrationsError"
        color="warning"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('forms.integrations.load_error')"
        :description="t('forms.integrations.load_error_help')"
      >
        <template #actions>
          <UButton
            color="warning"
            size="sm"
            :loading="isFetching"
            :label="t('common.retry')"
            @click="refetchIntegrations"
          />
        </template>
      </UAlert>

      <!-- ============ The list ============ -->
      <VTransition name="fade">
        <div
          v-if="isIntegrationsLoading || (!isSuccess && !isIntegrationsError)"
          class="surface-panel divide-y divide-ink-100 overflow-hidden rounded-2xl"
        >
          <IntegrationCardSkeleton />
          <IntegrationCardSkeleton />
          <IntegrationCardSkeleton />
        </div>
        <div
          v-else-if="hasIntegrations"
          class="flex flex-col gap-3"
        >
          <!-- ============ Status filter ============ -->
          <!-- This replaced three tinted counter cards. "Active" was never the
               same question as "working", so the counts were worth keeping —
               but as a card wall they restated the list directly beneath them
               and took a third of the first viewport to say "1". As segments
               they answer the same question in one row and do something with
               the answer. Hidden while there is nothing to sort through. -->
          <div
            v-if="showStatusFilter"
            class="flex items-center justify-between gap-3"
          >
            <div
              class="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-ink-200/80 bg-surface-sunken p-1 shadow-[inset_0_1px_2px_rgba(15,23,42,0.06)] scrollbar-slim"
              role="group"
              :aria-label="t('forms.integrations.summary.filter_label')"
            >
              <button
                v-for="option in filterOptions"
                :key="option.key"
                type="button"
                :data-testid="`integration-filter-${option.key}`"
                :aria-pressed="statusFilter === option.key"
                class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium t-fast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 sm:px-3"
                :class="statusFilter === option.key
                  ? 'bg-white text-brand-700 shadow-sm ring-1 ring-ink-200/80'
                  : 'text-ink-600 hover:text-ink-900'"
                @click="statusFilter = option.key"
              >
                <span>{{ option.label }}</span>
                <span
                  class="rounded-md px-1.5 py-px text-xs font-semibold tabular-nums t-fast"
                  :class="option.countClass(statusFilter === option.key)"
                >{{ option.value }}</span>
              </button>
            </div>
          </div>

          <div class="surface-panel divide-y divide-ink-100 overflow-hidden rounded-2xl">
            <IntegrationCard
              v-for="row in visibleIntegrations"
              :key="row.id"
              :integration="row"
              :form="form"
              :shared-recipients="sharedEmailRecipients.get(row.id) || []"
            />
            <p
              v-if="!visibleIntegrations.length"
              class="px-5 py-10 text-center text-sm text-ink-500"
            >
              {{ t('forms.integrations.summary.none_match') }}
            </p>
          </div>
        </div>

        <!-- ============ Empty state ============ -->
        <!-- The catalogue used to sit under every form whether or not it was
             wanted. It only earns the space when there is nothing configured. -->
        <section
          v-else-if="!isIntegrationsError"
          class="surface-panel rounded-2xl p-6 text-center sm:p-8"
        >
          <div
            class="mx-auto flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-500/10"
            aria-hidden="true"
          >
            <UIcon
              name="i-heroicons-puzzle-piece"
              class="size-6"
            />
          </div>
          <h2 class="mt-3 text-base font-semibold text-ink-900">
            {{ t('forms.integrations.empty_title') }}
          </h2>
          <p class="mx-auto mt-1 max-w-md text-sm leading-relaxed text-ink-500">
            {{ t('forms.integrations.empty_description') }}
          </p>

          <div
            v-if="topPicks.length"
            class="mx-auto mt-6 grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-4"
          >
            <IntegrationListOption
              v-for="item in topPicks"
              :key="item.id"
              :integration="item"
              :workspace="planWorkspace"
              @select="openIntegration"
            />
          </div>

          <UButton
            color="neutral"
            variant="ghost"
            class="mt-5"
            icon="i-heroicons-squares-2x2"
            :label="t('forms.integrations.browse_all')"
            @click="showCatalog = true"
          />
        </section>
      </VTransition>

      <!-- The reference an automation actually needs: field ids, a prefill URL
           built from this form, and the call that starts a signed document.
           It sits on Integrations rather than Share because "connect Make to
           this form" is the sentence that brings someone here. -->
      <FormAutomationReference
        v-if="form"
        :form="form"
      />

      <IntegrationCatalogModal
        :show="showCatalog"
        :sections="sectionsList"
        :form-id="formId"
        :workspace="planWorkspace"
        @close="showCatalog = false"
        @select="onCatalogSelect"
      />

      <IntegrationModal
        v-if="form && selectedIntegrationKey && selectedIntegration"
        :form="form"
        :integration="selectedFormIntegrationId ? selectedIntegration : integrations.get(selectedIntegrationKey) || selectedIntegration"
        :integration-key="selectedIntegrationKey"
        :form-integration-id="selectedFormIntegrationId"
        :show="showIntegrationModal"
        @close="closeIntegrationModal"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue"
import FormAutomationReference from "~/components/pages/forms/show/FormAutomationReference.vue"
import IntegrationModal from "~/components/open/integrations/components/IntegrationModal.vue"
import IntegrationCard from "~/components/open/integrations/components/IntegrationCard.vue"
import IntegrationCardSkeleton from '~/components/open/integrations/components/IntegrationCardSkeleton.vue'
import IntegrationCatalogModal from '~/components/open/integrations/components/IntegrationCatalogModal.vue'
import IntegrationListOption from '~/components/open/integrations/components/IntegrationListOption.vue'
import { getSharedEmailRecipients } from '~/lib/integrations/email-recipients'
import { resolveIntegrationHealth, summarizeIntegrations } from '~/lib/integrations/health'
import { integrationHasPlanFeature, useIntegrationCatalog } from '~/components/open/integrations/components/useIntegrationCatalog'
import { integrationRequiredFeature, integrationRequiresUpgrade, integrationUpgradeScenario } from '~/lib/plan/integration-gates'
import { scenarioForPlanFeature } from '~/lib/plan/feature-gates'

const props = defineProps({
  form: { type: Object, required: true },
})

definePageMeta({
  middleware: ["auth", "readonly-block"],
})

const { t } = useI18n()

useOpnSeoMeta({
  title: computed(() => props.form
    ? t('forms.integrations.seo_title_with_form', { title: props.form.title })
    : t('forms.integrations.seo_title')
  ),
})

const alert = useAlert()
const route = useRoute()
const router = useRouter()

const { list } = useFormIntegrations()
const {
  workspace: planWorkspace,
  availableIntegrations,
  integrationsBySection,
} = useIntegrationCatalog(() => props.form, () => formIntegrationsData.value)
const requestedIntegration = ref(null)
const { isAllowed: fallbackAllowed, requestUpgrade: requestIntegrationUpgrade } = usePlanFeatureGate(
  () => integrationRequiredFeature(requestedIntegration.value),
  {
    workspace: planWorkspace,
    scenario: () => scenarioForPlanFeature(integrationUpgradeScenario(requestedIntegration.value)),
  },
)
const canConfigureIntegration = computed(() => integrationHasPlanFeature(
  integrationRequiredFeature(requestedIntegration.value), planWorkspace.value, fallbackAllowed.value,
))

// Reactive form ID for proper dependency tracking
const formId = computed(() => props.form?.id)

const { 
  data: formIntegrationsData, 
  isLoading: isIntegrationsLoading,
  isError: isIntegrationsError,
  isSuccess,
  isFetching,
  refetch: refetchIntegrations,
} = list(formId, {
  enabled: import.meta.client,
})

// Get available integrations and sections from the composable
const integrations = availableIntegrations
const sectionsList = integrationsBySection

// Get form integrations list from the query data
const formIntegrationsList = computed(() => formIntegrationsData.value || [])
const hasIntegrations = computed(() => formIntegrationsList.value.length > 0)

const isTypeKnown = (integration) => integrations.value.has(integration.integration_id)

// Anything that needs a look goes to the top; paused rows sink. Within a
// group the original (creation) order is kept so the list does not reshuffle
// on every poll.
const HEALTH_RANK = { unavailable: 0, failing: 0, unknown: 0, skipping: 1, delivering: 2, accepted: 2, waiting: 2, paused: 3 }
const sortedIntegrations = computed(() => {
  return [...formIntegrationsList.value]
    .map((integration, index) => ({ integration, index }))
    .sort((a, b) => {
      const rankA = HEALTH_RANK[resolveIntegrationHealth(a.integration, isTypeKnown(a.integration)).state] ?? 2
      const rankB = HEALTH_RANK[resolveIntegrationHealth(b.integration, isTypeKnown(b.integration)).state] ?? 2
      return rankA === rankB ? a.index - b.index : rankA - rankB
    })
    .map(({ integration }) => integration)
})

const summary = computed(() => summarizeIntegrations(formIntegrationsList.value, isTypeKnown))

/**
 * The counts, as a control rather than a scoreboard.
 *
 * It only appears once there is something to sort through: on a form with two
 * notifications the list already answers "how many and which", and a filter
 * above it is furniture. `attention > 0` overrides the count threshold,
 * because "two of these are not delivering" is worth a row at any size.
 */
const statusFilter = ref('all')

const showStatusFilter = computed(
  () => formIntegrationsList.value.length >= 4 || summary.value.attention > 0,
)

const filterOptions = computed(() => [
  {
    key: 'all',
    label: t('forms.integrations.summary.all'),
    value: summary.value.total,
    countClass: active => (active ? 'bg-brand-50 text-brand-700' : 'bg-ink-200/60 text-ink-600'),
  },
  {
    key: 'running',
    label: t('forms.integrations.summary.running'),
    value: summary.value.running,
    countClass: active => (active ? 'bg-emerald-50 text-emerald-700' : 'bg-ink-200/60 text-ink-600'),
  },
  {
    key: 'attention',
    label: t('forms.integrations.summary.attention'),
    value: summary.value.attention,
    // The one count that keeps its colour when the segment is not selected:
    // it is the only one that means something has to be done.
    countClass: () => (summary.value.attention
      ? 'bg-amber-100 text-amber-800'
      : 'bg-ink-200/60 text-ink-600'),
  },
  {
    key: 'paused',
    label: t('forms.integrations.summary.paused'),
    value: summary.value.paused,
    countClass: active => (active ? 'bg-ink-200 text-ink-700' : 'bg-ink-200/60 text-ink-600'),
  },
])

const visibleIntegrations = computed(() => {
  if (!showStatusFilter.value || statusFilter.value === 'all') return sortedIntegrations.value

  return sortedIntegrations.value.filter((integration) => {
    const { state, needsAttention } = resolveIntegrationHealth(integration, isTypeKnown(integration))
    if (statusFilter.value === 'attention') return needsAttention
    if (statusFilter.value === 'paused') return state === 'paused'
    return state !== 'paused'
  })
})

// A filter that outlives the rows it was pointing at leaves an empty panel
// with no way to tell that anything is still configured.
watch(showStatusFilter, (visible) => {
  if (!visible) statusFilter.value = 'all'
})

// Nothing is deduped across notifications, so landing twice in the same inbox
// is only visible if we point it out.
const sharedEmailRecipients = computed(
  () => getSharedEmailRecipients(formIntegrationsList.value),
)

// Keep the common integrations discoverable; each tile explains any plan or
// deployment requirement instead of silently disappearing.
const TOP_PICK_KEYS = ['email', 'google_sheets', 'webhook', 'sms']
const topPicks = computed(() => TOP_PICK_KEYS
  .map(key => integrations.value.get(key))
  .filter(item => !!item && !item.coming_soon)
  .slice(0, 4))

const showCatalog = ref(false)
const showIntegrationModal = ref(false)
const selectedIntegrationKey = ref(null)
const selectedIntegration = ref(null)
const selectedFormIntegrationId = ref(null)

// Define openIntegration first (before the watch that uses it)
const openIntegration = (itemKey, formIntegrationId = null) => {
  // A type kept out of the catalogue has nothing to configure in Formy: its
  // rows are created by the platform's own connector.
  if (!itemKey || !integrations.value.has(itemKey) || integrations.value.get(itemKey)?.catalog === false) {
    return alert.error(t('forms.integrations.not_found'))
  }

  const entry = integrations.value.get(itemKey)
  if (!entry) return
  const integration = itemKey === 'email' && formIntegrationId
    ? { ...entry, required_feature: null, required_tier: 'free' }
    : entry

  if (integration.coming_soon) {
    return alert.warning(t('forms.integrations.coming_soon_alert'))
  }

  requestedIntegration.value = integration
  if (!integration.unavailable_without_upgrade && integrationRequiresUpgrade(integration, canConfigureIntegration.value)) {
    requestIntegrationUpgrade()
    return
  }
  if (integration.is_configured === false && integration.id !== 'sms') {
    return alert.warning(t('integrations.list_option.tooltip_unconfigured', { name: integration.name }))
  }

  if (integration.is_external && integration.url) {
    window.open(integration.url, '_blank')
    return
  }

  selectedIntegrationKey.value = itemKey
  selectedIntegration.value = integration
  selectedFormIntegrationId.value = formIntegrationId
  showIntegrationModal.value = true
}

const onCatalogSelect = (itemKey) => {
  showCatalog.value = false
  openIntegration(itemKey)
}

// Handle integration query parameter to auto-open modal
const handleIntegrationQueryParam = () => {
  const integrationParam = route.query.integration
  const hasEditParam = route.query.edit !== undefined
    && route.query.edit !== null
    && route.query.edit !== ''
  const integrationIdParam = hasEditParam ? Number(route.query.edit) : null
  if (integrationParam && integrations.value.has(integrationParam)) {
    if (hasEditParam && (!Number.isInteger(integrationIdParam) || integrationIdParam <= 0)) {
      alert.error(t('forms.integrations.not_found'))
      router.replace({
        query: {
          ...route.query,
          integration: undefined,
          edit: undefined,
        },
      })
      return
    }
    if (hasEditParam) {
      if (!isSuccess.value || isFetching.value) return
      const integrationExists = formIntegrationsList.value.some(
        integration => Number(integration.id) === integrationIdParam
          && integration.integration_id === integrationParam,
      )
      if (!integrationExists) {
        alert.error(t('forms.integrations.not_found'))
        router.replace({
          query: {
            ...route.query,
            integration: undefined,
            edit: undefined,
          },
        })
        return
      }
    }
    openIntegration(
      integrationParam,
      hasEditParam ? integrationIdParam : null,
    )
    // Clear the query param after opening
    router.replace({
      query: {
        ...route.query,
        integration: undefined,
        edit: undefined,
      },
    })
  }
}

// Watch for integrations to be loaded, then check query param
watch(
  () => [integrations.value.size, isSuccess.value, isFetching.value],
  ([size]) => {
    if (size > 0) {
      handleIntegrationQueryParam()
    }
  },
  { immediate: true }
)

const closeIntegrationModal = () => {
  showIntegrationModal.value = false
  nextTick(() => {
    selectedIntegrationKey.value = null
    selectedIntegration.value = null
    selectedFormIntegrationId.value = null
  })
}
</script>
