<template>
  <InputWrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <div
      class="relative"
      :dir="sideDir"
    >
      <div
        ref="editableDiv"
        :contenteditable="!disabled"
        :dir="resolvedDir"
        class="mention-input"
        :style="[inputStyle, mentionButtonWidth ? { paddingInlineEnd: `${mentionButtonWidth + 12}px` } : {}]"
        :class="ui.input({ class: props.ui?.slots?.input ?? labelledButtonPadding })"
        :placeholder="placeholder"
        @input="onInput"
        @keydown="recipientChipHandlers?.onKeydown"
        @paste="recipientChipHandlers?.onPaste"
        @blur="recipientChipHandlers?.onBlur"
        @click="recipientChipHandlers?.onClick"
        @mousedown="recipientChipHandlers?.onMousedown"
      />
      <!--
        `disableMention` means "offer the upgrade instead of the picker", so the
        popover must not render either — its trigger is the same button, and
        Reka merges its own open handler onto it, which opened both at once.
      -->
      <MentionDropdown
        v-if="!disabled && !disableMention"
        :mention-state="mentionState"
        :mentions="mentions"
        :date-parts="dateParts"
        :disabled="disabled"
      >
        <UButton
          ref="mentionButton"
          type="button"
          color="neutral"
          variant="outline"
          class="absolute end-1 top-1/2 transform -translate-y-1/2"
          :class="{ 'p-1 px-2': !mentionButtonLabel }"
          icon="i-heroicons-at-symbol-16-solid"
          :aria-label="mentionButtonAriaLabel"
          @mousedown.prevent
          @click="openMentionDropdown"
        >
          <span v-if="mentionButtonLabel">{{ mentionButtonLabel }}</span>
        </UButton>
      </MentionDropdown>
      <UButton
        ref="mentionButton"
        v-else
        :disabled="disabled"
        type="button"
        color="neutral"
        variant="soft"
        class="absolute end-1 top-1/2 transform -translate-y-1/2"
        :class="{ 'p-1 px-2': !mentionButtonLabel }"
        icon="i-heroicons-at-symbol-16-solid"
        :aria-label="mentionButtonAriaLabel"
        @mousedown.prevent
        @click="openMentionDropdown"
      >
        <span v-if="mentionButtonLabel">{{ mentionButtonLabel }}</span>
        <ProTag
          v-if="disableMention && upgradeScenario"
          :scenario="upgradeScenario"
          :allowed="false"
          :interactive="false"
        />
      </UButton>
    </div>

    <div
      v-if="recipientChips"
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ recipientChipHandlers?.status.value }}
    </div>

    <template
      v-if="$slots.help"
      #help
    >
      <slot name="help" />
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
import { ref, onMounted, watch, reactive } from 'vue'
import { inputProps, useFormInput } from '../useFormInput.js'
import MentionDropdown from './components/MentionDropdown.vue'
import { mentionInputTheme } from '~/lib/forms/themes/mention-input.theme.js'
import { needsMentionLineBreak } from '~/lib/forms/mention-line-break'
import { useFormDirection } from '~/composables/useFormDirection'
import { fieldDir } from '~/lib/bidi.js'
import { useRecipientChips } from '~/composables/components/useRecipientChips'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { minimumFamilyForScenario } from '~/lib/plan/feature-gates'
import { resolveElement } from '~/lib/resolveElement'
import { useElementSize } from '@vueuse/core'
import ProTag from '~/components/app/ProTag.vue'

const props = defineProps({
  ...inputProps,
  mentions: { type: Array, default: () => [] },
  disableMention: { type: Boolean, default: false },
  mentionButtonLabel: { type: String, default: null },
  // For list-style inputs (email recipients): put each inserted mention on its
  // own line so it never merges with the address next to it.
  separateMentions: { type: Boolean, default: false },
  // For recipient inputs: commit each typed address into a chip, the way every
  // multi-value email field does, so the owner can see it was understood — and
  // see when it was not.
  recipientChips: { type: Boolean, default: false },
  // For inputs whose result is a folder name: let a date be inserted as just
  // its year or just its month. A full date is right in an email subject and
  // wrong in a folder, where it makes one folder per day.
  dateParts: { type: Boolean, default: false },
  // Said by the caller, which is the only place that knows which feature is
  // being sold and at which tier.
  upgradeTitle: { type: String, default: null },
  upgradeDescription: { type: String, default: null },
  upgradeScenario: { type: String, default: null },
  // `ltr` for content that is left to right by definition: a URL, an email
  // address, a recipient list, an amount. Otherwise see `resolvedDir`.
  dir: { type: String, default: null },
})

/**
 * The mention button is absolutely positioned over the trailing edge of the
 * field, and the theme reserves 3rem for it — enough for the icon alone. Given
 * a label it grows to roughly three times that and sits on top of the first
 * line of text. Callers used to compensate by hand, which the one that forgot
 * demonstrated is not a workable rule.
 */
const labelledButtonPadding = computed(() => (props.mentionButtonLabel ? 'pe-32' : undefined))
const mentionButton = ref(null)
// `UButton`'s root is a Fragment, so its `$el` is the fragment's Text anchor
// rather than the button. Handing that straight to `useElementSize` made
// `ResizeObserver.observe()` throw "parameter 1 is not of type 'Element'".
const { width: mentionButtonWidth } = useElementSize(computed(() => resolveElement(mentionButton.value)))

const emit = defineEmits(['update:modelValue'])
const { direction } = useFormDirection()

const { compVal, inputStyle, inputWrapperProps, ui } = useFormInput(props, { emit }, {
  variants: mentionInputTheme
})
// What the owner typed decides the direction once there is some; an inserted
// field is a Hebrew field name, not part of the sentence, so it does not count.
const typedText = computed(() => String(compVal.value ?? '')
  .replace(/<span\b[^>]*\bmention\b[^>]*>[\s\S]*?<\/span>/gi, ' ')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' '))
const resolvedDir = computed(() => props.dir || fieldDir(typedText.value) || direction.value)
// The field-picker button sits at the wrapper's end and the text keeps clear of
// it by its own inline end, so the wrapper takes the text's concrete side.
const sideDir = computed(() => (resolvedDir.value === 'auto' ? 'ltr' : resolvedDir.value))
const editableDiv = ref(null)
const savedRange = ref(null)
const { t } = useI18n()
const { openSubscriptionModal } = useAppModals()
const mentionButtonAriaLabel = computed(() => {
  const label = props.mentionButtonLabel || t('forms.mention_input.add_field')
  return props.disableMention && props.upgradeScenario
    ? t('plan_limits.feature_pricing_label', {
      feature: label,
      plan: t(`plan_limits.plan_labels.${minimumFamilyForScenario(props.upgradeScenario)}`),
    })
    : label
})

const recipientChipHandlers = props.recipientChips
  ? useRecipientChips({
      editable: editableDiv,
      sync: () => updateCompVal(),
      enabled: () => !props.disabled,
    })
  : null

// Create a reactive state object for the mention dropdown
const mentionState = reactive({
  open: false,
  onInsert: (mention) => {
    insertMention(mention)
    mentionState.open = false
  },
  onCancel: () => {
    mentionState.open = false
    restoreSelection()
  },
})

const createMentionSpan = (mention) => {
  const mentionSpan = document.createElement('span')
  mentionSpan.setAttribute('mention', 'true')
  mentionSpan.setAttribute('mention-field-id', mention.field.id)
  mentionSpan.setAttribute('mention-field-name', mention.field.name)
  mentionSpan.setAttribute('mention-fallback', mention.fallback || '')

  // Absent unless the author chose one, so every template written before this
  // existed keeps rendering the way it always did.
  if (mention.datePart) {
    mentionSpan.setAttribute('mention-date-part', mention.datePart)
  }
  mentionSpan.setAttribute('contenteditable', 'false')
  mentionSpan.setAttribute('class', 'mention-item')
  mentionSpan.textContent = mention.field.name.length > 25 ? `${mention.field.name.slice(0, 25)}...` : mention.field.name
  return mentionSpan
}

const insertMention = (mention) => {
  const mentionSpan = createMentionSpan(mention)

  restoreSelection()

  // A half-typed address next to the mention button would otherwise be left
  // loose, with the mention dropped in beside it.
  recipientChipHandlers?.commitPendingToken()

  const range = window.getSelection().getRangeAt(0)

  if (props.separateMentions && needsLineBreakBeforeMention(range)) {
    const lineBreak = document.createElement('br')
    range.insertNode(lineBreak)
    range.setStartAfter(lineBreak)
    range.collapse(true)
  }

  // Insert the mention span
  range.insertNode(mentionSpan)
  
  // Move the cursor after the inserted mention
  range.setStartAfter(mentionSpan)
  range.collapse(true)

  // Apply the new selection
  const selection = window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)

  // Ensure the editableDiv is focused
  editableDiv.value.focus()

  updateCompVal()
}

const needsLineBreakBeforeMention = (range) => {
  if (!editableDiv.value) return false

  try {
    const probe = range.cloneRange()
    probe.setStart(editableDiv.value, 0)
    const holder = document.createElement('div')
    holder.appendChild(probe.cloneContents())

    return needsMentionLineBreak(holder.innerHTML)
  } catch {
    return false
  }
}

const openMentionDropdown = () => {
  if (props.disabled) return
  if (props.disableMention) {
    // The generic copy named Pro and called this "mentions" — a tier that does
    // not grant either caller's feature, and a word that appears nowhere on the
    // screen. Each caller says what its own field does and what unlocks it.
    const copy = {
      modal_title: props.upgradeTitle || t('dashboard.sidebar.upgrade_modal_title'),
      modal_description: props.upgradeDescription || t('forms.mention_input.upgrade_description')
    }
    if (props.upgradeScenario) {
      return openPlanLimitUpgrade({
        type: 'plan_limit',
        code: props.upgradeScenario,
      }, copy)
    }
    return openSubscriptionModal(copy)
  }

  saveSelection()
  if (!savedRange.value) {
    // If no previous selection, move cursor to the end
    const range = document.createRange()
    range.selectNodeContents(editableDiv.value)
    range.collapse(false)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    savedRange.value = range
  }
  mentionState.open = true
}

const saveSelection = () => {
  const selection = window.getSelection()
  if (selection.rangeCount > 0) {
    savedRange.value = selection.getRangeAt(0)
  }
}

const restoreSelection = () => {
  if (savedRange.value) {
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(savedRange.value)
    editableDiv.value.focus()
  }
}

const getPlainText = (html) => {
  if (!html) return ''
  // Create a temporary div to parse HTML
  const temp = document.createElement('div')
  temp.innerHTML = html
  // Get text content and trim
  return temp.textContent.trim()
}

const updateCompVal = () => {
  const html = editableDiv.value.innerHTML
  const plainText = getPlainText(html)
  
  // If plain text is empty, store empty string; otherwise store HTML
  compVal.value = plainText ? html : ''
}

const onInput = () => {
  updateCompVal()
}

const setEditableHtml = (value) => {
  const html = recipientChipHandlers ? recipientChipHandlers.chipify(value) : value
  if (editableDiv.value.innerHTML === html) return

  editableDiv.value.innerHTML = html
  // A value saved before chips existed comes back chipped, so what is stored
  // matches what is on screen from the first render.
  if (html !== value) updateCompVal()
}

onMounted(() => {
  if (compVal.value) {
    setEditableHtml(compVal.value)
  }
})

watch(compVal, (newVal) => {
  if (editableDiv.value && editableDiv.value.innerHTML !== newVal) {
    setEditableHtml(newVal ?? '')
  }
})

defineExpose({
  editableDiv,
  compVal,
  mentionState,
  openMentionDropdown,
  onInput,
  recipientChipHandlers,
})
</script>

<style scoped>
.mention-input {
  min-height: 1.5rem;
  white-space: pre-wrap;
  word-break: break-word;
}

.mention-input:empty::before {
  content: attr(placeholder);
  color: #9ca3af;
}
</style>
