<template>
  <component
    :is="editorComponent"
    :id="id"
    :model-value="modelValue"
    :options="options"
    :dir="dir"
    :disabled="disabled"
    :style="style"
    @update:model-value="$emit('update:modelValue', $event)"
    @ready="$emit('ready', $event)"
    @focus="$emit('focus', $event)"
    @blur="$emit('blur', $event)"
  />
</template>

<script setup>
import QuillyEditor from './QuillyEditor.vue'
import TiptapEditor from './TiptapEditor.client.vue'
import { useRichTextEngine } from '~/composables/useRichTextEngine'

defineProps({
  id: {
    type: String,
    default: null,
  },
  modelValue: {
    type: String,
    default: null,
  },
  options: {
    type: Object,
    default: () => ({}),
  },
  dir: {
    type: String,
    default: null,
  },
  disabled: {
    type: Boolean,
    default: false,
  },
  style: {
    type: [Object, String],
    default: null,
  },
})

defineEmits(['update:modelValue', 'ready', 'focus', 'blur'])

const { isTiptap } = useRichTextEngine()
const editorComponent = computed(() => (isTiptap.value ? TiptapEditor : QuillyEditor))
</script>
