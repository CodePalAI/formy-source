<template>
  <Transition
    enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
    enter-from-class="translate-y-3 opacity-0"
    leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
    leave-to-class="translate-y-3 opacity-0"
  >
    <!-- Beside the map the selection heads the side column, so the map keeps
         its full height instead of making room for a floating bar. -->
    <div
      v-if="count > 0 && inline"
      class="flex flex-col gap-2 rounded-xl border border-ink-200 bg-white p-2.5 shadow-xs"
      role="region"
      :aria-label="t('studio.selection.aria')"
      data-testid="studio-selection-bar"
      data-inline="true"
    >
      <div class="flex items-center gap-2">
        <span class="flex h-7 min-w-7 items-center justify-center rounded-full bg-brand-600 px-2 text-xs font-bold tabular-nums text-white">
          {{ formattedCount }}
        </span>
        <span class="min-w-0 flex-1 text-sm font-medium leading-5 text-ink-800" aria-live="polite">
          {{ allMatching
            ? t('studio.selection.all_matching', { count: formattedCount })
            : t('studio.selection.selected', { count }, count) }}
        </span>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-heroicons-x-mark"
          :aria-label="t('studio.selection.clear')"
          data-testid="studio-selection-clear"
          @click="emit('clear')"
        />
      </div>
      <UButton
        v-if="canSelectAllMatching"
        color="primary"
        variant="link"
        size="xs"
        class="self-start px-0"
        :label="t('studio.selection.select_all_matching', { count: formattedTotal })"
        data-testid="studio-select-all-matching"
        @click="emit('select-all-matching')"
      />
      <div class="flex items-center gap-1.5">
        <UButton
          v-if="canAsk"
          color="primary"
          size="sm"
          icon="i-heroicons-sparkles"
          class="min-w-0 flex-1 justify-center"
          :label="t('studio.selection.ask')"
          data-testid="studio-selection-ask"
          @click="emit('ask')"
        />
        <UTooltip :text="t('studio.selection.export')" :content="{ side: 'top' }">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-arrow-down-tray"
            :aria-label="t('studio.selection.export')"
            data-testid="studio-selection-export"
            @click="emit('export')"
          />
        </UTooltip>
      </div>
    </div>
    <div
      v-else-if="count > 0"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:ps-68 sm:pe-4"
      data-bottom-action-bar
      data-testid="studio-selection-bar"
    >
      <div
        class="pointer-events-auto flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-2xl border border-ink-200 bg-white p-2 shadow-[0_18px_40px_-20px_rgba(15,23,42,0.45)]"
        role="region"
        :aria-label="t('studio.selection.aria')"
      >
        <!-- Wide enough for its sentence: on a phone the actions go under it instead of squeezing it -->
        <div class="flex min-w-0 flex-1 basis-60 items-center gap-2 ps-1.5">
          <span class="flex h-7 min-w-7 items-center justify-center rounded-full bg-brand-600 px-2 text-xs font-bold tabular-nums text-white">
            {{ formattedCount }}
          </span>
          <span class="min-w-0 text-pretty text-sm font-medium leading-5 text-ink-800" aria-live="polite">
            {{ allMatching
              ? t('studio.selection.all_matching', { count: formattedCount })
              : t('studio.selection.selected', { count }, count) }}
          </span>
          <UButton
            v-if="canSelectAllMatching"
            color="primary"
            variant="link"
            size="xs"
            class="shrink-0"
            :label="t('studio.selection.select_all_matching', { count: formattedTotal })"
            data-testid="studio-select-all-matching"
            @click="emit('select-all-matching')"
          />
        </div>

        <div class="ms-auto flex items-center gap-1.5">
          <UButton
            color="neutral"
            variant="ghost"
            size="md"
            icon="i-heroicons-arrow-down-tray"
            class="max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center"
            :aria-label="t('studio.selection.export')"
            data-testid="studio-selection-export"
            @click="emit('export')"
          >
            <span class="hidden md:inline">{{ t('studio.selection.export') }}</span>
          </UButton>
          <UButton
            v-if="canAsk"
            color="primary"
            size="md"
            icon="i-heroicons-sparkles"
            class="shadow-[0_8px_20px_-12px_rgba(37,99,235,0.9)] max-sm:min-h-11"
            :label="t('studio.selection.ask')"
            data-testid="studio-selection-ask"
            @click="emit('ask')"
          />
          <span class="mx-0.5 h-5 w-px bg-ink-200" aria-hidden="true" />
          <UButton
            color="neutral"
            variant="ghost"
            size="md"
            icon="i-heroicons-x-mark"
            class="max-sm:min-h-11 max-sm:min-w-11 max-sm:justify-center"
            :aria-label="t('studio.selection.clear')"
            data-testid="studio-selection-clear"
            @click="emit('clear')"
          />
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup>
/**
 * What can be done with a selection. "Select all matching" says its own count
 * out loud and is offered only once the whole page is ticked: the header box
 * takes the fifty rows on screen, the link takes every match the server counted.
 */
import { computed } from 'vue'
import { count as formatCount } from '~/lib/studio/format'

const props = defineProps({
  count: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  pageSize: { type: Number, default: 50 },
  allMatching: { type: Boolean, default: false },
  canAsk: { type: Boolean, default: true },
  /** In the side column beside the map, rather than floating at the bottom. */
  inline: { type: Boolean, default: false },
})

const emit = defineEmits(['ask', 'export', 'clear', 'select-all-matching'])

const { t, locale } = useI18n()

const formattedCount = computed(() => formatCount(props.count, locale.value))
const formattedTotal = computed(() => formatCount(props.total, locale.value))

const canSelectAllMatching = computed(() => !props.allMatching
  && props.total > props.count
  && props.count >= Math.min(props.pageSize, props.total))
</script>
