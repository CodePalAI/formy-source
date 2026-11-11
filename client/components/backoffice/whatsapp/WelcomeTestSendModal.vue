<template>
  <UModal
    :open="open"
    :title="t('admin.backoffice.whatsapp.test.title')"
    :description="rule ? t('admin.backoffice.whatsapp.test.description', { intent: t(`admin.backoffice.whatsapp.intent.${rule.intent}`) }) : ''"
    @update:open="$emit('update:open', $event)"
  >
    <template #body>
      <form
        :id="formId"
        class="flex flex-col gap-4"
        novalidate
        @submit.prevent="send"
      >
        <UFormField
          :label="t('admin.backoffice.whatsapp.test.phone')"
          :description="adminPhoneDisplay
            ? t('admin.backoffice.whatsapp.test.phone_default', { phone: adminPhoneDisplay })
            : t('admin.backoffice.whatsapp.test.phone_required')"
          :error="error || undefined"
        >
          <UInput
            v-model="phone"
            class="w-full"
            type="tel"
            inputmode="tel"
            autocomplete="tel"
            dir="ltr"
            enterkeyhint="send"
            :placeholder="adminPhoneDisplay || '050-123-4567'"
            data-testid="whatsapp-test-phone"
          />
        </UFormField>

        <p class="rounded-lg bg-neutral-50 p-3 text-sm text-neutral-700 dark:bg-neutral-800/60 dark:text-neutral-200">
          {{ t('admin.backoffice.whatsapp.test.consequence') }}
        </p>

        <div
          v-if="result"
          class="flex items-start gap-2 rounded-lg border p-3 text-sm"
          :class="result.status === 'sent'
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100'
            : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100'"
          role="status"
          data-testid="whatsapp-test-result"
        >
          <UIcon
            :name="result.status === 'sent' ? 'i-heroicons-check-circle' : 'i-heroicons-x-circle'"
            class="mt-0.5 size-5 shrink-0"
            aria-hidden="true"
          />
          <p>
            <template v-if="result.status === 'sent'">
              {{ t('admin.backoffice.whatsapp.test.sent', { phone: result.recipient_masked }) }}
            </template>
            <template v-else>
              {{ t('admin.backoffice.whatsapp.test.not_sent', { reason: reasonLabel(result) }) }}
            </template>
          </p>
        </div>
      </form>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton
          color="neutral"
          variant="ghost"
          @click="$emit('update:open', false)"
        >
          {{ result ? t('admin.backoffice.whatsapp.close') : t('admin.backoffice.whatsapp.cancel') }}
        </UButton>
        <UButton
          type="submit"
          :form="formId"
          color="primary"
          icon="i-heroicons-paper-airplane"
          :loading="sending"
          :disabled="!phone.trim() && !adminPhoneDisplay"
          data-testid="whatsapp-test-send"
        >
          {{ t('admin.backoffice.whatsapp.test.send') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { ref, useId, watch } from 'vue'
import { whatsappWelcomeFailureReason } from '~/lib/messaging/whatsapp-welcome.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  rule: { type: Object, default: null },
  adminPhoneDisplay: { type: String, default: '' },
  sending: { type: Boolean, default: false },
  result: { type: Object, default: null },
  error: { type: String, default: '' },
})

const emit = defineEmits(['update:open', 'send'])
const { t } = useI18n()
const formId = useId()
const phone = ref('')

watch(() => props.open, (open) => {
  if (open) phone.value = ''
})

function reasonLabel(result) {
  const reason = whatsappWelcomeFailureReason(result?.error_code, result?.skip_reason)
  const label = t(`admin.backoffice.whatsapp.reason.${reason}`)
  return result?.error_code ? `${label} (${result.error_code})` : label
}

function send() {
  emit('send', phone.value.trim() || null)
}
</script>
