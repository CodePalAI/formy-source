<template>
  <div class="inline-flex">
    <UButton
      v-if="isPausedManually"
      size="sm"
      color="success"
      variant="soft"
      icon="i-heroicons-play"
      :loading="resumeAi.isPending.value"
      data-testid="enterprise-ai-resume"
      @click="resume"
    >
      {{ t('admin.backoffice.enterprise.ai.resume') }}
    </UButton>
    <UButton
      v-else
      size="sm"
      color="warning"
      variant="outline"
      icon="i-heroicons-pause"
      :disabled="!contract"
      data-testid="enterprise-ai-pause"
      @click="open = true"
    >
      {{ t('admin.backoffice.enterprise.ai.pause') }}
    </UButton>

    <UModal
      v-model:open="open"
      :title="t('admin.backoffice.enterprise.ai.pause_title')"
      :description="t('admin.backoffice.enterprise.ai.pause_description')"
    >
      <template #body>
        <UFormField :label="t('admin.backoffice.enterprise.fields.reason')">
          <UTextarea
            v-model="reason"
            :dir="fieldDir(reason)"
            :rows="3"
            class="w-full"
            data-testid="enterprise-ai-pause-reason"
          />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="open = false"
          >
            {{ t('admin.backoffice.enterprise.actions.cancel') }}
          </UButton>
          <UButton
            color="warning"
            :loading="pauseAi.isPending.value"
            data-testid="enterprise-ai-pause-confirm"
            @click="pause"
          >
            {{ t('admin.backoffice.enterprise.ai.pause') }}
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import { useBackofficeEnterpriseMutations } from '~/composables/query/useBackofficeEnterprise.js'

/**
 * Pause or resume a contract's AI by hand. A manual pause holds even while
 * requests remain; it never touches forms, Studio documents or messaging.
 */
const props = defineProps({
  contract: { type: Object, default: null },
  summary: { type: Object, default: null },
})

const { t } = useI18n()
const alert = useAlert()
const open = ref(false)
const reason = ref('')

const { pauseAi, resumeAi } = useBackofficeEnterpriseMutations()
const { errorMessage } = useEnterpriseStepUp(false)

const isPausedManually = computed(() => Boolean(props.contract?.ai_paused_at || props.summary?.ai?.paused_manually))

function pause() {
  pauseAi.mutateAsync({ contractId: props.contract.id, data: { reason: reason.value || null } })
    .then(() => {
      open.value = false
      reason.value = ''
      alert.success(t('admin.backoffice.enterprise.ai.paused'))
    })
    .catch((error) => alert.error(errorMessage(error)))
}

function resume() {
  resumeAi.mutateAsync({ contractId: props.contract.id })
    .then(() => alert.success(t('admin.backoffice.enterprise.ai.resumed')))
    .catch((error) => alert.error(errorMessage(error)))
}
</script>
