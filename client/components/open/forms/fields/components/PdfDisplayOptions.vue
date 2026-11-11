<template>
  <!--
    A niche section on most fields, so in web preview it folds away by default
    and says nothing until asked. When the author is looking at the PDF preview
    these are the settings they came for, so it opens and stays open.
  -->
  <FieldSettingsGroup
    :id="primary ? 'pdf-display-primary' : 'pdf-display'"
    icon="i-heroicons-document-text"
    :title="$t('editor.field_options.pdf_display.title')"
    :collapsible="!primary"
    :default-open="primary"
    :badge="badge"
  >

    <UAlert
      v-if="isIncompatible"
      icon="i-heroicons-information-circle"
      color="warning"
      variant="subtle"
      :title="$t('editor.field_options.pdf_display.incompatible_title')"
      :description="$t('editor.field_options.pdf_display.incompatible_description', { type: incompatibleTypeLabel })"
    />

    <UAlert
      v-if="isFileUpload"
      icon="i-heroicons-photo"
      color="neutral"
      variant="subtle"
      :description="$t('editor.field_options.pdf_display.files_note')"
    />

    <UAlert
      v-if="isRunningNumber && displayMode !== 'web_only'"
      icon="i-heroicons-hashtag"
      color="neutral"
      variant="subtle"
      data-testid="pdf-display-running-number-note"
      :description="$t('editor.field_options.pdf_display.running_number_note')"
    />

    <flat-select-input
      v-if="!isIncompatible"
      v-model="displayMode"
      name="pdf_display_mode"
      :options="displayModeOptions"
      :label="$t('editor.field_options.pdf_display.mode_label')"
      :help="$t('editor.field_options.pdf_display.mode_help')"
    />

    <OptionSelectorInput
      v-if="!isIncompatible"
      v-model="pdfWidth"
      name="pdf_width"
      :label="$t('editor.field_options.pdf_display.field_width')"
      seamless
      :options="[
        { name: 'full', label: $t('editor.field_options.width_full') },
        { name: '3/4', label: '3/4' },
        { name: '2/3', label: '2/3' },
        { name: '1/2', label: '1/2' },
        { name: '1/3', label: '1/3' },
        { name: '1/4', label: '1/4' },
      ]"
      :multiple="false"
      :columns="6"
    />
  </FieldSettingsGroup>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import FieldSettingsGroup from './FieldSettingsGroup.vue'
import { isPdfIncompatibleField } from '~/lib/forms/pdf/PdfDocumentModel.js'
import { isRunningNumberField } from '~/lib/forms/auto-number.js'

const { t } = useI18n()

const props = defineProps({
  field: {
    type: Object,
    required: true,
  },
  /** Rendered at the top of the panel because the author is in PDF preview. */
  primary: {
    type: Boolean,
    default: false,
  },
})

/**
 * Some field types can't render meaningfully on a printed PDF (file
 * uploads, payment cells, embedded video). In those cases the PDF
 * pipeline force-excludes the field; the editor surfaces an alert here
 * so authors understand why the field won't appear in the PDF and
 * doesn't need to (or can) configure it.
 */
const isIncompatible = computed(() => isPdfIncompatibleField(props.field?.type))

// Uploads print only once they carry a value: a blank printable form has
// nothing to draw, a submission copy embeds the photos. Worth saying out
// loud, because the panel otherwise looks identical to every other field.
const isFileUpload = computed(() => props.field?.type === 'files')

// A running number is hidden in the web form only because the server writes
// it; the PDF prints it all the same unless this panel says "רק בטופס".
const isRunningNumber = computed(() => isRunningNumberField(props.field))

/**
 * Marks the group when the field departs from "prints exactly like the web
 * form", so a collapsed section still says that something is set inside it.
 */
const badge = computed(() => {
  if (isIncompatible.value) return null
  const count = [
    Boolean(props.field?.pdf_display_mode),
    Boolean(props.field?.pdf_width),
  ].filter(Boolean).length
  return count || null
})

const incompatibleTypeLabel = computed(() => {
  const type = props.field?.type
  switch (type) {
    case 'payment': return t('editor.field_options.pdf_display.type_payment')
    case 'nf-video': return t('editor.field_options.pdf_display.type_video')
    case 'nf-audio': return t('editor.field_options.pdf_display.type_audio')
    default: return type || ''
  }
})

/**
 * Per-field PDF display mode.
 *
 * - `both` (default): the field renders in both the web form and the PDF.
 * - `web_only`: the field is captured/displayed in the web form but the
 *   PDF export skips it (useful for inputs whose printed value adds no
 *   signal, e.g. interactive UI helpers).
 * - `pdf_only`: the field is rendered only in the PDF (e.g. printed
 *   signature lines, mailing instructions) and never asked of the web
 *   respondent.
 */
const displayModeOptions = computed(() => {
  const options = [
    { value: 'both', name: t('editor.field_options.pdf_display.mode_both') },
    { value: 'web_only', name: t('editor.field_options.pdf_display.mode_web_only') },
  ]
  // `pdf_only` hides the field from the web form, and nobody can attach a file
  // to a sheet of paper — so on an upload it would produce a field that is
  // asked for nowhere and printed nowhere. Don't offer the choice.
  if (!isFileUpload.value) {
    options.push({ value: 'pdf_only', name: t('editor.field_options.pdf_display.mode_pdf_only') })
  }
  return options
})

const displayMode = computed({
  get() {
    const value = props.field?.pdf_display_mode
    if (value === 'web_only') return value
    // A field that was set to `pdf_only` before being switched to an upload
    // has no option to select; show it as the default rather than blank.
    if (value === 'pdf_only') return isFileUpload.value ? 'both' : value
    return 'both'
  },
  set(value) {
    if (!props.field) return
    // Default mode ('both') is the implicit behavior, so we drop the key
    // entirely to keep saved payloads compact and to avoid mutating older
    // forms with no-op fields. Only persist when the author opts into a
    // non-default mode.
    if (value === 'both' || !value) {
      if ('pdf_display_mode' in props.field) {
        delete props.field.pdf_display_mode
      }
    } else {
      props.field.pdf_display_mode = value
    }
  },
})

/**
 * PDF-specific block width. When unset, the PDF render falls back to the
 * web `field.width`. Same enum (`full | 1/2 | 1/3 | 2/3 | 1/4 | 3/4`).
 * Setter drops the key when the author picks a value that already matches
 * the inherited web width — keeps payloads minimal and avoids drift.
 */
const pdfWidth = computed({
  get() {
    const value = props.field?.pdf_width
    if (typeof value === 'string' && value !== '') return value
    return props.field?.width || 'full'
  },
  set(value) {
    if (!props.field) return
    const next = value || 'full'
    const inheritedWeb = props.field.width || 'full'
    if (next === inheritedWeb) {
      if ('pdf_width' in props.field) {
        delete props.field.pdf_width
      }
    } else {
      props.field.pdf_width = next
    }
  },
})
</script>
