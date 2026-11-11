<template>
  <div
    class="space-y-4"
    data-testid="enterprise-entitlements-panel"
  >
    <EnterpriseNoContract
      v-if="!contract"
      :customer="customer"
    />

    <form
      v-else
      class="space-y-4"
      @submit.prevent="save"
    >
      <UCard>
        <template #header>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.entitlements.plan_title') }}
          </h3>
        </template>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField
            :label="t('admin.backoffice.enterprise.fields.tier')"
            :description="t('admin.backoffice.enterprise.entitlements.tier_help')"
          >
            <USelect
              v-model="draft.tier"
              :items="tierItems"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :label="t('admin.backoffice.enterprise.fields.auto_link')"
            :description="t('admin.backoffice.enterprise.entitlements.auto_link_help')"
          >
            <USwitch v-model="draft.auto_link_new_workspaces" />
          </UFormField>
        </div>
        <fieldset class="mt-4">
          <legend class="mb-2 text-sm font-medium text-neutral-800 dark:text-neutral-200">
            {{ t('admin.backoffice.enterprise.entitlements.features') }}
          </legend>
          <div class="grid gap-3 sm:grid-cols-2">
            <USwitch
              v-for="feature in CONTRACT_FEATURES"
              :key="feature"
              v-model="draft.features[feature]"
              :label="t(`admin.backoffice.enterprise.features.${feature}`)"
              :description="t(`admin.backoffice.enterprise.features.${feature}_help`)"
              :data-testid="`enterprise-feature-${feature}`"
            />
          </div>
        </fieldset>
      </UCard>

      <UCard>
        <template #header>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.entitlements.quotas_title') }}
          </h3>
        </template>
        <p class="mb-3 text-sm text-neutral-600 dark:text-neutral-400">
          {{ t('admin.backoffice.enterprise.entitlements.quotas_help') }}
        </p>
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <UFormField
            v-for="key in QUOTA_KEYS"
            :key="key"
            :label="t(`admin.backoffice.enterprise.quotas.${key}`)"
          >
            <UInput
              v-model="draft.quotas[key]"
              type="number"
              dir="ltr"
              min="0"
              class="w-full"
              :placeholder="t('admin.backoffice.enterprise.entitlements.unlimited')"
              :data-testid="`enterprise-quota-${key}`"
            />
          </UFormField>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <h3 class="text-sm font-semibold">
            {{ t('admin.backoffice.enterprise.entitlements.ai_title') }}
          </h3>
        </template>
        <div class="grid gap-4 sm:grid-cols-3">
          <UFormField
            :label="t('admin.backoffice.enterprise.fields.overage_policy')"
            class="sm:col-span-3"
          >
            <URadioGroup
              v-model="draft.ai_overage_policy"
              :items="policyItems"
              :aria-label="t('admin.backoffice.enterprise.fields.overage_policy')"
              :ui="{ base: 'admin-dark:ring-neutral-500' }"
              data-testid="enterprise-overage-policy"
            />
          </UFormField>
          <UFormField :label="t('admin.backoffice.enterprise.fields.pack_units')">
            <UInput
              v-model="draft.ai_pack_units"
              type="number"
              dir="ltr"
              min="1"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('admin.backoffice.enterprise.fields.pack_price')">
            <UInput
              v-model="draft.ai_pack_price"
              inputmode="decimal"
              dir="ltr"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t('admin.backoffice.enterprise.fields.hour_rate')">
            <UInput
              v-model="draft.hour_rate"
              inputmode="decimal"
              dir="ltr"
              class="w-full"
            />
          </UFormField>
        </div>

        <fieldset class="mt-5">
          <legend class="mb-1 text-sm font-medium text-neutral-800 dark:text-neutral-200">
            {{ t('admin.backoffice.enterprise.entitlements.weights') }}
          </legend>
          <p class="mb-3 text-xs text-neutral-500">
            {{ t('admin.backoffice.enterprise.entitlements.weights_help') }}
          </p>
          <div class="grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
            <label
              v-for="key in weightKeys"
              :key="key"
              class="flex items-center justify-between gap-3 text-sm"
            >
              <span class="text-neutral-700 dark:text-neutral-300">{{ t(`admin.backoffice.enterprise.weights.${key}`) }}</span>
              <UInput
                v-model="draft.ai_weights[key]"
                type="number"
                dir="ltr"
                min="0"
                max="1000"
                size="sm"
                class="w-20"
                :data-testid="`enterprise-weight-${key}`"
              />
            </label>
          </div>
        </fieldset>
      </UCard>

      <UAlert
        v-if="saveError"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="saveError"
      />

      <div class="sticky bottom-0 flex items-center justify-between gap-2 border-t border-neutral-200 bg-white/90 py-3 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/90">
        <span class="text-xs text-neutral-500">
          <template v-if="hasChanges">
            {{ t('admin.backoffice.enterprise.entitlements.pending', { count: changedCount }, changedCount) }}
          </template>
        </span>
        <div class="flex gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            :disabled="!hasChanges"
            @click="reset"
          >
            {{ t('admin.backoffice.enterprise.actions.reset') }}
          </UButton>
          <UButton
            type="submit"
            :icon="needsStepUp ? 'i-heroicons-key' : undefined"
            :loading="saving"
            :disabled="!hasChanges"
            data-testid="enterprise-entitlements-save"
          >
            {{ t('admin.backoffice.enterprise.actions.save') }}
          </UButton>
        </div>
      </div>
    </form>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useBackofficeEnterpriseMutations } from '~/composables/query/useBackofficeEnterprise.js'
import {
  CONTRACT_FEATURES,
  QUOTA_KEYS,
  entitlementsChanges,
  entitlementsDraft,
  needsMoneyStepUp,
  stepUpTarget,
} from '~/lib/backoffice/enterprise.js'
import EnterpriseNoContract from './EnterpriseNoContract.vue'

const TIERS = ['free', 'lite', 'basic', 'pro', 'enterprise']

const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { t } = useI18n()
const alert = useAlert()
const { updateContract } = useBackofficeEnterpriseMutations()
const { guarded, errorMessage } = useEnterpriseStepUp(computed(() => props.stepUpRequired))

const draft = reactive(entitlementsDraft(props.contract))
const saving = ref(false)
const saveError = ref('')

function reset() {
  Object.assign(draft, entitlementsDraft(props.contract))
  saveError.value = ''
}
watch(() => [props.contract?.id, props.contract?.revision], reset)

const tierItems = computed(() => TIERS.map((tier) => ({ value: tier, label: t(`pricing.plans.tiers.${tier}.name`) })))
const policyItems = computed(() => [
  {
    value: 'pause',
    label: t('admin.backoffice.enterprise.overage.pause'),
    description: t('admin.backoffice.enterprise.overage.pause_help'),
  },
  {
    value: 'allow',
    label: t('admin.backoffice.enterprise.overage.allow'),
    description: t('admin.backoffice.enterprise.overage.allow_help'),
  },
])
const weightKeys = computed(() => Object.keys(props.contract?.ai_weights || {}))

const changes = computed(() => (props.contract ? entitlementsChanges(props.contract, draft) : {}))
const changedCount = computed(() => Object.keys(changes.value).length)
const hasChanges = computed(() => changedCount.value > 0)
const needsStepUp = computed(() => props.stepUpRequired && needsMoneyStepUp(props.contract, changes.value))

function save() {
  if (!hasChanges.value) return
  saving.value = true
  saveError.value = ''
  const contractId = props.contract.id
  const payload = { ...changes.value }
  const send = (body) => updateContract.mutateAsync({ contractId, data: body })
  const request = needsMoneyStepUp(props.contract, payload)
    ? guarded('enterprise.money', stepUpTarget('contract', contractId), payload, send)
    : send(payload)

  request
    .then(() => alert.success(t('admin.backoffice.enterprise.entitlements.saved')))
    .catch((error) => {
      saveError.value = errorMessage(error)
    })
    .finally(() => {
      saving.value = false
    })
}
</script>
