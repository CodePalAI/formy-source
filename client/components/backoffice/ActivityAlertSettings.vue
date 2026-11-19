<template>
  <UPopover>
    <UTooltip :text="isFullyMuted ? t('admin.backoffice.alerts.muted_hint') : t('admin.backoffice.alerts.active_hint', { count: activeSoundCount })">
      <UButton
        :color="isFullyMuted ? 'neutral' : 'primary'"
        :variant="isFullyMuted ? 'outline' : 'soft'"
        size="sm"
        :icon="isFullyMuted ? 'i-heroicons-speaker-x-mark' : 'i-heroicons-speaker-wave'"
        :aria-label="t('admin.backoffice.alerts.settings')"
        data-testid="backoffice-alert-settings"
      >
        <span class="sr-only lg:not-sr-only">{{ t('admin.backoffice.alerts.settings') }}</span>
      </UButton>
    </UTooltip>

    <template #content>
      <div class="w-72 p-2">
        <div class="px-2 pt-1">
          <span class="block text-xs font-semibold tracking-wide text-neutral-500 uppercase">
            {{ t('admin.backoffice.alerts.settings') }}
          </span>
          <p class="mt-1 text-xs text-neutral-500">
            {{ t('admin.backoffice.alerts.description') }}
          </p>
        </div>

        <label
          class="mt-2 flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-neutral-50 dark:hover:bg-neutral-800"
        >
          <UCheckbox
            :model-value="muted"
            data-testid="backoffice-alert-mute-all"
            @update:model-value="$emit('update:muted', !muted)"
          />
          <span class="min-w-0 text-neutral-700 dark:text-neutral-200">
            {{ t('admin.backoffice.alerts.mute_all') }}
          </span>
        </label>

        <div
          class="mt-1 border-t border-neutral-100 pt-1 dark:border-neutral-800"
          role="group"
          :aria-label="t('admin.backoffice.alerts.per_event')"
        >
          <span class="block px-2 py-1 text-xs font-semibold tracking-wide text-neutral-500 uppercase">
            {{ t('admin.backoffice.alerts.per_event') }}
          </span>

          <label
            v-for="type in soundTypes"
            :key="type"
            class="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-neutral-50 dark:hover:bg-neutral-800"
            :class="muted ? 'opacity-50' : ''"
          >
            <UCheckbox
              :model-value="isSoundEnabledRaw(type)"
              :disabled="muted"
              :data-testid="`backoffice-alert-sound-${type}`"
              @update:model-value="$emit('toggle-sound', type)"
            />
            <span class="min-w-0 flex-1 truncate text-neutral-700 dark:text-neutral-200">
              {{ t(`admin.backoffice.alerts.event_${type}`) }}
            </span>
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-play"
              :disabled="muted || !isSoundEnabledRaw(type)"
              :aria-label="t('admin.backoffice.alerts.preview', { event: t(`admin.backoffice.alerts.event_${type}`) })"
              :data-testid="`backoffice-alert-preview-${type}`"
              @click.prevent="$emit('preview', type)"
            />
          </label>
        </div>

        <!--
          Responses are the one event with no sound to mute, and an operator
          hunting for its checkbox needs to be told that rather than left
          assuming the control is broken.
        -->
        <p class="mt-1 border-t border-neutral-100 px-2 pt-2 text-xs text-neutral-500 dark:border-neutral-800">
          {{ t('admin.backoffice.alerts.submissions_silent') }}
        </p>
      </div>
    </template>
  </UPopover>
</template>

<script setup>
/**
 * Sound controls for the live activity alerts on the users console.
 *
 * Purely presentational: every preference is owned by the page through
 * `useBackofficeActivityAlerts`, which is also where persistence lives.
 */
defineProps({
  muted: {
    type: Boolean,
    default: false,
  },
  soundTypes: {
    type: Array,
    default: () => [],
  },
  isSoundEnabledRaw: {
    type: Function,
    required: true,
  },
  activeSoundCount: {
    type: Number,
    default: 0,
  },
  isFullyMuted: {
    type: Boolean,
    default: false,
  },
})

defineEmits(['update:muted', 'toggle-sound', 'preview'])

const { t } = useI18n()
</script>
