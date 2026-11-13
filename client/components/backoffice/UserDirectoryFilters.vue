<template>
  <div class="w-full space-y-3">
    <div class="grid grid-cols-4 gap-2 lg:grid-cols-[minmax(14rem,1fr)_10rem_10rem_auto]">
      <!-- `fieldDir` lays a typed "052 234 5678" out left to right (no Hebrew
           letter, so `auto`) instead of reversing its digit groups. -->
      <UInput
        :model-value="filters.q"
        icon="i-heroicons-magnifying-glass"
        :placeholder="t('admin.backoffice.users.search_placeholder_full')"
        :aria-label="t('admin.backoffice.users.search_placeholder_full')"
        :maxlength="255"
        :dir="fieldDir(filters.q)"
        class="order-1 col-span-3 min-w-0 lg:col-span-1"
        data-testid="users-search"
        @update:model-value="$emit('change', 'q', $event)"
      />
      <USelect
        :model-value="filters.status"
        :items="statusOptions"
        :aria-label="t('admin.backoffice.users.col_status')"
        class="order-3 col-span-2 min-w-0 lg:order-2 lg:col-span-1"
        data-testid="users-status-filter"
        @update:model-value="$emit('change', 'status', $event)"
      />
      <USelect
        :model-value="filters.plan"
        :items="planOptions"
        :aria-label="t('admin.backoffice.users.col_plan')"
        class="order-4 col-span-2 min-w-0 lg:order-3 lg:col-span-1"
        data-testid="users-plan-filter"
        @update:model-value="$emit('change', 'plan', $event)"
      />
      <UButton
        color="neutral"
        :variant="open ? 'soft' : 'outline'"
        icon="i-heroicons-adjustments-horizontal"
        class="order-2 justify-center lg:order-4"
        :aria-label="t('admin.backoffice.users.more_filters')"
        :aria-expanded="open"
        aria-controls="users-advanced-filters"
        data-testid="users-advanced-toggle"
        @click="open = !open"
      >
        <span class="sr-only sm:not-sr-only">{{ t('admin.backoffice.users.more_filters') }}</span>
        <UBadge
          v-if="advancedCount"
          color="primary"
          variant="subtle"
          size="sm"
        >{{ advancedCount }}</UBadge>
      </UButton>
    </div>

    <section
      v-if="open"
      id="users-advanced-filters"
      class="space-y-4 rounded-lg border border-neutral-200 bg-neutral-50/60 p-4 dark:border-neutral-800 dark:bg-neutral-900/40"
      :aria-label="t('admin.backoffice.users.more_filters')"
      data-testid="users-advanced-filters"
    >
      <div class="grid gap-5 md:grid-cols-3">
        <fieldset
          v-for="group in groups"
          :key="group.id"
          class="min-w-0 space-y-3"
        >
          <legend class="mb-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100">{{ group.label }}</legend>
          <label
            v-for="field in group.fields"
            :key="field.key"
            class="block space-y-1 text-xs text-neutral-600 dark:text-neutral-300"
          >
            <span>{{ field.label }}</span>
            <USelect
              :model-value="filters[field.key]"
              :items="field.options"
              class="w-full"
              :aria-label="field.label"
              :data-testid="`users-filter-${field.key}`"
              @update:model-value="$emit('change', field.key, $event)"
            />
          </label>
        </fieldset>
      </div>
      <details class="border-t border-neutral-200 pt-3 dark:border-neutral-800">
        <summary class="cursor-pointer rounded text-sm font-medium text-neutral-700 focus-visible:outline-2 focus-visible:outline-primary-500 dark:text-neutral-200">
          {{ t('admin.backoffice.users.attribution_filters') }}
        </summary>
        <div class="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label
            v-for="key in USER_ATTRIBUTION_KEYS"
            :key="key"
            class="block space-y-1 text-xs text-neutral-600 dark:text-neutral-300"
          >
            <span>{{ t(`admin.backoffice.users.attribution_chip_${key}`) }}</span>
            <UInput
              :model-value="filters[key]"
              :maxlength="key === 'landing' ? 2048 : 255"
              :aria-label="t(`admin.backoffice.users.attribution_chip_${key}`)"
              class="w-full"
              :dir="key === 'campaign' ? fieldDir(filters[key]) : 'ltr'"
              :data-testid="`users-filter-${key}`"
              @update:model-value="$emit('change', key, $event)"
            />
          </label>
        </div>
        <p class="mt-2 text-xs text-neutral-500">{{ t('admin.backoffice.users.attribution_filters_hint') }}</p>
      </details>
    </section>

    <div
      v-if="chips.length"
      class="flex flex-wrap items-center gap-1.5"
      :aria-label="t('admin.backoffice.users.active_filters')"
      data-testid="users-active-filters"
    >
      <span class="text-xs text-neutral-500">{{ t('admin.backoffice.users.active_filters') }}</span>
      <UButton
        v-for="chip in chips"
        :key="chip.key"
        color="primary"
        variant="soft"
        size="xs"
        trailing-icon="i-heroicons-x-mark"
        :aria-label="t('admin.backoffice.users.attribution_chip_clear', { label: chip.label, value: chip.value })"
        :data-testid="USER_ATTRIBUTION_KEYS.includes(chip.key) ? `users-attribution-chip-${chip.key}` : `users-filter-chip-${chip.key}`"
        @click="$emit('clear', chip.key)"
      >
        <span class="max-w-64 truncate">
          {{ chip.label }}: <bdi :dir="chip.dir || 'auto'">{{ chip.value }}</bdi>
        </span>
      </UButton>
      <UButton
        color="neutral"
        variant="link"
        size="xs"
        data-testid="backoffice-clear-filters"
        @click="$emit('reset')"
      >{{ t('admin.backoffice.list.clear_filters') }}</UButton>
    </div>
  </div>
</template>

<script setup>
import { USER_ATTRIBUTION_KEYS } from '~/lib/backoffice/user-directory.js'
import { fieldDir } from '~/lib/bidi.js'

defineProps({
  filters: { type: Object, required: true },
  statusOptions: { type: Array, required: true },
  planOptions: { type: Array, required: true },
  groups: { type: Array, required: true },
  chips: { type: Array, default: () => [] },
  advancedCount: { type: Number, default: 0 },
})
defineEmits(['change', 'clear', 'reset'])

const { t } = useI18n()
const open = ref(false)
</script>
