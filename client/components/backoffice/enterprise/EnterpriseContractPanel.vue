<template>
  <div
    class="space-y-4"
    data-testid="enterprise-contract-panel"
  >
    <UCard
      v-if="!contract || startsOver"
      data-testid="enterprise-contract-create-card"
    >
      <template #header>
        <h3 class="text-sm font-semibold">
          {{ t('admin.backoffice.enterprise.contract.create_title') }}
        </h3>
      </template>
      <p class="mb-4 text-sm text-neutral-600 dark:text-neutral-400">
        {{ t(startsOver ? 'admin.backoffice.enterprise.contract.create_after_cancel' : 'admin.backoffice.enterprise.contract.create_description') }}
      </p>
      <form
        class="grid gap-4 sm:grid-cols-3"
        @submit.prevent="createDraft"
      >
        <UFormField :label="t('admin.backoffice.enterprise.fields.quote_number')">
          <UInput
            v-model="createForm.quote_number"
            dir="ltr"
            class="w-full"
            data-testid="enterprise-contract-create-quote"
          />
        </UFormField>
        <UFormField :label="t('admin.backoffice.enterprise.fields.price')">
          <UInput
            v-model="createForm.price"
            inputmode="decimal"
            dir="ltr"
            class="w-full"
          />
        </UFormField>
        <div class="flex items-end">
          <UButton
            type="submit"
            icon="i-heroicons-plus"
            :loading="createContract.isPending.value"
            data-testid="enterprise-contract-create"
          >
            {{ t('admin.backoffice.enterprise.contract.create') }}
          </UButton>
        </div>
      </form>
    </UCard>

    <template v-if="contract">
      <UCard>
        <div class="flex flex-wrap items-start justify-between gap-4">
          <dl class="grid flex-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt class="text-xs text-neutral-500">
                {{ t('admin.backoffice.enterprise.fields.status') }}
              </dt>
              <dd class="mt-0.5 flex items-center gap-1.5">
                <UBadge
                  :color="phaseColor(contractState(contract))"
                  variant="subtle"
                  size="sm"
                  data-testid="enterprise-contract-state"
                >
                  {{ t(`admin.backoffice.enterprise.phase.${contractState(contract)}`) }}
                </UBadge>
              </dd>
            </div>
            <div>
              <dt class="text-xs text-neutral-500">
                {{ t('admin.backoffice.enterprise.fields.term') }}
              </dt>
              <dd class="mt-0.5">
                {{ t('admin.backoffice.enterprise.date_range', { start: contractDay(contract.starts_at, locale), end: contractLastDay(contract.ends_at, locale) }) }}
              </dd>
            </div>
            <div>
              <dt class="text-xs text-neutral-500">
                {{ t('admin.backoffice.enterprise.fields.total') }}
              </dt>
              <dd class="mt-0.5 tabular-nums">
                {{ t('admin.backoffice.enterprise.contract.total_line', { price: money(contract.price_agorot, locale), vat: percent(vatPercent(contract.vat_bp), locale), total: money(contract.total_agorot, locale) }) }}
              </dd>
            </div>
            <div>
              <dt class="text-xs text-neutral-500">
                {{ t('admin.backoffice.enterprise.fields.after_term') }}
              </dt>
              <dd
                class="mt-0.5 text-xs text-neutral-700 dark:text-neutral-300"
                data-testid="enterprise-contract-after-term"
              >
                <template v-if="contract.status === 'cancelled'">
                  {{ t('admin.backoffice.enterprise.contract.cancelled_line', { date: date(contract.cancelled_at, locale) }) }}
                </template>
                <template v-else>
                  {{ t('admin.backoffice.enterprise.contract.after_term_line', { grace: contractLastDay(contract.grace_ends_at, locale), export: contractLastDay(contract.export_ends_at, locale) }) }}
                </template>
              </dd>
            </div>
          </dl>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="contract.status === 'draft'"
              size="sm"
              icon="i-heroicons-bolt"
              data-testid="enterprise-contract-activate"
              :disabled="readinessPending"
              @click="activateOpen = true"
            >
              {{ t('admin.backoffice.enterprise.contract.activate') }}
            </UButton>
            <UButton
              v-if="contract.status === 'active'"
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-heroicons-arrow-path-rounded-square"
              :loading="renewContract.isPending.value"
              :disabled="renewContract.isPending.value"
              data-testid="enterprise-contract-renew"
              @click="renew"
            >
              {{ t('admin.backoffice.enterprise.contract.renew') }}
            </UButton>
            <UButton
              v-if="contract.status !== 'cancelled'"
              size="sm"
              color="error"
              variant="ghost"
              icon="i-heroicons-x-circle"
              data-testid="enterprise-contract-cancel"
              @click="cancelOpen = true"
            >
              {{ t('admin.backoffice.enterprise.contract.cancel') }}
            </UButton>
          </div>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">
              {{ t('admin.backoffice.enterprise.contract.billing_title') }}
            </h3>
            <span
              v-if="contract.status !== 'draft'"
              class="flex items-center gap-1 text-xs text-neutral-500"
            >
              <UIcon
                name="i-heroicons-key"
                class="size-4"
                aria-hidden="true"
              />
              {{ t('admin.backoffice.enterprise.contract.money_hint') }}
            </span>
          </div>
        </template>
        <form
          class="space-y-4"
          data-testid="enterprise-billing-form"
          @submit.prevent="saveBilling"
        >
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <UFormField :label="t('admin.backoffice.enterprise.fields.quote_number')">
              <UInput
                v-model="draft.quote_number"
                dir="ltr"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.fields.po_number')">
              <UInput
                v-model="draft.po_number"
                dir="ltr"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.fields.invoice_number')">
              <UInput
                v-model="draft.invoice_number"
                dir="ltr"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :label="t('admin.backoffice.enterprise.fields.payment_terms')"
              :description="draft.payment_terms === 'eom_30' ? t('admin.backoffice.enterprise.readiness.eom_30') : undefined"
            >
              <UInput
                v-model="draft.payment_terms"
                :dir="fieldDir(draft.payment_terms)"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.fields.price')">
              <UInput
                v-model="draft.price"
                inputmode="decimal"
                dir="ltr"
                class="w-full"
                data-testid="enterprise-billing-price"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.fields.vat')">
              <UInput
                v-model="draft.vat"
                inputmode="decimal"
                dir="ltr"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.fields.invoiced_at')">
              <UInput
                v-model="draft.invoiced_at"
                type="date"
                dir="ltr"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.fields.paid_at')">
              <UInput
                v-model="draft.paid_at"
                type="date"
                dir="ltr"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.fields.starts_at')">
              <UInput
                v-model="draft.starts_at"
                type="date"
                dir="ltr"
                class="w-full"
                :disabled="termLocked"
                data-testid="enterprise-billing-starts-at"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.fields.ends_at')">
              <UInput
                v-model="draft.ends_at"
                type="date"
                dir="ltr"
                class="w-full"
                :disabled="termLocked"
                data-testid="enterprise-billing-ends-at"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.fields.renewal_notice_days')">
              <UInput
                v-model="draft.renewal_notice_days"
                type="number"
                dir="ltr"
                min="0"
                max="365"
                class="w-full"
                :disabled="termLocked"
                data-testid="enterprise-billing-renewal-days"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.fields.grace_days')">
              <UInput
                v-model="draft.grace_days"
                type="number"
                dir="ltr"
                min="0"
                max="365"
                class="w-full"
                :disabled="termLocked"
                data-testid="enterprise-billing-grace-days"
              />
            </UFormField>
            <UFormField :label="t('admin.backoffice.enterprise.fields.export_days')">
              <UInput
                v-model="draft.export_days"
                type="number"
                dir="ltr"
                min="0"
                max="365"
                class="w-full"
                :disabled="termLocked"
                data-testid="enterprise-billing-export-days"
              />
            </UFormField>
            <UFormField
              :label="t('admin.backoffice.enterprise.fields.auto_renew')"
              class="flex flex-col justify-end"
            >
              <USwitch
                v-model="draft.auto_renew"
                :disabled="termLocked"
                data-testid="enterprise-billing-auto-renew"
              />
            </UFormField>
          </div>
          <p
            v-if="termLocked"
            class="flex items-start gap-1.5 text-xs text-neutral-500"
            data-testid="enterprise-billing-term-locked"
          >
            <UIcon
              name="i-heroicons-lock-closed"
              class="mt-px size-4 shrink-0"
              aria-hidden="true"
            />
            {{ t('admin.backoffice.enterprise.contract.term_locked') }}
          </p>
          <UFormField :label="t('admin.backoffice.enterprise.fields.notes')">
            <UTextarea
              v-model="draft.notes"
              :dir="fieldDir(draft.notes)"
              :rows="3"
              class="w-full"
            />
          </UFormField>

          <UAlert
            v-if="billingError"
            color="error"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :title="billingError"
          />

          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              :disabled="!hasBillingChanges"
              @click="resetBilling"
            >
              {{ t('admin.backoffice.enterprise.actions.reset') }}
            </UButton>
            <UButton
              type="submit"
              :loading="savingBilling"
              :disabled="!hasBillingChanges"
              data-testid="enterprise-billing-save"
            >
              {{ t('admin.backoffice.enterprise.actions.save') }}
            </UButton>
          </div>
        </form>
      </UCard>

      <EnterpriseDocuments
        :customer="customer"
        :contract="contract"
      />
      <EnterpriseReadinessPanel
        v-if="contract.readiness_version != null"
        :customer="customer"
        :contract="contract"
        :step-up-required="stepUpRequired"
      />
    </template>

    <UCard v-if="customer.contracts?.length">
      <template #header>
        <h3 class="text-sm font-semibold">
          {{ t('admin.backoffice.enterprise.contract.history') }}
        </h3>
      </template>
      <ul class="divide-y divide-neutral-100 dark:divide-neutral-800">
        <li
          v-for="item in customer.contracts"
          :key="item.id"
          class="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
          :data-testid="`enterprise-contract-history-${item.id}`"
        >
          <span class="flex items-center gap-2">
            <UBadge
              :color="phaseColor(contractState(item))"
              variant="subtle"
              size="sm"
            >
              {{ t(`admin.backoffice.enterprise.phase.${contractState(item)}`) }}
            </UBadge>
            <span dir="ltr">{{ item.quote_number || `#${item.id}` }}</span>
            <span
              v-if="item.id === currentId"
              class="text-xs text-neutral-500"
            >{{ t('admin.backoffice.enterprise.contract.current') }}</span>
          </span>
          <span class="flex items-center gap-3">
            <span class="text-xs text-neutral-600 dark:text-neutral-400">
              {{ t('admin.backoffice.enterprise.date_range', { start: contractDay(item.starts_at, locale), end: contractLastDay(item.ends_at, locale) }) }} · {{ money(item.total_agorot, locale) }}
            </span>
            <UButton
              v-if="item.id !== contract?.id"
              size="xs"
              color="neutral"
              variant="ghost"
              :to="{ query: withContractQuery(route.query, item.id, currentId) }"
              :data-testid="`enterprise-contract-open-${item.id}`"
            >
              {{ t('admin.backoffice.enterprise.contract.open') }}
            </UButton>
          </span>
        </li>
      </ul>
    </UCard>

    <UModal
      v-model:open="renewalOpen"
      :title="t('admin.backoffice.enterprise.contract.renewal_title')"
      :description="t('admin.backoffice.enterprise.contract.renewal_description')"
    >
      <template #body>
        <form
          id="enterprise-renewal-form"
          class="grid gap-4 sm:grid-cols-2"
          data-testid="enterprise-renewal-form"
          @submit.prevent="submitRenewal"
        >
          <UFormField
            v-for="key in renewalFields"
            :key="key"
            :name="key"
            :label="renewalQuotaLabel(key)"
            :description="t('admin.backoffice.enterprise.contract.renewal_quota_help')"
            :error="renewalQuotaFieldError(key)"
            required
          >
            <UInput
              v-model="renewalValues[key]"
              type="number"
              dir="ltr"
              min="0"
              max="100000000"
              step="1"
              class="w-full"
              :disabled="renewContract.isPending.value"
              :data-testid="`enterprise-renewal-${key}`"
              @update:model-value="delete renewalFieldErrors[key]"
            />
          </UFormField>
          <UAlert
            v-if="renewalError"
            class="sm:col-span-2"
            color="error"
            variant="subtle"
            :title="renewalError"
            data-testid="enterprise-renewal-error"
          />
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="renewalOpen = false"
          >
            {{ t('admin.backoffice.enterprise.actions.cancel') }}
          </UButton>
          <UButton
            type="submit"
            form="enterprise-renewal-form"
            :loading="renewContract.isPending.value"
            :disabled="!canCreateRenewal"
            data-testid="enterprise-renewal-confirm"
          >
            {{ t('admin.backoffice.enterprise.contract.renewal_create') }}
          </UButton>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="activateOpen"
      :title="t('admin.backoffice.enterprise.contract.activate_title')"
      :description="t('admin.backoffice.enterprise.contract.activate_description')"
    >
      <template #body>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField
            :label="t('admin.backoffice.enterprise.fields.starts_at')"
            :description="t('admin.backoffice.enterprise.contract.activate_start_help')"
          >
            <UInput
              v-model="activation.starts_at"
              type="date"
              dir="ltr"
              class="w-full"
              data-testid="enterprise-activate-start"
            />
          </UFormField>
          <UFormField
            :label="t('admin.backoffice.enterprise.fields.ends_at')"
            :description="t('admin.backoffice.enterprise.contract.activate_end_help')"
          >
            <UInput
              v-model="activation.ends_at"
              type="date"
              dir="ltr"
              class="w-full"
            />
          </UFormField>
          <UFormField
            class="sm:col-span-2"
            :label="t('admin.backoffice.enterprise.fields.po_number')"
            :description="t('admin.backoffice.enterprise.contract.activate_po_help')"
          >
            <UInput
              v-model="activation.po_number"
              dir="ltr"
              maxlength="64"
              class="w-full"
              data-testid="enterprise-activate-po"
            />
          </UFormField>
        </div>
        <UAlert
          v-if="activateError"
          class="mt-4"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="activateError"
        />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="activateOpen = false"
          >
            {{ t('admin.backoffice.enterprise.actions.cancel') }}
          </UButton>
          <UButton
            icon="i-heroicons-key"
            :loading="activating"
            :disabled="readinessPending"
            data-testid="enterprise-activate-confirm"
            @click="activate"
          >
            {{ t('admin.backoffice.enterprise.contract.activate') }}
          </UButton>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="cancelOpen"
      :title="t('admin.backoffice.enterprise.contract.cancel_title')"
      :description="t('admin.backoffice.enterprise.contract.cancel_description')"
    >
      <template #body>
        <UFormField
          :label="t('admin.backoffice.enterprise.fields.reason')"
          required
        >
          <UTextarea
            v-model="cancelReason"
            :dir="fieldDir(cancelReason)"
            :rows="3"
            class="w-full"
            data-testid="enterprise-cancel-reason"
          />
        </UFormField>
        <UAlert
          v-if="cancelError"
          class="mt-4"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="cancelError"
        />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="cancelOpen = false"
          >
            {{ t('admin.backoffice.enterprise.actions.back') }}
          </UButton>
          <UButton
            color="error"
            icon="i-heroicons-key"
            :loading="cancelling"
            :disabled="!cancelReason.trim()"
            data-testid="enterprise-cancel-confirm"
            @click="cancel"
          >
            {{ t('admin.backoffice.enterprise.contract.cancel') }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useBackofficeEnterpriseMutations } from '~/composables/query/useBackofficeEnterprise.js'
import { readableMessage } from '~/lib/server-message.js'
import { fieldDir } from '~/lib/bidi.js'
import {
  billingChanges,
  billingDraft,
  contractDay,
  contractLastDay,
  contractState,
  date,
  dateInputValue,
  money,
  needsMoneyStepUp,
  percent,
  phaseColor,
  shekelsToAgorot,
  stepUpTarget,
  vatPercent,
  withContractQuery,
} from '~/lib/backoffice/enterprise.js'
import EnterpriseDocuments from './EnterpriseDocuments.vue'
import EnterpriseReadinessPanel from './EnterpriseReadinessPanel.vue'

const props = defineProps({
  customer: { type: Object, required: true },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const route = useRoute()
const router = useRouter()
const currentId = computed(() => props.customer.current_contract?.id || null)
// A cancel ends the term on the spot, so its dates are history: only the
// billing record stays open. The customer then needs a new contract.
const termLocked = computed(() => props.contract?.status === 'cancelled')
const startsOver = computed(() => termLocked.value && props.contract?.id === currentId.value)
const readinessPending = computed(() => props.contract?.readiness_version != null && props.contract?.readiness_status?.ready !== true)
const { createContract, updateContract, activateContract, cancelContract, renewContract } = useBackofficeEnterpriseMutations()
const { guarded, errorMessage } = useEnterpriseStepUp(computed(() => props.stepUpRequired))

const createForm = reactive({ quote_number: '', price: '8400' })

function createDraft() {
  const price = shekelsToAgorot(createForm.price)
  createContract.mutateAsync({
    slug: props.customer.slug,
    data: {
      quote_number: createForm.quote_number || null,
      ...(price === null ? {} : { price_agorot: price }),
    },
  })
    .then(() => alert.success(t('admin.backoffice.enterprise.contract.created')))
    .catch((error) => alert.error(errorMessage(error)))
}

const draft = reactive(billingDraft(props.contract))
const savingBilling = ref(false)
const billingError = ref('')

function resetBilling() {
  Object.assign(draft, billingDraft(props.contract))
  billingError.value = ''
}
watch(() => [props.contract?.id, props.contract?.revision], resetBilling)

const changes = computed(() => (props.contract ? billingChanges(props.contract, draft) : {}))
const hasBillingChanges = computed(() => Object.keys(changes.value).length > 0)

function saveBilling() {
  if (!hasBillingChanges.value) return
  savingBilling.value = true
  billingError.value = ''
  const contractId = props.contract.id
  const payload = { ...changes.value }
  const send = (body) => updateContract.mutateAsync({ contractId, data: body })
  const request = needsMoneyStepUp(props.contract, payload)
    ? guarded('enterprise.money', stepUpTarget('contract', contractId), payload, send)
    : send(payload)

  request
    .then(() => alert.success(t('admin.backoffice.enterprise.contract.saved')))
    .catch((error) => {
      billingError.value = errorMessage(error)
    })
    .finally(() => {
      savingBilling.value = false
    })
}

const activateOpen = ref(false)
const activating = ref(false)
const activateError = ref('')
const activation = reactive({ starts_at: '', ends_at: '', po_number: '' })

watch(activateOpen, (isOpen) => {
  if (!isOpen) return
  activation.starts_at = dateInputValue(props.contract?.starts_at) || dateInputValue(new Date().toISOString())
  activation.ends_at = ''
  activation.po_number = props.contract?.po_number || ''
  activateError.value = ''
})

function activate() {
  activating.value = true
  activateError.value = ''
  const contractId = props.contract.id
  const po = activation.po_number.trim()
  const payload = {
    ...(activation.starts_at ? { starts_at: activation.starts_at } : {}),
    ...(activation.ends_at ? { ends_at: activation.ends_at } : {}),
    ...(po ? { po_number: po } : {}),
  }
  guarded('enterprise.money', stepUpTarget('contract', contractId), payload, (body) => activateContract.mutateAsync({ contractId, data: body }))
    .then(() => {
      activateOpen.value = false
      alert.success(t('admin.backoffice.enterprise.contract.activated'))
    })
    .catch((error) => {
      activateError.value = errorMessage(error)
    })
    .finally(() => {
      activating.value = false
    })
}

const cancelOpen = ref(false)
const cancelling = ref(false)
const cancelError = ref('')
const cancelReason = ref('')

function cancel() {
  cancelling.value = true
  cancelError.value = ''
  const contractId = props.contract.id
  guarded('enterprise.destructive', stepUpTarget('contract', contractId), { reason: cancelReason.value.trim() }, (body) => cancelContract.mutateAsync({ contractId, data: body }))
    .then(() => {
      cancelOpen.value = false
      cancelReason.value = ''
      alert.success(t('admin.backoffice.enterprise.contract.cancelled'))
    })
    .catch((error) => {
      cancelError.value = errorMessage(error)
    })
    .finally(() => {
      cancelling.value = false
    })
}

const renewalQuotaKeys = ['ai_units', 'messages', 'hours', 'support_hours']
const renewalOpen = ref(false)
const renewalFields = ref([])
const renewalValues = reactive({})
const renewalFieldErrors = reactive({})
const renewalError = ref('')
const renewalAttempted = ref(false)
const renewalQuotaLabel = (key) => t(`admin.backoffice.enterprise.readiness.items.quota_${key}`)
const renewalQuotaError = (key) => t('admin.backoffice.enterprise.contract.renewal_quota_invalid', { quota: renewalQuotaLabel(key) })

function validRenewalQuota(value) {
  if (!['string', 'number'].includes(typeof value) || String(value).trim() === '') return false
  const amount = Number(value)
  return Number.isInteger(amount) && amount >= 0 && amount <= 100000000
}

function renewalQuotaFieldError(key) {
  const value = renewalValues[key]
  const hasValue = value != null && String(value).trim() !== ''
  return renewalFieldErrors[key]
    || ((renewalAttempted.value || hasValue) && !validRenewalQuota(value) ? renewalQuotaError(key) : undefined)
}

const canCreateRenewal = computed(() => renewalFields.value.length > 0
  && renewalFields.value.every((key) => validRenewalQuota(renewalValues[key]))
  && !renewContract.isPending.value)

function resetRenewal() {
  renewalFields.value = []
  renewalError.value = ''
  renewalAttempted.value = false
  for (const key of renewalQuotaKeys) {
    renewalValues[key] = ''
    delete renewalFieldErrors[key]
  }
}

watch(() => props.contract?.id, () => {
  renewalOpen.value = false
  resetRenewal()
})

function renew() {
  if (!props.contract || renewContract.isPending.value) return
  resetRenewal()
  const existing = (props.customer.contracts || []).some((item) => item.renewed_from_id === props.contract.id && item.status !== 'cancelled')
  const missing = renewalQuotaKeys.filter((key) => props.contract.quotas?.[key] == null)
  if (!existing && missing.length) {
    renewalFields.value = missing
    renewalOpen.value = true
    return
  }
  sendRenewal()
}

function submitRenewal() {
  renewalAttempted.value = true
  if (!canCreateRenewal.value) return
  sendRenewal({ quotas: Object.fromEntries(renewalFields.value.map((key) => [key, Number(renewalValues[key])])) })
}

function sendRenewal(data) {
  const contractId = props.contract.id
  const fromPath = route.fullPath ?? route.path
  const stillHere = () => props.contract?.id === contractId && (route.fullPath ?? route.path) === fromPath
  renewalError.value = ''
  for (const key of renewalQuotaKeys) delete renewalFieldErrors[key]
  renewContract.mutateAsync({ contractId, ...(data ? { data } : {}) })
    .then((response) => {
      const id = response?.data?.id
      if (!id) throw new Error('missing_renewal_contract')
      alert.success(t('admin.backoffice.enterprise.contract.renewed'))
      if (!stillHere()) return
      renewalOpen.value = false
      return router.push({ query: withContractQuery(route.query, id, currentId.value) })
    })
    .catch((error) => {
      const errors = error?.data?.errors ?? error?.response?.data?.errors ?? error?.response?._data?.errors ?? error?._data?.errors ?? {}
      const keys = renewalQuotaKeys.filter((key) => errors[`quotas.${key}`] !== undefined)
      const readable = (value) => (Array.isArray(value) ? value : [value])
        .map((message) => readableMessage(message, { locale: locale.value })).filter(Boolean)
      const messages = keys.map((key) => {
        const message = readable(errors[`quotas.${key}`]).join(' ') || renewalQuotaError(key)
        if (stillHere()) renewalFieldErrors[key] = message
        return message
      })
      const message = [...messages, ...readable(errors.quotas)].join(' · ') || errorMessage(error)
      alert.error(message)
      if (!stillHere()) return
      renewalError.value = message
      if (keys.length) {
        renewalFields.value = renewalQuotaKeys.filter((key) => renewalFields.value.includes(key) || keys.includes(key))
        for (const key of keys) renewalValues[key] ??= ''
        renewalOpen.value = true
      }
    })
}
</script>
