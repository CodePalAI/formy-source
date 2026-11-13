<template>
  <VForm size="sm">
    <div class="space-y-5">
      <SettingsTabHeader
        :description="$t('editor.form_settings.submission.description')"
      />

      <!-- ======================= Buttons & drafts ======================= -->
      <SettingsSection
        icon="i-heroicons-cursor-arrow-rays"
        :title="$t('editor.form_settings.submission.buttons_section')"
        :description="$t('editor.form_settings.submission.buttons_section_desc')"
      >
        <div class="flex flex-wrap items-start gap-4">
          <TextInput
            name="submit_button_text"
            :form="form"
            class="max-w-xs"
            :label="$t('editor.form_settings.submission.submit_button_text')"
            wrapper-class="mb-0"
          />
          <TextInput
            v-if="isFocused"
            v-model="focusedNextText"
            name="focused_next_button_text"
            class="max-w-xs"
            :label="$t('editor.form_settings.submission.next_button_text')"
            :placeholder="$t('forms.buttons.next')"
            wrapper-class="mb-0"
          />
        </div>

        <ToggleSwitchInput
          name="auto_save"
          :form="form"
          :label="$t('editor.form_settings.submission.auto_save')"
          :help="$t('editor.form_settings.submission.auto_save_help')"
          :disabled="hasPaymentBlock"
          wrapper-class="mb-0"
        />
        <UAlert
          v-if="hasPaymentBlock"
          color="primary"
          variant="subtle"
          :title="$t('editor.form_settings.submission.must_enable_payment_block')"
          class="max-w-md"
        />

        <!--
          On by default wherever the plan allows it, so it reads as on only
          when respondents will really see it: off on a plan without it, and
          off (and locked, with the reason) beside a setting that rules it out.
        -->
        <ToggleSwitchInput
          name="save_for_later"
          :form="paidSettings"
          :help="saveForLaterHelp"
          :disabled="saveForLaterBlockedBy !== null"
          wrapper-class="mb-0"
          data-testid="save-for-later-setting"
        >
          <template #label>
            <span class="text-sm">
              {{ $t('editor.form_settings.submission.save_for_later') }}
            </span>
            <ProTag
              feature="partial_submissions"
              scenario="partial_submissions"
              :allowed="canCollectPartial"
              :workspace="planWorkspace"
              class="ms-1"
              :upgrade-modal-title="$t('editor.form_settings.submission.save_for_later_upgrade')"
              :upgrade-modal-description="$t('editor.form_settings.submission.save_for_later_upgrade_desc')"
            />
          </template>
        </ToggleSwitchInput>
      </SettingsSection>

      <!-- ========================== Destination ========================== -->
      <SettingsSection
        icon="i-heroicons-circle-stack"
        :title="$t('editor.form_settings.submission.destination_section')"
        :description="$t('editor.form_settings.submission.destination_section_desc')"
      >
        <FlatSelectInput
          :form="submissionModes"
          name="databaseAction"
          class="max-w-xs"
          :label="$t('editor.form_settings.submission.database_action')"
          :options="[
            { name: $t('editor.form_settings.submission.action_create'), value: 'create' },
            { name: $t('editor.form_settings.submission.action_update'), value: 'update' }
          ]"
          :required="true"
          wrapper-class="mb-0"
        >
          <template #option="{ option }">
            <span class="inline-flex items-center gap-2 text-sm">
              {{ option.name }}
              <ProTag
                v-if="option.value === 'update'"
                feature="database_fields_update"
                scenario="database_fields_update"
                :allowed="canUpdateRecords"
                :interactive="false"
                :upgrade-modal-title="$t('editor.form_settings.submission.database_update_upgrade')"
                :upgrade-modal-description="$t('editor.form_settings.submission.database_update_upgrade_desc')"
              />
            </span>
          </template>
        </FlatSelectInput>
        <UAlert
          v-if="providerPaymentBlock && submissionOptions.databaseAction === 'update'"
          color="warning"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :description="CONFLICT_MESSAGES[CONFLICT_DATABASE_FIELDS_UPDATE]"
          class="max-w-md"
        />

        <SettingsReveal :show="submissionOptions.databaseAction === 'update'">
          <div class="w-auto max-w-lg space-y-4">
            <p class="text-xs leading-relaxed text-ink-500">
              {{ $t('editor.form_settings.submission.update_help_text') }}
              <a
                v-if="crisp.isEnabled"
                href="#"
                class="text-primary-600 hover:underline"
                @click.prevent="crisp.openHelpdeskArticle('how-to-update-a-record-on-form-submission-1t1jwmn')"
              >
                {{ $t('editor.form_settings.submission.learn_more') }}
              </a>
            </p>
            <PlanFeatureGate
              v-if="filterableFields.length"
              feature="database_fields_update"
              :allowed="canUpdateRecords"
              :workspace="planWorkspace"
              :label="$t('editor.form_settings.submission.properties_to_check')"
              :upgrade-modal-title="$t('editor.form_settings.submission.database_update_upgrade')"
              :upgrade-modal-description="$t('editor.form_settings.submission.database_update_upgrade_desc')"
            >
              <SelectInput
                :key="String(canUpdateRecords)"
                :form="paidSettings"
                name="database_fields_update"
                :label="$t('editor.form_settings.submission.properties_to_check')"
                :options="filterableFields"
                multiple
                clearable
                wrapper-class="mb-0"
              />
            </PlanFeatureGate>
            <PlanFeatureGate
              feature="database_fields_update"
              :allowed="canUpdateRecords"
              :workspace="planWorkspace"
              :label="$t('editor.form_settings.submission.clear_empty_fields')"
              :upgrade-modal-title="$t('editor.form_settings.submission.database_update_upgrade')"
              :upgrade-modal-description="$t('editor.form_settings.submission.database_update_upgrade_desc')"
            >
              <ToggleSwitchInput
                :form="paidSettings"
                name="clear_empty_fields_on_update"
                :label="$t('editor.form_settings.submission.clear_empty_fields')"
                :help="$t('editor.form_settings.submission.clear_empty_fields_help')"
                wrapper-class="mb-0"
              />
            </PlanFeatureGate>
          </div>
        </SettingsReveal>
      </SettingsSection>

      <!-- ====================== What gets collected ====================== -->
      <SettingsSection
        icon="i-heroicons-inbox-arrow-down"
        :title="$t('editor.form_settings.submission.advanced_options')"
        :description="$t('editor.form_settings.submission.advanced_description')"
      >
        <!--
          While the protected preset is on, the server masks these controls on
          read and strips them on write. Without this notice they read as
          ordinary switches that silently refuse to move, so the notice names
          the setting that owns them and where to turn it off.
        -->
        <UAlert
          v-if="privacyPresetIsProtected"
          color="neutral"
          variant="subtle"
          icon="i-heroicons-lock-closed"
          data-testid="submission-protected-notice"
          :title="$t('editor.form_settings.submission.protected_notice_title')"
          :description="$t('editor.form_settings.submission.protected_notice_description')"
        />

        <ToggleSwitchInput
          name="enable_partial_submissions"
          :form="paidSettings"
          :help="$t('editor.form_settings.submission.collect_partial_help')"
          wrapper-class="mb-0"
        >
          <template #label>
            <span class="text-sm">
              {{ $t('editor.form_settings.submission.collect_partial') }}
            </span>
            <ProTag
              feature="partial_submissions"
              scenario="partial_submissions"
              :allowed="canCollectPartial"
              :workspace="planWorkspace"
              class="ms-1"
              :upgrade-modal-title="$t('editor.form_settings.submission.collect_partial_upgrade')"
              :upgrade-modal-description="$t('editor.form_settings.submission.collect_partial_upgrade_desc')"
            />
          </template>
        </ToggleSwitchInput>

        <ToggleSwitchInput
          name="enable_ip_tracking"
          :form="paidSettings"
          :help="$t('editor.form_settings.submission.collect_ip_help')"
          wrapper-class="mb-0"
        >
          <template #label>
            <span class="text-sm">
              {{ $t('editor.form_settings.submission.collect_ip') }}
            </span>
            <ProTag
              feature="ip_tracking"
              scenario="ip_tracking"
              :allowed="canCollectIp"
              :workspace="planWorkspace"
              class="ms-1"
              :upgrade-modal-title="$t('editor.form_settings.submission.collect_ip_upgrade')"
              :upgrade-modal-description="$t('editor.form_settings.submission.collect_ip_upgrade_desc')"
            />
          </template>
        </ToggleSwitchInput>
        <SettingsReveal :show="!!form.enable_ip_tracking">
          <UAlert
            color="neutral"
            icon="i-heroicons-shield-exclamation"
            variant="subtle"
            :title="$t('editor.form_settings.submission.gdpr_title')"
            :description="$t('editor.form_settings.submission.gdpr_description')"
          />
        </SettingsReveal>

        <SelectInput
          name="signing_document_type"
          :form="form"
          :label="$t('editor.signing.document_type')"
          :help="$t('editor.signing.document_type_help')"
          :options="purposeOptions"
          wrapper-class="mb-0"
        />
        <UAlert
          v-if="form.signing_document_type === 'will'"
          color="warning"
          variant="subtle"
          :title="$t('editor.signing.unsupported_document_title')"
          :description="$t('editor.signing.unsupported_document_help')"
        />
        <template v-if="evidenceControlsVisible">
          <FlatSelectInput
            name="signing_evidence_profile"
            :form="evidenceSettings"
            :label="$t('evidence.editor.profile_label')"
            :help="$t('evidence.editor.profile_help')"
            :options="evidenceProfileOptions"
            wrapper-class="mb-0"
          />
          <SelectInput
            name="signing_signer_capacity"
            :form="form"
            :label="$t('evidence.editor.capacity_label')"
            :help="$t('evidence.editor.capacity_help')"
            :options="capacityOptions"
            wrapper-class="mb-0"
          />
          <EvidenceAdmissionBlock
            :admission="admission"
            :is-loading="admissionLoading"
            :error="admissionError"
          />
          <UAlert
            color="neutral"
            variant="subtle"
            icon="i-heroicons-shield-exclamation"
            :title="$t('evidence.custom_code_notice.title')"
            :description="$t('evidence.custom_code_notice.body')"
          />
        </template>
        <ToggleSwitchInput
          name="require_signer_identity_verification"
          :form="form"
          :help="$t('editor.form_settings.submission.require_signer_identity_help')"
          wrapper-class="mb-0"
        >
          <template #label>
            <span class="text-sm">
              {{ $t('editor.form_settings.submission.require_signer_identity') }}
            </span>
          </template>
        </ToggleSwitchInput>
        <SettingsReveal :show="!!form.require_signer_identity_verification">
          <UAlert
            color="neutral"
            icon="i-heroicons-finger-print"
            variant="subtle"
            :title="$t('editor.form_settings.submission.require_signer_identity_note_title')"
            :description="$t('editor.form_settings.submission.require_signer_identity_note_description')"
          />
        </SettingsReveal>
      </SettingsSection>

      <!-- =========================== Retention =========================== -->
      <SettingsSection
        icon="i-heroicons-trash"
        :title="$t('editor.form_settings.submission.retention_title')"
        :description="$t('editor.form_settings.submission.retention_description')"
      >
        <template #actions>
          <SettingsStatusBadge
            :label="retentionStatus.label"
            :icon="retentionStatus.icon"
            :tone="retentionStatus.tone"
          />
        </template>

        <ToggleSwitchInput
          v-model="retentionEnabled"
          name="submission_retention_enabled"
          :label="$t('editor.form_settings.submission.retention_toggle')"
          :help="$t('editor.form_settings.submission.retention_toggle_help')"
          wrapper-class="mb-0"
        />

        <SettingsReveal :show="retentionEnabled">
          <div class="max-w-lg">
            <div class="flex flex-col gap-4 sm:flex-row sm:items-start">
              <TextInput
                name="submission_retention_value"
                :form="form"
                native-type="number"
                :min="1"
                :max="3650"
                :required="true"
                :label="$t('editor.form_settings.submission.retention_delete_after')"
                class="w-full sm:max-w-40"
                wrapper-class="mb-0"
              />
              <SelectInput
                name="submission_retention_unit"
                :form="form"
                :options="retentionUnits"
                :required="true"
                :label="$t('editor.form_settings.submission.retention_unit')"
                class="w-full sm:max-w-48"
                wrapper-class="mb-0"
              />
            </div>

            <div class="mt-4 flex flex-wrap gap-2">
              <UButton
                v-for="shortcut in retentionShortcuts"
                :key="shortcut.key"
                :label="shortcut.label"
                :color="isActiveRetentionShortcut(shortcut) ? 'primary' : 'neutral'"
                :variant="isActiveRetentionShortcut(shortcut) ? 'solid' : 'soft'"
                size="xs"
                type="button"
                @click="applyRetentionShortcut(shortcut)"
              />
            </div>

            <UAlert
              color="warning"
              icon="i-heroicons-exclamation-triangle"
              variant="subtle"
              :title="$t('editor.form_settings.submission.retention_warning_title')"
              :description="$t('editor.form_settings.submission.retention_warning_description')"
              class="mt-4"
            />

            <!-- Signed responses are exempt from the timer. Saying so here stops
                 an owner concluding retention is broken when signed submissions
                 outlive the window they configured. -->
            <UAlert
              v-if="formHasSignature"
              color="neutral"
              icon="i-heroicons-shield-check"
              variant="subtle"
              :title="$t('editor.form_settings.submission.retention_exempt_title')"
              :description="$t('editor.form_settings.submission.retention_exempt_description')"
              class="mt-4"
            />
          </div>
        </SettingsReveal>
      </SettingsSection>

      <!-- ======================== After submission ======================== -->
      <SettingsSection
        icon="i-heroicons-flag"
        :title="$t('editor.form_settings.submission.after_submission')"
        :description="$t('editor.form_settings.submission.after_submission_description')"
      >
        <OptionSelectorInput
          :form="submissionModes"
          name="submissionMode"
          :label="$t('editor.form_settings.submission.action_after_submission')"
          :options="[
            { name: 'default', label: $t('editor.form_settings.submission.show_success_page') },
            { name: 'redirect', label: $t('editor.form_settings.submission.redirect') }
          ]"
          option-key="name"
          :columns="2"
          class="max-w-xs"
          wrapper-class="mb-0"
        >
          <template #icon="{ option }">
            <ProTag
              v-if="option.name === 'redirect'"
              feature="redirect_url"
              scenario="redirect_url"
              :allowed="canRedirect"
              :interactive="false"
              :upgrade-modal-title="$t('editor.form_settings.submission.redirect_upgrade')"
              :upgrade-modal-description="$t('editor.form_settings.submission.redirect_upgrade_desc')"
            />
          </template>
        </OptionSelectorInput>

        <SettingsReveal :show="!!submissionOptions.submissionMode">
          <div class="w-auto max-w-lg">
            <template v-if="submissionOptions.submissionMode === 'redirect'">
              <PlanFeatureGate
                feature="redirect_url"
                :allowed="canRedirect"
                :workspace="planWorkspace"
                :label="$t('editor.form_settings.submission.redirect_url')"
                :upgrade-modal-title="$t('editor.form_settings.submission.redirect_upgrade')"
                :upgrade-modal-description="$t('editor.form_settings.submission.redirect_upgrade_desc')"
              >
                <MentionInput
                  :key="String(canRedirect)"
                  name="redirect_url"
                  :form="paidSettings"
                  :mentions="form.properties"
                  dir="ltr"
                  class="w-full max-w-xs"
                  :label="$t('editor.form_settings.submission.redirect_url')"
                  :placeholder="$t('editor.form_settings.submission.redirect_url_placeholder')"
                  :required="true"
                  wrapper-class="mb-0"
                />
              </PlanFeatureGate>
            </template>
            <template v-else>
              <OptionSelectorInput
                name="success_template"
                :form="form"
                :label="$t('editor.form_settings.submission.success_style')"
                :help="$t('editor.form_settings.submission.success_style_help')"
                :columns="2"
                option-key="name"
                class="mb-4"
                :options="[
                  { name: 'success', label: $t('editor.form_settings.submission.success_style_success'), icon: 'i-lucide-circle-check' },
                  { name: 'celebration', label: $t('editor.form_settings.submission.success_style_celebration'), icon: 'i-lucide-party-popper' },
                  { name: 'minimal', label: $t('editor.form_settings.submission.success_style_minimal'), icon: 'i-lucide-check' },
                  { name: 'classic', label: $t('editor.form_settings.submission.success_style_classic'), icon: 'i-lucide-align-left' }
                ]"
              />
              <RichTextAreaInput
                enable-mentions
                :mentions="form.properties"
                :allow-fullscreen="true"
                name="submitted_text"
                class="w-full"
                :form="form"
                :label="$t('editor.form_settings.submission.success_page_text')"
                :required="false"
                :max-char-limit="10000"
                :show-char-limit="true"
              />
              <div class="mt-4">
                <TextInput
                  name="success_cta_text"
                  :form="form"
                  class="w-full max-w-xs"
                  :label="$t('editor.form_settings.submission.cta_text')"
                  :placeholder="$t('editor.form_settings.submission.cta_text_placeholder')"
                  wrapper-class="mb-0"
                />
                <TextInput
                  v-if="form.success_cta_text"
                  name="success_cta_url"
                  :form="form"
                  dir="ltr"
                  class="mt-4 w-full max-w-md"
                  :label="$t('editor.form_settings.submission.cta_url')"
                  :placeholder="$t('editor.form_settings.submission.cta_url_placeholder')"
                  :help="$t('editor.form_settings.submission.cta_url_help')"
                  wrapper-class="mb-0"
                />
              </div>
              <div class="mt-4 flex flex-wrap items-start gap-4">
                <ToggleSwitchInput
                  name="re_fillable"
                  class="w-full max-w-xs"
                  :form="form"
                  :label="$t('editor.form_settings.submission.re_fillable')"
                  :help="$t('editor.form_settings.submission.re_fillable_help')"
                  wrapper-class="mb-0"
                />
                <TextInput
                  v-if="form.re_fillable"
                  name="re_fill_button_text"
                  :form="form"
                  :label="$t('editor.form_settings.submission.re_fill_button_text')"
                  wrapper-class="mb-0"
                />
              </div>
            </template>
          </div>
        </SettingsReveal>
      </SettingsSection>

      <!-- ====================== Conditional endings ====================== -->
      <SettingsSection
        icon="i-heroicons-arrows-right-left"
        :title="$t('editor.form_settings.submission.endings')"
        :description="$t('editor.form_settings.submission.endings_description')"
      >
        <FormEndingRules
          :form="form"
          :can-redirect="canRedirect"
        />
      </SettingsSection>

      <!-- ====================== Editable submissions ====================== -->
      <SettingsSection
        icon="i-heroicons-pencil-square"
        :title="$t('editor.form_settings.submission.editable_submissions')"
        :description="$t('editor.form_settings.submission.editable_submissions_description')"
      >
        <template #badge>
          <ProTag
            feature="editable_submissions"
            scenario="editable_submissions"
            :allowed="canEditSubmissions"
            :workspace="planWorkspace"
            :upgrade-modal-title="$t('editor.form_settings.submission.editable_upgrade_title')"
            :upgrade-modal-description="$t('editor.form_settings.submission.editable_upgrade_desc', { plan: editableSubmissionsPlanLabel })"
          />
        </template>

        <ToggleSwitchInput
          name="editable_submissions"
          class="w-full max-w-sm"
          :help="providerPaymentBlock && !form.editable_submissions ? $t('editor.form_settings.submission.editable_unavailable_with_payment') : $t('editor.form_settings.submission.enable_editable_help')"
          :form="paidSettings"
          :label="$t('editor.form_settings.submission.enable_editable')"
          :disabled="!!providerPaymentBlock && !form.editable_submissions"
          wrapper-class="mb-0"
        />
        <UAlert
          v-if="providerPaymentBlock && form.editable_submissions"
          color="warning"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :description="CONFLICT_MESSAGES[CONFLICT_EDITABLE_SUBMISSIONS]"
          class="max-w-md"
        />
        <SettingsReveal :show="!!form.editable_submissions">
          <PlanFeatureGate
            feature="editable_submissions"
            :allowed="canEditSubmissions"
            :workspace="planWorkspace"
            :label="$t('editor.form_settings.submission.editable_button_text')"
            :upgrade-modal-title="$t('editor.form_settings.submission.editable_upgrade_title')"
            :upgrade-modal-description="$t('editor.form_settings.submission.editable_upgrade_desc', { plan: editableSubmissionsPlanLabel })"
          >
            <TextInput
              name="editable_submissions_button_text"
              class="w-full max-w-64"
              :form="paidSettings"
              :label="$t('editor.form_settings.submission.editable_button_text')"
              :required="true"
              wrapper-class="mb-0"
            />
          </PlanFeatureGate>
        </SettingsReveal>
      </SettingsSection>

      <FormDocumentSettings :form="form" />

      <!-- Formy PDF settings (Phase 2) — per-form delivery toggles backed by the
           `forms.pdf_settings` JSON column. Master gate is the server-side
           `pdf.enabled` config; this panel is shown unconditionally so owners
           can opt in even before the engine is provisioned (the listener
           short-circuits silently when the master gate is off). -->
      <SettingsSection
        v-if="pdfFeatureVisible"
        icon="i-heroicons-document-text"
        :title="$t('editor.form_settings.pdf.title')"
        :description="$t('editor.form_settings.pdf.description')"
      >
        <ToggleSwitchInput
          v-model="pdfIncludeSignatureCertificate"
          class="w-full max-w-sm"
          name="pdf_include_signature_certificate"
          :label="$t('editor.form_settings.pdf.include_signature_certificate')"
          :help="$t('editor.form_settings.pdf.include_signature_certificate_help')"
          wrapper-class="mb-0"
        />
        <SettingsReveal :show="form.pdf_settings?.include_signature_certificate === false">
          <UAlert
            color="warning"
            variant="subtle"
            :title="$t('editor.form_settings.pdf.certificate_opt_out_title')"
            :description="$t('editor.form_settings.pdf.certificate_opt_out_help')"
          />
        </SettingsReveal>
        <ToggleSwitchInput
          v-model="pdfEnabled"
          class="w-full max-w-sm"
          name="pdf_enabled"
          :label="$t('editor.form_settings.pdf.enable')"
          :help="$t('editor.form_settings.pdf.enable_help')"
          wrapper-class="mb-0"
        />
        <SettingsReveal :show="pdfEnabled">
          <div class="space-y-4">
            <ToggleSwitchInput
              v-model="pdfAttachToEmails"
              class="w-full max-w-sm"
              name="pdf_attach_to_emails"
              :label="$t('editor.form_settings.pdf.attach_to_emails')"
              :help="$t('editor.form_settings.pdf.attach_to_emails_help')"
              wrapper-class="mb-0"
            />
            <!-- "Attach to email notifications" is a no-op unless the form
                 actually sends one, and the notifications live on a different
                 page entirely. Without this the toggle looks enabled, saves
                 happily, and silently mails nobody. -->
            <SettingsReveal :show="pdfAttachToEmails && pdfRecipientsKnown">
              <UAlert
                v-if="pdfEmailNotifications.length === 0"
                color="warning"
                icon="i-heroicons-exclamation-triangle"
                variant="subtle"
                :title="$t('editor.form_settings.pdf.no_notifications_title')"
              >
                <template #description>
                  <p>{{ $t('editor.form_settings.pdf.no_notifications_description') }}</p>
                  <NuxtLink
                    v-if="integrationsRoute"
                    :to="integrationsRoute"
                    class="mt-2 inline-flex items-center gap-1 font-semibold underline"
                  >
                    <UIcon name="i-heroicons-plus-circle" class="h-4 w-4" />
                    {{ $t('editor.form_settings.pdf.no_notifications_cta') }}
                  </NuxtLink>
                </template>
              </UAlert>
              <UAlert
                v-else
                color="neutral"
                icon="i-heroicons-envelope"
                variant="subtle"
                :title="pdfRecipientsLabel
                  ? $t('editor.form_settings.pdf.notifications_title', { recipients: pdfRecipientsLabel })
                  : $t('editor.form_settings.pdf.notifications_title_generic')"
              >
                <template #description>
                  <NuxtLink
                    v-if="integrationsRoute"
                    :to="integrationsRoute"
                    class="inline-flex items-center gap-1 font-semibold underline"
                  >
                    <UIcon name="i-heroicons-arrow-top-right-on-square" class="h-4 w-4" />
                    {{ $t('editor.form_settings.pdf.notifications_cta') }}
                  </NuxtLink>
                </template>
              </UAlert>
            </SettingsReveal>
            <ToggleSwitchInput
              v-model="pdfShowOnThankYou"
              class="w-full max-w-sm"
              name="pdf_show_on_thank_you"
              :label="$t('editor.form_settings.pdf.show_on_thank_you')"
              :help="$t('editor.form_settings.pdf.show_on_thank_you_help')"
              wrapper-class="mb-0"
            />
            <ToggleSwitchInput
              v-model="pdfIncludeHiddenFields"
              class="w-full max-w-sm"
              name="pdf_include_hidden_fields"
              :label="$t('editor.form_settings.pdf.include_hidden_fields')"
              :help="$t('editor.form_settings.pdf.include_hidden_fields_help')"
              wrapper-class="mb-0"
            />
            <FlatSelectInput
              v-model="pdfWebhooksMode"
              name="pdf_include_in_webhooks"
              class="max-w-sm"
              :label="$t('editor.form_settings.pdf.webhooks')"
              :help="$t('editor.form_settings.pdf.webhooks_help')"
              :options="[
                { name: $t('editor.form_settings.pdf.webhooks_off'), value: 'off' },
                { name: $t('editor.form_settings.pdf.webhooks_url'), value: 'url' },
                { name: $t('editor.form_settings.pdf.webhooks_url_base64'), value: 'url+base64' }
              ]"
              wrapper-class="mb-0"
            />
          </div>
        </SettingsReveal>
      </SettingsSection>

      <!-- ========================== Signing flow ========================== -->
      <SettingsSection
        icon="i-heroicons-pencil"
        :title="$t('editor.signing.title')"
        :description="$t('editor.signing.description')"
      >
        <UAlert
          v-if="providerPaymentBlock && signingRoundOn"
          color="warning"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :description="CONFLICT_MESSAGES[CONFLICT_SIGNING_ROUND]"
          class="mb-3 max-w-md"
        />
        <SigningFlowBuilder :form="form" />
      </SettingsSection>
    </div>
  </VForm>
</template>
<script setup>
import ProTag from "~/components/app/ProTag.vue"
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { findPaymentBlock, isProviderPaymentBlock } from '~/lib/forms/payments/resolvePaymentAmount.js'
import {
  CONFLICT_DATABASE_FIELDS_UPDATE,
  CONFLICT_EDITABLE_SUBMISSIONS,
  CONFLICT_MESSAGES,
  CONFLICT_SIGNING_ROUND,
} from '~/lib/forms/payments/cardcom-block.js'
import { isProtectedPreset } from '~/lib/forms/privacy-presets'
import ToggleSwitchInput from "~/components/forms/core/ToggleSwitchInput.vue"
import FlatSelectInput from "~/components/forms/core/FlatSelectInput.vue"
import SigningFlowBuilder from "~/components/signing/SigningFlowBuilder.vue"
import FormDocumentSettings from '~/components/open/forms/document/FormDocumentSettings.vue'
import SettingsTabHeader from './settings/SettingsTabHeader.vue'
import SettingsSection from './settings/SettingsSection.vue'
import SettingsStatusBadge from './settings/SettingsStatusBadge.vue'
import SettingsReveal from './settings/SettingsReveal.vue'
import FormEndingRules from './FormEndingRules.vue'
import EvidenceAdmissionBlock from '~/components/evidence/EvidenceAdmissionBlock.vue'
import { evidenceApi } from '~/api/evidence.js'
import { patchPdfSettings, readPdfSetting as readFormPdfSetting } from '~/lib/forms/pdfSettings.js'
import { evidencePurposeOptions } from '~/lib/signing/evidence-purposes.js'
import { showsEvidenceControls } from '~/lib/signing/evidence.js'
import { getActiveEmailNotifications, getEmailRecipientsLabel } from '~/lib/integrations/email-recipients.js'
import {
  applySubmissionRetentionShortcut,
  formCollectsSignatures,
  setSubmissionRetentionEnabled,
  submissionRetentionShortcuts,
  submissionRetentionStatusLabel,
  submissionRetentionUnits,
  syncSubmissionRetentionEnabled,
} from "~/lib/forms/submissionRetention.js"

const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(form.value, workspace.value))

const privacyPresetIsProtected = computed(() => isProtectedPreset(form.value))

const { t } = useI18n()
const crisp = useCrisp()
const formIdForAdmission = computed(() => form.value?.id ?? null)
const evidenceControlsVisible = computed(() => showsEvidenceControls(planWorkspace.value, form.value))
const admission = ref(null)
const admissionLoading = ref(false)
const admissionError = ref(null)
function loadAdmission([formId, visible]) {
  if (!formId || !visible) return
  admissionLoading.value = true
  admissionError.value = null
  evidenceApi.admission(formId)
    .then((data) => { admission.value = data })
    .catch((error) => { admissionError.value = error })
    .finally(() => { admissionLoading.value = false })
}
watch([formIdForAdmission, evidenceControlsVisible], loadAdmission, { immediate: true })
const purposeOptions = computed(() => evidencePurposeOptions(t))
const capacityOptions = computed(() => {
  const options = admission.value?.capacity_options?.length
    ? admission.value.capacity_options
    : ['self', 'organization_representative', 'parent_or_guardian']
  return options.map(value => ({ name: t(`evidence.capacity.${value}`), value }))
})
const evidenceProfileOptions = computed(() => {
  const firstReason = admission.value?.reasons?.[0]?.message
  const protectedDisabled = admission.value && !admission.value.eligible_for_opt_in && admission.value.profile !== 'protected'
  return [
    { name: t('evidence.labels.standard'), value: 'standard' },
    { name: protectedDisabled && firstReason ? `${t('evidence.labels.protected')} — ${firstReason}` : t('evidence.labels.protected'), value: 'protected', disabled: protectedDisabled },
  ]
})
const evidenceSettings = computed(() => reactive({
  ...(form.value?.errors ? { errors: form.value.errors } : {}),
  signing_evidence_profile: computed({
    get: () => form.value?.signing_evidence_profile || 'standard',
    set: (value) => {
      if (value === 'protected' && admission.value && !admission.value.eligible_for_opt_in && admission.value.profile !== 'protected') return
      form.value.signing_evidence_profile = value
    },
  }),
}))

const {
  isAllowed: canUpdateRecords,
  requestUpgrade: requestDatabaseUpdateUpgrade,
} = usePlanFeatureGate('database_fields_update', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.form_settings.submission.database_update_upgrade'),
  modalDescription: () => t('editor.form_settings.submission.database_update_upgrade_desc'),
})
const {
  isAllowed: canCollectPartial,
  requestUpgrade: requestCollectPartialUpgrade,
} = usePlanFeatureGate('partial_submissions', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.form_settings.submission.collect_partial_upgrade'),
  modalDescription: () => t('editor.form_settings.submission.collect_partial_upgrade_desc'),
})
// "שמירה והמשך אחר כך" keeps its drafts as partial responses, so it rides
// the same plan feature, with its own words in the upgrade dialog.
const {
  requestUpgrade: requestSaveForLaterUpgrade,
} = usePlanFeatureGate('partial_submissions', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.form_settings.submission.save_for_later_upgrade'),
  modalDescription: () => t('editor.form_settings.submission.save_for_later_upgrade_desc'),
})
const {
  isAllowed: canCollectIp,
  requestUpgrade: requestCollectIpUpgrade,
} = usePlanFeatureGate('ip_tracking', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.form_settings.submission.collect_ip_upgrade'),
  modalDescription: () => t('editor.form_settings.submission.collect_ip_upgrade_desc'),
})
const {
  isAllowed: canRedirect,
  requestUpgrade: requestRedirectUpgrade,
} = usePlanFeatureGate('redirect_url', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.form_settings.submission.redirect_upgrade'),
  modalDescription: () => t('editor.form_settings.submission.redirect_upgrade_desc'),
})
const {
  isAllowed: canEditSubmissions,
  minimumPlanLabel: editableSubmissionsPlanLabel,
  requestUpgrade: requestEditableSubmissionsUpgrade,
} = usePlanFeatureGate('editable_submissions', {
  workspace: planWorkspace,
  modalTitle: () => t('editor.form_settings.submission.editable_upgrade_title'),
  modalDescription: () => t('editor.form_settings.submission.editable_upgrade_desc', { plan: editableSubmissionsPlanLabel.value }),
})

const submissionOptions = ref({})
const submissionModes = reactive({
  databaseAction: computed({
    get: () => submissionOptions.value.databaseAction,
    set: (value) => onDatabaseActionChange(value),
  }),
  submissionMode: computed({
    get: () => submissionOptions.value.submissionMode,
    set: (value) => onSubmissionModeChange(value),
  }),
})

const onDatabaseActionChange = (value) => {
  if (value === 'update' && !canUpdateRecords.value) {
    requestDatabaseUpdateUpgrade()
    return
  }
  submissionOptions.value.databaseAction = value
  if (value === 'create') form.value.database_fields_update = null
}

const onCollectPartialChange = (value) => {
  if (value && !canCollectPartial.value) {
    requestCollectPartialUpgrade()
    return
  }
  form.value.enable_partial_submissions = value
}

// The settings that rule a draft out, in the order the server checks them.
const saveForLaterBlockedBy = computed(() => {
  if (privacyPresetIsProtected.value) return 'save_for_later_off_protected'
  if (Array.isArray(form.value?.database_fields_update) && form.value.database_fields_update.length > 0) return 'save_for_later_off_update'
  if (form.value?.signing_evidence_profile === 'protected') return 'save_for_later_off_evidence'
  return null
})
const saveForLaterHelp = computed(() => t(`editor.form_settings.submission.${saveForLaterBlockedBy.value ?? 'save_for_later_help'}`))

const onSaveForLaterChange = (value) => {
  if (saveForLaterBlockedBy.value !== null) return
  if (value && !canCollectPartial.value) {
    requestSaveForLaterUpgrade()
    return
  }
  form.value.save_for_later = value
}

const onCollectIpChange = (value) => {
  if (value && !canCollectIp.value) {
    requestCollectIpUpgrade()
    return
  }
  form.value.enable_ip_tracking = value
}

const onSubmissionModeChange = (value) => {
  if (value === 'redirect' && !canRedirect.value) {
    requestRedirectUpgrade()
    return
  }
  submissionOptions.value.submissionMode = value
  if (value === 'default') form.value.redirect_url = null
}

// --- Submission retention ------------------------------------------------

const retentionUnits = computed(() => submissionRetentionUnits(t))
const retentionShortcuts = computed(() => submissionRetentionShortcuts(t))
const formHasSignature = computed(() => formCollectsSignatures(form.value))

const isRetentionEnabled = ref(Boolean(
  form.value.submission_retention_value
  && form.value.submission_retention_unit,
))

const retentionEnabled = computed({
  get: () => isRetentionEnabled.value,
  set: (enabled) => {
    isRetentionEnabled.value = enabled
    setSubmissionRetentionEnabled(form.value, enabled)
  },
})

const applyRetentionShortcut = (shortcut) => {
  applySubmissionRetentionShortcut(form.value, shortcut)
}

// Number inputs hand back strings, so the preset highlight has to compare
// numerically or a saved "1 year" never lights up its own button.
const isActiveRetentionShortcut = (shortcut) => (
  Number(form.value?.submission_retention_value) === shortcut.value
  && form.value?.submission_retention_unit === shortcut.unit
)

const retentionStatus = computed(() => {
  const value = form.value?.submission_retention_value
  const unit = form.value?.submission_retention_unit

  if (!retentionEnabled.value || !value || !unit) {
    return {
      label: t('editor.form_settings.submission.retention_status_kept'),
      icon: 'i-heroicons-archive-box',
      tone: 'neutral',
    }
  }

  return {
    label: submissionRetentionStatusLabel(t, value, unit),
    icon: 'i-heroicons-clock',
    tone: 'warning',
  }
})

watch(
  [
    () => form.value.submission_retention_value,
    () => form.value.submission_retention_unit,
  ],
  ([value, unit]) => {
    isRetentionEnabled.value = syncSubmissionRetentionEnabled(
      isRetentionEnabled.value,
      value,
      unit,
    )
  },
)

// Switching to a different form must not carry the previous form's toggle
// state across; recompute from scratch rather than syncing from it.
watch(() => form.value.id, () => {
  isRetentionEnabled.value = syncSubmissionRetentionEnabled(
    false,
    form.value.submission_retention_value,
    form.value.submission_retention_unit,
  )
})

const onEditableSubmissionsChange = (value) => {
  if (value && !canEditSubmissions.value) {
    requestEditableSubmissionsUpgrade()
    return
  }
  form.value.editable_submissions = value
}

const paidSettingModel = (key, allowed, requestUpgrade) => computed({
  get: () => form.value[key],
  set: (value) => {
    if (!allowed.value) {
      requestUpgrade()
      return
    }
    form.value[key] = value
  },
})

const paidSettings = computed(() => reactive({
  ...(form.value?.errors ? { errors: form.value.errors } : {}),
  enable_partial_submissions: computed({
    get: () => form.value.enable_partial_submissions,
    set: onCollectPartialChange,
  }),
  enable_ip_tracking: computed({
    get: () => form.value.enable_ip_tracking,
    set: onCollectIpChange,
  }),
  save_for_later: computed({
    get: () => canCollectPartial.value && saveForLaterBlockedBy.value === null && form.value.save_for_later !== false,
    set: onSaveForLaterChange,
  }),
  editable_submissions: computed({
    get: () => form.value.editable_submissions,
    set: onEditableSubmissionsChange,
  }),
  database_fields_update: paidSettingModel('database_fields_update', canUpdateRecords, requestDatabaseUpdateUpgrade),
  clear_empty_fields_on_update: paidSettingModel('clear_empty_fields_on_update', canUpdateRecords, requestDatabaseUpdateUpgrade),
  redirect_url: paidSettingModel('redirect_url', canRedirect, requestRedirectUpgrade),
  editable_submissions_button_text: paidSettingModel('editable_submissions_button_text', canEditSubmissions, requestEditableSubmissionsUpgrade),
}))

const filterableFields = computed(() => {
  if (submissionOptions.value.databaseAction !== "update") return []
  return form.value.properties
    .filter((field) => {
      return (
        !field.hidden &&
        !["files", "signature", "multi_select", "matrix", 'payment'].includes(field.type)
      )
    })
    .map((field) => {
      return {
        name: field.name,
        value: field.id,
      }
    })
})

watch(
  [form, () => form.value?.redirect_url, () => form.value?.database_fields_update],
  ([currentForm, redirectUrl, updateFields], [previousForm, previousRedirectUrl, previousUpdateFields] = []) => {
    if (!currentForm) return
    if (currentForm !== previousForm || redirectUrl !== previousRedirectUrl) {
      submissionOptions.value.submissionMode = redirectUrl ? 'redirect' : 'default'
    }
    if (currentForm !== previousForm || updateFields !== previousUpdateFields) {
      submissionOptions.value.databaseAction = updateFields ? 'update' : 'create'
    }
  },
  { immediate: true },
)

// The inherited Stripe block charges before sending and needs auto-save; a
// Cardcom block charges after the response is saved.
const hasPaymentBlock = computed(() => {
  return (form.value?.properties ?? []).some(property => property?.type === 'payment' && !isProviderPaymentBlock(property))
})

// A Cardcom block cannot live with editable responses, record updates or a
// signing round; the save is refused in the same words (PaymentFormConflicts).
const providerPaymentBlock = computed(() => findPaymentBlock(form.value?.properties))
const signingRoundOn = computed(() => !!form.value?.signing_flow_enabled
  && Array.isArray(form.value?.signing_flow_steps)
  && form.value.signing_flow_steps.length > 0)

const isFocused = computed(() => form.value?.presentation_style === 'focused')

onMounted(() => {
  // Ensure translations is a plain, writable object (avoid writing into readonly proxies)
  const t = form.value?.translations
  if (!t || typeof t !== 'object' || Array.isArray(t)) {
    form.value.translations = {}
  } else {
    form.value.translations = { ...t }
  }
})

const focusedNextText = computed({
  get() {
    return form.value?.translations?.focused_next_button_text || ''
  },
  set(val) {
    const current = form.value?.translations && typeof form.value.translations === 'object' ? form.value.translations : {}
    // Replace the entire translations object to avoid setting into a readonly proxy
    form.value.translations = { ...current, focused_next_button_text: val }
  }
})

/* ---------------------------------------------------------------------------
 * Formy PDF feature (Phase 2)
 *
 * `forms.pdf_settings` is a JSON column persisted server-side. The UI
 * exposes individual toggles backed by computed v-model wrappers that
 * write back through a single replace-the-whole-object dance — same
 * pattern as `translations` above — to avoid mutating readonly proxies
 * exposed by the working-form store.
 *
 * The master gate is server-side (`config('pdf.enabled')`); this panel
 * is shown to owners regardless so they can pre-configure delivery
 * channels before Browsershot is provisioned in production.
 * ------------------------------------------------------------------------- */
const pdfFeatureVisible = computed(() => true)

function readPdfSetting(key, fallback) {
  return readFormPdfSetting(form.value, key, fallback)
}

function writePdfSetting(key, value) {
  writePdfSettings({ [key]: value })
}

function writePdfSettings(patch) {
  form.value.pdf_settings = patchPdfSettings(form.value, patch)
}

const pdfEnabled = computed({
  get: () => Boolean(readPdfSetting('enabled', false)),
  set: (val) => writePdfSetting('enabled', Boolean(val))
})
/**
 * Single honest toggle for "attach the PDF to notification emails".
 *
 * `attach_to_owner_email` and `attach_to_respondent_email` are two keys for
 * what is, from this panel, a single decision: "does the PDF ride along on
 * the emails this form sends". Two separate switches implied Formy mails
 * form-fillers a confirmation on its own — it does not; reaching the person
 * who filled the form requires an Email Notification integration addressed
 * to an email field.
 *
 * Per-integration control does exist (`FormIntegration->data.attach_pdf`,
 * which the submission-copy shortcut sets), and it wins over these keys.
 * This toggle stays the form-wide default: it writes both keys and reads
 * them with OR, so previously-saved forms keep their exact behaviour.
 */
const pdfAttachToEmails = computed({
  get: () => Boolean(readPdfSetting('attach_to_owner_email', false)) ||
    Boolean(readPdfSetting('attach_to_respondent_email', false)),
  set: (val) => writePdfSettings({
    attach_to_owner_email: Boolean(val),
    attach_to_respondent_email: Boolean(val)
  })
})

/**
 * Who the attached PDF would actually reach.
 *
 * The toggle above promises to attach the PDF to "the form's email
 * notifications", but those are configured on a different page, and a form
 * has none until someone creates one. Enabling the toggle on such a form is
 * a silent no-op — the most expensive kind, because it looks like it worked.
 * Reading the integrations here lets the panel say so instead.
 */
const { list: listFormIntegrations } = useFormIntegrations()
const formIdForIntegrations = computed(() => form.value?.id ?? null)
const { data: formIntegrations, isPending: integrationsPending } =
  listFormIntegrations(formIdForIntegrations)

const pdfEmailNotifications = computed(
  () => getActiveEmailNotifications(formIntegrations.value),
)

// An unsaved form has no integrations to fetch, and a form still loading has
// none *yet*. Claiming "nobody will receive this" in either case would be a
// worse lie than saying nothing.
const pdfRecipientsKnown = computed(
  () => Boolean(formIdForIntegrations.value) && !integrationsPending.value,
)

const pdfRecipientsLabel = computed(
  () => getEmailRecipientsLabel(formIntegrations.value),
)

const route = useRoute()
const integrationsRoute = computed(() => {
  const slug = form.value?.slug ?? route.params?.slug
  return slug ? { name: 'forms-slug-show-integrations', params: { slug } } : null
})

const pdfShowOnThankYou = computed({
  get: () => Boolean(readPdfSetting('show_on_thank_you', false)),
  set: (val) => writePdfSetting('show_on_thank_you', Boolean(val))
})
const pdfIncludeSignatureCertificate = computed({
  get: () => Boolean(readPdfSetting('include_signature_certificate', false)),
  set: (val) => writePdfSetting('include_signature_certificate', Boolean(val))
})
/**
 * Hidden fields are internal plumbing (URL-prefilled routing keys, scoring,
 * margins, UTM capture) that the respondent never saw, and the same PDF is
 * attached to their own copy of their answers. It is redacted by default;
 * this is the deliberate opt-in for authors who print internal paperwork.
 */
const pdfIncludeHiddenFields = computed({
  get: () => Boolean(readPdfSetting('include_hidden_fields', false)),
  set: (val) => writePdfSetting('include_hidden_fields', Boolean(val))
})
const pdfWebhooksMode = computed({
  // Server stores `null|'url'|'url+base64'`; UI uses 'off' for the
  // no-include selection so FlatSelectInput renders cleanly.
  get: () => {
    const raw = readPdfSetting('include_in_webhooks', null)
    return raw === 'url' || raw === 'url+base64' ? raw : 'off'
  },
  set: (val) => writePdfSetting('include_in_webhooks', val === 'off' ? null : val)
})
</script>
