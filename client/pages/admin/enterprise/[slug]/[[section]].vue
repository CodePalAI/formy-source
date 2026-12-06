<template>
  <div
    class="space-y-4"
    data-testid="enterprise-customer"
  >
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      icon="i-heroicons-exclamation-triangle"
      :title="isMissing ? t('admin.backoffice.enterprise.errors.not_found') : t('admin.backoffice.enterprise.errors.load')"
    >
      <template #actions>
        <UButton
          v-if="isMissing"
          size="xs"
          color="error"
          variant="soft"
          to="/admin/enterprise"
          data-testid="enterprise-back-to-list"
        >
          {{ t('admin.backoffice.enterprise.errors.back_to_list') }}
        </UButton>
        <UButton
          v-else
          size="xs"
          color="error"
          variant="soft"
          @click="refetch()"
        >
          {{ t('admin.backoffice.list.retry') }}
        </UButton>
      </template>
    </UAlert>

    <div
      v-else-if="isLoading || !customer"
      class="space-y-3"
    >
      <USkeleton class="h-10 w-72" />
      <USkeleton class="h-9 w-full" />
      <USkeleton class="h-48 w-full" />
    </div>

    <template v-else>
      <header class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="min-w-0 text-xl font-semibold text-neutral-900 [overflow-wrap:anywhere] dark:text-neutral-100">
              {{ customer.name }}
            </h2>
            <UBadge
              color="neutral"
              variant="subtle"
              size="sm"
              data-testid="enterprise-customer-status"
            >
              {{ t('admin.backoffice.enterprise.header.customer_badge', { status: t(`admin.backoffice.enterprise.customer_status.${customer.status}`) }) }}
            </UBadge>
            <UBadge
              v-if="contract"
              :color="phaseColor(contractState(contract))"
              variant="subtle"
              size="sm"
              data-testid="enterprise-contract-phase"
            >
              {{ t('admin.backoffice.enterprise.header.contract_badge', { state: t(`admin.backoffice.enterprise.phase.${contractState(contract)}`) }) }}
            </UBadge>
          </div>
          <p class="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400">
            <template v-if="contract">
              {{ t('admin.backoffice.enterprise.header.term', { start: contractDay(contract.starts_at, locale), end: contractLastDay(contract.ends_at, locale) }) }}
              <template v-if="contract.status === 'cancelled'">
                · {{ t('admin.backoffice.enterprise.header.cancelled_on', { date: date(contract.cancelled_at, locale) }) }}
              </template>
              <template v-if="contract.quote_number">
                · {{ t('admin.backoffice.enterprise.list.quote', { number: contract.quote_number }) }}
              </template>
            </template>
            <template v-else>
              {{ t('admin.backoffice.enterprise.header.no_contract') }}
            </template>
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <USelect
            v-if="showSwitcher"
            :model-value="viewedId"
            :items="contractItems"
            size="sm"
            class="w-80 max-w-full"
            :aria-label="t('admin.backoffice.enterprise.history.switcher')"
            data-testid="enterprise-contract-switcher"
            @update:model-value="openContract"
          />
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-arrow-path"
            :loading="isFetching"
            :aria-label="t('admin.backoffice.list.refresh')"
            data-backoffice-action="refresh"
            @click="refresh"
          />
        </div>
      </header>

      <BackofficeTabs
        :tabs="sectionTabs"
        :label="t('admin.backoffice.enterprise.sections_label')"
        class="border-b border-neutral-200 dark:border-neutral-800"
        data-testid="enterprise-section-nav"
      />

      <UAlert
        v-if="keyHint"
        color="warning"
        variant="subtle"
        icon="i-heroicons-key"
        :title="keyHint.title"
        :description="keyHint.description"
        data-testid="enterprise-security-key-hint"
        :data-state="keyHint.state"
      >
        <template
          v-if="keyHint.state === 'none'"
          #actions
        >
          <UButton
            size="xs"
            color="warning"
            variant="soft"
            to="/admin/signing-service#signing-section-keys"
            data-testid="enterprise-security-key-register"
          >
            {{ t('admin.backoffice.enterprise.security_key.register') }}
          </UButton>
        </template>
      </UAlert>

      <UAlert
        v-if="banner"
        :color="banner.color"
        variant="subtle"
        :icon="banner.icon"
        :title="banner.title"
        :description="banner.description"
        data-testid="enterprise-viewing-other"
        :data-standing="standing"
      >
        <template #actions>
          <UButton
            size="xs"
            :color="banner.color"
            variant="soft"
            :to="{ query: withContractQuery(route.query, null, currentId) }"
            data-testid="enterprise-back-to-current"
          >
            {{ t('admin.backoffice.enterprise.contract.back_to_current') }}
          </UButton>
        </template>
      </UAlert>

      <UAlert
        v-if="viewError"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('admin.backoffice.enterprise.errors.load')"
      >
        <template #actions>
          <UButton
            size="xs"
            color="error"
            variant="soft"
            @click="refetchSelected()"
          >
            {{ t('admin.backoffice.list.retry') }}
          </UButton>
        </template>
      </UAlert>
      <div
        v-else-if="viewLoading"
        class="space-y-3"
      >
        <USkeleton class="h-24 w-full" />
        <USkeleton class="h-48 w-full" />
      </div>
      <component
        :is="sectionComponent"
        v-else
        :key="`${section}:${viewed?.id || 'none'}`"
        :customer="customer"
        :contract="viewed"
        :step-up-required="stepUpRequired"
      />
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useBackofficeEnterpriseContract, useBackofficeEnterpriseCustomer } from '~/composables/query/useBackofficeEnterprise.js'
import {
  ENTERPRISE_SECTIONS,
  contractDay,
  contractLastDay,
  contractStanding,
  contractState,
  date,
  dateTime,
  isContractSection,
  phaseColor,
  sectionFromParam,
  sectionLink,
  sectionPath,
  withContractQuery,
} from '~/lib/backoffice/enterprise.js'
import EnterpriseOverview from '~/components/backoffice/enterprise/EnterpriseOverview.vue'
import EnterpriseContractPanel from '~/components/backoffice/enterprise/EnterpriseContractPanel.vue'
import EnterpriseEntitlementsPanel from '~/components/backoffice/enterprise/EnterpriseEntitlementsPanel.vue'
import EnterpriseWorkspacesPanel from '~/components/backoffice/enterprise/EnterpriseWorkspacesPanel.vue'
import EnterpriseAiPanel from '~/components/backoffice/enterprise/EnterpriseAiPanel.vue'
import EnterpriseMessagingPanel from '~/components/backoffice/enterprise/EnterpriseMessagingPanel.vue'
import EnterpriseHoursPanel from '~/components/backoffice/enterprise/EnterpriseHoursPanel.vue'
import EnterpriseStudioPanel from '~/components/backoffice/enterprise/EnterpriseStudioPanel.vue'
import EnterpriseResponsesPanel from '~/components/backoffice/enterprise/EnterpriseResponsesPanel.vue'
import EnterpriseAlertsPanel from '~/components/backoffice/enterprise/EnterpriseAlertsPanel.vue'
import EnterpriseReportsPanel from '~/components/backoffice/enterprise/EnterpriseReportsPanel.vue'
import EnterpriseNotesPanel from '~/components/backoffice/enterprise/EnterpriseNotesPanel.vue'
import EnterpriseProfitPanel from '~/components/backoffice/enterprise/EnterpriseProfitPanel.vue'

definePageMeta({
  middleware: 'admin',
  layout: 'dashboard',
})

const PANELS = {
  overview: EnterpriseOverview,
  contract: EnterpriseContractPanel,
  entitlements: EnterpriseEntitlementsPanel,
  workspaces: EnterpriseWorkspacesPanel,
  ai: EnterpriseAiPanel,
  messaging: EnterpriseMessagingPanel,
  hours: EnterpriseHoursPanel,
  studio: EnterpriseStudioPanel,
  responses: EnterpriseResponsesPanel,
  alerts: EnterpriseAlertsPanel,
  reports: EnterpriseReportsPanel,
  notes: EnterpriseNotesPanel,
  profit: EnterpriseProfitPanel,
}

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()

const slug = computed(() => String(route.params.slug || ''))
const section = computed(() => sectionFromParam(route.params.section))

const { data: customer, isLoading, isFetching, error, refetch } = useBackofficeEnterpriseCustomer(slug)
const contract = computed(() => customer.value?.current_contract || null)
const currentId = computed(() => contract.value?.id || null)
const contracts = computed(() => customer.value?.contracts || [])
const stepUpRequired = computed(() => customer.value?.step_up_required !== false)

/**
 * Activating, pricing, selling a pack and deleting ask for a security key,
 * and a new key approves only after its cooling-off. Say so before the
 * operator starts, not when the prompt fails.
 */
const keyHint = computed(() => {
  const key = customer.value?.security_key
  if (!stepUpRequired.value || !key || key.state === 'ready') return null
  if (key.state === 'cooling_off') {
    return {
      state: 'cooling_off',
      title: key.not_before
        ? t('admin.backoffice.enterprise.security_key.cooling_title', { date: dateTime(key.not_before, locale.value) })
        : t('admin.backoffice.enterprise.security_key.cooling_title_undated'),
      description: t('admin.backoffice.enterprise.security_key.cooling_help'),
    }
  }
  return {
    state: 'none',
    title: t('admin.backoffice.enterprise.security_key.none_title'),
    description: t('admin.backoffice.enterprise.security_key.none_help'),
  }
})
const scoped = computed(() => isContractSection(section.value))

/**
 * The sections that show one contract can open any of the customer's
 * (`?contract=<id>`): a renewal drafted while the current term runs, or a
 * past year with its ledger, hours, alerts, reports and margin. The others
 * show the customer as it is now. An id that is not this customer's is
 * ignored rather than shown under its name.
 */
const selectedId = computed(() => {
  const id = Number(route.query.contract)
  if (!Number.isInteger(id) || id <= 0 || id === currentId.value) return null
  return contracts.value.some((item) => item.id === id) ? id : null
})
const {
  data: selectedContract,
  error: selectedError,
  refetch: refetchSelected,
} = useBackofficeEnterpriseContract(selectedId)
const viewingOther = computed(() => scoped.value && selectedId.value !== null)
const viewed = computed(() => (viewingOther.value ? selectedContract.value || null : contract.value))
const viewedId = computed(() => (viewingOther.value ? selectedId.value : currentId.value))
const viewError = computed(() => viewingOther.value && Boolean(selectedError.value) && !selectedContract.value)
const viewLoading = computed(() => viewingOther.value && !selectedContract.value)
const standing = computed(() => (viewingOther.value && viewed.value ? contractStanding(viewed.value, currentId.value) : null))
const isMissing = computed(() => (error.value?.response?.status || error.value?.status || error.value?.statusCode) === 404)

const showSwitcher = computed(() => scoped.value && contracts.value.length > 1)
const contractItems = computed(() => contracts.value.map((item) => ({
  value: item.id,
  label: item.starts_at
    ? t('admin.backoffice.enterprise.history.option', {
        quote: quoteLabel(item),
        phase: t(`admin.backoffice.enterprise.phase.${contractState(item)}`),
        range: t('admin.backoffice.enterprise.date_range', { start: contractDay(item.starts_at, locale.value), end: contractLastDay(item.ends_at, locale.value) }),
      })
    : t('admin.backoffice.enterprise.history.option_undated', {
        quote: quoteLabel(item),
        phase: t(`admin.backoffice.enterprise.phase.${contractState(item)}`),
      }),
})))

function quoteLabel(item) {
  return item.quote_number || `#${item.id}`
}

function openContract(id) {
  router.push({ query: withContractQuery(route.query, id, currentId.value) })
}

const banner = computed(() => {
  const item = viewed.value
  if (!standing.value || standing.value === 'current' || !item) return null
  if (standing.value === 'upcoming') {
    return {
      color: 'info',
      icon: 'i-heroicons-calendar-days',
      title: t('admin.backoffice.enterprise.history.viewing_upcoming', { quote: quoteLabel(item) }),
      description: t('admin.backoffice.enterprise.history.viewing_upcoming_help'),
    }
  }
  return {
    color: 'warning',
    icon: 'i-heroicons-archive-box',
    title: t('admin.backoffice.enterprise.history.viewing_past', { quote: quoteLabel(item) }),
    description: t('admin.backoffice.enterprise.history.viewing_past_help'),
  }
})

function refresh() {
  refetch()
  if (viewingOther.value) refetchSelected()
}

const sectionComponent = computed(() => PANELS[section.value] || EnterpriseOverview)

const sectionTabs = computed(() => ENTERPRISE_SECTIONS.map((item) => ({
  to: sectionLink(slug.value, item.key, selectedId.value),
  label: t(`admin.backoffice.enterprise.sections.${item.key}`),
  icon: item.icon,
  exact: item.key === 'overview',
  testId: `enterprise-section-${item.key}`,
})))

useOpnSeoMeta({ title: () => customer.value?.name || t('admin.backoffice.enterprise.title') })
useChildBreadcrumbs(() => [
  { label: customer.value?.name || slug.value, to: sectionPath(slug.value, 'overview') },
  ...(section.value === 'overview' ? [] : [{ label: t(`admin.backoffice.enterprise.sections.${section.value}`) }]),
])
</script>
