<template>
  <section
    class="flex flex-col gap-3 rounded-xl border border-neutral-200 bg-white p-4 sm:p-5 dark:border-neutral-800 dark:bg-neutral-900"
    :aria-labelledby="headingId"
    data-testid="whatsapp-sms-fallback"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 space-y-1">
        <h3
          :id="headingId"
          class="flex flex-wrap items-center gap-2 text-base font-semibold text-neutral-900 dark:text-neutral-100"
        >
          {{ t('admin.backoffice.whatsapp.sms_fallback.title') }}
          <UBadge
            :color="state.color"
            variant="subtle"
            size="sm"
            data-testid="whatsapp-sms-badge"
          >
            {{ t(`admin.backoffice.whatsapp.sms_fallback.state_${state.key}`) }}
          </UBadge>
        </h3>
        <p class="max-w-prose text-sm text-neutral-600 dark:text-neutral-300">
          {{ enabled ? t('admin.backoffice.whatsapp.sms_fallback.on_consequence') : t('admin.backoffice.whatsapp.sms_fallback.off_consequence') }}
        </p>
      </div>

      <UButton
        :color="enabled ? 'neutral' : 'primary'"
        :variant="enabled ? 'outline' : 'solid'"
        size="sm"
        :icon="enabled ? 'i-heroicons-pause' : 'i-heroicons-play'"
        :loading="switching"
        data-testid="whatsapp-sms-toggle"
        @click="$emit('toggle', !enabled)"
      >
        {{ enabled ? t('admin.backoffice.whatsapp.mode.turn_off') : t('admin.backoffice.whatsapp.mode.turn_on') }}
      </UButton>
    </div>

    <div
      v-if="enabled && blocker"
      class="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
      role="status"
      data-testid="whatsapp-sms-blocked"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle"
        class="mt-0.5 size-5 shrink-0"
        aria-hidden="true"
      />
      <p>{{ t(`admin.backoffice.whatsapp.sms_fallback.${blocker}`) }}</p>
    </div>

    <div
      v-if="preview"
      class="space-y-1.5"
    >
      <p class="text-xs font-medium text-neutral-600 dark:text-neutral-300">
        {{ t('admin.backoffice.whatsapp.sms_fallback.preview_label') }}
      </p>
      <p
        class="max-w-prose rounded-lg bg-neutral-50 p-3 text-sm leading-6 text-neutral-800 [overflow-wrap:anywhere] dark:bg-neutral-800/60 dark:text-neutral-100"
        dir="rtl"
        data-testid="whatsapp-sms-preview"
      >
        {{ preview.text }}
      </p>
      <p class="text-xs text-neutral-500 dark:text-neutral-400">
        {{ t('admin.backoffice.whatsapp.sms_fallback.preview_length', { parts: preview.parts, characters: preview.characters }) }}
      </p>
    </div>
  </section>
</template>

<script setup>
/**
 * The welcome's SMS fallback: a number that is not on WhatsApp gets the same
 * tutorial once by SMS through Micropay. Switched here, because every SMS is
 * paid for; the preview shows what it costs in billed parts before it is on.
 */
import { computed, useId } from 'vue'

const props = defineProps({
  overview: { type: Object, default: null },
  switching: { type: Boolean, default: false },
})

defineEmits(['toggle'])

const { t } = useI18n()
const headingId = useId()

const enabled = computed(() => props.overview?.settings?.sms_fallback === true)
const ready = computed(() => props.overview?.readiness?.sms?.ready === true)
const welcomeLive = computed(() => props.overview?.settings?.mode === 'live')
const preview = computed(() => props.overview?.sms_preview || null)

// What keeps an enabled fallback from sending, most fundamental first.
const blocker = computed(() => {
  if (!ready.value) return 'not_ready'
  if (!welcomeLive.value) return 'needs_live'
  return null
})

const state = computed(() => {
  if (!enabled.value) return { key: 'off', color: 'neutral' }
  return blocker.value ? { key: 'blocked', color: 'warning' } : { key: 'on', color: 'success' }
})
</script>
