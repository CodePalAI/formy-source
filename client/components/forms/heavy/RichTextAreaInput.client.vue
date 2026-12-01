<template>
  <InputWrapper
    v-bind="inputWrapperProps"
    wrapper-class="not-draggable"
  >
    <template #label>
      <slot name="label" />
    </template>

    <div
      class="rich-editor resize-y notranslate relative"
      :class="[
        ui.container({ class: props.ui?.slots?.container }),
        { 'theme-transparent': resolvedTheme === 'transparent' }
      ]"
      :dir="direction"
      :style="inputStyle"
    >
      <MentionDropdown
        v-if="enableMentions && mentionState"
        :mention-state="mentionState"
        :mentions="mentions"
        :content="{ position: 'bottom', align: 'start' }"
      >
        <span class="absolute start-4 bottom-2" />
      </MentionDropdown>
      
      <ClientOnly>
      <QuillyEditor
        :id="id ? id : name"
        ref="editor"
        v-if="!isFullscreen"
        v-model="compVal"
        :options="quillOptions"
        :dir="direction"
        :disabled="disabled"
        :style="inputStyle"
        @ready="onEditorReady"
      />
        <template #fallback>
          <USkeleton class="w-full h-10" />
        </template>
      </ClientOnly>
    </div>

    <!-- Fullscreen Modal -->
  <UModal v-if="allowFullscreen" v-model:open="isFullscreen" fullscreen>
    <template #content>
    <div class="flex flex-col h-full">
      <div class="flex items-center justify-between p-4 border-b">
        <div>
          <h3 class="text-lg font-medium text-neutral-900 dark:text-white">
            {{ label || $t('forms.richText.fullscreenTitle') }}
          </h3>
        </div>
        <UButton
          @click="closeFullscreen"
          variant="ghost"
          size="sm"
          icon="i-heroicons-x-mark"
          :ui="{ rounded: 'rounded-md' }"
          :title="$t('forms.richText.exitFullscreen')"
        />
      </div>

      <!-- Editor Container for Fullscreen -->
      <div class="flex-1 overflow-hidden">
        <div 
          class="rich-editor h-full" 
          :class="{ 'theme-transparent': resolvedTheme === 'transparent' }"
          :dir="direction"
          style="resize: none;"
        >
          <MentionDropdown
            v-if="enableMentions && mentionState"
            :mention-state="mentionState"
            :mentions="mentions"
            :content="{ position: 'bottom', align: 'start' }"
          >
            <span class="absolute end-4 top-24" />
          </MentionDropdown>
          
          <ClientOnly>
            <RichTextEditorAdapter
              v-model="compVal"
              :options="modalQuillOptions"
              :dir="direction"
              :disabled="disabled"
              :style="{ height: '100%' }"
              @ready="onEditorReady"
            />
            <template #fallback>
              <USkeleton class="w-full h-full" />
            </template>
          </ClientOnly>
        </div>
      </div>
    </div>
    </template>
  </UModal>

    <template
      v-if="$slots.help"
      #help
    >
      <slot name="help" />
    </template>

    <template
      v-if="maxCharLimit && showCharLimit"
      #bottom_after_help
    >
      <CharacterCount
        :used="charCount"
        :limit="maxCharLimit"
        :help-classes="ui.help({ class: props.ui?.slots?.help })"
      />
    </template>

    <template
      v-if="$slots.error"
      #error
    >
      <slot name="error" />
    </template>
  </InputWrapper>
</template>

<script setup>
import Quill from 'quill'
import { inputProps, useFormInput } from '../useFormInput.js'
import RichTextEditorAdapter from './components/RichTextEditorAdapter.client.vue'
import MentionDropdown from './components/MentionDropdown.vue'
import registerMentionExtension from '~/lib/quill/quillMentionExtension.js'
import { richTextAreaInputTheme } from '~/lib/forms/themes/rich-text-area-input.theme.js'
import { useFormDirection } from '~/composables/useFormDirection'
import { useRichTextEngine } from '~/composables/useRichTextEngine'

// Global icon registration - only happens once
if (import.meta.client) {
  const icons = Quill.import("ui/icons")
  if (!icons["fullscreen"]) {
    icons["fullscreen"] = `<svg viewBox="0 0 18 18" width="14" height="14">
      <path fill="none" class="ql-stroke" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.2" d="M2.8 2.8v3.4m0-3.4h3.4m-3.4 0L6.8 6.8M2.8 15.2v-3.4m0 3.4h3.4m-3.4 0L6.8 11.2M15.2 2.8h-3.4m3.4 0v3.4m0-3.4L11.2 6.8m4 8.4h-3.4m3.4 0v-3.4m0 3.4L11.2 11.2"/>
    </svg>`
  }
}

const props = defineProps({
  ...inputProps,
  maxCharLimit: { type: Number, required: false, default: null },
  editorOptions: {
    type: Object,
    default: () => ({})
  },
  enableMentions: {
    type: Boolean,
    default: false
  },
  mentions: {
    type: Array,
    default: () => []
  },
  allowFullscreen: {
    type: Boolean,
    default: false
  },
  enableImage: {
    type: Boolean,
    default: false
  },
  // Force a direction; otherwise the enclosing form's (or the app's).
  dir: {
    type: String,
    default: null
  }
})
const emit = defineEmits(['update:modelValue'])
const { direction: containerDirection } = useFormDirection()
const direction = computed(() => props.dir || containerDirection.value)
const { isQuill } = useRichTextEngine()
const { t, te } = useI18n()

const {
  compVal, inputStyle, inputWrapperProps, ui, resolvedTheme,
  ariaInvalid, ariaDescribedBy, labelId,
} = useFormInput(props, { emit }, {
  variants: richTextAreaInputTheme,
  additionalVariants: {
    focused: true // focus style is handled via focus-within by CSS
  }
})
const editor = ref(null)
const mentionState = ref(null)

// Fullscreen functionality
const isFullscreen = ref(false)

const openFullscreen = () => {
  isFullscreen.value = true
}

const closeFullscreen = () => {
  isFullscreen.value = false
}

// Handle keyboard shortcuts
defineShortcuts({
  escape: {
    usingInput: true,
    handler: () => {
      if (isFullscreen.value) {
        closeFullscreen()
      }
    }
  }
})

// Initialize mention extension - always register blot to prevent crashes
if (import.meta.client) {
  // Always register mention blot globally for backward compatibility
  // This ensures any content with mentions can be parsed without crashing
  mentionState.value = registerMentionExtension(Quill)
}

/**
 * Quill's snow theme renders each dropdown trigger as
 * `<span class="ql-picker-label" role="button">` containing only an SVG, so it
 * ships with no accessible name at all — axe reports `aria-command-name`, and a
 * screen reader announces a bare "button". Quill gives us no hook for this, so
 * the toolbar is labelled once it exists.
 *
 * The format is read off the picker's own class (`ql-color-picker` -> `color`)
 * rather than from our toolbar config, so a picker added through the
 * `editorOptions` prop is covered too.
 */
const labelToolbarPickers = (quillInstance) => {
  const container = quillInstance?.getModule?.('toolbar')?.container
  if (!container) {
    return
  }

  for (const label of container.querySelectorAll('.ql-picker-label')) {
    if (label.getAttribute('aria-label')) {
      continue
    }

    const picker = label.closest('.ql-picker')
    const format = [...(picker?.classList || [])]
      .filter((name) => name.startsWith('ql-') && name !== 'ql-picker')
      .map((name) => name.replace(/^ql-/, '').replace(/-picker$/, ''))
      .find(Boolean)

    const key = `forms.richText.toolbar.${format}`
    if (format && te(key)) {
      label.setAttribute('aria-label', t(key))
    }
  }
}

// Handle editor ready event
/**
 * Quill builds its own editable inside the container, and the container is what
 * carries the id -- so `<label for>` resolved to a plain <div>, which is not a
 * labelable element. Nothing named the editor, nothing said it was required,
 * and nothing connected it to its error. A screen reader met an unnamed editing
 * region and the respondent had to guess what the question was.
 *
 * Everything below goes on `quill.root`, the contenteditable itself, because
 * that is the element assistive technology stops on.
 */
const applyEditorSemantics = (quillInstance) => {
  const root = quillInstance?.root
  if (!root) return

  // What every other rich editor reports itself as, and what this codebase
  // already expects to meet (FormEditorPreview treats it as interactive).
  root.setAttribute('role', 'textbox')
  root.setAttribute('aria-multiline', 'true')

  if (props.label) root.setAttribute('aria-labelledby', labelId.value)
  else root.removeAttribute('aria-labelledby')

  if (props.required) root.setAttribute('aria-required', 'true')
  else root.removeAttribute('aria-required')

  if (ariaInvalid.value) root.setAttribute('aria-invalid', ariaInvalid.value)
  else root.removeAttribute('aria-invalid')

  if (ariaDescribedBy.value) root.setAttribute('aria-describedby', ariaDescribedBy.value)
  else root.removeAttribute('aria-describedby')
}

const quillRoots = new Set()

// The error arrives after the editor is built, and the fullscreen copy is built
// later still, so both have to be revisited whenever the state changes.
watch([ariaInvalid, ariaDescribedBy], () => {
  quillRoots.forEach(instance => applyEditorSemantics(instance))
})

const onEditorReady = (quillInstance) => {
  if (!isQuill.value || !quillInstance) {
    return
  }

  quillRoots.add(quillInstance)
  applyEditorSemantics(quillInstance)

  labelToolbarPickers(quillInstance)

  // If we have a mention module, get its state
  if (props.enableMentions) {
    const mentionModule = quillInstance.getModule('mention')
    if (mentionModule && mentionModule.state) {
      mentionState.value = mentionModule.state
    }
  }

  // Limit the number of characters
  if (props.maxCharLimit && typeof quillInstance.on === 'function') {
    quillInstance.on('text-change', function() {
      if (quillInstance.getLength() > props.maxCharLimit) {
        quillInstance.deleteText(props.maxCharLimit, quillInstance.getLength())
      }
    })
  }
}

const buildQuillOptions = (includeFullscreen = false) => {
  // Build formats array dynamically based on enabled features
  const baseFormats = ['bold', 'color', 'italic', 'link', 'strike', 'underline', 'header', 'list', 'blockquote', 'code', 'code-block', 'table']

  const baseOptions = {
    placeholder: props.placeholder || '',
    theme: 'snow',
    formats: baseFormats,
    modules: {
      toolbar: [
        [{ 'header': 1 }, { 'header': 2 }],
        ['bold', 'italic', 'underline', 'strike'],
        ['link'],
        [{ list: 'ordered' }, { list: 'bullet' }],
        [{ color: [] }],
        ...(props.enableImage ? [['image']] : []),
      ],
      keyboard: {
        bindings: {
          tab: {
            key: 'Tab',
            handler: () => true // Allow Tab to navigate out of editor for accessibility
          }
        }
      },
      ...(props.enableImage ? {
        resize: {
          modules: ['DisplaySize', 'Toolbar', 'Resize', 'Keyboard'],
          keyboardSelect: true,
          tools: ['left', 'center', 'right', 'full']
        }
      } : {})
    }
  }

  const mergedOptions = { 
    ...baseOptions, 
    ...props.editorOptions, 
    modules: { 
      ...baseOptions.modules, 
      ...props.editorOptions.modules 
    } 
  }
  
  // Ensure mention format is always included when mentions are enabled
  // (must be done after merge to not be overwritten by editorOptions.formats)
  if (props.enableMentions) {
    const formats = mergedOptions.formats || baseFormats
    if (!formats.includes('mention')) {
      mergedOptions.formats = [...formats, 'mention']
    }
  }

  // Add fullscreen button to toolbar if enabled and requested
  if (includeFullscreen && props.allowFullscreen) {
    mergedOptions.modules.toolbar.push(['fullscreen'])
    
    // Set up toolbar with handlers
    mergedOptions.modules.toolbar = {
      container: mergedOptions.modules.toolbar,
      handlers: {
        fullscreen: () => {
          openFullscreen()
        }
      }
    }
  }

  // Add image and resize alignment formats if enabled
  if (props.enableImage) {
    const formats = mergedOptions.formats || baseFormats
    const toAdd = ['image', 'resize-inline', 'resize-block'].filter((f) => !formats.includes(f))
    if (toAdd.length) {
      mergedOptions.formats = [...formats, ...toAdd]
    }
  }
  
  // Add mentions module and toolbar button if enabled
  if (props.enableMentions) {
    mergedOptions.modules.mention = true
    
    // Handle toolbar container properly
    const toolbar = mergedOptions.modules.toolbar
    if (toolbar.container) {
      toolbar.container.push(['mention'])
    } else {
      mergedOptions.modules.toolbar.push(['mention'])
    }
  }
  
  return mergedOptions
}

const quillOptions = computed(() => buildQuillOptions(true))
const modalQuillOptions = computed(() => buildQuillOptions(false))

const charCount = computed(() => {
  return compVal.value ? compVal.value.replace(/<[^>]*>/g, '').trim().length : 0
})

const showCharLimit = computed(() => {
  return props.maxCharLimit && props.maxCharLimit > 0
})
</script>

<style lang="scss">
// Transparent theme specific styles
.rich-editor.theme-transparent {
  .ql-editor {
    padding: 12px 0;
  }
}

.rich-editor {
  .ql-container {
    border-bottom: 0px !important;
    border-right: 0px !important;
    border-left: 0px !important;
    font-size: var(--font-size);

    .ql-editor {
      min-height: 100px !important;
    }
  }

  .ql-toolbar {
    border-top: 0px !important;
    border-right: 0px !important;
    border-left: 0px !important;
  border-bottom: 1px solid var(--color-neutral-300);
  :where(.dark) & {
    border-bottom: 1px solid var(--color-neutral-600);
  }
  }

  .ql-header {
    border-radius: var(--radius-md);
  }

  .ql-editor.ql-blank:before {
    color: var(--color-neutral-400);
    font-style: normal;

    :where(.dark) & {
      color: var(--color-neutral-500);
    }
  }

  .ql-snow .ql-toolbar .ql-picker-item.ql-selected,
  .ql-snow .ql-toolbar .ql-picker-item:hover,
  .ql-snow .ql-toolbar .ql-picker-label.ql-active,
  .ql-snow .ql-toolbar .ql-picker-label:hover,
  .ql-snow .ql-toolbar button.ql-active,
  .ql-snow .ql-toolbar button:focus,
  .ql-snow .ql-toolbar button:hover,
  .ql-snow.ql-toolbar .ql-picker-item.ql-selected,
  .ql-snow.ql-toolbar .ql-picker-item:hover,
  .ql-snow.ql-toolbar .ql-picker-label.ql-active,
  .ql-snow.ql-toolbar .ql-picker-label:hover,
  .ql-snow.ql-toolbar button.ql-active,
  .ql-snow.ql-toolbar button:focus,
  .ql-snow.ql-toolbar button:hover {
    color: var(--color-brand-600);
  }
}

.rich-editor[dir='rtl'] {
  .ql-editor {
    direction: rtl;
    text-align: right;
  }

  .ql-editor.ql-blank:before {
    direction: rtl;
    text-align: right;
  }
}

.ql-mention {
  padding-top: 0px !important;
}
.ql-mention::after {
  content: '@';
  font-size: 16px;
}


.rich-editor, .mention-input {
  span[mention] {
    position: relative;
    display: inline-flex;
    align-items: center;
    vertical-align: baseline;
    margin-inline: 0.125rem;
    border: 1px solid var(--color-brand-200);
    border-radius: var(--radius-md);
    background: var(--color-brand-100);
    padding: 0.125rem 0.25rem;
    color: var(--color-brand-700);
    font-size: var(--text-sm);
    line-height: var(--leading-tight);
    max-width: 200px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

/* Fullscreen editor styles */
.rich-editor.h-full .ql-container {
  height: calc(100% - 42px) !important; /* Subtract toolbar height */
}

.rich-editor.h-full .ql-editor {
  height: 100% !important;
  min-height: 100% !important;
}
</style>
