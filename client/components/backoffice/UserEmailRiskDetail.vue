<template>
  <section
    v-if="visible"
    class="border-t border-neutral-200 pt-4 dark:border-neutral-800"
    data-testid="user-detail-email-risk"
  >
    <h3 class="mb-1 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
      {{ t('admin.backoffice.users.email_risk.title') }}
    </h3>
    <p class="mb-3 text-xs text-neutral-600 dark:text-neutral-300">
      {{ t('admin.backoffice.users.email_risk.description') }}
    </p>

    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="min-w-0 space-y-1 text-sm">
        <UBadge
          :color="exempt ? 'success' : 'warning'"
          variant="subtle"
          size="sm"
          :icon="exempt ? 'i-heroicons-check-circle' : 'i-heroicons-envelope'"
          data-testid="user-detail-email-risk-state"
        >
          {{ exempt ? t('admin.backoffice.users.email_risk.exempt') : t('admin.backoffice.users.email_risk.limited') }}
        </UBadge>
        <p
          v-if="exempt"
          class="text-xs text-neutral-500"
        >
          {{ t('admin.backoffice.users.email_risk.exempt_since') }}
          <BackofficeTimeAgo :value="marker.at" />
          <template v-if="marker.reason">
            · <bdi>{{ marker.reason }}</bdi>
          </template>
        </p>
        <p
          v-else-if="windowEndsAt"
          class="text-xs text-neutral-500"
        >
          {{ t('admin.backoffice.users.email_risk.window_ends') }}
          <BackofficeTimeAgo :value="windowEndsAt" />
        </p>
      </div>
      <UButton
        size="xs"
        :color="exempt ? 'neutral' : 'primary'"
        :variant="exempt ? 'outline' : 'soft'"
        :icon="exempt ? 'i-heroicons-arrow-uturn-left' : 'i-heroicons-lock-open'"
        :loading="saving"
        data-testid="user-detail-email-risk-toggle"
        @click="exempt ? save(false) : (open = true)"
      >
        {{ exempt ? t('admin.backoffice.users.email_risk.restore') : t('admin.backoffice.users.email_risk.lift') }}
      </UButton>
    </div>

    <UModal
      v-model:open="open"
      :title="t('admin.backoffice.users.email_risk.lift')"
    >
      <template #body>
        <form
          id="user-email-risk-form"
          class="space-y-3"
          @submit.prevent="save(true)"
        >
          <p class="text-sm text-neutral-600 dark:text-neutral-300">
            {{ t('admin.backoffice.users.email_risk.confirm') }}
          </p>
          <UFormField
            :label="t('admin.backoffice.users.email_risk.reason')"
            required
          >
            <UTextarea
              v-model="reason"
              :rows="2"
              :maxlength="500"
              :dir="fieldDir(reason)"
              class="w-full"
              data-testid="user-detail-email-risk-reason"
            />
          </UFormField>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            @click="open = false"
          >
            {{ t('admin.backoffice.users.email_risk.cancel') }}
          </UButton>
          <UButton
            type="submit"
            form="user-email-risk-form"
            :loading="saving"
            :disabled="!reason.trim()"
            data-testid="user-detail-email-risk-confirm"
          >
            {{ t('admin.backoffice.users.email_risk.lift') }}
          </UButton>
        </div>
      </template>
    </UModal>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { backofficeApi } from '~/api/backoffice'
import { fieldDir } from '~/lib/bidi.js'
import { readableServerMessage } from '~/lib/server-message.js'

/**
 * The new-account email limit for one account
 * (EmailIntegration::riskLimitReached): for its first three days, a workspace
 * past 120 responses may email only its own verified members. An admin who
 * has reviewed the account can lift that early, with a reason, and take it
 * back. Shown while the window is open or an exemption is set.
 */
const props = defineProps({
  user: { type: Object, required: true },
})

const { t, locale } = useI18n()
const alert = useAlert()
const queryClient = useQueryClient()

const state = ref({ marker: props.user.email_risk_exempt || null, windowEndsAt: props.user.email_risk_window_ends_at || null })
watch(() => [props.user.id, props.user.email_risk_exempt, props.user.email_risk_window_ends_at], () => {
  state.value = { marker: props.user.email_risk_exempt || null, windowEndsAt: props.user.email_risk_window_ends_at || null }
})

const marker = computed(() => state.value.marker)
const windowEndsAt = computed(() => state.value.windowEndsAt)
const exempt = computed(() => Boolean(marker.value?.at))
const visible = computed(() => exempt.value || Boolean(windowEndsAt.value))

const open = ref(false)
const reason = ref('')
const saving = ref(false)

function save(lift) {
  if (saving.value) return
  saving.value = true
  backofficeApi.setUserEmailRiskExemption(props.user.id, { exempt: lift, reason: lift ? reason.value.trim() : null })
    .then((response) => {
      const data = response?.data || {}
      state.value = { marker: data.email_risk_exempt || null, windowEndsAt: data.email_risk_window_ends_at || null }
      open.value = false
      reason.value = ''
      alert.success(t(lift ? 'admin.backoffice.users.email_risk.lifted' : 'admin.backoffice.users.email_risk.restored'))
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'user', props.user.id] })
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'users'] })
    })
    .catch((error) => {
      alert.error(readableServerMessage(error, { locale: locale.value || 'he' }) || t('admin.backoffice.users.email_risk.failed'))
    })
    .finally(() => {
      saving.value = false
    })
}
</script>
