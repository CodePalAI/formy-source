<template>
  <UPopover
    :content="{ align: 'start', side: 'bottom' }"
    :ui="{ content: 'w-80 p-0' }"
  >
    <UButton
      color="neutral"
      variant="outline"
      size="md"
      class="batch-fill-press min-h-11"
      icon="i-heroicons-view-columns"
      :label="$t('batch_fill.columns.button', { count: selected.length }, selected.length)"
      data-testid="batch-fill-columns"
    />

    <template #content>
      <div class="p-3">
        <p class="text-sm font-semibold text-ink-900">
          {{ $t('batch_fill.columns.title') }}
        </p>
        <p class="mt-0.5 text-xs text-ink-500">
          {{ $t('batch_fill.columns.hint') }}
        </p>
      </div>
      <ul class="max-h-80 overflow-auto border-t border-ink-100 py-1">
        <li
          v-for="field in ordered"
          :key="field.id"
          class="flex min-h-11 items-center gap-2 px-3"
        >
          <UCheckbox
            :model-value="selected.includes(field.id)"
            :label="field.name"
            class="min-w-0 flex-1"
            @update:model-value="toggle(field.id, $event)"
          />
          <template v-if="selected.includes(field.id)">
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-chevron-up"
              class="batch-fill-press"
              :disabled="selected.indexOf(field.id) === 0"
              :aria-label="$t('batch_fill.columns.move_earlier', { name: field.name })"
              @click="move(field.id, -1)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-chevron-down"
              class="batch-fill-press"
              :disabled="selected.indexOf(field.id) === selected.length - 1"
              :aria-label="$t('batch_fill.columns.move_later', { name: field.name })"
              @click="move(field.id, 1)"
            />
          </template>
        </li>
      </ul>
    </template>
  </UPopover>
</template>

<script setup>
import { computed } from 'vue'

/**
 * Which of the form's fields differ from row to row, and in what order the
 * list shows them. Everything not chosen is filled once for every row, in
 * "ערכים לכל השורות".
 */
const props = defineProps({
  fields: { type: Array, required: true },
  selected: { type: Array, required: true },
  max: { type: Number, default: 30 },
})

const emit = defineEmits(['update:selected'])

const ordered = computed(() => {
  const chosen = props.selected.map(id => props.fields.find(field => field.id === id)).filter(Boolean)
  const rest = props.fields.filter(field => !props.selected.includes(field.id))
  return [...chosen, ...rest]
})

function toggle(id, on) {
  if (on && !props.selected.includes(id) && props.selected.length < props.max) {
    emit('update:selected', [...props.selected, id])
  } else if (!on) {
    emit('update:selected', props.selected.filter(candidate => candidate !== id))
  }
}

function move(id, offset) {
  const next = [...props.selected]
  const index = next.indexOf(id)
  const target = index + offset
  if (index < 0 || target < 0 || target >= next.length) return
  next.splice(index, 1)
  next.splice(target, 0, id)
  emit('update:selected', next)
}
</script>
