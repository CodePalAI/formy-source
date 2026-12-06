<template>
  <UModal
    v-model:open="isOpen"
    :title="$t('dashboard.move.title')"
    :ui="{ content: 'sm:max-w-md', title: 'text-lg font-semibold text-ink-900' }"
    :content="{ dir: direction }"
  >
    <template #body>
      <div class="flex flex-col gap-1.5">
        <button
          type="button"
          class="flex items-center gap-2.5 rounded-lg border border-ink-200 px-3 py-2.5 text-start t-fast hover:border-ink-300 hover:bg-ink-50"
          @click="choose(null)"
        >
          <span class="flex h-7 w-7 items-center justify-center rounded-lg bg-ink-100 text-ink-400" aria-hidden="true">
            <UIcon name="i-heroicons-inbox" class="h-4 w-4" />
          </span>
          <span class="text-sm font-medium text-ink-700">{{ $t('dashboard.move.none') }}</span>
        </button>

        <button
          v-for="folder in folders"
          :key="folder.id"
          type="button"
          class="flex items-center gap-2.5 rounded-lg border border-ink-200 px-3 py-2.5 text-start t-fast hover:border-brand-300 hover:bg-brand-50/50"
          @click="choose(folder.id)"
        >
          <span class="h-3 w-3 rounded-full" :class="dotClass(folder.color)" aria-hidden="true" />
          <span class="flex-1 truncate text-sm font-medium text-ink-700">{{ folder.name }}</span>
          <span class="text-xs text-ink-500 tabular-nums">{{ folder.forms_count ?? 0 }}</span>
        </button>

        <p v-if="!folders.length" class="px-1 py-4 text-center text-sm text-ink-500">
          {{ $t('dashboard.move.empty') }}
        </p>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed } from 'vue'
import { useAppDirection } from '~/composables/useAppDirection'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  folders: { type: Array, default: () => [] },
})

const emit = defineEmits(['update:modelValue', 'select'])
const { direction } = useAppDirection()

const isOpen = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

function choose(folderId) {
  emit('select', folderId)
  emit('update:modelValue', false)
}

function dotClass(color) {
  const map = {
    brand: 'bg-brand-500',
    accent: 'bg-accent-500',
    amber: 'bg-amber-500',
    emerald: 'bg-emerald-500',
    rose: 'bg-rose-500',
    violet: 'bg-violet-500',
    slate: 'bg-slate-400',
  }
  return map[color] ?? 'bg-brand-500'
}
</script>
