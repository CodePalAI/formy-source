<template>
  <!--
    One place to hand over a brand image: click, keyboard or drag and drop.
    Every state says where things stand in words as well as in shape: idle
    invites, busy says what is happening, an error says what went wrong and
    how to try again. Nothing ever looks done before it is.
  -->
  <div
    class="relative"
    :data-state="state"
    data-testid="brand-image-drop"
  >
    <input
      ref="fileInput"
      type="file"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      :accept="accept"
      @change="onPicked"
    >
    <button
      ref="trigger"
      type="button"
      class="group relative flex w-full items-center gap-3 rounded-xl border border-dashed px-4 text-start outline-none transition-[background-color,border-color,transform] duration-150 ease-out focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-1 active:scale-[0.99] disabled:cursor-progress motion-reduce:transition-none motion-reduce:active:scale-100"
      :class="[
        compact ? 'min-h-12 py-2' : 'min-h-24 py-4',
        dragging
          ? 'border-brand-500 bg-brand-50'
          : state === 'error'
            ? 'border-red-300 bg-red-50/60 hover:bg-red-50'
            : 'border-ink-200 bg-ink-50/50 hover:border-ink-300 hover:bg-ink-50',
      ]"
      :disabled="busy"
      :aria-describedby="describedBy"
      @click="open"
      @dragenter.prevent="onDragEnter"
      @dragover.prevent
      @dragleave.prevent="onDragLeave"
      @drop.prevent="onDrop"
    >
      <span
        class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white ring-1 ring-inset ring-ink-200"
        aria-hidden="true"
      >
        <Icon
          v-if="busy"
          name="i-lucide-loader-circle"
          class="size-4 animate-spin text-brand-600 motion-reduce:animate-none"
        />
        <Icon
          v-else-if="state === 'error'"
          name="i-heroicons-exclamation-triangle-16-solid"
          class="size-4 text-red-600"
        />
        <Icon
          v-else
          :name="icon"
          class="size-4 text-ink-600"
        />
      </span>
      <span class="min-w-0 flex-1">
        <span class="block text-sm font-medium text-ink-900">{{ busy ? busyLabel : title }}</span>
        <span
          v-if="!busy && hint"
          :id="hintId"
          class="mt-0.5 block text-xs leading-relaxed text-ink-500"
        >{{ hint }}</span>
      </span>
    </button>
    <p
      v-if="state === 'error' && error"
      :id="errorId"
      class="mt-1.5 text-xs leading-relaxed text-red-700"
      role="alert"
    >
      {{ error }}
    </p>
    <span
      class="sr-only"
      aria-live="polite"
    >{{ busy ? busyLabel : '' }}</span>
  </div>
</template>

<script setup>
const props = defineProps({
  title: { type: String, required: true },
  hint: { type: String, default: '' },
  accept: { type: String, default: 'image/*' },
  icon: { type: String, default: 'i-lucide-image-up' },
  /** 'idle' | 'busy' | 'error' */
  state: { type: String, default: 'idle' },
  busyLabel: { type: String, default: '' },
  error: { type: String, default: '' },
  compact: { type: Boolean, default: false },
})

const emit = defineEmits(['file'])

const fileInput = ref(null)
const dragging = ref(false)
let dragDepth = 0
const uid = useId()
const hintId = `${uid}-hint`
const errorId = `${uid}-error`

const busy = computed(() => props.state === 'busy')
const describedBy = computed(() => [
  props.hint ? hintId : null,
  props.state === 'error' && props.error ? errorId : null,
].filter(Boolean).join(' ') || undefined)

const open = () => {
  if (busy.value) return
  fileInput.value?.click()
}

const hand = (file) => {
  if (file && !busy.value) emit('file', file)
}

const onPicked = (event) => {
  const [file] = event.target.files || []
  // Cleared, so picking the same file again after an error still fires.
  event.target.value = ''
  hand(file)
}

const onDragEnter = () => {
  dragDepth += 1
  dragging.value = true
}
const onDragLeave = () => {
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) dragging.value = false
}
const onDrop = (event) => {
  dragDepth = 0
  dragging.value = false
  hand(event.dataTransfer?.files?.[0])
}

const trigger = ref(null)
const focus = () => trigger.value?.focus()

defineExpose({ open, focus })
</script>
