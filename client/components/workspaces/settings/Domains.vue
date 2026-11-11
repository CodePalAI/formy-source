<template>
  <div class="space-y-4">
    <div class="flex flex-col flex-wrap items-start justify-between gap-4 sm:flex-row sm:items-center">
      <div>
        <h3 class="flex items-center gap-2 text-lg font-medium text-neutral-900">
          {{ t('workspaces.settings.domains.title') }}
          <ProTag
            v-if="domainServiceEnabled && domainPlan"
            scenario="custom_domain"
            :plan="domainPlan"
            :allowed="canUseCustomDomains"
          />
        </h3>
        <p class="mt-1 text-sm text-neutral-500">
          {{ t('workspaces.settings.domains.description') }}
        </p>
      </div>

      <div
        v-if="crisp.isEnabled"
        class="flex shrink-0 items-center gap-2"
      >
        <UButton
          :label="t('common.help')"
          icon="i-heroicons-question-mark-circle"
          variant="outline"
          color="neutral"
          @click="crisp.openHelpdeskArticle('how-to-use-my-own-domain-9m77g7')"
        />
      </div>
    </div>

    <UAlert
      v-if="!domainServiceEnabled"
      icon="i-heroicons-globe-alt"
      color="neutral"
      variant="subtle"
      :title="domainServiceMessage"
      :description="domainService === false ? t('plan_limits.unavailable.description') : undefined"
    />

    <UAlert
      v-else-if="!canUseCustomDomains"
      icon="i-heroicons-globe-alt"
      class="mb-4"
      color="warning"
      variant="subtle"
      :title="domainPlan
        ? t('workspaces.settings.domains.plan_required_title', { plan: domainPlanLabel })
        : t('plan_limits.unavailable.title')"
      :description="domainPlan
        ? t('workspaces.settings.domains.plan_required_description', { plan: domainPlanLabel })
        : t('plan_limits.unavailable.description')"
      :actions="domainPlan ? [{
        label: t('workspaces.settings.domains.upgrade_cta', { plan: domainPlanLabel }),
        color: 'warning',
        variant: 'solid',
        onClick: requestDomainUpgrade
      }] : []"
    />

    <div class="space-y-4">
      <PlanFeatureGate
        scenario="custom_domain"
        :plan="domainAdditionPlan"
        :allowed="canAddDomain || !domainAdditionPlan"
        :label="t('workspaces.settings.domains.add')"
        class="max-w-sm"
      >
        <div class="flex items-center gap-2">
          <UInput
            v-model="newDomain"
            dir="ltr"
            :disabled="isLoading || (!canAddDomain && !domainAdditionPlan)"
            :aria-label="t('workspaces.settings.domains.add')"
            placeholder="example.co.il"
            class="min-w-0 flex-1"
            @keydown.enter.prevent="addDomain"
          />
          <UButton
            :disabled="isLoading || !newDomain.trim() || (!canAddDomain && !domainAdditionPlan)"
            icon="i-heroicons-plus"
            @click="addDomain"
          >
            {{ t('workspaces.settings.domains.add') }}
            <ProTag
              v-if="canUseCustomDomains && domainAdditionPlan"
              scenario="custom_domain"
              :plan="domainAdditionPlan"
              :allowed="canAddDomain"
              :interactive="false"
            />
          </UButton>
        </div>
      </PlanFeatureGate>

      <div v-if="domains.length > 0" class="max-w-sm space-y-2">
        <div
          v-for="(domain, index) in domains"
          :key="index"
          class="group flex items-center justify-between rounded-md border border-neutral-200 bg-white p-2"
        >
          <span class="text-sm text-neutral-800">{{ domain }}</span>
          <UButton
            icon="i-heroicons-x-mark"
            color="red"
            variant="ghost"
            class="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
            :aria-label="`${t('common.delete')}: ${domain}`"
            :disabled="isLoading"
            @click="removeDomain(index)"
          />
        </div>
      </div>
      <div v-else class="max-w-sm rounded-md border border-dashed border-neutral-300 p-4 text-center">
        <p class="text-sm text-neutral-500">
          {{ t('workspaces.settings.domains.empty') }}
        </p>
      </div>
    </div>
    
    <PlanFeatureGate
      scenario="custom_domain"
      :plan="domainSavePlan"
      :allowed="canSaveDomainCount || !domainSavePlan"
      :label="t('workspaces.settings.domains.save')"
      class="w-fit"
    >
      <UButton
        type="submit"
        :loading="isLoading"
        :disabled="!isChanged || isLoading || (!canSaveDomainCount && !domainSavePlan)"
        @click="saveChanges"
      >
        {{ t('workspaces.settings.domains.save') }}
      </UButton>
    </PlanFeatureGate>
  
  </div>
</template>

<script setup>
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import { workspaceCanUsePlanLimit } from '~/lib/plan/feature-gates'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { readableServerMessage } from '~/lib/server-message.js'

const { t } = useI18n()
const { updateCustomDomains } = useWorkspaces()
const alert = useAlert()
const crisp = useCrisp()
const { current: workspace } = useCurrentWorkspace()
const { minimumTierForLimit } = usePlanMatrix()
const domainService = useFeatureFlagRef('custom_domains', null)
const domainServiceEnabled = computed(() => domainService.value === true)
const domainServiceMessage = computed(() => t(
  domainService.value === false
    ? 'pricing.plans.quotas.custom_domains_unavailable'
    : 'pricing.plans.quotas.custom_domains_unconfirmed',
  { entitlement: t('workspaces.settings.domains.title') },
))
const domainPlan = computed(() => minimumTierForLimit('custom_domains', 1))
const domainPlanLabel = computed(() => domainPlan.value ? t(`plan_limits.plan_labels.${domainPlan.value}`) : '')

const newDomain = ref('')
const domains = ref([])
const isLoading = ref(false)
const isChanged = ref(false)
const canUseCustomDomains = computed(() => workspaceCanUsePlanLimit(workspace.value, 'custom_domains'))
const domainLimit = computed(() => workspace.value?.limits?.custom_domains === null
  ? null
  : Number(workspace.value?.limits?.custom_domains ?? 0))
const canAddDomain = computed(() => (
  domainServiceEnabled.value
  && canUseCustomDomains.value
  && (domainLimit.value === null || domains.value.length < domainLimit.value)
))
const canSaveDomainCount = computed(() => (
  (domainServiceEnabled.value || domains.value.length === 0)
  && (domainLimit.value === null || domains.value.length <= domainLimit.value)
))
const domainAdditionPlan = computed(() => domainServiceEnabled.value ? minimumTierForLimit(
  'custom_domains', domains.value.length + 1, { currentTier: workspace.value?.plan_tier },
) : null)
const domainSavePlan = computed(() => domainServiceEnabled.value ? minimumTierForLimit(
  'custom_domains', domains.value.length, { currentTier: workspace.value?.plan_tier },
) : null)

const openDomainUpgrade = (plan) => openPlanLimitUpgrade({
  type: 'plan_limit',
  code: 'custom_domain',
  feature: 'custom_domains',
  target_plan: plan,
})
const requestDomainUpgrade = () => openDomainUpgrade(domainPlan.value)

onMounted(() => {
  initCustomDomains()
})

watch(
  [() => workspace.value?.id, () => JSON.stringify(workspace.value?.custom_domains || [])],
  () => {
    initCustomDomains()
  },
)

const addDomain = () => {
  if (!domainServiceEnabled.value) {
    alert.warning(domainServiceMessage.value)
    return
  }
  if (!canAddDomain.value) {
    openDomainUpgrade(domainAdditionPlan.value)
    return
  }
  const domainToAdd = newDomain.value.trim()
  if (domainToAdd) {
    // Remove protocol and path to get the clean domain
    const cleanedDomain = domainToAdd
      .replace(/^https?:\/\//i, '')
      .split('/')[0]

    // Domain validation - matches backend regex: /^[a-z0-9]+([\-\.]{1}[a-z0-9]+)*\.[a-z]{2,20}$/
    // Supports: example.com, test.co.uk, subdomain.example.co.uk, etc.
    const domainRegex = /^[a-z0-9]+([-.][a-z0-9]+)*\.[a-z]{2,20}$/i
    if (!domainRegex.test(cleanedDomain)) {
      return alert.error('תבנית הדומיין אינה תקינה. השתמשו בתבנית כמו "domain.com" או "subdomain.example.co.uk".')
    }

    if (domains.value.includes(cleanedDomain)) {
      return alert.info('הדומיין כבר קיים ברשימה.')
    }

    domains.value.push(cleanedDomain)
    newDomain.value = ''
    isChanged.value = true
  }
}

const removeDomain = (index) => {
  domains.value.splice(index, 1)
  isChanged.value = true
}

const updateMutation = updateCustomDomains(workspace.value?.id)

const saveChanges = () => {
  if (!workspace.value?.id) return
  if (!domainServiceEnabled.value && domains.value.length > 0) {
    alert.warning(domainServiceMessage.value)
    return
  }
  if (!canSaveDomainCount.value) {
    openDomainUpgrade(domainSavePlan.value)
    return
  }
  
  isLoading.value = true
  updateMutation.mutateAsync({
    custom_domains: domains.value,
  }).then(() => {
      alert.success(t('workspaces.settings.domains.saved'))
      isChanged.value = false
      isLoading.value = false
  }).catch((error) => {
      // Plan-limit hard block: the mutation
      // onError already opened the upgrade modal — don't also surface the
      // generic Hebrew failure toast.
      if (isPlanLimitError(error)) {
        handlePlanLimitError(error)
        isLoading.value = false
        return
      }
      alert.error(readableServerMessage(error) ?? t('workspaces.settings.domains.save_failed'))
      isLoading.value = false
    })
}

const initCustomDomains = () => {
  if (workspace.value?.custom_domains) {
    domains.value = [...workspace.value.custom_domains]
  } else {
    domains.value = []
  }
  isChanged.value = false
  newDomain.value = ''
}
</script> 