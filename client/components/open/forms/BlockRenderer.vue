<template>
  <ClientOnlyWrapper v-if="block && hasComponent" :client-only="clientOnlyVal" :key="'dyn-' + (block?.id || 'dyn')">
    <Suspense>
      <component
        :is="componentVal"
        v-bind="boundProps"
        @input-filled="$emit('input-filled', { blockId: block?.id })"
      />
      <template #fallback>
        <USkeleton class="w-full h-16 my-1.5" />
      </template>
    </Suspense>
    <RememberedFieldControl :field="block" :memory="formManager.rememberedFields" />
    <IsraeliIdHint
      v-if="isIdField"
      :field-id="block.id"
      :value="dataForm?.[block.id]"
    />
    <template #fallback>
      <USkeleton class="w-full h-16 my-1.5" />
    </template>
  </ClientOnlyWrapper>
  <div v-else-if="block" :key="'static-' + (block?.id || 'static')">
    <div
      v-if="block.type === 'nf-text' && block.content"
      :id="block.id"
      :key="'text-' + block.id"
      class="nf-text w-full my-1.5 break-words whitespace-break-spaces"
      :class="[getFieldAlignClasses(block)]"
    >
      <TextBlock
        :content="block.content"
        :form="form"
        :form-data="displayData"
        :mentions-allowed="true"
        :media="shouldInjectBetweenMedia ? block.image : null"
      />
    </div>
    <div
      v-else-if="recipientOnly"
      :id="block.id"
      :key="'recipient-only-' + block.id"
      class="w-full my-1.5"
      :data-testid="`prefill-recipient-only-${recipientOnly}`"
    >
      <p
        v-if="!block.hide_field_name"
        class="text-sm font-medium text-neutral-700 dark:text-neutral-200"
      >
        {{ block.name }}
      </p>
      <p
        class="mt-1 flex items-start gap-2 border border-dashed border-neutral-300 bg-white/70 px-3 py-2.5 text-sm text-neutral-600 dark:border-neutral-600 dark:bg-neutral-800/60 dark:text-neutral-300"
        :class="roundedClass"
      >
        <UIcon
          :name="recipientOnlyIcon"
          class="mt-0.5 size-4 shrink-0 text-neutral-400"
          aria-hidden="true"
        />
        <span>{{ t(`forms.share.url_prefill.left_for_recipient.${recipientOnly}`) }}</span>
      </p>
    </div>
    <div
      v-else-if="block.type === 'nf-code' && block.content && canRenderCustomCode"
      :id="block.id"
      :key="'code-' + block.id"
      class="nf-code w-full px-2 my-1.5"
      v-html="block.content"
    />
    <div
      v-else-if="block.type === 'nf-code' && block.content && showInertCodePreview"
      :id="block.id"
      :key="'code-preview-' + block.id"
      data-testid="nf-code-inert-preview"
      class="w-full px-2 my-1.5"
    >
      <div class="rounded-lg border border-dashed border-ink-300 bg-ink-50 p-3 text-sm text-ink-700">
        <p class="flex items-start gap-1.5">
          <UIcon
            name="i-heroicons-code-bracket"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <span>{{ t('forms.code_block.runs_on_own_domain') }}</span>
        </p>
        <pre
          dir="ltr"
          class="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-xs text-ink-600"
        >{{ block.content }}</pre>
      </div>
    </div>
    <div
      v-else-if="block.type === 'nf-divider'"
      :id="block.id"
      :key="'divider-' + block.id"
      class="border-b my-4 w-full mx-2"
    />
    <div
      v-else-if="block.type === 'computed'"
      :id="block.id"
      :key="'computed-' + block.id"
      class="nf-computed w-full my-1.5 px-2"
      :class="[getFieldAlignClasses(block)]"
    >
      <!--
        The status line below carries the name for assistive tech, so this
        visible copy is hidden from it rather than read twice.
      -->
      <div
        v-if="!block.hide_field_name"
        class="text-sm text-neutral-500 dark:text-neutral-400"
        :class="{ 'uppercase': form.uppercase_labels == 1 || form.uppercase_labels == true }"
        aria-hidden="true"
      >
        {{ block.name }}
      </div>
      <!--
        The value line keeps its height whether or not a value has resolved, so
        a duration appearing mid-fill never pushes the rest of the form down.

        The name sits inside the atomic status region so an update is announced
        as "name value". A bare "18" says nothing about which of several
        read-outs changed. A visually hidden name stays named, as an input with
        a hidden label does. The space after the name is part of the
        interpolation: the compiler drops a whitespace-only last child, which
        ran the name into the value ("סה״כ ניקוד18").
      -->
      <p
        class="text-lg font-medium leading-7 min-h-7 text-neutral-900 dark:text-neutral-100"
        :class="{ 'text-neutral-500 dark:text-neutral-400 text-base font-normal': computedDisplay.isNegative || !computedDisplay.text }"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      ><span class="sr-only">{{ `${block.name} ` }}</span><span
        class="nf-computed-value"
        :dir="computedDisplay.dir || undefined"
      >{{ computedDisplay.text }}</span><span
        v-if="!computedDisplay.text"
        class="sr-only"
      >{{ $t('forms.computed_pending') }}</span></p>
      <p
        v-if="block.help && block.help_position !== 'above_input'"
        class="text-neutral-500 dark:text-neutral-400 text-xs mt-0.5"
        v-html="block.help"
      />
    </div>
    <CardcomPaymentSummary
      v-else-if="block.type === 'payment' && isProviderPaymentBlock(block)"
      :key="'payment-' + block.id"
      :block="block"
      :form="form"
      :answers="paymentAnswers"
      :is-admin-preview="isAdminPreview"
      :rounded-class="roundedClass"
      :class="[getFieldAlignClasses(block)]"
    />
    <div
      v-else-if="block.type === 'nf-image' && (isAdminPreview || (!isAdminPreview && block.image_block))"
      :id="block.id"
      :key="'image-' + block.id"
      class="my-4 w-full"
      :class="[getFieldAlignClasses(block)]"
      @dblclick="editFieldOptions"
    >
      <div
        v-if="!block.image_block"
        class="p-4 border border-dashed text-center"
      >
        <a
          href="#"
          class="text-brand-700 dark:text-brand-200"
          @click.prevent="editFieldOptions"
        >{{ $t('forms.block_image_help') }}</a>
      </div>
      <img
        v-else
        :alt="block.name"
        :src="block.image_block"
        class="max-w-full inline-block"
        :class="roundedClass"
      >
    </div>
    <div
      v-else-if="block.type === 'nf-video' && (isAdminPreview || (!isAdminPreview && block.video_block))"
      :id="block.id"
      :key="'video-' + block.id"
      class="my-4 w-full"
      :class="[getFieldAlignClasses(block)]"
      @dblclick="editFieldOptions"
    >
      <div
        v-if="!block.video_block"
        class="p-4 border border-dashed text-center"
      >
        <a
          href="#"
          class="text-brand-700 dark:text-brand-200"
          @click.prevent="editFieldOptions"
        >{{ $t('forms.block_video_help') }}</a>
      </div>
      <LazyEmbedMedia
        v-else
        :src="block.video_block"
        :is-dark="darkMode"
      />
    </div>
    <div
      v-else-if="block.type === 'nf-audio' && (isAdminPreview || (!isAdminPreview && block.audio_block))"
      :id="block.id"
      :key="'audio-' + block.id"
      class="my-4 w-full"
      :class="[getFieldAlignClasses(block)]"
      @dblclick="editFieldOptions"
    >
      <div
        v-if="!block.audio_block"
        class="p-4 border border-dashed text-center"
      >
        <a
          href="#"
          class="text-brand-700 dark:text-brand-200"
          @click.prevent="editFieldOptions"
        >{{ $t('forms.block_audio_help') }}</a>
      </div>
      <LazyEmbedMedia
        v-else
        :src="block.audio_block"
        :force-audio="true"
        :is-dark="darkMode"
      />
    </div>
  </div>
</template>

<script setup>
import ClientOnlyWrapper from '~/components/global/ClientOnlyWrapper.vue'
import { useComponentRegistry } from '~/composables/components/useComponentRegistry'
import TextBlock from '~/components/forms/core/TextBlock.vue'
import RememberedFieldControl from './components/RememberedFieldControl.vue'
import IsraeliIdHint from './components/IsraeliIdHint.vue'
import { ownerScriptsAllowed, shuffleArray } from '~/lib/utils.js'
import { useParseMention } from '@/composables/components/useParseMention'
import { workspaceHasPlanFeature } from '~/lib/plan/feature-gates'
import { minimumFamilyForScenario } from '~/lib/plan/feature-gates.js'
import { formRefusesUploads, uploadUnavailableFor } from '~/lib/forms/upload-availability.js'
import { signatureStampMode } from '~/lib/forms/signature-stamp.js'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { resolveFormDirection, resolveFormLanguage } from '~/lib/forms/form-language.js'
import { provideFormDirection } from '~/composables/useFormDirection'
import { resolveBlockAlignClass } from '~/lib/forms/blockAlignment.js'
import { shouldSkipCustomSurfaceCode } from '~/lib/signing/evidence.js'
import { isProviderPaymentBlock } from '~/lib/forms/payments/resolvePaymentAmount.js'
import { recipientOnlyKind } from '~/lib/forms/prefill-link.js'
import { isIsraeliIdField } from '~/lib/forms/israeli-id-field.js'
import {
  mapSelectOptionsForRenderer,
  resolveSelectOptionPresentation,
  shouldUseInputMask,
} from '~/lib/forms/upstream-v2-field-gates.js'
import {
  availableOptionNames,
  hasOptionConditions,
  prunedAnswer,
} from '~/lib/forms/select-option-conditions.js'
import {
  DISPLAY_STYLE_TEXT,
  isTimeDifferenceField,
  resolveComputedDisplay,
  resolveComputedDisplayStyle,
} from '~/lib/forms/computed/timeDifference.js'

const props = defineProps({
  block: { type: Object, required: false, default: null },
  formManager: { type: Object, required: true }
})

// Loaded only by a form that takes a payment through a provider.
const CardcomPaymentSummary = defineAsyncComponent(() => import('./payments/CardcomPaymentSummary.vue'))

const workingFormStore = useWorkingFormStore()

const form = computed(() => props.formManager?.config?.value || {})
const dataForm = computed(() => props.formManager?.form || {})
// Form data merged with live computed values, so mentions and read-outs
// resolve a duration while the respondent is still filling the form.
const displayData = computed(() => props.formManager?.displayData?.value || props.formManager?.form || {})
// The raw answers, as the server will read them: the payment resolver works out
// computed values itself, the way the server recomputes them on submit.
const paymentAnswers = computed(() => {
  const data = dataForm.value
  return typeof data?.data === 'function' ? data.data() : (data || {})
})
const darkMode = computed(() => props.formManager?.darkMode?.value || false)
const strategy = computed(() => props.formManager?.strategy?.value || {})
const isAdminPreview = computed(() => strategy.value?.admin?.showAdminControls || false)

function hasAttachedFiles(value) {
  return Array.isArray(value) ? value.some(Boolean) : !!value
}

// The `nf-code` block is the owner's own HTML, so it renders (v-html) only
// where the owner's scripts may run: the page served on the form's custom
// domain, or a self-hosted instance that allows custom code. That is the same
// page-host check as the form's custom code, never the domain saved on the
// form. Elsewhere, the editor's preview shows the code as text and the public
// form shows nothing. A protected evidence page never renders it: the signer
// must see only the content that is sealed.
// Decided after mount, from the page's own host, so the server render and
// hydration agree.
const ownerScriptsRun = ref(false)
onMounted(() => { ownerScriptsRun.value = ownerScriptsAllowed() })
const canRenderCustomCode = computed(() => (
  !shouldSkipCustomSurfaceCode(form.value) && ownerScriptsRun.value
))
const showInertCodePreview = computed(() => isAdminPreview.value && !shouldSkipCustomSurfaceCode(form.value))

const inputMasksEnabled = useFeatureFlag('upstream_v2.input_masks', false)
const selectOptionImagesEnabled = useFeatureFlag('upstream_v2.select_option_images', false)
const formDirection = computed(() => resolveFormDirection(form.value))
const formLanguage = computed(() => resolveFormLanguage(form.value))
// Every field follows the form's own direction, not the app's: an English form
// previewed in the Hebrew editor or a template gallery is left to right.
// Without a form there is nothing to infer from, so the app's direction holds.
provideFormDirection(computed(() => (props.formManager?.config?.value ? formDirection.value : null)))
const { t } = useI18n()

// A text field that asks for an Israeli ID gets a gentle note on a bad check digit.
const isIdField = computed(() => isIsraeliIdField(props.block))

// Use centralized fieldState from manager
const fieldState = computed(() => props.formManager?.fieldState)

const { getFormComponent } = useComponentRegistry()

// Preparing a prefilled link: what only the recipient can give stays theirs.
const recipientOnly = computed(() => (
  strategy.value?.display?.leaveRecipientOnlyFields ? recipientOnlyKind(props.block) : null
))
const recipientOnlyIcon = computed(() => ({
  signature: 'i-heroicons-pencil',
  files: 'i-heroicons-paper-clip',
  payment: 'i-heroicons-credit-card',
}[recipientOnly.value] || 'i-heroicons-user'))

const componentInfo = computed(() => {
  const field = props.block
  if (!field || !field.type) return null
  if (recipientOnly.value) return null
  // A `text`-styled computed field is a read-out, not an input: it renders in
  // the static branch below. A disabled, greyed-out box reads as "broken".
  if (field.type === 'computed' && resolveComputedDisplayStyle(field) === DISPLAY_STYLE_TEXT) return null
  // A provider payment has nothing to answer here: it is a summary of what is
  // owed, and the card is entered on the provider's page after the submit.
  if (isProviderPaymentBlock(field)) return null
  let componentName
  if (field.type === 'text' && field.multi_lines) componentName = 'TextAreaInput'
  else if (shouldUseInputMask({ enabled: inputMasksEnabled, field })) componentName = 'MaskInput'
  else if (field.type === 'url' && field.file_upload) componentName = 'FileInput'
  // In focused mode, use FocusedSelectorInput by default unless explicitly disabled
  else if (['select','multi_select'].includes(field.type) && form.value.presentation_style === 'focused' && field.use_focused_selector !== false) componentName = 'FocusedSelectorInput'
  else if (['select','multi_select'].includes(field.type) && field.without_dropdown) componentName = 'FlatSelectInput'
  // In focused mode, use FocusedToggleInput by default unless explicitly disabled
  else if (field.type === 'checkbox' && form.value.presentation_style === 'focused' && field.use_focused_toggle !== false) componentName = 'FocusedToggleInput'
  else if (field.type === 'checkbox' && field.use_toggle_switch) componentName = 'ToggleSwitchInput'
  else if (field.type === 'signature') componentName = 'SignatureInput'
  else if (field.type === 'phone_number' && !field.use_simple_text_input) componentName = 'PhoneInput'
  else {
    componentName = {
      text: 'TextInput',
      rich_text: 'RichTextAreaInput',
      number: 'TextInput',
      computed: 'TextInput',
      rating: 'RatingInput',
      scale: 'ScaleInput',
      slider: 'SliderInput',
      select: 'SelectInput',
      multi_select: 'SelectInput',
      date: 'DateInput',
      files: 'FileInput',
      checkbox: 'CheckboxInput',
      url: 'TextInput',
      email: 'TextInput',
      phone_number: 'TextInput',
      matrix: 'MatrixInput',
      repeater: 'RepeaterInput',
      barcode: 'BarcodeInput',
      payment: 'PaymentInput',
      code: 'CodeInput'
    }[field.type]
  }
  return getFormComponent(componentName)
})

const componentVal = computed(() => {
  const val = componentInfo.value
  if (!val) return null
  // Registry may return a string/async component directly OR an object { component, clientOnly }
  if (typeof val === 'string' || typeof val === 'function') return val
  if (typeof val === 'object' && val) {
    return val.component || val // if it already is a component
  }
  return null
})

const clientOnlyVal = computed(() => {
  const val = componentInfo.value
  if (val && typeof val === 'object' && 'clientOnly' in val) return !!val.clientOnly
  return false
})

const hasComponent = computed(() => !!componentVal.value)

const computedRawValue = computed(() => {
  const field = props.block
  if (!field?.id) return null
  return displayData.value?.[field.id] ?? null
})

const computedDisplay = computed(() =>
  resolveComputedDisplay(props.block, computedRawValue.value, { locale: formLanguage.value })
)

function getFieldAlignClasses(field) {
  return resolveBlockAlignClass(field, formDirection.value)
}

const shouldInjectBetweenMedia = computed(() => (
  props.block?.image &&
  props.block.image.url &&
  props.block.image.layout === 'between' &&
  form.value?.presentation_style === 'focused' &&
  !(strategy.value?.display?.forceClassicPresentation === true)
)) 

const roundedClass = computed(() => {
  const radius = form.value?.border_radius || 'small'
  const map = {
    none: 'rounded-none',
    small: 'rounded-lg',
    full: 'rounded-[20px]'
  }
  return map[radius] || 'rounded-lg'
})

// Recompute select options when localized field data changes.
const selectOptions = computed(() => {
  const field = props.block
  if (!field || !['select', 'multi_select'].includes(field.type)) return null

  let options = mapSelectOptionsForRenderer({ enabled: selectOptionImagesEnabled, field })

  // Filtered after mapping rather than before: the mapper is what decides an
  // option's rendered value, and matching on that value is what keeps this
  // aligned with the answer a submission actually stores.
  if (hasOptionConditions(field)) {
    const available = availableOptionNames(field, displayData.value)
    options = options.filter(option => available.has(option.value))

    // Ordered by a rank drawn once, not reshuffled. Availability recomputes on
    // every keystroke in a field an option depends on, and reshuffling there
    // would rearrange the list under the respondent's cursor while they read
    // it. Drawing the rank per option name keeps the surviving options in a
    // stable order as others come and go.
    return field.shuffle_options
      ? [...options].sort((a, b) => shuffleRank(a.value) - shuffleRank(b.value))
      : options
  }

  return field.shuffle_options && options.length > 1 ? shuffleArray(options) : options
})

/**
 * A stable random order for one respondent, one field, one session.
 */
const shuffleRanks = new Map()
function shuffleRank(value) {
  if (!shuffleRanks.has(value)) shuffleRanks.set(value, Math.random())

  return shuffleRanks.get(value)
}

/**
 * Drop an answer whose option has gone out of scope.
 *
 * Without this, changing an earlier answer leaves the dependent field holding a
 * choice that is no longer on the list: invisible to the respondent, still in
 * the payload, and rejected by the server with an error pointing at a field
 * that looks empty on screen.
 *
 * Watches the *answers* rather than the rendered list, because that list is
 * reshuffled on every redraw for a field with `shuffle_options` and would fire
 * this continuously.
 */
watch(
  () => {
    const field = props.block

    if (!field || !['select', 'multi_select'].includes(field.type)) return null
    if (!hasOptionConditions(field)) return null

    const current = dataForm.value?.[field.id]
    const pruned = prunedAnswer(field, current, displayData.value)

    // Identity, not equality: `prunedAnswer` returns the answer it was given
    // when nothing needed dropping, so this is only ever a real change.
    return pruned === current ? null : { id: field.id, pruned }
  },
  (change) => {
    if (!change || !dataForm.value) return

    dataForm.value[change.id] = change.pruned
  },
  // Not lazy. This renderer is torn down and rebuilt constantly — every page
  // turn, every question in the focused layout, every field that logic hides
  // and shows again — so "mounted holding an answer that has since gone out of
  // scope" is the normal case, not an edge one. Left lazy, the prune waited for
  // some unrelated field to change, and a respondent who went back, changed the
  // region and came forward submitted the withheld town: exactly the 422 this
  // exists to prevent. The getter is side-effect free and answers null when
  // there is nothing to do, so the extra call costs nothing on any other field.
  { immediate: true }
)

const boundProps = computed(() => {
  const field = props.block
  if (!field) return {}
  const unified = fieldState.value?.getState(field) || { required: !!field?.required, effectiveDisabled: !!field?.disabled, hiddenIndicator: !!field?.hidden }

  const inputProperties = {
    key: field.id,
    name: field.id,
    form: dataForm.value,
    // "Hide the field name" is a setting about *drawing*, not about the
    // question existing. Nulling the label here removed the field's accessible
    // name along with its pixels: a screen reader reached an unlabelled edit
    // box, and on a select — whose trigger is a <button>, which a <label for>
    // cannot name — an unnamed button with nothing to go on at all. Found by
    // axe on a live university consent form, on the field "לומד/ת במחלקה:".
    //
    // The name is kept and `hideFieldName` carries the visual intent down to
    // InputWrapper, which renders it `sr-only`.
    label: field.name + (unified.hiddenIndicator ? ` (${t('forms.hidden_field')})` : ''),
    hideFieldName: !!field.hide_field_name,
    color: form.value.color,
    placeholder: field.placeholder,
    help: field.help,
    helpPosition: (field.help_position) ? field.help_position : 'below_input',
    uppercaseLabels: form.value.uppercase_labels == 1 || form.value.uppercase_labels == true,
    maxCharLimit: (field.max_char_limit) ? parseInt(field.max_char_limit) : null,
    showCharLimit: field.show_char_limit || false,
    isDark: darkMode.value,
    locale: formLanguage.value,
    media: shouldInjectBetweenMedia.value ? field.image : null,
    presentation: form.value?.presentation_style || 'classic',
    required: !!unified.required,
    disabled: !!unified.effectiveDisabled
  }

  if (field.type === 'computed') {
    inputProperties.required = false
    inputProperties.disabled = true
    // The box must show what `resolveComputedDisplay` renders, not the raw
    // stored value: a time-difference is stored as seconds, and a number-mode
    // value may be wrapped by a display template. Bind a display-only copy of
    // the form data — safe because the input is disabled and never writes back.
    inputProperties.form = { ...(displayData.value || {}), [field.id]: computedDisplay.value.text }
    // Direction of the disabled display input. `resolveComputedDisplay` already
    // decides whether the rendered string is a bare numeric read-out (pinned
    // LTR so digits and separators don't flip) or authored prose wrapped by a
    // display template (which must follow the form). Trust it for both modes:
    // hard-coding LTR for number mode rendered "סה\"כ לתשלום: 120 ₪" backwards.
    inputProperties.dir = computedDisplay.value.dir || formDirection.value
  }

  if (field.type === 'matrix') {
    inputProperties.rows = field.rows
    inputProperties.columns = field.columns
  }
  if (field.type === 'repeater') {
    // The whole group definition, not a flattened set of props: the input has
    // to read child definitions it renders one per entry, and re-flattening
    // ten fields x eight options into props here would only have to be
    // reassembled on the other side.
    inputProperties.field = field
    inputProperties.formProperties = form.value.properties || []
    inputProperties.referenceValues = displayData.value
    inputProperties.showHiddenFields = strategy.value?.display?.showHiddenFields === true
    inputProperties.readOnly = strategy.value?.display?.disableFields === true
    inputProperties.selectOptionImagesEnabled = selectOptionImagesEnabled === true
    // `total_must_equal` names a sibling field, so the expected total is
    // whatever that field currently answers -- live, because the respondent
    // may well fill the invoice total after splitting it.
    inputProperties.expectedTotal = field.total_must_equal
      ? ((inputProperties.readOnly ? dataForm.value : displayData.value)?.[field.total_must_equal] ?? null)
      : null
  }
  if (field.type === 'barcode') inputProperties.decoders = field.decoders

  if (['select', 'multi_select'].includes(field.type)) {
    const optionPresentation = resolveSelectOptionPresentation({ enabled: selectOptionImagesEnabled, field })
    inputProperties.options = selectOptions.value ?? []
    inputProperties.multiple = (field.type === 'multi_select')
    inputProperties.allowCreation = (field.allow_creation === true)
    inputProperties.allowOther = (field.allow_other === true)
    inputProperties.otherLabel = field.other_label || t('forms.select.other_option')
    inputProperties.otherPlaceholder = field.other_placeholder || ''
    inputProperties.searchable = (inputProperties.options.length > 4)
    inputProperties.clearable = !unified.required
    inputProperties.optionDisplayMode = optionPresentation.mode
    inputProperties.optionImageSize = optionPresentation.size
    if (field.type === 'multi_select') {
      inputProperties.minSelection = field.min_selection || null
      inputProperties.maxSelection = field.max_selection || null
    }
  } else if (field.type === 'date') {
    inputProperties.timeFormat = field.time_format
    if (field.with_time) inputProperties.withTime = true
    if (field.time_only) inputProperties.timeOnly = true
    if (field.date_range) inputProperties.dateRange = true
    if (field.disable_past_dates) inputProperties.disablePastDates = true
    else if (field.disable_future_dates) inputProperties.disableFutureDates = true
  } else if (field.type === 'files' || (field.type === 'url' && field.file_upload)) {
    inputProperties.uploadContext = form.value.slug && strategy.value?.validation?.performActualSubmission !== false
      ? { formSlug: form.value.slug, fieldId: field.id, answers: displayData.value }
      : null
    if (inputProperties.uploadContext && props.formManager.uploadSubmissionId) {
      inputProperties.uploadContext.submissionId = props.formManager.uploadSubmissionId.value
    }
    inputProperties.multiple = (field.multiple !== undefined && field.multiple)
    inputProperties.cameraUpload = (field.camera_upload !== undefined && field.camera_upload)
    let maxFileSize = (form.value?.workspace && form.value?.workspace.max_file_size) ? form.value?.workspace?.max_file_size : 10
    if (field?.max_file_size > 0) maxFileSize = Math.min(field.max_file_size, maxFileSize)
    inputProperties.mbLimit = maxFileSize
    inputProperties.accept = (workspaceHasPlanFeature(form.value, 'file_upload') && field.allowed_file_types) ? field.allowed_file_types : ''
    // Files already attached (a submission opened for review or editing) stay
    // on screen; only the drop zone that would refuse every upload goes.
    if (uploadUnavailableFor(field, form.value) && !strategy.value?.display?.disableFields && !hasAttachedFiles(dataForm.value?.[field.id])) {
      inputProperties.uploadContext = null
      if (isAdminPreview.value) {
        const plan = minimumFamilyForScenario('file_upload')
        inputProperties.unavailable = t('forms.fileInput.unavailableOwner', { plan: t(`plan_limits.plan_labels.${plan}`) })
        inputProperties.unavailableAction = {
          label: t('forms.fileInput.unavailableOwnerCta'),
          onClick: () => openPlanLimitUpgrade({ type: 'plan_limit', code: 'file_upload', feature: 'file_upload' }),
        }
      } else {
        inputProperties.unavailable = t('forms.fileInput.unavailable')
      }
    }
  } else if (field.type === 'signature') {
    // A signature can be uploaded as an image instead of drawn, so it is
    // subject to the same workspace file limit as any other upload. Without
    // this the field checked against its own default and could accept a file
    // the server would go on to reject.
    inputProperties.mbLimit = (form.value?.workspace && form.value?.workspace.max_file_size) ? form.value?.workspace?.max_file_size : 10
    // That upload is stored like any other file, so a plan without uploads
    // cannot keep it; only drawing is offered there.
    inputProperties.allowUpload = !formRefusesUploads(form.value)
    // Signed over a company stamp, where the field asks for one and the
    // owner's plan takes it; only ever by the signer themselves.
    inputProperties.stampMode = signatureStampMode(field, form.value, props.formManager?.mode?.value)
  } else if (field.type === 'rating') {
    inputProperties.numberOfStars = Number.isFinite(parseInt(field.rating_max_value)) ? parseInt(field.rating_max_value) : 5
  } else if (field.type === 'scale') {
    inputProperties.minScale = Number.isFinite(parseFloat(field.scale_min_value)) ? parseFloat(field.scale_min_value) : 1
    inputProperties.maxScale = Number.isFinite(parseFloat(field.scale_max_value)) ? parseFloat(field.scale_max_value) : 5
    inputProperties.stepScale = Number.isFinite(parseFloat(field.scale_step_value)) ? parseFloat(field.scale_step_value) : 1
    inputProperties.minLabel = field.min_label || ''
    inputProperties.maxLabel = field.max_label || ''
  } else if (field.type === 'slider') {
    inputProperties.minSlider = Number.isFinite(parseFloat(field.slider_min_value)) ? parseFloat(field.slider_min_value) : 0
    inputProperties.maxSlider = Number.isFinite(parseFloat(field.slider_max_value)) ? parseFloat(field.slider_max_value) : 50
    inputProperties.stepSlider = Number.isFinite(parseFloat(field.slider_step_value)) ? parseFloat(field.slider_step_value) : 5
    inputProperties.minLabel = field.min_label || ''
    inputProperties.maxLabel = field.max_label || ''
  } else if (field.type === 'number') {
    // `pattern` is anchored by the browser, so the previous `/d*` — a literal
    // slash followed by any number of the letter `d` — marked every real answer
    // invalid instead of restricting input to digits. Deliberately permissive:
    // a number field legitimately takes a sign and a decimal separator, and
    // both spellings of that separator are in use on Hebrew keyboards.
    inputProperties.pattern = '-?[0-9]*[.,]?[0-9]*'
    inputProperties.inputmode = 'decimal'
    // A leading minus is a neutral character: in an RTL field `-5` is shown
    // as `5-`, and `1,250.5` splits around its separators.
    inputProperties.dir = 'ltr'
    const minValue = parseFloat(field.min_value)
    const maxValue = parseFloat(field.max_value)
    if (Number.isFinite(minValue)) inputProperties.min = minValue
    if (Number.isFinite(maxValue)) inputProperties.max = maxValue
  } else if (field.type === 'computed' && !isTimeDifferenceField(field)) {
    // No `pattern` here on purpose. The box is a read-out of whatever
    // `resolveComputedDisplay` produced — which may be authored prose wrapped
    // around the number — so validating it as a bare numeral is meaningless.
    inputProperties.inputmode = 'decimal'
  } else if (field.type === 'email' || field.type === 'url') {
    // An address is Latin text, and inside an RTL form the bidi algorithm
    // moves its neutral characters to the wrong end: `omer@gmail.com.` is
    // *displayed* as `.omer@gmail.com`. The respondent typed it correctly and
    // is looking at something that appears wrong, which on a contract form
    // reads as the form being broken. `ltr` pins the run.
    //
    // `type="url"` is deliberately not set: browsers require a scheme, so
    // `formy.co.il` would be marked invalid. `inputmode` gives the same
    // keyboard without the constraint.
    //
    // Alignment is left alone. `dir="ltr"` makes the value sit at the left of
    // the box while its Hebrew label sits at the right, which looks uneven --
    // but that is exactly what the country-code `PhoneInput` has rendered for
    // its whole life, and forcing `text-align: right` on an LTR run brings its
    // own caret-jump behaviour once the text overflows. Considered, not missed.
    inputProperties.dir = 'ltr'
    inputProperties.autocapitalize = 'none'
    inputProperties.spellcheck = false
    if (field.type === 'email') {
      inputProperties.nativeType = 'email'
      inputProperties.inputmode = 'email'
      inputProperties.autocomplete = 'email'
    } else {
      inputProperties.inputmode = 'url'
      inputProperties.autocomplete = 'url'
    }
  } else if (field.type === 'phone_number' && field.use_simple_text_input) {
    // Deliberately no `pattern`: a plain-text phone field exists so the
    // respondent can write `050-123 4567` or `+972 50 1234567`, and a
    // digits-only pattern rejected every one of those spellings.
    inputProperties.inputmode = 'tel'
    inputProperties.autocomplete = 'tel'
    // `+972 50 1234567` renders as `972 50 1234567+` in an RTL field: the
    // leading plus is neutral, so it takes the paragraph direction and jumps
    // to the far end. Measured, not theorised.
    inputProperties.dir = 'ltr'
  } else if (field.type === 'phone_number' && !field.use_simple_text_input) {
    inputProperties.unavailableCountries = field.unavailable_countries ?? []
  } else if (field.type === 'text' && field.secret_input) {
    inputProperties.nativeType = 'password'
  } else if (shouldUseInputMask({ enabled: inputMasksEnabled, field })) {
    inputProperties.mask = field.input_mask
    inputProperties.slotChar = field.slot_char
  } else if (field.type === 'payment') {
    inputProperties.direction = formDirection.value
    inputProperties.currency = field.currency
    // Parse amount with mentions - field.amount may contain mention HTML
    const parsedAmount = useParseMention(field.amount, true, form.value, dataForm.value)
    // `useParseMention` answers `undefined` for a field whose amount was never
    // set, and the chain below is all string methods.
    const sanitizedAmount = String(parsedAmount ?? '')
      .replace(/<[^>]*>/g, '')
      .replace(/,/g, '')
      .trim()
    const amountMatch = sanitizedAmount.match(/-?\d+(\.\d+)?/)
    const numericAmount = amountMatch ? parseFloat(amountMatch[0]) : NaN
    inputProperties.amount = (!isNaN(numericAmount) && numericAmount > 0) ? numericAmount : 0
    inputProperties.oauthProviderId = field.stripe_account_id

    // Parse prefill fields with mentions
    if (field.prefill_name) {
      const parsed = useParseMention(field.prefill_name, true, form.value, dataForm.value)
      inputProperties.prefillName = parsed.replace(/<[^>]*>/g, '').trim()
    }
    if (field.prefill_email) {
      const parsed = useParseMention(field.prefill_email, true, form.value, dataForm.value)
      inputProperties.prefillEmail = parsed.replace(/<[^>]*>/g, '').trim()
    }
    if (props.formManager?.payment) {
      try { inputProperties.paymentData = props.formManager.payment.getPaymentData(field) } catch (e) { console.error(e) }
    }
  }

  return inputProperties
})

const editFieldOptions = () => {
  workingFormStore.openSettingsForField(props.block, true)
}
</script>
