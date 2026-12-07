<template>
  <!--
    Every field type is laid out in the same four groups, in the same order:

      1. General      — identity, state, label visibility, width
      2. <type>       — the settings that only this type has
      3. Display      — placeholder and help text
      4. Advanced     — prefill, limits, generated ids, masks  (collapsed)

    Before this, type-specific settings, the width selector, the placeholder and
    the prefill were interleaved differently for almost every type, so moving
    between two fields meant re-finding the same control in a new place. The
    order is now fixed and only group 2 changes shape.
  -->
  <div
    v-if="field"
    class="pb-20"
  >
    <!-- ─────────────────────────  1. General  ───────────────────────── -->
    <FieldSettingsGroup
      id="general"
      first
      icon="i-heroicons-identification"
      :title="$t('editor.field_options.group_general')"
    >
      <text-input
        name="name"
        :form="field"
        :required="true"
        :label="$t('editor.field_options.field_name')"
      />

      <!--
        A label that asks for a full card number, its expiry, the CVV or the
        PIN. The terms forbid collecting them, and a form keeps every answer,
        so say so where the label is typed. It never blocks saving.
      -->
      <UAlert
        v-if="asksForCardData"
        icon="i-heroicons-exclamation-triangle"
        color="warning"
        variant="subtle"
        :description="$t('editor.field_options.card_data_warning')"
        data-testid="field-card-data-warning"
      />

      <!--
        A computed value is produced by the server and rendered read-only, so
        `required` and `disabled` are no-ops for it — the renderer overrides
        both. Offering them promised control the field does not have. The same
        goes for a Cardcom payment: it is owed whenever it is shown, and is
        paid on Cardcom's page, not answered here.
      -->
      <HiddenRequiredDisabled
        :field="field"
        :can-be-required="!isComputed && !isProviderPayment"
        :can-be-disabled="!isComputed && !isProviderPayment"
      />

      <FieldSettingToggle
        v-if="displayBasedOnAdvanced"
        :form="field"
        name="hide_field_name"
        :label="$t('editor.field_options.hide_field_name')"
        :help="$t('editor.field_options.hide_field_name_help')"
      />

      <OptionSelectorInput
        v-if="!isFocused"
        v-model="field.width"
        name="width"
        :form="field"
        :label="$t('editor.field_options.block_width')"
        seamless
        :options="widthOptions"
        :multiple="false"
        :columns="6"
      />
    </FieldSettingsGroup>

    <!-- In PDF preview, surface PDF Display + PDF width here, right after
         the default controls. In web preview the same section renders at
         the bottom (see end of template). -->
    <PdfDisplayOptions v-if="isPdfPreview" primary :field="field" />

    <FieldSettingsGroup
      id="field-identifier"
      collapsible
      :default-open="false"
      icon="i-heroicons-link"
      :title="$t('editor.field_panel.field_identifier_integrations')"
      :description="$t('editor.field_panel.field_identifier_help')"
    >
      <CopyContent
        :content="field.id"
        :label="$t('editor.field_panel.copy_field_id')"
        tracking-event="field_settings_copy_field_id"
        :tracking-properties="{
          form_id: form?.id,
          field_id: field.id,
          field_type: field.type,
        }"
      />

      <!-- Copying the id is only half an answer. The conversation this section
           came from asked where the identifier was and then, four times, what
           to actually do with it — and the page that answers that lives under
           Integrations, which is not somewhere you look while you are standing
           in a field's settings.

           New tab on purpose: the editor may be holding changes that have not
           been saved, and losing a form to a help link would be a worse failure
           than the one this is fixing.

           Guarded on the slug because the route requires one and a form that
           has never been saved does not have it yet — without the guard the
           router throws and takes the whole settings panel with it. -->
      <NuxtLink
        v-if="form?.slug"
        :to="{ name: 'forms-slug-show-integrations', params: { slug: form.slug }, hash: '#automation' }"
        target="_blank"
        class="mt-2 inline-flex items-center gap-1 rounded-sm text-xs font-medium text-ink-600 underline decoration-ink-300 underline-offset-2 transition-colors hover:text-brand-700 hover:decoration-brand-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        data-testid="field-identifier-automation-link"
        @click="trackAutomationReference"
      >
        <UIcon name="i-heroicons-arrow-top-right-on-square" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {{ $t('editor.field_panel.field_identifier_learn') }}
      </NuxtLink>
    </FieldSettingsGroup>

    <FieldSettingsGroup
      id="field-ai-lock"
      collapsible
      :default-open="false"
      icon="i-heroicons-lock-closed"
      :badge="field.ai_locked ? $t('editor.field_panel.ai_lock_badge') : null"
      :title="$t('editor.field_panel.ai_lock_title')"
      :description="$t('editor.field_panel.ai_lock_help')"
    >
      <ToggleSwitchInput
        v-model="field.ai_locked"
        name="ai_locked"
        :label="$t('editor.field_panel.ai_lock_label')"
        :help="$t('editor.field_panel.ai_lock_toggle_help')"
      />
    </FieldSettingsGroup>

    <!-- Focused Mode: Media settings (high priority under general) -->
    <BlockMediaOptions
      v-if="isFocused"
      :model="field"
      :form="form"
    />

    <!-- ────────────────────  2. Type-specific settings  ──────────────── -->

    <!-- Checkbox -->
    <FieldSettingsGroup
      v-if="field.type === 'checkbox'"
      id="type-checkbox"
      icon="i-heroicons-check-circle"
      :title="$t('editor.field_options.checkbox')"
    >
      <FieldSettingToggle
        v-if="!isFocused"
        :form="field"
        name="use_toggle_switch"
        :label="$t('editor.field_options.use_toggle_switch')"
        :help="$t('editor.field_options.use_toggle_switch_help')"
      />
      <flat-select-input
        v-else
        v-model="field.focused_checkbox_style"
        name="focused_checkbox_style"
        :form="field"
        :options="focusedCheckboxStyleOptions"
        :label="$t('editor.field_options.checkbox_style')"
        :help="$t('editor.field_options.checkbox_style_help')"
        @update:model-value="onFieldFocusedCheckboxStyleChange"
      />
    </FieldSettingsGroup>

    <!-- File Uploads -->
    <FieldSettingsGroup
      v-if="field.type === 'files'"
      id="type-files"
      icon="i-heroicons-paper-clip"
      :title="$t('editor.field_options.file_uploads')"
    >
      <template #badge>
        <ProTag feature="file_upload" :allowed="canUseFiles" :interactive="false" />
      </template>
      <PlanFeatureGate
        feature="file_upload"
        :allowed="canUseFiles"
        :workspace="planWorkspace"
        :label="$t('editor.field_options.file_uploads')"
      >
        <div class="space-y-3.5">
          <FieldSettingToggle
            :form="fileSettings"
            name="multiple"
            :label="$t('editor.field_options.allow_multiple_files')"
          />
          <FieldSettingToggle
            :form="fileSettings"
            name="camera_upload"
            :label="$t('editor.field_options.allow_camera_uploads')"
          />
          <text-input
            name="allowed_file_types"
            :form="fileSettings"
            dir="ltr"
            :label="$t('editor.field_options.allowed_file_types')"
            :placeholder="$t('editor.field_options.allowed_file_types_placeholder')"
            :help="$t('editor.field_options.allowed_file_types_help')"
          />
          <text-input
            name="max_file_size"
            :form="fileSettings"
            native-type="number"
            :min="1"
            :max="fileSizeCeiling"
            :label="$t('editor.field_options.max_file_size')"
            :placeholder="`1MB - ${mbLimit}MB`"
            :help="$t('editor.field_options.max_file_size_help', { limit: mbLimit })"
            @blur="onFieldMaxFileSizeBlur"
          />
        </div>
      </PlanFeatureGate>
    </FieldSettingsGroup>

    <!--
      "חתימה וחותמת": the signer adds their company stamp and signs over it.
      Sold with uploads, since the stamp is an image the signer brings.
    -->
    <FieldSettingsGroup
      v-if="field.type === 'signature'"
      id="type-signature"
      icon="i-lucide-stamp"
      :title="$t('editor.field_options.signature_stamp.title')"
    >
      <template #badge>
        <ProTag
          feature="file_upload"
          scenario="signature_stamp"
          :allowed="canUseFiles"
          :interactive="false"
        />
      </template>
      <PlanFeatureGate
        feature="file_upload"
        scenario="signature_stamp"
        :allowed="canUseFiles"
        :workspace="planWorkspace"
        :label="$t('editor.field_options.signature_stamp.title')"
        :upgrade-modal-title="$t('plan_limits.scenarios.signature_stamp.title')"
        :upgrade-modal-description="$t('plan_limits.scenarios.signature_stamp.description')"
      >
        <OptionSelectorInput
          v-model="signatureStamp"
          name="signature_stamp"
          :label="$t('editor.field_options.signature_stamp.label')"
          seamless
          :options="signatureStampOptions"
          :multiple="false"
          :columns="3"
          data-testid="field-signature-stamp"
        />
        <p class="mt-2 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
          {{ signatureStampHelp }}
        </p>
      </PlanFeatureGate>
    </FieldSettingsGroup>

    <!-- Barcode Reader -->
    <FieldSettingsGroup
      v-if="field.type === 'barcode'"
      id="type-barcode"
      icon="i-material-symbols-barcode-scanner-rounded"
      :title="$t('editor.field_options.barcode_reader')"
    >
      <select-input
        name="decoders"
        :form="field"
        :options="barcodeDecodersOptions"
        :label="$t('editor.field_options.decoders')"
        :searchable="true"
        :multiple="true"
        :help="$t('editor.field_options.decoders_help')"
      />
      <p
        v-if="!hasBarcodeDecoder"
        class="flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-20-solid"
          class="mt-0.5 size-3.5 shrink-0"
        />
        <span>{{ $t('editor.field_options.decoders_empty_warning') }}</span>
      </p>
    </FieldSettingsGroup>

    <!-- Rating -->
    <FieldSettingsGroup
      v-if="field.type === 'rating'"
      id="type-rating"
      icon="i-heroicons-star"
      :title="$t('editor.field_options.rating')"
    >
      <text-input
        name="rating_max_value"
        native-type="number"
        :min="2"
        :max="MAX_RATING_STARS"
        :form="field"
        required
        :label="$t('editor.field_options.max_rating_value')"
        :help="$t('editor.field_options.max_rating_value_help', { max: MAX_RATING_STARS })"
        @blur="onFieldRatingMaxBlur"
      />
    </FieldSettingsGroup>

    <!-- Scale -->
    <FieldSettingsGroup
      v-if="field.type === 'scale'"
      id="type-scale"
      icon="i-heroicons-scale-20-solid"
      :title="$t('editor.field_options.scale')"
    >
      <FieldRangeSettings
        :field="field"
        variant="scale"
        min-key="scale_min_value"
        max-key="scale_max_value"
        step-key="scale_step_value"
      />
      <FieldEndpointLabels :field="field" />
    </FieldSettingsGroup>

    <!-- Slider -->
    <FieldSettingsGroup
      v-if="field.type === 'slider'"
      id="type-slider"
      icon="i-heroicons-adjustments-horizontal"
      :title="$t('editor.field_options.slider')"
    >
      <FieldRangeSettings
        :field="field"
        variant="slider"
        min-key="slider_min_value"
        max-key="slider_max_value"
        step-key="slider_step_value"
      />
      <FieldEndpointLabels :field="field" />
    </FieldSettingsGroup>

    <!-- Number -->
    <FieldSettingsGroup
      v-if="field.type === 'number'"
      id="type-number"
      icon="i-heroicons-hashtag"
      :title="$t('editor.field_options.number_options')"
    >
      <FieldBoundsRow
        :field="field"
        min-key="min_value"
        max-key="max_value"
        :min-label="$t('editor.field_options.min_value')"
        :max-label="$t('editor.field_options.max_value')"
        :help="$t('editor.field_options.value_bounds_help')"
        :inverted-message="$t('editor.field_options.value_bounds_inverted')"
      />
    </FieldSettingsGroup>

    <!-- Phone -->
    <FieldSettingsGroup
      v-if="field.type === 'phone_number'"
      id="type-phone"
      icon="i-heroicons-phone-20-solid"
      :title="$t('editor.field_options.phone_options')"
    >
      <FieldSettingToggle
        :form="field"
        name="use_simple_text_input"
        :label="$t('editor.field_options.use_simple_text_input')"
        :help="$t('editor.field_options.use_simple_text_input_help')"
      />

      <template v-if="!field.use_simple_text_input">
        <select-input
          v-model="field.unavailable_countries"
          popover-width="full"
          input-class="rounded-e-none"
          name="unavailable_countries"
          :options="allCountries"
          :multiple="true"
          :searchable="true"
          :search-keys="['name', 'search_name', 'code', 'dial_code']"
          :option-key="'code'"
          :emit-key="'code'"
          :label="$t('editor.field_options.disabled_countries')"
          :placeholder="$t('forms.phoneInput.selectCountry')"
          :help="$t('editor.field_options.disabled_countries_help')"
        >
          <template #selected="{ option }">
            <div class="flex items-center space-x-2 justify-center overflow-hidden">
              {{ $t('editor.field_options.countries_selected', { count: option.length }) }}
            </div>
          </template>
          <template #option="{ option, selected }">
            <div class="flex items-center gap-2 max-w-full">
              <country-flag
                size="normal"
                class="-mt-[9px]! rounded"
                :country="option.code"
              />
              <span class="truncate">{{ option.name }}</span>
              <span class="text-gray-500">{{ option.dial_code }}</span>
            </div>
            <span
              v-if="selected"
              class="absolute inset-y-0 end-0 flex items-center pe-2 dark:text-white"
            >
              <svg
                class="h-5 w-5"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fill-rule="evenodd"
                  d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                  clip-rule="evenodd"
                />
              </svg>
            </span>
          </template>
        </select-input>
        <div class="-mt-1 flex gap-3 text-xs">
          <a
            href="#"
            class="grow text-primary-600 hover:underline"
            @click.prevent="selectAllCountries"
          >{{ $t('editor.field_options.select_all') }}</a>
          <a
            href="#"
            class="text-primary-600 hover:underline"
            @click.prevent="field.unavailable_countries = null"
          >{{ $t('editor.field_options.unselect_all') }}</a>
        </div>
      </template>
    </FieldSettingsGroup>

    <MatrixFieldOptions
      v-if="field.type === 'matrix'"
      :field="field"
    />

    <RepeaterFieldOptions
      v-if="field.type === 'repeater'"
      :field="field"
      :form="form"
      :selected-child-id="selectedChildId"
      @active-child-change="$emit('active-child-change', $event)"
    />

    <CardcomPaymentOptions
      v-if="isProviderPayment"
      :field="field"
      :form="form"
    />
    <PaymentFieldOptions
      v-else-if="field.type === 'payment' && paymentsEnabled"
      :field="field"
      :form="form"
    />

    <ComputedFieldOptions
      v-if="field.type === 'computed'"
      :field="field"
      :form="form"
    />

    <!--   Text Options   -->
    <FieldSettingsGroup
      v-if="field.type === 'text' && displayBasedOnAdvanced"
      id="type-text"
      icon="i-heroicons-bars-3-bottom-left"
      :title="$t('editor.field_options.text_options')"
    >
      <FieldSettingToggle
        :form="field"
        name="multi_lines"
        :label="$t('editor.field_options.multi_lines')"
        :help="$t('editor.field_options.multi_lines_help')"
        @update:model-value="onFieldMultiLinesChange"
      />
      <FieldSettingToggle
        :model-value="field.secret_input"
        name="secret_input"
        :aria-label="$t('editor.field_options.secret_input')"
        :help="$t('editor.field_options.secret_input_help')"
        @update:model-value="onFieldSecretInputChange"
      >
        <template #label>
          <span class="text-sm">
            {{ $t('editor.field_options.secret_input') }}
          </span>
          <pro-tag
            feature="secret_input"
            scenario="secret_input"
            :allowed="canUseSecretInput"
            :interactive="false"
            :upgrade-modal-title="$t('editor.field_options.secret_input_upgrade', { plan: secretInputPlanLabel })"
            :upgrade-modal-description="$t('editor.field_options.secret_input_upgrade_desc')"
            class="-mt-1"
          />
        </template>
      </FieldSettingToggle>
    </FieldSettingsGroup>

    <!--   Date Options   -->
    <FieldSettingsGroup
      v-if="field.type === 'date'"
      id="type-date"
      icon="i-heroicons-calendar-20-solid"
      :title="$t('editor.field_options.date_options')"
    >
      <FieldSettingToggle
        :form="field"
        name="time_only"
        :label="$t('editor.field_options.time_only')"
        :help="$t('editor.field_options.time_only_help')"
        @update:model-value="onFieldTimeOnlyChange"
      />
      <UAlert
        v-if="showTimeOnlyDataWarning"
        icon="i-heroicons-exclamation-triangle"
        color="warning"
        variant="subtle"
        :title="$t('editor.field_options.time_only_existing_data_title')"
        :description="$t('editor.field_options.time_only_existing_data_help')"
      />
      <FieldSettingToggle
        v-if="!field.time_only"
        :form="field"
        name="date_range"
        :label="$t('editor.field_options.include_end_date')"
        @update:model-value="onFieldDateRangeChange"
      />
      <FieldSettingToggle
        :form="field"
        name="prefill_today"
        :label="prefillNowLabel"
        @update:model-value="onFieldPrefillTodayChange"
      />
      <FieldSettingToggle
        v-if="!field.time_only"
        :form="field"
        name="disable_past_dates"
        :label="$t('editor.field_options.disable_past_dates')"
        @update:model-value="onFieldDisablePastDatesChange"
      />
      <FieldSettingToggle
        v-if="!field.time_only"
        :form="field"
        name="disable_future_dates"
        :label="$t('editor.field_options.disable_future_dates')"
        @update:model-value="onFieldDisableFutureDatesChange"
      />
      <FieldSettingToggle
        v-if="!field.time_only"
        :form="field"
        name="with_time"
        :label="$t('editor.field_options.include_time')"
        @update:model-value="onFieldWithTimeChange"
      />
      <flat-select-input
        v-if="field.with_time || field.time_only"
        name="time_format"
        :form="field"
        :options="timeFormatOptions"
        :label="$t('editor.field_options.time_format')"
      />
    </FieldSettingsGroup>

    <!-- select/multiselect Options   -->
    <SelectOptionEditor
      v-if="usesRichOptionEditor"
      :field="field"
      :form="form"
    />
    <FieldSettingsGroup
      v-else-if="['select', 'multi_select'].includes(field.type)"
      id="type-select"
      icon="i-heroicons-chevron-up-down-20-solid"
      :title="$t('editor.field_options.select_options')"
    >
      <text-area-input
        :model-value="optionsText"
        :name="field.id + '_options_text'"
        :label="$t('editor.field_options.set_selection_options')"
        :help="$t('editor.field_options.set_selection_options_help')"
        @update:model-value="onFieldOptionsChange"
      />
      <PastedOptionsNotice
        v-if="pastedTable"
        :result="pastedTable"
        :count="pastedTable.count"
        mode="listed"
        :can-choose-column="!pastedTable.editedSince"
        @choose-column="choosePastedColumn"
        @dismiss="pastedTable = null"
      />
      <p
        v-if="duplicateOptionLabel"
        class="flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-20-solid"
          class="mt-0.5 size-3.5 shrink-0"
        />
        <span>{{ $t('editor.field_options.duplicate_option_warning', { option: duplicateOptionLabel }) }}</span>
      </p>
      <SelectOptionScores :field="field" />
      <FieldSettingToggle
        v-if="isFocused"
        :model-value="field.use_focused_selector === false"
        :label="$t('editor.field_options.use_dropdown_instead')"
        :help="$t('editor.field_options.use_dropdown_help')"
        @update:model-value="onFieldUseDropdownInFocusedChange"
      />
      <FieldSettingToggle
        v-if="!isFocusedSelectorActive"
        :form="field"
        name="allow_creation"
        :label="$t('editor.field_options.allow_creation')"
        @update:model-value="onFieldAllowCreationChange"
      />
      <!--
        `allow_other` used to live only in the richer option editor, which is
        behind both a feature flag and a paid plan. The renderer reads the flag
        unconditionally, so on every other workspace this was a working feature
        with no way to switch it on.
      -->
      <FieldSettingToggle
        :form="field"
        name="allow_other"
        :label="$t('editor.field_options.allow_other')"
        :help="$t('editor.field_options.allow_other_help')"
        @update:model-value="onFieldAllowOtherChange"
      />
      <template v-if="field.allow_other">
        <text-input
          name="other_label"
          :form="field"
          :label="$t('editor.field_options.other_label')"
          :placeholder="$t('forms.select.other_option')"
        />
        <text-input
          name="other_placeholder"
          :form="field"
          :label="$t('editor.field_options.other_placeholder')"
          :placeholder="$t('forms.select.other_placeholder')"
        />
      </template>
      <FieldSettingToggle
        v-if="!isFocusedSelectorActive"
        :form="field"
        name="without_dropdown"
        :label="$t('editor.field_options.use_radio_buttons')"
        @update:model-value="onFieldWithoutDropdownChange"
      />
      <FieldSettingToggle
        :form="field"
        name="shuffle_options"
        :label="$t('editor.field_options.shuffle_options')"
      />

      <!-- Min/Max Selection Constraints for multi_select only -->
      <FieldBoundsRow
        v-if="field.type === 'multi_select'"
        :field="field"
        integer
        min-key="min_selection"
        max-key="max_selection"
        :min-label="$t('editor.field_options.min_required')"
        :max-label="$t('editor.field_options.max_allowed')"
        min-placeholder="1"
        max-placeholder="2"
        :help="$t('editor.field_options.selection_help')"
        :inverted-message="$t('editor.field_options.selection_inverted')"
      />
      <p
        v-if="selectionExceedsOptions"
        class="flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-20-solid"
          class="mt-0.5 size-3.5 shrink-0"
        />
        <span>{{ $t('editor.field_options.selection_exceeds_options', { count: selectionOptionsCount }) }}</span>
      </p>
    </FieldSettingsGroup>

    <!-- ───────────────────────  3. Display  ─────────────────────────── -->
    <FieldSettingsGroup
      v-if="displayBasedOnAdvanced"
      id="display"
      icon="i-heroicons-eye"
      :title="$t('editor.field_options.group_display')"
    >
      <!-- Placeholder -->
      <text-area-input
        v-if="hasPlaceholder && ((field.type === 'text' && field.multi_lines) || field.type === 'rich_text')"
        name="placeholder"
        :form="field"
        :label="$t('editor.field_options.placeholder_label')"
        :help="$t('editor.field_options.placeholder_help')"
      />
      <text-input
        v-else-if="hasPlaceholder"
        name="placeholder"
        :form="field"
        :label="$t('editor.field_options.placeholder_label')"
        :help="$t('editor.field_options.placeholder_help')"
      />

      <!--
        Help text is a rich-text editor with its own toolbar — a permanently
        expanded one dominated the panel on every field, whether or not the
        author had anything to say. It opens on demand and stays open for a
        field that already has help.
      -->
      <div v-if="!showHelpEditor">
        <UButton
          block
          color="neutral"
          variant="outline"
          icon="i-heroicons-plus-20-solid"
          :label="$t('editor.field_options.add_help_text')"
          @click="showHelpEditor = true"
        />
      </div>
      <template v-else>
        <RichTextAreaInput
          name="help"
          :allow-fullscreen="true"
          :form="field"
          :label="$t('field_options.help_text')"
          :editor-options="{
            formats: [
              'bold',
              'color',
              'font',
              'italic',
              'link',
              'underline',
              'list',
              'strike'
            ],
            modules: {
              toolbar: [
                ['bold', 'italic', 'underline', 'strike'],
                ['link'],
                [{ list: 'ordered' }, { list: 'bullet' }]
              ]
            }
          }"
          :help="$t('editor.field_options.help_text_help')"
          :help-position="field.help_position"
        />
        <OptionSelectorInput
          v-model="field.help_position"
          name="help_position"
          class="w-2/3"
          :form="field"
          :label="$t('field_options.help_text_position')"
          seamless
          :options="[
            { name: 'below_input', label: $t('editor.field_options.help_below') },
            { name: 'above_input', label: $t('editor.field_options.help_above') },
          ]"
          :multiple="false"
          :columns="2"
          @update:model-value="onFieldHelpPositionChange"
        />
      </template>
    </FieldSettingsGroup>

    <!-- ──────────────────────  4. Advanced  ─────────────────────────── -->
    <FieldSettingsGroup
      v-if="hasAdvancedSettings"
      id="advanced"
      ref="advancedGroup"
      collapsible
      :default-open="false"
      :badge="advancedBadge"
      icon="i-heroicons-adjustments-horizontal"
      :title="$t('editor.field_options.group_advanced')"
    >
      <!-- Pre-fill depends on type -->
      <template v-if="displayBasedOnAdvanced">
        <FieldSettingToggle
          v-if="field.type == 'checkbox'"
          :form="field"
          name="prefill"
          :label="$t('editor.field_options.prefill')"
          @update:model-value="field.prefill = $event"
        />
        <select-input
          v-else-if="['select', 'multi_select'].includes(field.type)"
          name="prefill"
          :form="field"
          :options="prefillSelectsOptions"
          :label="$t('editor.field_options.prefill')"
          :searchable="shouldEnableSelectSearch"
          :multiple="field.type === 'multi_select'"
        />
        <template v-else-if="field.type === 'matrix'">
          <MatrixInput
            :form="field"
            :rows="field.rows"
            :columns="field.columns"
            name="prefill"
            :label="$t('editor.field_options.prefill')"
          />
        </template>
        <date-input
          v-else-if="field.type === 'date' && field.prefill_today !== true"
          name="prefill"
          :form="field"
          :time-format="field.time_format"
          :with-time="field.with_time === true"
          :time-only="field.time_only === true"
          :date-range="field.date_range === true"
          :label="$t('editor.field_options.prefill')"
        />
        <text-input
          v-else-if="field.type==='date' && field.prefill_today===true"
          name="prefill"
          disabled
          :form="field"
          :label="$t('editor.field_options.prefill')"
          :placeholder="prefillNowPlaceholder"
        />
        <phone-input
          v-else-if="field.type === 'phone_number' && !field.use_simple_text_input"
          name="prefill"
          :form="field"
          :can-only-country="true"
          :unavailable-countries="field.unavailable_countries ?? []"
          :label="$t('editor.field_options.prefill')"
        />
        <text-area-input
          v-else-if="field.type === 'text' && field.multi_lines"
          name="prefill"
          :form="field"
          :label="$t('editor.field_options.prefill')"
        />
        <PlanFeatureGate
          v-else-if="field.type === 'files'"
          feature="file_upload"
          :allowed="canUseFiles"
          :workspace="planWorkspace"
          :label="$t('editor.field_options.prefill_file')"
        >
          <file-input
            :key="String(canUseFiles)"
            name="prefill"
            :form="fileSettings"
            :label="$t('editor.field_options.prefill_file')"
            :multiple="field.multiple === true"
            :move-to-form-assets="true"
          />
        </PlanFeatureGate>
        <rich-text-area-input
          v-else-if="field.type === 'rich_text'"
          :allow-fullscreen="true"
          name="prefill"
          :form="field"
          :label="$t('editor.field_options.prefill')"
        />
        <!--
          `computed` is excluded: the server overwrites the value on submit, so a
          pre-fill is discarded and only misleads the author.
        -->
        <text-input
          v-else-if="!['files', 'signature', 'rich_text', 'payment', 'computed'].includes(field.type)"
          name="prefill"
          :form="field"
          :label="$t('editor.field_options.prefill')"
        />
        <div
          v-if="['select', 'multi_select'].includes(field.type)"
          class="text-neutral-400 dark:text-neutral-500"
        >
          <small>
            {{ $t('editor.field_options.prefill_clear_hint') }} <a
              href="#"
              @click.prevent="field.prefill = null"
            >{{ $t('editor.field_options.prefill_clear_link') }}</a>
          </small>
        </div>

        <FieldSettingToggle
          v-if="canRememberOnDevice"
          :form="field"
          name="remember_on_device"
          :label="$t(field.type === 'select' ? 'editor.field_options.remember_choice_on_device' : 'editor.field_options.remember_on_device')"
          :help="$t(field.type === 'select' ? 'editor.field_options.remember_choice_on_device_help' : 'editor.field_options.remember_on_device_help')"
        />

        <template v-if="['text', 'rich_text', 'number', 'url', 'email'].includes(field.type)">
          <text-input
            name="max_char_limit"
            native-type="number"
            :min="1"
            :form="field"
            :label="$t('field_options.max_char_limit')"
            :required="false"
            @update:model-value="onFieldMaxCharLimitChange"
          />
          <FieldSettingToggle
            v-if="field.max_char_limit"
            name="show_char_limit"
            :form="field"
            :label="$t('field_options.always_show_char_limit')"
          />
        </template>
      </template>

      <!--
        Generated ids are exclusive with everything else in the panel: the value
        comes from the server, so the field has no placeholder, no prefill and
        no help to give. `displayBasedOnAdvanced` collapses the rest of the
        panel away when one is on, which is why these two toggles have to stay
        reachable outside that guard.
      -->
      <template v-if="canGenerateIds">
        <FieldSettingToggle
          :model-value="field.generates_uuid"
          name="generates_uuid"
          :aria-label="$t('editor.field_options.generates_uuid')"
          :help="$t('editor.field_options.generates_uuid_help')"
          @update:model-value="onFieldGenUIdChange"
        >
          <template #label>
            <span class="text-sm">{{ $t('editor.field_options.generates_uuid') }}</span>
            <ProTag feature="generated_ids" scenario="generated_ids" :allowed="canUseGeneratedIds" :interactive="false" class="-mt-1" />
          </template>
        </FieldSettingToggle>
        <FieldSettingToggle
          :model-value="field.generates_auto_increment_id"
          name="generates_auto_increment_id"
          :aria-label="$t('editor.field_options.generates_auto_increment_id')"
          :help="$t('editor.field_options.generates_auto_increment_id_help')"
          @update:model-value="onFieldGenAutoIdChange"
        >
          <template #label>
            <span class="text-sm">{{ $t('editor.field_options.generates_auto_increment_id') }}</span>
            <ProTag feature="generated_ids" scenario="generated_ids" :allowed="canUseGeneratedIds" :interactive="false" class="-mt-1" />
          </template>
        </FieldSettingToggle>
        <!-- Where numbering continues and how each number reads: the next
             number, a prefix and zero padding, applied together. -->
        <AutoNumberOptions
          v-if="field.generates_auto_increment_id"
          :form="form"
          :field="field"
        />
        <InputMaskOptions
          v-if="inputMasksEnabled && displayBasedOnAdvanced"
          :field="field"
        />
      </template>
    </FieldSettingsGroup>

    <!-- PDF display rules (web preview placement; in PDF preview the same
         section is hoisted to the top of the panel — see above). -->
    <PdfDisplayOptions v-if="!isPdfPreview" :field="field" />
  </div>
</template>

<script>
import countryCodes from '~/data/country_codes.json'
import CountryFlag from '~/components/forms/heavy/CountryFlag.vue'
import MatrixFieldOptions from './MatrixFieldOptions.vue'
import RepeaterFieldOptions from './RepeaterFieldOptions.vue'
import PaymentFieldOptions from './PaymentFieldOptions.vue'
import CardcomPaymentOptions from './CardcomPaymentOptions.vue'
import { isProviderPaymentBlock } from '~/lib/forms/payments/resolvePaymentAmount.js'
import { fieldAsksForCardData } from '~/lib/forms/card-data-fields.js'
import ComputedFieldOptions from './ComputedFieldOptions.vue'
import HiddenRequiredDisabled from './HiddenRequiredDisabled.vue'
import FieldSettingsGroup from './FieldSettingsGroup.vue'
import FieldSettingToggle from './FieldSettingToggle.vue'
import FieldRangeSettings from './FieldRangeSettings.vue'
import FieldEndpointLabels from './FieldEndpointLabels.vue'
import FieldBoundsRow from './FieldBoundsRow.vue'
import ProTag from '~/components/app/ProTag.vue'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { minimumTierForPlanLimit } from '~/lib/plan/limit-gates'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { FORM_DATE_FORMAT } from '~/lib/forms/date-format.js'
import { canRememberField } from '~/lib/forms/remembered-fields.js'
import { flattenPastedTable, parseSelectOptionLines } from '~/lib/forms/select-option-editor.js'
import { default as _has } from 'lodash/has'
import blocksTypes from '~/data/blocks_types.json'
import BlockMediaOptions from '~/components/open/forms/components/media/BlockMediaOptions.vue'
import CopyContent from '~/components/open/forms/components/CopyContent.vue'
import PdfDisplayOptions from './PdfDisplayOptions.vue'
import InputMaskOptions from './InputMaskOptions.vue'
import AutoNumberOptions from './AutoNumberOptions.vue'
import PastedOptionsNotice from './PastedOptionsNotice.vue'
import SelectOptionEditor from './SelectOptionEditor.vue'
import SelectOptionScores from './SelectOptionScores.vue'
import { useWorkingFormStore } from '~/stores/working_form'
import { localizeCountryOptions } from '~/lib/i18n/display-names.js'
import { revealInScrollPane } from '~/lib/forms/reveal-in-scroll-pane.js'
import {
  DISPLAY_STYLE_TEXT,
  resolveComputedDisplayStyle,
} from '~/lib/forms/computed/timeDifference.js'

// Formy: Israel's IANA zone. Every Formy author and respondent is on Israel
// time, so this is the only zone a date field is ever stored in — there is no
// picker to override it.
const DEFAULT_TIMEZONE = 'Asia/Jerusalem'

// A rating row stops being scannable — and stops fitting a phone — well before
// this. The renderer enforces the same ceiling for fields saved before the cap.
const MAX_RATING_STARS = 10

// Only a text field can stand in for a generated identifier: the value is a
// server-produced string with no respondent-facing input.
const ID_GENERATING_TYPES = ['text']

export default {
  name: 'FieldOptions',
  emits: ['active-child-change'],
  components: { CountryFlag, MatrixFieldOptions, RepeaterFieldOptions, HiddenRequiredDisabled, PaymentFieldOptions, CardcomPaymentOptions, ComputedFieldOptions, ProTag, PlanFeatureGate, BlockMediaOptions, CopyContent, PdfDisplayOptions, InputMaskOptions, AutoNumberOptions, PastedOptionsNotice, SelectOptionEditor, SelectOptionScores, FieldSettingsGroup, FieldSettingToggle, FieldRangeSettings, FieldEndpointLabels, FieldBoundsRow },
  props: {
    field: {
      type: Object,
      required: false
    },
    form: {
      type: Object,
      required: false
    },
    selectedChildId: {
      type: String,
      default: null
    }
  },
  setup(props) {
    const { current: currentWorkspace } = useCurrentWorkspace()
    const { t } = useI18n()
    const planWorkspace = computed(() => formPlanWorkspace(props.form, currentWorkspace.value))
    const mbLimit = computed(() => {
      const limit = Number(planWorkspace.value?.max_file_size
        ?? (planWorkspace.value?.limits?.file_size_bytes / 1000000))
      return Number.isFinite(limit) && limit > 0 ? limit : 10
    })
    const fileSizeCeiling = computed(() => Math.max(
      mbLimit.value,
      ...Object.values(FALLBACK_PLAN_MATRIX.tiers).map(plan => Number(plan.limits.file_size_bytes) / 1000000),
    ))
    const {
      isAllowed: canUseSecretInput,
      minimumPlanLabel: secretInputPlanLabel,
      requestUpgrade: requestSecretInputUpgrade,
    } = usePlanFeatureGate('secret_input', {
      workspace: planWorkspace,
      modalTitle: () => t('editor.field_options.secret_input_upgrade', { plan: secretInputPlanLabel.value }),
      modalDescription: () => t('editor.field_options.secret_input_upgrade_desc'),
    })
    const {
      isAllowed: canUseGeneratedIds,
      requestUpgrade: requestGeneratedIdsUpgrade,
    } = usePlanFeatureGate('generated_ids', { workspace: planWorkspace })
    const {
      isAllowed: canUseFiles,
      requestUpgrade: requestFilesUpgrade,
    } = usePlanFeatureGate('file_upload', { workspace: planWorkspace })
    const { requestUpgrade: requestStampUpgrade } = usePlanFeatureGate('file_upload', {
      workspace: planWorkspace,
      scenario: 'signature_stamp',
      modalTitle: () => t('plan_limits.scenarios.signature_stamp.title'),
      modalDescription: () => t('plan_limits.scenarios.signature_stamp.description'),
    })
    // Off unless the owner chose otherwise; a field never carries a mode it
    // was not given just because its settings were opened.
    const signatureStamp = computed({
      get: () => (['optional', 'required'].includes(props.field?.signature_stamp) ? props.field.signature_stamp : 'off'),
      set: (value) => {
        if (value !== 'off' && !canUseFiles.value) {
          requestStampUpgrade()
          return
        }
        props.field.signature_stamp = value
      },
    })
    const signatureStampOptions = computed(() => [
      { name: 'off', label: t('editor.field_options.signature_stamp.off'), icon: 'i-lucide-signature' },
      { name: 'optional', label: t('editor.field_options.signature_stamp.optional'), icon: 'i-lucide-stamp' },
      { name: 'required', label: t('editor.field_options.signature_stamp.required'), icon: 'i-lucide-badge-check' },
    ])
    // A mode kept from a higher plan is not what signers see now: say so
    // rather than describe a stamp the form no longer asks for.
    const signatureStampHelp = computed(() => {
      if (signatureStamp.value !== 'off' && !canUseFiles.value) return t('editor.field_options.signature_stamp.help_locked')
      if (signatureStamp.value === 'required') return t('editor.field_options.signature_stamp.help_required')
      if (signatureStamp.value === 'optional') return t('editor.field_options.signature_stamp.help_optional')
      return t('editor.field_options.signature_stamp.help_off')
    })
    const fileSettings = reactive(Object.fromEntries(
      ['multiple', 'camera_upload', 'allowed_file_types', 'max_file_size', 'prefill'].map(key => [
        key,
        computed({
          get: () => props.field?.[key],
          set: (value) => {
            if (!canUseFiles.value) {
              requestFilesUpgrade()
              return
            }
            if (key === 'max_file_size' && Number(value) > mbLimit.value && useFeatureFlag('billing.enabled')) {
              const targetPlan = minimumTierForPlanLimit('file_size_bytes', Number(value) * 1000000, {
                currentTier: planWorkspace.value?.plan_tier,
              })
              if (targetPlan) {
                openPlanLimitUpgrade({
                  type: 'plan_limit',
                  code: 'file_upload_size',
                  limit: mbLimit.value * 1000000,
                  current: Number(value) * 1000000,
                  target_plan: targetPlan,
                })
                return
              }
            }
            props.field[key] = value
          },
        }),
      ]),
    ))
    return {
      currentWorkspace,
      planWorkspace,
      signatureStamp,
      signatureStampOptions,
      signatureStampHelp,
      fileSettings,
      canUseFiles,
      requestFilesUpgrade,
      mbLimit,
      fileSizeCeiling,
      inputMasksEnabled: useFeatureFlag('upstream_v2.input_masks', false),
      selectOptionImagesEnabled: useFeatureFlag('upstream_v2.select_option_images', false),
      paymentsEnabled: useFeatureFlagRef('payments.enabled', false),
      canUseSecretInput,
      secretInputPlanLabel,
      requestSecretInputUpgrade,
      canUseGeneratedIds,
      requestGeneratedIdsUpgrade,
      logEvent: useAmplitude().logEvent,
    }
  },
  data() {
    return {
      MAX_RATING_STARS,
      showHelpEditor: false,
      // The last table pasted into the options box, kept so the author can
      // pick another column (see `flattenPastedTable`).
      pastedTable: null,
      typesWithoutPlaceholder: ['date', 'checkbox', 'files', 'payment', 'matrix', 'repeater', 'signature', 'barcode', 'scale', 'slider', 'rating'],
      allCountries: localizeCountryOptions(countryCodes),
      barcodeDecodersOptions: [
        { name: this.$t('editor.field_options.decoder_qr'), value: 'qr_reader' },
        { name: this.$t('editor.field_options.decoder_ean13'), value: 'ean_reader' },
        { name: this.$t('editor.field_options.decoder_ean8'), value: 'ean_8_reader' },
        { name: this.$t('editor.field_options.decoder_upca'), value: 'upc_reader' },
        { name: this.$t('editor.field_options.decoder_upce'), value: 'upc_e_reader' },
        { name: this.$t('editor.field_options.decoder_code128'), value: 'code_128_reader' },
        { name: this.$t('editor.field_options.decoder_code39'), value: 'code_39_reader' }
      ]
    }
  },

  computed: {
    settingsReveal() {
      return useWorkingFormStore().settingsReveal
    },
    isFocused() {
      return this.form?.presentation_style === 'focused'
    },
    /**
     * Hoist the PDF Display section to the top of the field options
     * panel when the author is staring at the PDF preview, so PDF rules
     * + width live next to the default controls instead of buried below
     * type-specific sections.
     */
    isPdfPreview() {
      return useWorkingFormStore().previewMode === 'pdf'
    },
    widthOptions() {
      return [
        { name: 'full', label: this.$t('editor.field_options.width_full') },
        { name: '3/4', label: '3/4' },
        { name: '2/3', label: '2/3' },
        { name: '1/2', label: '1/2' },
        { name: '1/3', label: '1/3' },
        { name: '1/4', label: '1/4' },
      ]
    },
    /**
     * "Hours only" re-reads every stored answer as a bare `HH:mm`, so answers
     * saved as full timestamps no longer parse and render blank everywhere —
     * dashboard, exports, emails and PDFs alike. The rows themselves are
     * untouched, so switching back restores them; say so, because a silently
     * emptied column reads like data loss.
     */
    showTimeOnlyDataWarning() {
      return this.field?.type === 'date'
        && this.field?.time_only === true
        && Number(this.form?.submissions_count || 0) > 0
    },
    isFocusedSelectorActive() {
      // Focused selector is active when in focused mode AND not explicitly disabled
      return this.isFocused && this.field.use_focused_selector !== false
    },
    isComputed() {
      return this.field?.type === 'computed'
    },
    isProviderPayment() {
      return isProviderPaymentBlock(this.field)
    },
    asksForCardData() {
      return fieldAsksForCardData(this.field)
    },
    canGenerateIds() {
      return ID_GENERATING_TYPES.includes(this.field?.type)
    },
    canRememberOnDevice() {
      return canRememberField(this.field)
        && this.form?.properties?.some(property => property?.id === this.field?.id)
    },
    invalidRememberOnDevice() {
      return this.field?.remember_on_device === true && !this.canRememberOnDevice
    },
    /**
     * Whether the Advanced group has anything to hold.
     *
     * A signature, a payment and a computed read-out have no prefill, no
     * character cap and no generated id, so the group would otherwise render
     * as a chevron over an empty box on exactly the field types where the
     * author is most likely to go looking for something.
     */
    hasAdvancedSettings() {
      if (this.canGenerateIds) return true
      if (!this.displayBasedOnAdvanced) return false
      if (['text', 'rich_text', 'number', 'url', 'email'].includes(this.field?.type)) return true
      return !['signature', 'payment', 'computed'].includes(this.field?.type)
    },
    /**
     * The option editor itself is not a paid feature — only images are.
     *
     * Gating the whole panel on `file_upload` hid the suggestions switch and
     * per-option conditions from every free author, while the server gates
     * neither: both work perfectly well without a plan and simply had nowhere
     * to be turned on. Worse, the fallback panel's upgrade badge talks about
     * images, so an author looking for the suggestions switch was told the
     * missing thing was pictures. One customer concluded the switch had
     * arrived with a plan she had just been given, which was the only reading
     * the interface supported.
     *
     * The image controls inside are gated on their own.
     */
    usesRichOptionEditor() {
      return this.selectOptionImagesEnabled
        && ['select', 'multi_select'].includes(this.field?.type)
    },
    /**
     * A `text`-styled computed field renders as a plain line with its own
     * pending copy, so it never displays a placeholder — offering the input
     * was authoring copy that lands nowhere.
     */
    hasPlaceholder() {
      if (this.isComputed && resolveComputedDisplayStyle(this.field) === DISPLAY_STYLE_TEXT) {
        return false
      }
      return !this.typesWithoutPlaceholder.includes(this.field.type)
    },
    /**
     * How many settings the author has moved off their default inside the
     * collapsed Advanced group. Without it, a folded group looks identical
     * whether it holds a prefill and a character cap or nothing at all.
     *
     * Compared against the type's own defaults, not against "is set": every
     * text field is born with `max_char_limit: 2000` from the block registry,
     * so counting presence put a "1" on the group of every untouched field and
     * made the badge mean nothing.
     */
    advancedBadge() {
      if (!this.field) return null

      const prefill = this.field.prefill
      const hasPrefill = Array.isArray(prefill)
        ? prefill.length > 0
        : prefill !== null && prefill !== undefined && prefill !== '' && prefill !== false

      const defaults = blocksTypes[this.field.type]?.default_values || {}
      const charLimitChanged = Boolean(this.field.max_char_limit)
        && Number(this.field.max_char_limit) !== Number(defaults.max_char_limit)

      const count = [
        hasPrefill,
        charLimitChanged,
        Boolean(this.field.generates_uuid),
        Boolean(this.field.generates_auto_increment_id),
        Boolean(this.field.input_mask),
        this.field.remember_on_device === true,
      ].filter(Boolean).length

      return count || null
    },
    focusedCheckboxStyleOptions() {
      return [
        { name: this.$t('editor.field_options.focused_yes_no'), value: 'focused_toggle' },
        { name: this.$t('editor.field_options.focused_toggle_switch'), value: 'toggle_switch' },
        { name: this.$t('editor.field_options.focused_classic_checkbox'), value: 'checkbox' }
      ]
    },
    hasBarcodeDecoder() {
      return Array.isArray(this.field?.decoders) && this.field.decoders.length > 0
    },
    /**
     * Guarded against a field whose options bag has not been seeded yet. The
     * getter is evaluated during the first render, which can beat both the
     * `field.type` watcher and `mounted`, and the unguarded version threw
     * before either could create the bag.
     */
    optionsText() {
      const options = this.field?.[this.field?.type]?.options
      if (!Array.isArray(options)) return ''
      return options.map(option => option.name).join('\n')
    },
    /**
     * Two options sharing a label are indistinguishable to the respondent and
     * collapse into one another in the submissions table, because the answer
     * is stored by label.
     */
    duplicateOptionLabel() {
      const options = this.field?.[this.field?.type]?.options
      if (!Array.isArray(options)) return null

      const seen = new Set()
      for (const option of options) {
        const name = String(option?.name ?? '').trim()
        if (!name) continue
        if (seen.has(name)) return name
        seen.add(name)
      }
      return null
    },
    prefillSelectsOptions() {
      if (!['select', 'multi_select'].includes(this.field.type)) return {}

      const options = this.field?.[this.field.type]?.options
      if (!Array.isArray(options)) return []

      return options.map(option => {
        return {
          name: option.name,
          value: option.id
        }
      })
    },
    selectionOptionsCount() {
      if (!['select', 'multi_select'].includes(this.field.type)) return 0
      return Array.isArray(this.field[this.field.type]?.options) ? this.field[this.field.type].options.length : 0
    },
    /**
     * Asking for more picks than there are options to pick makes the field
     * impossible to satisfy — the respondent sees a "select at least N" error
     * with no way to act on it.
     */
    selectionExceedsOptions() {
      if (this.field?.type !== 'multi_select') return false
      const min = parseInt(this.field.min_selection)
      if (!Number.isFinite(min) || min <= 0) return false
      return this.selectionOptionsCount > 0 && min > this.selectionOptionsCount
    },
    shouldEnableSelectSearch() {
      return ['select', 'multi_select'].includes(this.field.type) && this.selectionOptionsCount > 5
    },
    timeFormatOptions() {
      return [{ name: '13:00', value: '24', },
      { name: '01:00 אחה״צ', value: '12', },]
    },
    /**
     * Formy: "hours only" reuses `prefill_today`, so the toggle has to talk
     * about the current time instead of today's date.
     */
    prefillNowLabel() {
      return this.field.time_only === true
        ? this.$t('editor.field_options.prefill_now')
        : this.$t('editor.field_options.prefill_today')
    },
    prefillNowPlaceholder() {
      return this.field.time_only === true
        ? this.$t('editor.field_options.prefill_now_placeholder')
        : this.$t('editor.field_options.prefill_today_placeholder')
    },
    displayBasedOnAdvanced() {
      if (this.field.generates_uuid || this.field.generates_auto_increment_id) {
        return false
      }
      return true
    },
  },

  watch: {
    invalidRememberOnDevice: {
      handler(invalid) {
        if (invalid) this.field.remember_on_device = false
      },
      immediate: true,
    },
    'field.width': {
      handler(val) {
        if (val === undefined || val === null) {
          this.field.width = 'full'
        }
      },
      immediate: true
    },
    // No `field.align` default here on purpose. Input fields have no alignment
    // control (it lives in BlockOptions, for nf-text/nf-image/nf-video only),
    // so writing one silently pinned every field to `left` the moment its
    // settings were opened — which left computed read-outs LTR-aligned inside
    // Hebrew forms. Leaving it unset lets the renderer follow the form direction.
    'field.type': {
      handler() {
        this.setDefaultFieldValues()
      },
      immediate: true
    },
    // A field that already carries help text opens with the editor showing;
    // switching to another field re-evaluates, so the disclosure never
    // remembers the previous field's answer.
    'field.id': {
      handler() {
        this.showHelpEditor = this.hasHelpContent()
        this.pastedTable = null
        this.consumeSettingsReveal()
      },
      immediate: true
    },
    settingsReveal() {
      this.consumeSettingsReveal()
    },
    isFocused: {
      handler(val) {
        // When switching to focused mode for checkbox, set default style if not set
        if (val && this.field.type === 'checkbox' && !this.field.focused_checkbox_style) {
          this.field.focused_checkbox_style = 'focused_toggle'
          this.field.use_focused_toggle = true
        }
      },
      immediate: true
    },
    isFocusedSelectorActive: {
      handler(val) {
        // When focused selector becomes active, ensure conflicting options are disabled
        if (val && ['select', 'multi_select'].includes(this.field.type)) {
          this.field.without_dropdown = false
          this.field.allow_creation = false
        }
      },
      immediate: true
    }
  },

  created() {
    if (this.field?.width === undefined || this.field?.width === null) {
      this.field.width = 'full'
    }
  },

  mounted() {
    this.setDefaultFieldValues()
    this.consumeSettingsReveal()
  },

  methods: {
    /**
     * A field added from the palette's "מספר רץ" entry opens with "מתקדם"
     * expanded and its numbering panel in view, so the author lands on the
     * settings they came for rather than hunting for them.
     */
    consumeSettingsReveal() {
      const store = useWorkingFormStore()
      const reveal = store.settingsReveal
      if (!reveal || !this.field?.id || reveal.fieldId !== this.field.id) return
      store.settingsReveal = null
      this.$nextTick(() => {
        const group = this.$refs.advancedGroup
        if (!group || reveal.group !== 'advanced') return
        group.isOpen = true
        this.$nextTick(() => {
          const panel = group.$el?.querySelector?.('[data-testid="auto-number-options"]')
          if (!panel) return
          revealInScrollPane(panel)
        })
      })
    },
    /**
     * Whether anyone follows this is the only evidence that the id being
     * findable was the missing half. Copying it is already tracked; this says
     * whether they then needed telling what to do with it.
     */
    trackAutomationReference() {
      this.logEvent('field_settings_open_automation_reference', {
        form_id: this.form?.id,
        field_type: this.field?.type,
      })
    },
    /** Quill stores an empty document as `<p><br></p>`, which is not "no help". */
    hasHelpContent() {
      const help = this.field?.help
      if (typeof help !== 'string') return Boolean(help)
      return help.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim().length > 0
    },
    onFieldDateRangeChange(val) {
      this.field.date_range = val
      if (this.field.date_range) {
        this.field.prefill_today = false
      }
    },
    onFieldGenUIdChange(val) {
      if (val && !this.canUseGeneratedIds) {
        this.requestGeneratedIdsUpgrade()
        return
      }
      this.field.generates_uuid = val
      if (this.field.generates_uuid) {
        this.field.generates_auto_increment_id = false
        this.field.hidden = true
      }
    },
    onFieldGenAutoIdChange(val) {
      if (val && !this.canUseGeneratedIds) {
        this.requestGeneratedIdsUpgrade()
        return
      }
      this.field.generates_auto_increment_id = val
      if (this.field.generates_auto_increment_id) {
        this.field.generates_uuid = false
        this.field.hidden = true
      }
    },
    onFieldOptionsChange(val) {
      const previous = this.field[this.field.type]?.options
      // A table pasted out of Excel or Sheets (name, phone, address) became
      // one option per row with the other columns glued on by tabs. Only one
      // column is kept, and the notice under the box says so.
      const table = flattenPastedTable(val)
      if (table) {
        this.pastedTable = { ...table, count: table.text ? table.text.split('\n').length : 0, source: val, previous, editedSince: false }
        val = table.text
      } else if (this.pastedTable && val !== this.pastedTable.text) {
        // The box echoes the flattened list back once; only a real edit
        // closes the column choice.
        this.pastedTable.editedSince = true
      }
      // Re-typing the list must not wipe the points table: `parseSelectOptionLines`
      // builds fresh records, so scores are carried across by label. An option
      // that survives the edit keeps what it was worth.
      this.field[this.field.type] = {
        options: parseSelectOptionLines(val, previous),
      }
    },
    choosePastedColumn(column) {
      const pasted = this.pastedTable
      const table = pasted && flattenPastedTable(pasted.source, column)
      if (!table) return
      this.pastedTable = { ...pasted, ...table, count: table.text ? table.text.split('\n').length : 0 }
      this.field[this.field.type] = {
        options: parseSelectOptionLines(table.text, pasted.previous),
      }
    },
    /**
     * `allow_other` and `allow_creation` both let an answer through that was
     * never on the list; offering both at once gives the respondent two boxes
     * that mean the same thing.
     */
    onFieldAllowOtherChange(val) {
      this.field.allow_other = val
      if (val) {
        this.field.allow_creation = false
      }
    },
    onFieldPrefillTodayChange(val) {
      this.field.prefill_today = val
      if (this.field.prefill_today) {
        this.field.prefill = null
        this.field.date_range = false
      } else {
        this.field.prefill = this.field.prefill ?? null
      }
    },
    onFieldAllowCreationChange(val) {
      this.field.allow_creation = val
      if (this.field.allow_creation) {
        this.field.without_dropdown = false
        this.field.allow_other = false
      }
    },
    onFieldWithoutDropdownChange(val) {
      this.field.without_dropdown = val
      if (this.field.without_dropdown) {
        this.field.allow_creation = false
        this.field.use_focused_selector = false
      }
    },
    onFieldUseDropdownInFocusedChange(val) {
      // Inverted logic: when "use dropdown instead" is ON, disable focused selector
      this.field.use_focused_selector = !val
      if (!this.field.use_focused_selector) {
        // When disabling focused selector (using dropdown instead), no need to disable other options
        // User can choose dropdown with creation or without_dropdown
      } else {
        // When enabling focused selector, force disable conflicting options
        this.field.without_dropdown = false
        this.field.allow_creation = false
      }
    },
    /**
     * Formy: "today" is neither past nor future, so a default of today happily
     * coexists with either limit — `minDate`/`maxDate` bracket the whole of
     * today. Upstream cleared `prefill_today` here, which made "default to
     * today and don't allow earlier dates" — the canonical appointment-booking
     * setup — impossible to express, with a toggle that silently animated off.
     */
    onFieldDisablePastDatesChange(val) {
      this.field.disable_past_dates = val
      if (this.field.disable_past_dates) {
        this.field.disable_future_dates = false
      }
    },
    onFieldDisableFutureDatesChange(val) {
      this.field.disable_future_dates = val
      if (this.field.disable_future_dates) {
        this.field.disable_past_dates = false
      }
    },
    /**
     * Formy: stamp the timezone the moment the author asks for a time. The
     * picker is hidden — our authors and their respondents are all in Israel,
     * so the choice was a dead control — which makes this handler the only
     * writer of the value. Only fills a blank value, so a zone stored before
     * the picker was removed survives.
     */
    onFieldWithTimeChange(val) {
      this.field.with_time = val
      if (val && !this.field.timezone) {
        this.field.timezone = DEFAULT_TIMEZONE
      }
    },
    /**
     * Formy: "hours only" drops the calendar entirely, so every date-shaped
     * option becomes meaningless. Turning it on clears them (and any prefill,
     * which is stored as a full date) so the saved field stays coherent.
     * `prefill_today` survives because it means "prefill with now", which in
     * hours-only mode simply becomes the current time.
     */
    onFieldTimeOnlyChange(val) {
      this.field.time_only = val
      if (!val) return

      this.field.date_range = false
      this.field.disable_past_dates = false
      this.field.disable_future_dates = false
      this.field.with_time = false
      this.field.prefill = null
    },
    onFieldHelpPositionChange(val) {
      if (!val) {
        this.field.help_position = 'below_input'
      }
    },
    onFieldMultiLinesChange(val) {
      this.field.multi_lines = val
      if (this.field.multi_lines) {
        this.field.secret_input = false
      }
    },
    onFieldSecretInputChange(val) {
      if (val && !this.canUseSecretInput) {
        this.requestSecretInputUpgrade()
        return
      }
      this.field.secret_input = val
      if (this.field.secret_input) {
        this.field.multi_lines = false
      }
    },
    /**
     * `<input type="number">` enforces `min`/`max` on its stepper only — typing
     * straight into it is unrestricted, which is how a 500-star rating and a
     * 4 GB upload cap both reached the renderer. Clamp on blur, once the author
     * has finished typing, rather than fighting them mid-keystroke.
     */
    onFieldRatingMaxBlur() {
      const parsed = parseInt(this.field.rating_max_value)
      const clamped = Number.isFinite(parsed)
        ? Math.min(Math.max(parsed, 2), MAX_RATING_STARS)
        : 5

      if (this.field.rating_max_value !== clamped) {
        this.field.rating_max_value = clamped
      }
    },
    onFieldMaxFileSizeBlur() {
      if (!this.canUseFiles) {
        this.requestFilesUpgrade()
        return
      }
      const parsed = parseFloat(this.field.max_file_size)
      const clamped = Number.isFinite(parsed)
        ? Math.min(Math.max(parsed, 1), this.mbLimit)
        : this.mbLimit

      if (this.field.max_file_size !== clamped) {
        this.field.max_file_size = clamped
      }
    },
    selectAllCountries() {
      this.field.unavailable_countries = this.allCountries.map(item => {
        return item.code
      })
    },
    setDefaultFieldValues() {
      // The required/disabled toggles are hidden for a computed field, but a
      // field authored before that could still carry the flag. Left set, the
      // control renders with nothing selected and the flag reads as meaningful
      // when nothing acts on it.
      if (this.isComputed) {
        if (this.field.required) this.field.required = false
        if (this.field.disabled) this.field.disabled = false
      }

      const defaultFieldValues = {
        files: {
          max_file_size: Math.min((this.field.max_file_size ?? this.mbLimit), this.mbLimit)
        },
        date: {
          date_format: FORM_DATE_FORMAT,
          time_format: this.timeFormatOptions[0].value
        }
      }

      // Apply type-specific defaults from blocks_types.json if available
      if (this.field.type in blocksTypes && blocksTypes[this.field.type]?.default_values) {
        Object.keys(blocksTypes[this.field.type].default_values).forEach(key => {
          if (!_has(this.field, key)) {
            this.field[key] = blocksTypes[this.field.type].default_values[key]
          }
        })
      }

      // Apply additional defaults from defaultFieldValues if needed
      if (this.field.type in defaultFieldValues) {
        Object.keys(defaultFieldValues[this.field.type]).forEach(key => {
          if (!_has(this.field, key)) {
            this.field[key] = defaultFieldValues[this.field.type][key]
          }
        })
      }

      // Ensure critical defaults for specific types.
      //
      // Tested for "not a usable number" rather than falsiness: `0` is a
      // perfectly good lower bound — and the default one for a slider — but it
      // is falsy, so `!this.field.slider_min_value` was true for every slider
      // that started at zero. That made the whole condition true and reset all
      // three bounds, so an author's 0-1000 step-10 slider silently became
      // 0-50 step-1 the moment its settings panel was opened.
      const isUsableNumber = value => Number.isFinite(
        typeof value === 'number' ? value : parseFloat(value)
      )

      if (this.field.type === "rating" && !this.field.rating_max_value) {
        this.field.rating_max_value = 5
      } else if (this.field.type === "scale" && !(isUsableNumber(this.field.scale_min_value) && isUsableNumber(this.field.scale_max_value) && isUsableNumber(this.field.scale_step_value))) {
        this.field.scale_min_value = 1
        this.field.scale_max_value = 5
        this.field.scale_step_value = 1
      } else if (this.field.type === "slider" && !(isUsableNumber(this.field.slider_min_value) && isUsableNumber(this.field.slider_max_value) && isUsableNumber(this.field.slider_step_value))) {
        this.field.slider_min_value = 0
        this.field.slider_max_value = 50
        this.field.slider_step_value = 1
      } else if (["select", "multi_select"].includes(this.field.type) && !this.field[this.field.type]?.options) {
        this.field[this.field.type] = { options: [] }
      } else if (this.field.type === "barcode" && !Array.isArray(this.field.decoders)) {
        // The reader renders nothing without at least one decoder, and the
        // field can arrive here from a type change that never ran the block
        // defaults.
        this.field.decoders = ['qr_reader']
      } else if (this.field.type === "checkbox" && this.isFocused && !this.field.focused_checkbox_style) {
        // Default to focused toggle in focused mode
        this.field.focused_checkbox_style = 'focused_toggle'
        this.field.use_focused_toggle = true
      }
    },
    updateMatrixField(newField) {
      Object.assign(this.field, newField)
    },
    onFieldMaxCharLimitChange(val) {
      this.field.max_char_limit = val
      if(!this.field.max_char_limit) {
        this.field.show_char_limit = false
      }
    },
    /**
     * The renderer picks the focused-mode checkbox component from
     * `use_focused_toggle` / `use_toggle_switch`, not from
     * `focused_checkbox_style` — see BlockRenderer's component map. This is the
     * only writer of those two flags, so without it the style selector moves
     * but the published form keeps rendering whatever it rendered before.
     */
    onFieldFocusedCheckboxStyleChange(val) {
      this.field.focused_checkbox_style = val
      if (val === 'focused_toggle') {
        this.field.use_focused_toggle = true
        this.field.use_toggle_switch = false
      } else if (val === 'toggle_switch') {
        this.field.use_focused_toggle = false
        this.field.use_toggle_switch = true
      } else {
        this.field.use_focused_toggle = false
        this.field.use_toggle_switch = false
      }
    },
  }
}
</script>
