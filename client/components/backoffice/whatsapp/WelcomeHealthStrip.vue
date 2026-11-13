<template>
  <section
    class="flex flex-col gap-4 rounded-xl border border-neutral-200 bg-white p-4 sm:p-5 dark:border-neutral-800 dark:bg-neutral-900"
    :aria-labelledby="headingId"
    data-testid="whatsapp-health"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 space-y-1">
        <h3
          :id="headingId"
          class="flex flex-wrap items-center gap-2 text-base font-semibold text-neutral-900 dark:text-neutral-100"
        >
          {{ t('admin.backoffice.whatsapp.mode.label') }}
          <UBadge
            :color="isLive ? 'success' : 'neutral'"
            variant="subtle"
            size="sm"
            data-testid="whatsapp-mode-badge"
          >
            {{ isLive ? t('admin.backoffice.whatsapp.mode.live') : t('admin.backoffice.whatsapp.mode.off') }}
          </UBadge>
        </h3>
        <p class="max-w-prose text-sm text-neutral-600 dark:text-neutral-300">
          {{ consequence }}
        </p>
      </div>

      <UButton
        :color="isLive ? 'neutral' : 'primary'"
        :variant="isLive ? 'outline' : 'solid'"
        size="sm"
        :icon="isLive ? 'i-heroicons-pause' : 'i-heroicons-play'"
        :loading="switching"
        data-testid="whatsapp-mode-toggle"
        @click="$emit('request-mode', isLive ? 'off' : 'live')"
      >
        {{ isLive ? t('admin.backoffice.whatsapp.mode.turn_off') : t('admin.backoffice.whatsapp.mode.turn_on') }}
      </UButton>
    </div>

    <div
      v-if="isLive && missing.length"
      class="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
      role="status"
      data-testid="whatsapp-live-blocked"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle"
        class="mt-0.5 size-5 shrink-0"
        aria-hidden="true"
      />
      <p>{{ t('admin.backoffice.whatsapp.mode.live_blocked', { missing: missing.join(', ') }) }}</p>
    </div>

    <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div class="space-y-2">
        <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
          {{ t('admin.backoffice.whatsapp.readiness.title') }}
        </h4>
        <ul class="space-y-1.5 text-sm">
          <li
            v-for="check in checks"
            :key="check.key"
            class="flex items-start gap-2"
            :data-testid="`whatsapp-check-${check.key}`"
          >
            <UIcon
              :name="check.ok ? 'i-heroicons-check-circle' : 'i-heroicons-x-circle'"
              class="mt-0.5 size-4 shrink-0"
              :class="check.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'"
              aria-hidden="true"
            />
            <span class="min-w-0">
              <span class="text-neutral-800 dark:text-neutral-100">{{ t(`admin.backoffice.whatsapp.readiness.${check.key}`) }}</span>
              <span class="sr-only">: {{ check.ok ? t('admin.backoffice.whatsapp.readiness.ok') : t('admin.backoffice.whatsapp.readiness.missing') }}</span>
              <span
                v-if="checkDetail(check)"
                class="block text-xs text-neutral-500 dark:text-neutral-400"
                :dir="check.key === 'template' ? 'ltr' : undefined"
                :class="check.key === 'template' ? 'font-mono text-start' : ''"
              >{{ checkDetail(check) }}</span>
            </span>
          </li>
          <li
            class="flex items-start gap-2"
            data-testid="whatsapp-last-error"
          >
            <UIcon
              :name="lastError ? 'i-heroicons-exclamation-circle' : 'i-heroicons-shield-check'"
              class="mt-0.5 size-4 shrink-0"
              :class="lastError ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'"
              aria-hidden="true"
            />
            <span v-if="lastError">
              <span class="text-neutral-800 dark:text-neutral-100">{{ t('admin.backoffice.whatsapp.readiness.last_error') }}</span>
              <span class="block text-xs text-neutral-500 dark:text-neutral-400">
                <span
                  class="font-mono"
                  dir="ltr"
                >{{ lastError.code }}</span>
                · {{ reasonLabel(lastError.reason, lastError.code) }}
                · <BackofficeTimeAgo :value="lastError.at" />
              </span>
            </span>
            <span
              v-else
              class="text-neutral-800 dark:text-neutral-100"
            >{{ t('admin.backoffice.whatsapp.readiness.no_error') }}</span>
          </li>
        </ul>
      </div>

      <div class="space-y-2">
        <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
          {{ t('admin.backoffice.whatsapp.counts.title') }}
        </h4>
        <dl class="grid grid-cols-3 gap-x-4 gap-y-2 text-sm sm:grid-cols-4 lg:grid-cols-4 xl:grid-cols-7">
          <div
            v-for="count in counts"
            :key="count.key"
            class="min-w-0"
            :data-testid="`whatsapp-count-${count.key}`"
          >
            <dt class="text-xs text-neutral-500 dark:text-neutral-400">
              {{ t(`admin.backoffice.whatsapp.counts.${count.key}`) }}
            </dt>
            <dd class="font-semibold tabular-nums text-neutral-900 dark:text-neutral-100">
              {{ count.value }}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, useId } from 'vue'
import { whatsappWelcomeFailureReason } from '~/lib/messaging/whatsapp-welcome.js'

const props = defineProps({
  overview: { type: Object, default: null },
  switching: { type: Boolean, default: false },
})

defineEmits(['request-mode'])

const { t } = useI18n()
const headingId = useId()

const settings = computed(() => props.overview?.settings || {})
const readiness = computed(() => props.overview?.readiness || {})
const isLive = computed(() => settings.value.mode === 'live')
const checks = computed(() => readiness.value.checks || [])
const lastError = computed(() => readiness.value.last_error || null)
const missing = computed(() => checks.value
  .filter((check) => !check.ok)
  .map((check) => t(`admin.backoffice.whatsapp.readiness.${check.key}`)))

const delayLabel = computed(() => {
  const seconds = Number(settings.value.delay_seconds ?? 60)
  return seconds < 120
    ? t('admin.backoffice.whatsapp.mode.delay_seconds', { count: seconds })
    : t('admin.backoffice.whatsapp.mode.delay_minutes', { count: Math.round(seconds / 60) })
})

const consequence = computed(() => (isLive.value
  ? t('admin.backoffice.whatsapp.mode.live_consequence', { delay: delayLabel.value })
  : t('admin.backoffice.whatsapp.mode.off_consequence')))

const counts = computed(() => ['queued', 'sent', 'delivered', 'read', 'failed', 'skipped', 'sms_sent'].map((key) => ({
  key,
  value: Number(props.overview?.counts_7d?.[key] ?? 0).toLocaleString('he-IL'),
})))

function checkDetail(check) {
  if (check.key === 'template') return check.detail || null
  if (check.key === 'webhook') {
    return check.detail
      ? t('admin.backoffice.whatsapp.readiness.last_callback', { time: new Date(check.detail).toLocaleString('he-IL') })
      : t('admin.backoffice.whatsapp.readiness.no_callback')
  }

  return null
}

function reasonLabel(reason, errorCode = null) {
  return t(`admin.backoffice.whatsapp.reason.${whatsappWelcomeFailureReason(errorCode, reason)}`)
}
</script>
