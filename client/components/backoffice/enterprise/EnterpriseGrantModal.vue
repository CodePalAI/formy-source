<template>
  <UModal
    :open="open"
    :title="metric === 'messages' ? t('admin.backoffice.enterprise.grants.messages_title') : t('admin.backoffice.enterprise.grants.title')"
    :description="metric === 'messages' ? t('admin.backoffice.enterprise.grants.messages_description') : t('admin.backoffice.enterprise.grants.description')"
    @update:open="emit('update:open', $event)"
  >
    <template #body>
      <form
        id="enterprise-grant-form"
        class="space-y-4"
        data-testid="enterprise-grant-form"
        @submit.prevent="submit"
      >
        <URadioGroup
          v-if="metric === 'ai_units'"
          v-model="form.kind"
          orientation="horizontal"
          :items="kindItems"
          :aria-label="t('admin.backoffice.enterprise.grants.kind_label')"
          :ui="{ base: 'admin-dark:ring-neutral-500' }"
          data-testid="enterprise-grant-kind"
        />

        <template v-if="form.kind === 'pack'">
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField
              :label="t('admin.backoffice.enterprise.grants.packs')"
              :description="t('admin.backoffice.enterprise.grants.pack_size', { units: number(contract?.ai_pack_units, locale) })"
              required
            >
              <UInputNumber
                v-model="form.packs"
                dir="ltr"
                :min="1"
                :max="100"
                class="w-full"
                data-testid="enterprise-grant-packs"
              />
            </UFormField>
            <UFormField
              :label="t('admin.backoffice.enterprise.grants.price')"
              :description="t('admin.backoffice.enterprise.grants.price_help')"
            >
              <UInput
                v-model="form.price"
                inputmode="decimal"
                dir="ltr"
                class="w-full"
                :placeholder="agorotToShekels(defaultPrice)"
                data-testid="enterprise-grant-price"
              />
            </UFormField>
          </div>
          <p class="text-sm text-neutral-600 dark:text-neutral-400">
            {{ t('admin.backoffice.enterprise.grants.pack_summary', { units: number(packUnits, locale), price: money(effectivePrice, locale) }) }}
          </p>
        </template>

        <template v-else>
          <UFormField
            :label="t('admin.backoffice.enterprise.grants.units')"
            :description="t('admin.backoffice.enterprise.grants.units_help')"
            required
          >
            <UInputNumber
              v-model="form.units"
              dir="ltr"
              :min="-1000000"
              :max="1000000"
              class="w-full"
              data-testid="enterprise-grant-units"
            />
          </UFormField>
          <UFormField
            :label="t('admin.backoffice.enterprise.fields.reason')"
            required
          >
            <UTextarea
              v-model="form.reason"
              :dir="fieldDir(form.reason)"
              :rows="2"
              class="w-full"
              data-testid="enterprise-grant-reason"
            />
          </UFormField>
        </template>

        <UFormField :label="t('admin.backoffice.enterprise.grants.invoice_ref')">
          <UInput
            v-model="form.invoice_ref"
            dir="ltr"
            class="w-full"
          />
        </UFormField>

        <UAlert
          v-if="submitError"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="submitError"
        />
      </form>
    </template>
    <template #footer>
      <div class="flex w-full items-center justify-between gap-2">
        <span
          v-if="stepUpRequired"
          class="flex items-center gap-1 text-xs text-neutral-500"
        >
          <UIcon
            name="i-heroicons-key"
            class="size-4"
            aria-hidden="true"
          />
          {{ t('admin.backoffice.enterprise.step_up_hint') }}
        </span>
        <span v-else />
        <div class="flex gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="emit('update:open', false)"
          >
            {{ t('admin.backoffice.enterprise.actions.cancel') }}
          </UButton>
          <UButton
            type="submit"
            form="enterprise-grant-form"
            :loading="saving"
            :disabled="!canSubmit"
            data-testid="enterprise-grant-submit"
          >
            {{ form.kind === 'pack' ? t('admin.backoffice.enterprise.ai.add_pack') : t('admin.backoffice.enterprise.grants.apply_adjustment') }}
          </UButton>
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useBackofficeEnterpriseMutations } from '~/composables/query/useBackofficeEnterprise.js'
import { fieldDir } from '~/lib/bidi.js'
import { agorotToShekels, money, number, shekelsToAgorot, stepUpTarget } from '~/lib/backoffice/enterprise.js'

/**
 * Sell an AI pack, or adjust a pooled quota up or down with a reason. Both
 * are money actions: they need a security-key step-up over the exact body.
 * Messages have no packs in the quote; staff raise the cap by adjustment.
 */
const props = defineProps({
  open: { type: Boolean, default: false },
  contract: { type: Object, default: null },
  stepUpRequired: { type: Boolean, default: true },
  metric: { type: String, default: 'ai_units' },
  initialKind: { type: String, default: 'pack' },
})
const emit = defineEmits(['update:open'])

const { t, locale } = useI18n()
const alert = useAlert()
const saving = ref(false)
const submitError = ref('')

const { addGrant } = useBackofficeEnterpriseMutations()
const { guarded, errorMessage } = useEnterpriseStepUp(computed(() => props.stepUpRequired))

const blank = () => ({
  kind: props.metric === 'ai_units' && props.initialKind === 'pack' ? 'pack' : 'adjustment',
  packs: 1,
  units: 0,
  price: '',
  invoice_ref: '',
  reason: '',
})
const form = reactive(blank())

watch(() => props.open, (isOpen) => {
  if (!isOpen) return
  Object.assign(form, blank())
  submitError.value = ''
})

const kindItems = computed(() => [
  { value: 'pack', label: t('admin.backoffice.enterprise.grants.kind_pack') },
  { value: 'adjustment', label: t('admin.backoffice.enterprise.grants.kind_adjustment') },
])

const packUnits = computed(() => Number(form.packs || 0) * Number(props.contract?.ai_pack_units || 0))
const defaultPrice = computed(() => Number(form.packs || 0) * Number(props.contract?.ai_pack_price_agorot || 0))
const effectivePrice = computed(() => (form.price === '' ? defaultPrice.value : shekelsToAgorot(form.price)))

const canSubmit = computed(() => {
  if (!props.contract || saving.value) return false
  if (form.kind === 'pack') return Number(form.packs) >= 1 && (form.price === '' || shekelsToAgorot(form.price) !== null)
  return Number(form.units) !== 0 && form.reason.trim() !== ''
})

function submit() {
  if (!canSubmit.value) return
  saving.value = true
  submitError.value = ''

  const payload = form.kind === 'pack'
    ? {
        metric: props.metric,
        kind: 'pack',
        packs: Number(form.packs),
        ...(form.price === '' ? {} : { price_agorot: shekelsToAgorot(form.price) }),
        ...(form.invoice_ref ? { invoice_ref: form.invoice_ref } : {}),
      }
    : {
        metric: props.metric,
        kind: 'adjustment',
        units: Number(form.units),
        reason: form.reason.trim(),
        ...(form.invoice_ref ? { invoice_ref: form.invoice_ref } : {}),
      }

  guarded('enterprise.money', stepUpTarget('contract', props.contract.id), payload, (body) => addGrant.mutateAsync({ contractId: props.contract.id, data: body }))
    .then(() => {
      alert.success(form.kind === 'pack' ? t('admin.backoffice.enterprise.grants.pack_added') : t('admin.backoffice.enterprise.grants.adjusted'))
      emit('update:open', false)
    })
    .catch((error) => {
      submitError.value = errorMessage(error)
    })
    .finally(() => {
      saving.value = false
    })
}
</script>
