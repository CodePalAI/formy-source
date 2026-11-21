<template>
  <div class="tiptap-editor" :style="style">
    <div
      :id="id"
      ref="editorRef"
      class="min-h-[100px] w-full rounded-md border border-neutral-200 p-3 text-sm text-neutral-800 focus:outline-none dark:border-neutral-700 dark:text-neutral-100"
      :dir="dir"
      :contenteditable="!disabled"
      :aria-disabled="disabled ? 'true' : 'false'"
      @input="onInput"
      @focus="$emit('focus', null)"
      @blur="$emit('blur', null)"
    />
  </div>
</template>

<script setup>
const props = defineProps({
  id: {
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
  modelValue: {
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

const emit = defineEmits(['update:modelValue', 'ready', 'focus', 'blur'])

const editorRef = ref(null)

const normalizeHtml = (value) => {
  if (!value) return ''
  return String(value)
}

const syncEditorContent = (value) => {
  if (!editorRef.value) return
  const next = normalizeHtml(value)
  if (editorRef.value.innerHTML !== next) {
    editorRef.value.innerHTML = next
  }
}

const onInput = (event) => {
  const html = event?.target?.innerHTML || ''
  const text = event?.target?.innerText || ''

  if (!text.trim()) {
    emit('update:modelValue', null)
    return
  }

  emit('update:modelValue', html)
}

watch(
  () => props.modelValue,
  (value) => {
    syncEditorContent(value)
  },
)

onMounted(() => {
  syncEditorContent(props.modelValue)
  emit('ready', null)
})
</script>
