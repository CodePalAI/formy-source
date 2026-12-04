<template>
  <div v-if="visible" class="mt-2 space-y-2" data-testid="sheets-delivery-progress">
    <p v-if="showMessage" class="text-sm leading-relaxed text-neutral-700 dark:text-neutral-200">
      {{ t(`integrations.google_sheets.file_links_${status}_help`) }}
    </p>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
      <UButton
        type="button"
        color="neutral"
        variant="outline"
        class="min-h-11 max-w-full text-start"
        :ui="{ label: 'whitespace-normal' }"
        :loading="isFetching"
        :label="t('integrations.google_sheets.delivery_refresh')"
        data-testid="sheets-delivery-refresh"
        @click="refreshStatus"
      />
      <UButton
        v-if="status === 'unavailable' && driveUrl"
        :to="driveUrl"
        target="_blank"
        rel="noopener noreferrer"
        color="neutral"
        variant="link"
        class="min-h-11 max-w-full text-start"
        :ui="{ label: 'whitespace-normal' }"
        :label="t('integrations.google_sheets.delivery_open_drive')"
      />
      <UButton
        type="button"
        color="neutral"
        variant="link"
        class="min-h-11 max-w-full text-start"
        :ui="{ label: 'whitespace-normal' }"
        :label="t(status === 'waiting' ? 'integrations.google_sheets.delivery_waiting_support' : 'integrations.google_sheets.delivery_support')"
        data-testid="sheets-delivery-support"
        @click="contactSupport"
      />
    </div>
    <p v-if="isError" role="alert" class="text-sm text-red-700 dark:text-red-300">
      {{ t('integrations.google_sheets.delivery_refresh_failed') }}
    </p>
  </div>
</template>

<script setup>
import { sheetsAttachmentStatus } from '~/lib/integrations/sheetsAttachmentLinks.js'

const props = defineProps({
  integration: { type: Object, required: true },
  form: { type: Object, required: true },
  showMessage: { type: Boolean, default: true },
})
const { t } = useI18n()
const support = useSupport()
const status = computed(() => sheetsAttachmentStatus(props.integration))
const visible = computed(() => props.integration.status === 'active'
  && ['waiting', 'unavailable', 'disabled'].includes(status.value))
const { refetch, isFetching, isError } = useFormIntegrations().list(computed(() => props.form.id), { enabled: false })
const driveUrl = computed(() => props.form.slug && props.integration.data?.drive_integration_id
  ? `/forms/${encodeURIComponent(props.form.slug)}/show/integrations?integration=google_drive&edit=${encodeURIComponent(props.integration.data.drive_integration_id)}`
  : null)

function refreshStatus() {
  if (!isFetching.value) refetch()
}

function contactSupport() {
  support.open({ message: t('integrations.google_sheets.delivery_support_message', {
    formId: props.form.id,
    integrationId: props.integration.id,
  }) })
}
</script>
