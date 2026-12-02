<template>
  <div class="flex items-center gap-1">
    <UTooltip
      v-if="exportable"
      :text="t('admin.backoffice.table.export_hint')"
    >
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-heroicons-arrow-down-tray"
        :loading="isExporting"
        :disabled="isExporting"
        :aria-label="t('admin.backoffice.table.export')"
        data-testid="backoffice-export"
        @click="$emit('export')"
      >
        <span class="sr-only sm:not-sr-only">
          {{ isExporting ? t('admin.backoffice.table.exporting', { percent: exportProgress }) : t('admin.backoffice.table.export') }}
        </span>
      </UButton>
    </UTooltip>

    <UPopover v-if="toggleableColumns.length">
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-heroicons-view-columns"
        :aria-label="t('admin.backoffice.table.columns')"
        data-testid="backoffice-columns"
      >
        <span class="sr-only lg:not-sr-only">{{ t('admin.backoffice.table.columns') }}</span>
        <UBadge
          v-if="hiddenCount > 0"
          color="primary"
          variant="subtle"
          size="sm"
        >
          {{ hiddenCount }}
        </UBadge>
      </UButton>

      <template #content>
        <div class="w-64 p-2">
          <slot name="presets" />
          <div class="mb-2 flex items-center justify-between px-2 pt-1">
            <span class="text-xs font-semibold tracking-wide text-neutral-500 uppercase">
              {{ t('admin.backoffice.table.columns') }}
            </span>
            <UButton
              v-if="hiddenCount > 0"
              color="neutral"
              variant="link"
              size="xs"
              class="p-0"
              @click="$emit('show-all-columns')"
            >
              {{ t('admin.backoffice.table.show_all') }}
            </UButton>
          </div>

          <div
            class="max-h-72 space-y-0.5 overflow-y-auto"
            role="group"
            :aria-label="t('admin.backoffice.table.columns')"
          >
            <label
              v-for="column in toggleableColumns"
              :key="column.id || column.accessorKey"
              class="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-neutral-50 dark:hover:bg-neutral-800"
            >
              <UCheckbox
                :model-value="isVisible(column)"
                @update:model-value="$emit('toggle-column', column)"
              />
              <span class="min-w-0 truncate text-neutral-700 dark:text-neutral-200">
                {{ column.header }}
              </span>
            </label>
          </div>

          <div class="mt-2 border-t border-neutral-100 px-2 pt-2 dark:border-neutral-800">
            <span class="mb-1.5 block text-xs font-semibold tracking-wide text-neutral-500 uppercase">
              {{ t('admin.backoffice.table.density') }}
            </span>
            <div
              class="flex gap-1"
              role="radiogroup"
              :aria-label="t('admin.backoffice.table.density')"
            >
              <UButton
                v-for="option in densities"
                :key="option"
                :color="density === option ? 'primary' : 'neutral'"
                :variant="density === option ? 'solid' : 'outline'"
                size="xs"
                role="radio"
                :aria-checked="density === option"
                class="flex-1 justify-center"
                @click="$emit('update:density', option)"
              >
                {{ t(`admin.backoffice.table.density_${option}`) }}
              </UButton>
            </div>
          </div>
        </div>
      </template>
    </UPopover>
  </div>
</template>

<script setup>
/**
 * Per-table view controls: which columns are shown, how tightly rows are
 * packed, and export.
 *
 * Purely presentational — every piece of state is owned by the page via
 * `useBackofficeTablePrefs`, so this component stays testable and the
 * persistence rules live in exactly one place.
 */
defineProps({
  toggleableColumns: {
    type: Array,
    default: () => [],
  },
  isVisible: {
    type: Function,
    required: true,
  },
  hiddenCount: {
    type: Number,
    default: 0,
  },
  density: {
    type: String,
    default: 'comfortable',
  },
  densities: {
    type: Array,
    default: () => ['comfortable', 'compact'],
  },
  exportable: {
    type: Boolean,
    default: false,
  },
  isExporting: {
    type: Boolean,
    default: false,
  },
  exportProgress: {
    type: Number,
    default: 0,
  },
})

defineEmits(['toggle-column', 'show-all-columns', 'update:density', 'export'])

const { t } = useI18n()
</script>
