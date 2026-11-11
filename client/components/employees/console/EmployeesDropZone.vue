<template>
  <div
    class="emp-drop relative flex gap-2 rounded-2xl border border-dashed t-fast"
    :class="[
      inline ? 'flex-row flex-wrap items-center gap-x-3 px-3 py-2.5 text-start' : 'flex-col items-center justify-center px-4 text-center',
      dragging ? 'border-brand-500 bg-brand-50/60' : inline ? 'border-transparent hover:bg-ink-50/70' : 'border-ink-300 bg-ink-50/40 hover:border-ink-400 hover:bg-ink-50/70',
      inline ? '' : compact ? 'py-4' : 'py-8',
      disabled ? 'pointer-events-none opacity-60' : '',
    ]"
    :data-testid="testid"
    @dragenter.prevent="onDragEnter"
    @dragover.prevent="onDragOver"
    @dragleave.prevent="onDragLeave"
    @drop.prevent="onDrop"
  >
    <UIcon :name="icon" :class="[inline ? 'h-5 w-5 shrink-0' : 'h-6 w-6', dragging ? 'text-brand-600' : 'text-ink-400']" aria-hidden="true" />
    <div :class="inline ? 'min-w-0 flex-1' : 'contents'">
      <p class="text-sm font-medium text-ink-800">{{ label }}</p>
      <p v-if="hint" :id="hintId" class="max-w-md text-xs leading-5 text-ink-500">{{ hint }}</p>
    </div>
    <UButton
      :class="inline ? '' : 'mt-1'"
      color="neutral"
      variant="outline"
      size="sm"
      icon="i-heroicons-folder-open"
      :label="buttonLabel || t('employees.console.choose_files', multiple ? 2 : 1)"
      :loading="busy"
      :disabled="disabled || busy"
      :aria-describedby="hint ? hintId : undefined"
      @click="input?.click()"
    />
    <input
      ref="input"
      type="file"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      :accept="accept"
      :multiple="multiple"
      @change="onPick"
    >
    <slot />
  </div>
</template>

<script setup>
/**
 * A place to drop files, with a real button for everyone who does not drag
 * (keyboard, screen reader, phone). Emits the chosen File objects; what to do
 * with them is the parent's business.
 */
import { ref, useId } from 'vue'

const props = defineProps({
  label: { type: String, required: true },
  hint: { type: String, default: '' },
  buttonLabel: { type: String, default: '' },
  accept: { type: String, default: '' },
  multiple: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  compact: { type: Boolean, default: false },
  /** One quiet row that only shows its dashed edge while a file is dragged over it. */
  inline: { type: Boolean, default: false },
  icon: { type: String, default: 'i-heroicons-arrow-up-tray' },
  testid: { type: String, default: 'employees-drop-zone' },
})

const emit = defineEmits(['files'])

const { t } = useI18n()
const hintId = `emp-drop-hint-${useId()}`
const input = ref(null)
const dragging = ref(false)
let depth = 0

function onDragEnter() {
  depth++
  dragging.value = true
}

function onDragOver(event) {
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
}

function onDragLeave() {
  depth = Math.max(0, depth - 1)
  if (!depth) dragging.value = false
}

function deliver(list) {
  const files = Array.from(list ?? [])
  if (!files.length || props.disabled) return
  emit('files', props.multiple ? files : files.slice(0, 1))
}

function onDrop(event) {
  depth = 0
  dragging.value = false
  deliver(event.dataTransfer?.files)
}

function onPick(event) {
  deliver(event.target.files)
  event.target.value = ''
}
</script>
