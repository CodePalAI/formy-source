<template>
  <div
    ref="container"
    class="quilly-editor"
    :dir="dir"
  />
</template>
  
<script setup>
import Quill from 'quill'
import 'quill/dist/quill.snow.css'
import '~/lib/quill/quillPatches'
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({
  modelValue: {
    type: String,
    default: null
  },
  options: {
    type: Object,
    default: () => ({})
  },
  disabled: {
    type: Boolean,
    default: false
  },
  dir: {
    type: String,
    default: null
  }
})

const emit = defineEmits([
  'update:modelValue',
  'text-change',
  'selection-change',
  'editor-change',
  'blur',
  'focus',
  'ready'
])

let quillInstance = null
const container = ref(null)
let editorHtml = null
let pendingModelEcho

const applyEditorDirection = () => {
  if (!quillInstance || !props.dir) {
    return
  }

  quillInstance.root.setAttribute('dir', props.dir)
  quillInstance.root.style.direction = props.dir
  quillInstance.root.style.textAlign = props.dir === 'rtl' ? 'right' : 'left'
}

const getEditorHtml = () => quillInstance.getLength() > 1
  ? quillInstance.getSemanticHTML()
  : null

const hydrateHtml = (value) => {
  const contents = quillInstance.clipboard.convert({ html: value || '', text: '' })
  const lastInsert = contents.ops[contents.ops.length - 1]?.insert
  // Clipboard conversion can omit Quill's mandatory final newline.
  if (typeof lastInsert !== 'string' || !lastInsert.endsWith('\n')) {
    contents.insert('\n')
  }

  if (quillInstance.getContents().diff(contents).ops.length > 0) {
    const selection = quillInstance.getSelection()
    // Replace the document silently; indexed clipboard pastes INSERT content.
    quillInstance.setContents(contents, Quill.sources.SILENT)
    // External replacements reset local history; equivalent echoes bypass this.
    quillInstance.getModule('history')?.clear()

    if (selection) {
      const lastIndex = Math.max(0, quillInstance.getLength() - 1)
      const index = Math.min(selection.index, lastIndex)
      quillInstance.setSelection(
        index,
        Math.min(selection.length, lastIndex - index),
        Quill.sources.SILENT,
      )
    }
  }
  editorHtml = getEditorHtml()
}

const initializeQuill = () => {
  if (container.value) {
    // Merge default options with user options
    const defaultOptions = {
      formats: ['bold', 'color', 'italic', 'link', 'size', 'strike', 'underline', 'header', 'list', 'blockquote', 'code', 'code-block', 'table'],
      modules: { table: true }
    }
    
    const mergedOptions = {
      ...defaultOptions,
      ...props.options,
      modules: {
        ...defaultOptions.modules,
        ...(props.options.modules || {})
      }
    }
    
    // Initialize Quill with merged options
    quillInstance = new Quill(container.value, mergedOptions)
    applyEditorDirection()

    quillInstance.on('selection-change', (range, oldRange, source) => {
      if (!range) {
        emit('blur', quillInstance)
      } else {
        emit('focus', quillInstance)
      }
      emit('selection-change', { range, oldRange, source })
    })

    quillInstance.on('text-change', (delta, oldContents, source) => {
      // Silent hydration does not emit this event. Keep API edits observable too.
      const html = getEditorHtml()
      if (html !== editorHtml) {
        editorHtml = html
        pendingModelEcho = html
        emit('update:modelValue', html)
      }
      emit('text-change', { delta, oldContents, source })
    })

    quillInstance.on('editor-change', (eventName, ...args) => {
      emit('editor-change', eventName, ...args)
    })

    hydrateHtml(props.modelValue)

    // Apply initial disabled state
    if (props.disabled) {
      quillInstance.disable()
    }

    emit('ready', quillInstance)
  }
}

onMounted(() => {
  initializeQuill()
})

watch(
  () => props.modelValue,
  (newValue) => {
    if (!quillInstance) return
    const isModelEcho = pendingModelEcho !== undefined && (newValue || null) === pendingModelEcho
    pendingModelEcho = undefined
    if (!isModelEcho) {
      hydrateHtml(newValue)
    }
  }
)

watch(() => props.disabled, (newValue) => {
  if (!quillInstance) return
  if (newValue) {
    quillInstance.disable()
  } else {
    quillInstance.enable()
  }
})

watch(() => props.dir, () => {
  applyEditorDirection()
})

onBeforeUnmount(() => {
  if (quillInstance) {
    quillInstance.off('selection-change')
    quillInstance.off('text-change')
    quillInstance.off('editor-change')

    // Properly destroy the Quill instance
    if (container.value && container.value.parentNode) {
      // Find the toolbar - it's a sibling of the container
      const toolbar = container.value.parentNode.querySelector('.ql-toolbar')
      if (toolbar) {
        toolbar.remove()
      }
      
      // Clear the container content but don't remove the container itself
      container.value.remove()
    }
  }
  quillInstance = null
})
</script>