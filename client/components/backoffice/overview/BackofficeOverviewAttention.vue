<template>
  <UCard
    :ui="{ body: 'p-0 sm:p-0' }"
    data-testid="overview-attention"
  >
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <h3 class="font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('admin.backoffice.overview.attention_title') }}
        </h3>
        <UBadge
          v-if="!loading && signals.length"
          :color="hasWarning ? 'warning' : 'neutral'"
          variant="subtle"
          size="sm"
        >
          {{ signals.length }}
        </UBadge>
      </div>
    </template>

    <!--
      Live region: this panel is the one place on the page where "nothing to
      do" turning into "something to do" matters, and a background refresh can
      flip it with no interaction at all.
    -->
    <ul
      class="divide-y divide-neutral-100 dark:divide-neutral-800"
      aria-live="polite"
    >
      <template v-if="loading">
        <li
          v-for="index in 2"
          :key="`skeleton-${index}`"
          class="flex items-center gap-3 px-4 py-3"
        >
          <USkeleton class="size-5 shrink-0 rounded-full" />
          <USkeleton class="h-4 w-2/3" />
        </li>
      </template>

      <li
        v-else-if="!signals.length"
        class="flex items-center gap-3 px-4 py-3 text-sm text-neutral-500"
        data-testid="overview-attention-clear"
      >
        <UIcon
          name="i-heroicons-check-circle"
          class="size-5 shrink-0 text-emerald-500"
          aria-hidden="true"
        />
        <span>{{ t('admin.backoffice.overview.attention_clear') }}</span>
      </li>

      <template v-else>
        <li
          v-for="signal in signals"
          :key="signal.id"
          class="group"
        >
          <NuxtLink
            :to="signal.to"
            class="flex items-start gap-3 px-4 py-3 text-sm transition hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500 dark:hover:bg-neutral-800/60"
            :data-testid="`overview-signal-${signal.id}`"
          >
            <UIcon
              :name="signal.icon"
              class="mt-0.5 size-5 shrink-0"
              :class="signal.tone === 'warning' ? 'text-amber-500' : 'text-neutral-400'"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 text-neutral-700 dark:text-neutral-200">
              {{ t(signal.messageKey, signal.params) }}
            </span>
            <UIcon
              name="i-heroicons-arrow-small-left"
              class="mt-0.5 size-4 shrink-0 text-neutral-300 transition group-hover:text-primary-500 rtl:rotate-0 ltr:rotate-180"
              aria-hidden="true"
            />
          </NuxtLink>
        </li>
      </template>
    </ul>
  </UCard>
</template>

<script setup>
import { computed } from 'vue'

/**
 * The "is anything on fire" panel. Every row links into the tab that can
 * actually resolve it, with the matching filter already applied — reading the
 * signal and acting on it are one click apart on purpose.
 *
 * Rows stay deliberately quiet: an amber icon at most, never a red badge,
 * because everything here is a queue to work rather than an outage.
 */
const props = defineProps({
  signals: {
    type: Array,
    default: () => [],
  },
  loading: {
    type: Boolean,
    default: false,
  },
})

const { t } = useI18n()

const hasWarning = computed(() => props.signals.some((signal) => signal.tone === 'warning'))
</script>
