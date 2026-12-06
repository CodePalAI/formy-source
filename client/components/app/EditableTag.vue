<template>
  <component
    :is="element"
    ref="parentRef"
    :tabindex="editing ? -1 : 0"
    :role="editing ? undefined : 'button'"
    :aria-label="editing ? undefined : ariaLabel"
    :class="{
              'hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-sm px-2 cursor-pointer':
        !editing,
    }"
    class="relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:rounded-sm"
    :style="{ height: editing ? divHeight + 'px' : 'auto' }"
    @click="startEditing"
    @keydown="onActivationKeydown"
  >
    <slot
      v-if="!editing"
      :content="content"
    >
      {{ content }}
    </slot>
    <div
      v-if="editing"
      class="absolute inset-0 border rounded-md border-inset transition-colors"
      :class="{ 'border-transparent': !editing, 'border-brand-500': editing }"
    >
      <input
        ref="editInputRef"
        v-model="content"
        :dir="fieldDir(content) || direction"
        :aria-label="ariaLabel"
        class="absolute inset-0 focus:outline-hidden bg-white rounded-sm transition-colors px-2"
        :class="[{ 'bg-brand-50': editing }, contentClass]"
        @blur="editing = false"
        @keydown="onInputKeydown"
        @input="handleInput"
      >
    </div>
  </component>
</template>

<script setup>
import { ref, onMounted, watch, nextTick } from "vue"
import { useAppDirection } from '~/composables/useAppDirection'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  modelValue: { type: String, required: true },
  textAlign: { type: String, default: "left" },
  contentClass: { type: String, default: "" },
  element: { type: String, default: 'div' }, // New prop for element type
  // Accessible name for the click-to-edit control. Without it the wrapper is
  // just a focusable element with no announced purpose.
  ariaLabel: { type: String, default: undefined },
})

const emit = defineEmits(['update:modelValue'])
const content = ref(props.modelValue)
const originalContent = ref(props.modelValue)
const editing = ref(false)
const divHeight = ref(0)
const { direction } = useAppDirection()

const parentRef = ref(null) // Ref for parent element
const editInputRef = ref(null) // Ref for edit input element

const startEditing = (event) => {
  if (editing.value || (event.type === 'keydown' && event.target !== parentRef.value)) {
    return
  }
  // Don't hijack clicks that landed on a nested control (the field rows put
  // action buttons in the same row as the editable name).
  if (event.type === 'click' && event.target?.closest?.('button, a, input, select, textarea')) {
    return
  }

  if (parentRef.value) {
    divHeight.value = parentRef.value.offsetHeight
    originalContent.value = props.modelValue
    editing.value = true
    nextTick(() => {
      if (editInputRef.value) {
        editInputRef.value.focus()
      }
    })
  }
}

const handleInput = () => {
  emit("update:modelValue", content.value)
}

function onActivationKeydown(event) {
  if (event.target !== parentRef.value || editing.value || event.isComposing) return
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  startEditing(event)
}

function onInputKeydown(event) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key !== 'Enter' && event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  if (event.key === 'Escape') {
    cancelEditing()
  } else {
    editing.value = false
    nextTick(() => parentRef.value?.focus())
  }
}

// The parent receives live updates, so props.modelValue is already the edited
// name by the time Escape is pressed. Keep the value from the start of the edit.
const cancelEditing = () => {
  content.value = originalContent.value
  editing.value = false
  emit("update:modelValue", originalContent.value)
  nextTick(() => parentRef.value?.focus?.())
}

// Watch for changes in props.modelValue and update the local content
watch(
  () => props.modelValue,
  (newValue) => {
    content.value = newValue
  },
)

// Wait until the component is mounted to set the initial divHeight
onMounted(() => {
  if (parentRef.value) {
    divHeight.value = parentRef.value.offsetHeight
  }
})
</script>
