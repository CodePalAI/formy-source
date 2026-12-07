<template>
  <FieldSettingsGroup
    :id="settingsId"
    icon="i-heroicons-chevron-up-down-20-solid"
    :title="isRepeaterChild
      ? $t('editor.field_options.repeater.options_for_field', { name: field.name })
      : $t('editor.field_options.select_options')"
  >
    <div class="space-y-4">
      <!--
        Images are the paid part, so the badge sits on the control that buys
        them rather than on the panel around it.
      -->
      <OptionSelectorInput
        v-if="imagesEnabled"
        :form="imageSettings"
        name="option_display_mode"
        seamless
        :options="displayModeOptions"
        :label="$t('editor.field_options.select_option_images.display_style')"
      >
        <template #icon="{ option }">
          <ProTag
            v-if="option.name !== 'text_only'"
            feature="file_upload"
            scenario="file_upload"
            :allowed="canUseOptionImages"
            :interactive="false"
            :upgrade-modal-title="$t('editor.field_options.select_option_images.upgrade')"
            :upgrade-modal-description="$t('editor.field_options.select_option_images.upgrade_desc')"
          />
        </template>
      </OptionSelectorInput>

      <PlanFeatureGate
        v-if="imagesEnabled && hasImages"
        feature="file_upload"
        :allowed="canUseOptionImages"
        :workspace="planWorkspace"
        :label="$t('editor.field_options.select_option_images.image_size')"
        :upgrade-modal-title="$t('editor.field_options.select_option_images.upgrade')"
        :upgrade-modal-description="$t('editor.field_options.select_option_images.upgrade_desc')"
      >
        <OptionSelectorInput
          :form="imageSettings"
          name="option_image_size"
          seamless
          :label="$t('editor.field_options.select_option_images.image_size')"
          :options="imageSizeOptions"
          :multiple="false"
          :columns="3"
        />
      </PlanFeatureGate>

      <div class="space-y-2">
        <label class="block text-sm font-medium text-ink-700 dark:text-neutral-300">
          {{ $t('editor.field_options.select_option_images.options') }}
        </label>

        <div ref="optionsContainer" class="edge-clip relative overflow-hidden rounded-md border border-neutral-200 dark:border-neutral-700">
          <VueDraggable
            v-model="options"
            item-key="id"
            handle=".drag-handle"
            :animation="200"
            ghost-class="opacity-50"
            class="divide-y divide-neutral-200 dark:divide-neutral-700"
          >
            <div
              v-for="(option, index) in options"
              :key="option.id || index"
              :data-repeater-option-index="isRepeaterChild ? index : undefined"
              class="flex items-center gap-2 bg-white px-2 py-1 dark:bg-neutral-800"
            >
              <UDropdownMenu
                v-if="isRepeaterChild"
                :items="optionOrderActions(index)"
                :content="{ side: 'bottom', align: 'end', onCloseAutoFocus: restoreOptionFocus }"
                :ui="{ content: 'z-50 max-w-[calc(100vw-2rem)]', item: 'min-h-11' }"
              >
                <UButton
                  type="button"
                  color="neutral"
                  variant="ghost"
                  icon="i-heroicons-bars-3"
                  class="drag-handle min-h-11 min-w-11 shrink-0 justify-center cursor-grab active:cursor-grabbing"
                  :disabled="options.length < 2"
                  :aria-label="$t('editor.field_options.repeater.option_order', { name: option.name })"
                  data-option-order
                />
              </UDropdownMenu>
              <div v-else class="drag-handle cursor-grab p-1 text-neutral-400 active:cursor-grabbing">
                <Icon name="heroicons:bars-3" class="size-4" />
              </div>

              <div class="flex min-w-0 flex-1 items-center gap-2">
                <PlanFeatureGate
                  v-if="imagesEnabled && hasImages"
                  feature="file_upload"
                  :allowed="canUseOptionImages"
                  :workspace="planWorkspace"
                  :label="`${option.name || $t('editor.field_options.select_option_images.option_placeholder')}: ${$t('editor.field_options.select_option_images.upgrade')}`"
                  :upgrade-modal-title="$t('editor.field_options.select_option_images.upgrade')"
                  :upgrade-modal-description="$t('editor.field_options.select_option_images.upgrade_desc')"
                  class="flex min-h-11 min-w-11 shrink-0 items-center justify-center"
                >
                  <ImageInput
                    :key="String(canUseOptionImages)"
                    :model-value="option.image"
                    :name="optionInputName(index, 'image')"
                    wrapper-class="mb-0"
                    size="xs"
                    compact
                    class="size-8"
                    @update:model-value="updateOptionImage(index, $event)"
                  />
                </PlanFeatureGate>
                <!--
                  A list pasted into one row becomes a row per line (and a
                  table one column of it), in `onOptionPaste`. The box is a
                  single line, so the browser used to drop the line breaks and
                  leave every pasted name in this one option.
                -->
                <div
                  class="min-w-0 flex-1"
                  @paste="onOptionPaste(index, $event)"
                >
                  <TextInput
                    :model-value="option.name"
                    :name="optionInputName(index, 'name')"
                    wrapper-class="mb-0"
                    size="xs"
                    :placeholder="$t('editor.field_options.select_option_images.option_placeholder')"
                    :ui="isRepeaterChild ? {
                      slots: { input: 'min-h-11 !text-base sm:!text-sm' },
                    } : {
                      input: '!border-0 !ring-0 !shadow-none !px-0 !bg-transparent',
                      wrapper: '!shadow-none'
                    }"
                    @update:model-value="updateOptionName(index, $event)"
                  />
                  <!--
                    An option restricted by a rule nobody can see is a rule
                    nobody maintains: the funnel alone said "restricted" without
                    saying by what, so checking meant reopening every option.
                  -->
                  <p
                    v-if="optionHasConditions(option)"
                    class="truncate text-xs leading-tight"
                    :class="optionConditionState(option) === 'broken' ? 'text-red-500' : 'text-neutral-500'"
                  >
                    {{ optionConditionSummary(option) }}
                  </p>
                </div>
              </div>

              <UButton
                v-if="form && !isRepeaterChild"
                :icon="optionHasConditions(option) ? 'i-heroicons-funnel-solid' : 'i-heroicons-funnel'"
                :color="optionConditionState(option) === 'broken' ? 'error' : (optionHasConditions(option) ? 'primary' : 'neutral')"
                variant="ghost"
                size="2xs"
                class="shrink-0 transition-opacity"
                :class="optionHasConditions(option) ? '' : 'opacity-50 hover:opacity-100'"
                :title="optionConditionTitle(option)"
                @click="openConditions(index)"
              />

              <UButton
                icon="i-heroicons-trash"
                color="error"
                variant="ghost"
                size="2xs"
                class="shrink-0 opacity-50 transition-opacity hover:opacity-100"
                :class="isRepeaterChild ? 'min-h-11 min-w-11 justify-center' : ''"
                :disabled="options.length <= 1"
                :aria-label="isRepeaterChild
                  ? $t('editor.field_options.repeater.remove_option_named', { name: option.name })
                  : undefined"
                :title="$t('editor.field_options.select_option_images.remove_option')"
                @click="removeOption(index)"
              />
            </div>
            <p v-if="isRepeaterChild" class="text-xs leading-relaxed text-ink-600 dark:text-neutral-300">
              {{ $t('editor.field_options.repeater.option_order_help') }}
            </p>
            <p v-if="isRepeaterChild" role="status" aria-live="polite" class="sr-only">
              {{ optionAnnouncement }}
            </p>
          </VueDraggable>
        </div>

        <PastedOptionsNotice
          v-if="pasteResult"
          :result="pasteResult"
          :count="pasteResult.added"
          :can-choose-column="!pasteResult.editedSince"
          @choose-column="choosePastedColumn"
          @dismiss="pasteResult = null"
        />

        <UButton
          icon="i-heroicons-plus"
          :label="$t('editor.field_options.select_option_images.add_option')"
          color="neutral"
          variant="outline"
          size="xs"
          :class="isRepeaterChild ? 'min-h-11 text-sm' : ''"
          block
          @click="addOption"
        />
      </div>

      <SelectOptionScores
        v-if="!isRepeaterChild"
        :field="field"
      />

      <FieldSettingToggle
        v-if="isFocused"
        :model-value="field.use_focused_selector === false"
        :label="$t('editor.field_options.use_dropdown_instead')"
        :help="$t('editor.field_options.use_dropdown_help')"
        @update:model-value="onUseDropdownChange"
      />
      <FieldSettingToggle
        v-if="!isFocusedSelectorActive && !isRepeaterChild"
        :form="field"
        name="without_dropdown"
        :label="$t('editor.field_options.use_radio_buttons')"
        @update:model-value="onWithoutDropdownChange"
      />
      <!--
        Kept on screen while radio buttons are on, rather than silently turning
        itself off somewhere the author is not looking. It only works in a
        dropdown, and a row that says so is the difference between a rule and a
        setting that appears to have undone itself.
      -->
      <FieldSettingToggle
        v-if="!isFocusedSelectorActive"
        :form="field"
        name="allow_creation"
        :id-prefix="isRepeaterChild ? settingsId : ''"
        :touch-target="isRepeaterChild"
        :disabled="field.without_dropdown || hasImages"
        :label="$t('editor.field_options.allow_creation')"
        :help="hasImages
          ? $t('editor.field_options.allow_creation_needs_text_list')
          : (field.without_dropdown
            ? $t('editor.field_options.allow_creation_needs_dropdown')
            : (isRepeaterChild ? $t('editor.field_options.repeater.custom_choices_help') : undefined))"
        @update:model-value="onAllowCreationChange"
      />
      <FieldSettingToggle
        v-if="!isRepeaterChild"
        :form="field"
        name="allow_other"
        :disabled="imagesOnly"
        :label="$t('editor.field_options.allow_other')"
        :help="imagesOnly ? $t('editor.field_options.open_answer_needs_text_options') : $t('editor.field_options.allow_other_help')"
        @update:model-value="onAllowOtherChange"
      />
      <!--
        Shown wherever the row itself is: a list that shows text beside images
        renders the row and its label, so hiding these left the author with a
        switch that was on, a row on the form, and no way to word either.
      -->
      <text-input
        v-if="!isRepeaterChild && field.allow_other && !imagesOnly"
        name="other_label"
        :form="field"
        :label="$t('editor.field_options.other_label')"
        :placeholder="$t('forms.select.other_option')"
      />
      <text-input
        v-if="!isRepeaterChild && field.allow_other && !imagesOnly"
        name="other_placeholder"
        :form="field"
        :label="$t('editor.field_options.other_placeholder')"
        :placeholder="$t('forms.select.other_placeholder')"
      />

      <!--
        Directly under the two switches that enable it. It used to sit above
        the options list, sixty lines further up: an author turned on
        "respondents can add options", looked below it as anyone would, and
        reported that the switch we had just told them about did not exist.
      -->
      <template v-if="offersSuggestions">
        <FieldSettingToggle
          :form="field"
          name="suggest_past_answers"
          :disabled="!canSuggest"
          :label="$t('editor.field_options.suggest_past_answers')"
          :help="suggestionsHelp"
        />

        <div
          v-if="canSuggest && field.suggest_past_answers"
          class="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40"
        >
          <p class="text-xs text-amber-800 dark:text-amber-200">
            {{ $t('editor.field_options.suggest_past_answers_privacy') }}
          </p>

          <div
            v-if="suggestions.length"
            class="flex flex-wrap gap-1"
          >
            <span
              v-for="suggestion in suggestions"
              :key="suggestion"
              class="inline-flex items-center gap-1 rounded border border-neutral-200 bg-white px-2 py-0.5 text-xs dark:border-neutral-700 dark:bg-neutral-800"
            >
              {{ suggestion }}
              <UButton
                icon="i-heroicons-x-mark-20-solid"
                color="neutral"
                variant="ghost"
                size="2xs"
                :title="$t('editor.field_options.suggest_past_answers_remove')"
                @click="dismissSuggestion(suggestion)"
              />
            </span>
          </div>
          <!--
            One message used to cover four different situations and was untrue
            in three of them: while loading, after a failure, and — most often —
            straight after the switch is turned on, when the list is derived
            from the *saved* form and cannot contain anything yet.
          -->
          <p
            v-else-if="suggestionsLoading"
            class="text-xs text-neutral-500"
          >
            {{ $t('editor.field_options.suggest_past_answers_loading') }}
          </p>
          <div
            v-else-if="suggestionsFailed"
            class="flex items-center gap-2"
          >
            <p class="text-xs text-amber-800 dark:text-amber-200">
              {{ $t('editor.field_options.suggest_past_answers_failed') }}
            </p>
            <!--
              The query retries nothing on a 4xx and the panel almost never
              remounts, so without this one failure leaves the box dead for the
              rest of the session with nothing to press.
            -->
            <UButton
              :label="$t('editor.field_options.suggest_past_answers_retry')"
              color="neutral"
              variant="outline"
              size="2xs"
              @click="suggestionsQuery.refetch()"
            />
          </div>
          <!--
            The most common case of all, and the one that used to be answered
            with "nobody has typed a repeated value yet": the list is derived
            from the *saved* form, so between switching this on and saving it
            cannot contain anything. Telling a bookkeeper with two hundred
            responses that nobody has answered is how a working feature reads
            as broken.
          -->
          <p
            v-else-if="!savedWithSuggestions"
            class="text-xs text-neutral-500"
          >
            {{ $t('editor.field_options.suggest_past_answers_unsaved') }}
          </p>
          <!--
            Dismissing every suggestion empties the list the same way never
            having one does, and the untargeted "nobody has typed a repeated
            value yet" then sat directly above a button offering to restore the
            values it had just said were never there.
          -->
          <p
            v-else-if="hasDismissed"
            class="text-xs text-neutral-500"
          >
            {{ $t('editor.field_options.suggest_past_answers_all_dismissed') }}
          </p>
          <p
            v-else
            class="text-xs text-neutral-500"
          >
            {{ $t('editor.field_options.suggest_past_answers_empty') }}
          </p>

          <UButton
            v-if="hasDismissed"
            :label="$t('editor.field_options.suggest_past_answers_restore')"
            color="neutral"
            variant="outline"
            size="2xs"
            @click="restoreSuggestions()"
          />
        </div>
      </template>
      <FieldSettingToggle
        v-if="!isRepeaterChild"
        :form="field"
        name="shuffle_options"
        :label="$t('editor.field_options.shuffle_options')"
      />

      <template v-if="field.type === 'multi_select'">
        <div class="flex gap-1">
          <text-input
            name="min_selection"
            native-type="number"
            :min="0"
            class="flex-1"
            :form="field"
            :label="$t('editor.field_options.min_required')"
            placeholder="1"
            @update:model-value="field.min_selection = $event ? parseInt($event) : null"
          />
          <text-input
            name="max_selection"
            native-type="number"
            :min="1"
            class="flex-1"
            :form="field"
            :label="$t('editor.field_options.max_allowed')"
            placeholder="2"
            @update:model-value="field.max_selection = $event ? parseInt($event) : null"
          />
          <UButton
            icon="i-heroicons-backspace"
            color="neutral"
            variant="outline"
            class="mb-1 self-end"
            :title="$t('editor.field_options.clear_both_values')"
            @click="clearMinMaxSelection"
          />
        </div>
        <InputHelp :help="$t('editor.field_options.selection_help')" />
      </template>
    </div>

    <UModal
      v-model:open="conditionsOpen"
      :title="$t('editor.field_options.option_conditions_title')"
      :description="$t('editor.field_options.option_conditions_desc', { name: conditionsOptionName })"
    >
      <template #body>
        <ConditionEditor
          v-if="form && conditionsIndex !== null"
          :model-value="options[conditionsIndex]?.conditions"
          :form="form"
          @update:model-value="setOptionConditions(conditionsIndex, $event)"
        />
      </template>

      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          :label="$t('editor.field_options.option_conditions_clear')"
          :disabled="!optionHasConditions(options[conditionsIndex])"
          @click="setOptionConditions(conditionsIndex, null)"
        />
        <UButton
          color="primary"
          :label="$t('editor.logic.close')"
          @click="conditionsOpen = false"
        />
      </template>
    </UModal>
  </FieldSettingsGroup>
</template>

<script setup>
import { VueDraggable } from 'vue-draggable-plus'
import FieldSettingsGroup from './FieldSettingsGroup.vue'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import ImageInput from '~/components/forms/heavy/ImageInput.vue'
import ConditionEditor from '~/components/open/forms/components/form-logic-components/ConditionEditor.client.vue'
import SelectOptionScores from './SelectOptionScores.vue'
import PastedOptionsNotice from './PastedOptionsNotice.vue'
import FieldSettingToggle from './FieldSettingToggle.vue'
import { appendSelectOption, pasteSelectOptions, renameSelectOption } from '~/lib/forms/select-option-editor.js'
import { hasCompleteConditions } from '~/lib/forms/FormLogicConditionChecker.js'
import { buildConditionSummary, conditionSummaryText } from '~/lib/forms/conditionSummary.js'
import { usePastAnswerSuggestions } from '~/composables/query/forms/usePastAnswerSuggestions.js'

const props = defineProps({
  field: { type: Object, required: true },
  form: { type: Object, required: false, default: null },
  workspace: { type: Object, default: undefined },
  repeaterId: { type: String, default: null },
})

const { t } = useI18n()
const optionsContainer = ref(null)
const optionAnnouncement = ref('')
let pendingOptionFocus = null
const isRepeaterChild = computed(() => Boolean(props.repeaterId))
const settingsId = computed(() => isRepeaterChild.value
  ? `type-select-${props.repeaterId}-${props.field.id}`
  : 'type-select')
function optionInputName(index, part) {
  return isRepeaterChild.value
    ? `${settingsId.value}-option-${index}-${part}`
    : `option_${index}_${part}`
}
const { current: currentWorkspace } = useCurrentWorkspace()
const planWorkspace = computed(() => props.workspace ?? formPlanWorkspace(props.form, currentWorkspace.value))
const imagesEnabled = useFeatureFlagRef('upstream_v2.select_option_images', false)
const {
  isAllowed: canUseOptionImages,
  requestUpgrade: requestOptionImagesUpgrade,
} = usePlanFeatureGate('file_upload', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.field_options.select_option_images.upgrade'),
  modalDescription: () => t('editor.field_options.select_option_images.upgrade_desc'),
})
const imageSettings = reactive({
  option_display_mode: computed({
    get: () => props.field.option_display_mode || 'text_only',
    set: (value) => {
      if (value !== 'text_only' && !canUseOptionImages.value) {
        requestOptionImagesUpgrade()
        return
      }
      props.field.option_display_mode = value
    },
  }),
  option_image_size: computed({
    get: () => props.field.option_image_size || 'md',
    set: (value) => {
      if (!canUseOptionImages.value) {
        requestOptionImagesUpgrade()
        return
      }
      props.field.option_image_size = value
    },
  }),
})
const options = computed({
  get: () => props.field[props.field.type]?.options || [],
  set: value => {
    props.field[props.field.type] = {
      ...(props.field[props.field.type] || {}),
      options: value,
    }
  },
})

const isFocused = computed(() => !isRepeaterChild.value && props.form?.presentation_style === 'focused')
const isFocusedSelectorActive = computed(() => isFocused.value && props.field.use_focused_selector !== false)
const hasImages = computed(() => ['text_and_image', 'image_only'].includes(props.field.option_display_mode))
/**
 * Only the picture modes are paid. `text_only` stays selectable either way, so
 * a workspace that lost the feature can leave a mode it can no longer use.
 * Paid choices stay keyboard-reachable and their setter opens pricing.
 */
const displayModeOptions = computed(() => [
  { name: 'text_only', label: t('editor.field_options.select_option_images.text_only') },
  {
    name: 'text_and_image',
    label: t('editor.field_options.select_option_images.text_and_image'),
  },
  {
    name: 'image_only',
    label: t('editor.field_options.select_option_images.image_only'),
  },
])
const imageSizeOptions = computed(() => [
  { name: 'sm', label: t('editor.field_options.select_option_images.small') },
  { name: 'md', label: t('editor.field_options.select_option_images.medium') },
  { name: 'lg', label: t('editor.field_options.select_option_images.large') },
])

watch(hasImages, enabled => {
  // Only `allow_creation` is genuinely impossible here — it needs a dropdown,
  // and an image list is not one. `allow_other` is left alone: the renderer
  // drops the row while images hide the text, so the author's setting survives
  // trying images out and coming back.
  if (enabled) props.field.allow_creation = false
})

const addOption = () => {
  options.value = appendSelectOption(options.value, t('editor.field_options.select_option_images.option_prefix'))
}
const removeOption = (index) => {
  if (options.value.length <= 1) return
  options.value = options.value.filter((_, optionIndex) => optionIndex !== index)
  if (isRepeaterChild.value) focusOption(Math.min(index, options.value.length - 1), 'name')
}
function focusOption(index, control = 'order') {
  nextTick().then(() => {
    const row = optionsContainer.value?.querySelector(`[data-repeater-option-index="${index}"]`)
    const target = control === 'name'
      ? Array.from(row?.querySelectorAll('input') || []).find(input => input.name === optionInputName(index, 'name'))
      : row?.querySelector('[data-option-order]')
    target?.focus()
  })
}
function reorderOption(index, destination) {
  if (destination < 0 || destination >= options.value.length || index === destination) return
  const next = [...options.value]
  const [option] = next.splice(index, 1)
  next.splice(destination, 0, option)
  options.value = next
  pendingOptionFocus = destination
  optionAnnouncement.value = t('editor.field_options.repeater.option_moved', {
    name: option.name, position: destination + 1, count: next.length,
  })
}
function restoreOptionFocus(event) {
  if (pendingOptionFocus === null) return
  event.preventDefault()
  focusOption(pendingOptionFocus)
  pendingOptionFocus = null
}
function optionOrderActions(index) {
  return [[
    {
      label: t('editor.field_options.repeater.option_move_up'),
      icon: 'i-heroicons-arrow-up',
      disabled: index === 0,
      onSelect: () => reorderOption(index, index - 1),
    },
    {
      label: t('editor.field_options.repeater.option_move_down'),
      icon: 'i-heroicons-arrow-down',
      disabled: index === options.value.length - 1,
      onSelect: () => reorderOption(index, index + 1),
    },
  ]]
}
const updateOptionName = (index, value) => {
  options.value = renameSelectOption(options.value, index, value)
}

/**
 * The last list pasted into a row, kept so the author can choose another
 * column of a pasted table. Anything they change in the list afterwards would
 * be undone by choosing again, so the choice goes away once they do.
 */
const pasteResult = ref(null)
let applyingPaste = false
watch(options, () => {
  if (!applyingPaste && pasteResult.value) pasteResult.value.editedSince = true
})
watch(() => props.field.id, () => { pasteResult.value = null })

function applyPaste(result, context) {
  applyingPaste = true
  options.value = result.options
  pasteResult.value = { ...result, ...context, editedSince: false }
  nextTick().then(() => { applyingPaste = false })
}

function onOptionPaste(index, event) {
  const text = event.clipboardData?.getData('text/plain')
  const labelPrefix = t('editor.field_options.select_option_images.option_prefix')
  const before = options.value
  const result = pasteSelectOptions(before, index, text, { labelPrefix })
  if (!result) return
  event.preventDefault()
  applyPaste(result, { before, index, text, labelPrefix })
}

function choosePastedColumn(column) {
  const pasted = pasteResult.value
  if (!pasted || pasted.editedSince) return
  const result = pasteSelectOptions(pasted.before, pasted.index, pasted.text, { labelPrefix: pasted.labelPrefix, column })
  if (result) applyPaste(result, { before: pasted.before, index: pasted.index, text: pasted.text, labelPrefix: pasted.labelPrefix })
}
const updateOptionImage = (index, image) => {
  if (!canUseOptionImages.value) {
    requestOptionImagesUpgrade()
    return
  }
  options.value = options.value.map((option, optionIndex) => optionIndex === index
    ? { ...option, image }
    : option)
}
const onUseDropdownChange = (value) => {
  props.field.use_focused_selector = !value
  if (!value) {
    if (!isRepeaterChild.value) props.field.without_dropdown = false
    props.field.allow_creation = false
  }
}
const onAllowCreationChange = (value) => {
  props.field.allow_creation = value
  if (value) {
    if (!isRepeaterChild.value) props.field.without_dropdown = false
    // Both let a respondent answer off the list, and offering the two together
    // shows two ways to do it in one question.
    if (!isRepeaterChild.value) props.field.allow_other = false
  }
}
const onAllowOtherChange = (value) => {
  props.field.allow_other = value
  if (value) props.field.allow_creation = false
}
const onWithoutDropdownChange = (value) => {
  props.field.without_dropdown = value
  if (value) {
    props.field.allow_creation = false
    props.field.use_focused_selector = false
  }
}
const clearMinMaxSelection = () => {
  props.field.min_selection = null
  props.field.max_selection = null
}

/**
 * Conditions on one answer rather than on the whole question.
 *
 * The same condition editor a field-level rule uses, asked about a smaller
 * subject — so an author who can already write "show this field when…" needs
 * nothing new to write "offer this answer when…".
 */
const conditionsOpen = ref(false)
const conditionsIndex = ref(null)

const conditionsOptionName = computed(() =>
  conditionsIndex.value === null ? '' : (options.value[conditionsIndex.value]?.name ?? '')
)

// A half-written tree is not a rule, and marking the option as conditional on
// one would tell the author the answer is restricted when it is still offered
// to everyone.
const optionHasConditions = (option) => hasCompleteConditions(option?.conditions)

/**
 * Readable state for one option's rule, so a row says what it does.
 *
 * `broken` is a rule pointing at a field that has since been deleted. The
 * option still reads as restricted here, and at runtime its condition compares
 * against an answer that can never arrive — so the option is offered to nobody,
 * ever. That is the one state an author cannot deduce from a funnel icon, and
 * the one worth colouring.
 */
const optionSummary = (option) => {
  if (!optionHasConditions(option)) return null

  return buildConditionSummary(option.conditions, {
    properties: props.form?.properties || [],
    translate: t,
  })
}

const optionConditionState = (option) => {
  const summary = optionSummary(option)

  if (!summary) return 'none'

  return summary.parts.some(part => part.fieldMissing) ? 'broken' : 'set'
}

const optionConditionSummary = (option) => {
  const summary = optionSummary(option)

  return summary ? conditionSummaryText(summary, t) : ''
}

const optionConditionTitle = (option) => (
  optionHasConditions(option)
    ? optionConditionSummary(option)
    : t('editor.field_options.option_conditions_title')
)

/**
 * Answers previous respondents typed, offered to the next one.
 *
 * Only meaningful where a respondent can produce an unlisted answer in the
 * first place, so the toggle is not shown on a closed list — it would read as
 * a setting that does nothing.
 */
const hasConditionalOptions = computed(() => options.value.some(option => optionHasConditions(option)))

/**
 * Suggesting is only meaningful where a respondent can produce an unlisted
 * answer, and it is deliberately refused where the options are conditional: a
 * derived answer carries no conditions, so offering one would hand every
 * respondent an answer the author had withheld. Hidden rather than shown
 * inert, so the toggle never claims to do something the server will ignore.
 */
/**
 * Whether a respondent can actually type something into this field as it is
 * currently rendered. The stored flags are no longer the answer: they are kept
 * deliberately while their effect is suppressed, so that trying images out and
 * changing your mind does not destroy the setting. Reading them raw offered
 * suggestions on a field with nowhere to type.
 */
const takesTypedAnswer = computed(() => {
  const other = props.field.allow_other && !imagesOnly.value
  const creation = props.field.allow_creation
    && !isFocusedSelectorActive.value
    && !hasImages.value
    && !props.field.without_dropdown

  return Boolean(other || creation)
})

const canSuggest = computed(() => takesTypedAnswer.value && !hasConditionalOptions.value)

/**
 * Always on screen for a choice field, and inert until the field can actually
 * take a typed answer.
 *
 * It used to be absent entirely until one of the two switches above it was on —
 * which is the default state of every field, so the usual experience was a
 * setting that did not exist and then, later, silently did. A customer who had
 * been told about it went looking, found nothing, turned other things on in the
 * meantime, saw it appear, and reasonably concluded it had come with the plan
 * she had just been given. A row that says why it cannot be used is the
 * difference between a rule and a disappearance — including the most ordinary
 * reason of all.
 */
/**
 * Only a list that hides the text breaks the free-text row: it has no image of
 * its own, so it would render as an unlabelled placeholder. A list that shows
 * text beside images carries it perfectly well.
 */
const imagesOnly = computed(() => props.field.option_display_mode === 'image_only')

const offersSuggestions = computed(() => !isRepeaterChild.value && ['select', 'multi_select'].includes(props.field.type))

/**
 * Why it cannot be used, when it cannot — naming the switch to reach for, so
 * the way forward is on the row rather than in a support reply.
 */
const suggestionsHelp = computed(() => {
  if (canSuggest.value) return t('editor.field_options.suggest_past_answers_help')

  if (hasConditionalOptions.value) return t('editor.field_options.suggest_past_answers_blocked')

  // Only `image_only` disables both switches above. `text_and_image` leaves
  // "other" fully operable, so sending that author to the display style would
  // cost them their picture layout for a setting one toggle away.
  if (imagesOnly.value) return t('editor.field_options.suggest_past_answers_needs_text_list')

  // `allow_creation` is disabled for either picture mode, and a focused form
  // does not render its row at all, so "other" is the only route left in both.
  if (hasImages.value || isFocusedSelectorActive.value) {
    return t('editor.field_options.suggest_past_answers_needs_other')
  }

  return t('editor.field_options.suggest_past_answers_needs_open_answer')
})

const { query: suggestionsQuery, forField, dismissedCount, isParticipating, dismiss, restore } = usePastAnswerSuggestions(computed(() => props.form?.id))

const fieldId = computed(() => props.field.id)

/**
 * Whether the *saved* form collects on this field. Asked of the server, not of
 * the field being edited: the list is derived from what is stored, so between
 * switching this on and saving there is nothing for it to be derived from.
 */
const savedWithSuggestions = isParticipating(fieldId)

const suggestionsLoading = computed(() => Boolean(suggestionsQuery?.isLoading?.value))
const suggestionsFailed = computed(() => Boolean(suggestionsQuery?.isError?.value))

const suggestions = forField(fieldId)

// Refusals live in their own table, not on the field, so the count comes back
// with the list rather than being tracked locally — otherwise the way back
// disappeared on the next reload, which is exactly when an author wants it.
const hasDismissed = dismissedCount(fieldId)

const dismissSuggestion = (value) => dismiss.mutate({ fieldId: props.field.id, value })
const restoreSuggestions = () => restore.mutate({ fieldId: props.field.id })

// Nothing clears `suggest_past_answers` any more. A field whose options carry
// conditions is already skipped when the list is built, so the stored flag is
// inert either way — and clearing it only cost the author their setting for the
// times they removed the condition again.

const openConditions = (index) => {
  conditionsIndex.value = index
  conditionsOpen.value = true
}

const setOptionConditions = (index, conditions) => {
  if (index === null) return

  options.value = options.value.map((option, optionIndex) => {
    if (optionIndex !== index) return option

    // Dropped rather than stored as null, so an option nobody restricted looks
    // in the saved form exactly like one from before this existed.
    const rest = { ...option }
    delete rest.conditions

    return conditions ? { ...rest, conditions } : rest
  })
}
</script>