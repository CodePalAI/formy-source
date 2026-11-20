<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Integration\FormIntegration;
use App\Open\RecipientChips;
use App\Service\Plans\PlanPolicy;
use DOMDocument;
use DOMElement;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

class EmailFieldSubmissionCopyService
{
    public const PURPOSE = 'email_field_submission_copy';

    public function status(Form $form, string $fieldId): array
    {
        $field = $this->findField($form, $fieldId);
        if ($field === null) {
            return $this->missingFieldStatus($form, $fieldId);
        }
        if (($field['type'] ?? null) !== 'email') {
            throw ValidationException::withMessages([
                'field_id' => trans('messages.submission_copy.field_not_email'),
            ]);
        }

        return $this->buildStatus(
            $form,
            $field,
            $form->integrations()
                ->where('integration_id', 'email')
                ->get()
        );
    }

    public function configure(User $actor, Form $form, int $expectedRevision, string $fieldId, bool $enabled, ?int $attachToIntegrationId = null): array
    {
        return app(FormDefinitionOperations::class)->locked($actor, $form, $expectedRevision, function (Form $lockedForm) use ($actor, $fieldId, $enabled, $attachToIntegrationId): array {
            Gate::forUser($actor)->authorize('manageIntegrations', $lockedForm);
            $field = $this->requireEmailField($lockedForm, $fieldId);

            if ($enabled) {
                $this->assertCanEnable($lockedForm);
            }

            $integrations = FormIntegration::withTrashed()
                ->where('form_id', $lockedForm->id)
                ->where('integration_id', 'email')
                ->lockForUpdate()
                ->get();

            if ($enabled) {
                $this->enable($lockedForm, $field, $integrations, $attachToIntegrationId);
            } else {
                $this->disable($lockedForm, $fieldId, $integrations);
            }

            $lockedForm->refresh();

            return $this->buildStatus(
                $lockedForm,
                $field,
                $lockedForm->integrations()
                    ->where('integration_id', 'email')
                    ->get()
            );
        });
    }

    /**
     * Pause or resume the notification this field's panel is describing, so the
     * owner does not have to leave the editor to stop mail for a moment.
     */
    public function setPaused(User $actor, Form $form, int $expectedRevision, string $fieldId, bool $paused): array
    {
        return app(FormDefinitionOperations::class)->locked($actor, $form, $expectedRevision, function (Form $lockedForm) use ($actor, $fieldId, $paused): array {
            Gate::forUser($actor)->authorize('manageIntegrations', $lockedForm);
            $field = $this->requireEmailField($lockedForm, $fieldId);

            $integrations = $lockedForm->integrations()
                ->where('integration_id', 'email')
                ->lockForUpdate()
                ->get();

            $integration = $this->describingIntegration($integrations, $fieldId);
            if ($integration === null) {
                throw ValidationException::withMessages([
                    'field_id' => trans('messages.submission_copy.nothing_to_pause'),
                ]);
            }

            $integration->update([
                'status' => $paused
                    ? FormIntegration::STATUS_INACTIVE
                    : FormIntegration::STATUS_ACTIVE,
            ]);

            if (! $paused) {
                $this->enableEmailPdfSettings($lockedForm);
            } else {
                $this->disableUnusedEmailPdfSettings($lockedForm);
            }

            $lockedForm->refresh();

            return $this->buildStatus(
                $lockedForm,
                $field,
                $lockedForm->integrations()
                    ->where('integration_id', 'email')
                    ->get()
            );
        });
    }

    /**
     * Re-derives the managed integration from the form's current fields.
     *
     * The row lock below is a silent no-op outside a transaction, which would
     * let a concurrent update duplicate or resurrect a managed integration, so
     * this self-wraps rather than trusting every caller to provide one.
     */
    public function reconcile(Form $form, bool $saveSettings = true): void
    {
        if (! DB::transactionLevel()) {
            DB::transaction(fn () => $this->reconcile($form, $saveSettings));

            return;
        }

        $integrations = $form->integrations()
            ->where('integration_id', 'email')
            ->lockForUpdate()
            ->get();
        $plan = $this->reconciliationPlan($form, $integrations);
        foreach ($plan['delete'] as $integration) {
            $integration->delete();
        }
        foreach ($plan['update'] as [$integration, $attributes]) {
            $integration->update($attributes);
        }
        if ($form->pdf_settings !== $plan['pdf_settings']) {
            $form->pdf_settings = $plan['pdf_settings'];
            if ($saveSettings) {
                $form->save();
            }
        }
    }

    public function projectedPdfSettings(Form $form): ?array
    {
        return $this->reconciliationPlan($form, $form->integrations()->where('integration_id', 'email')->get())['pdf_settings'];
    }

    private function reconciliationPlan(Form $form, \Illuminate\Support\Collection $integrations): array
    {
        $updates = [];
        $deleted = [];
        $keptFieldIds = [];
        $hasActiveEmail = false;
        foreach ($integrations->sortByDesc(fn (FormIntegration $integration) => $integration->status === FormIntegration::STATUS_ACTIVE) as $integration) {
            if (!$this->isManaged($integration)) {
                $hasActiveEmail = $hasActiveEmail || $integration->status === FormIntegration::STATUS_ACTIVE;
                continue;
            }
            $fieldId = (string) ($integration->data->recipient_field_id ?? '');
            $field = $this->findField($form, $fieldId);
            if ($field === null || ($field['type'] ?? null) !== 'email' || isset($keptFieldIds[$fieldId])) {
                $remaining = $this->stripFieldMention((string) ($integration->data->send_to ?? ''), $fieldId);
                if (!$this->hasRecipient($remaining)) {
                    $deleted[] = $integration;
                    continue;
                }
                $data = (array) $integration->data;
                unset($data['purpose'], $data['recipient_field_id']);
                $data['send_to'] = $remaining;
                $updates[] = [$integration, ['data' => $data]];
            } else {
                $keptFieldIds[$fieldId] = true;
                $data = (array) $integration->data;
                $data['purpose'] = self::PURPOSE;
                $data['recipient_field_id'] = $fieldId;
                $data['send_to'] = $this->syncFieldMention((string) ($integration->data->send_to ?? ''), $field);
                $data = array_merge($data, $this->refreshDefaultCopy($form, $data));
                if ((array) $integration->data !== $data) {
                    $updates[] = [$integration, ['data' => $data, 'oauth_id' => null]];
                }
            }
            $hasActiveEmail = $hasActiveEmail || $integration->status === FormIntegration::STATUS_ACTIVE;
        }

        return [
            'delete' => $deleted,
            'update' => $updates,
            'pdf_settings' => $deleted !== [] && !$hasActiveEmail
                ? $this->withoutEmailPdfSettings((array) $form->pdf_settings)
                : $form->pdf_settings,
        ];
    }

    public function protectClientWrite(
        Form $form,
        array $integrationData,
        ?FormIntegration $existingIntegration = null
    ): array {
        $data = (array) ($integrationData['data'] ?? []);
        // `default_copy_hash` decides whether reconcile() may rewrite the
        // subject and body, so it is server-owned: a client must not be able
        // to stamp its own text as "still the default".
        unset($data['purpose'], $data['recipient_field_id'], $data['default_copy_hash']);
        $integrationData['data'] = $data;

        if ($existingIntegration === null || ! $this->isManaged($existingIntegration)) {
            return $integrationData;
        }

        // Re-derive the stamp from what the client actually sent: if the copy
        // still matches the generated default verbatim it stays eligible for
        // a title refresh, and the moment the owner edits a character it is
        // theirs to keep.
        $data = array_merge($data, $this->stampIfStillDefault($form, $data));

        $fieldId = (string) ($existingIntegration->data->recipient_field_id ?? '');
        $field = $this->findField($form, $fieldId);
        if ($field === null || ($field['type'] ?? null) !== 'email') {
            $integrationData['status'] = FormIntegration::STATUS_INACTIVE;
            $integrationData['integration_id'] = 'email';
            $integrationData['oauth_id'] = null;
            $integrationData['data'] = array_merge($data, [
                'purpose' => self::PURPOSE,
                'recipient_field_id' => $fieldId,
                'send_to' => (string) ($existingIntegration->data->send_to ?? ''),
            ]);

            return $integrationData;
        }

        // Recipients stay editable: owners may add other email fields or fixed
        // addresses next to the linked field. Removing the linked mention
        // altogether unlinks the integration, which then behaves like any other
        // email notification.
        $sendTo = (string) ($data['send_to'] ?? '');
        if (! $this->mentionsField($sendTo, $fieldId)) {
            return $integrationData;
        }

        // The pause toggle stays under the owner's control: only the link
        // metadata is server-owned.
        $integrationData['integration_id'] = 'email';
        $integrationData['oauth_id'] = null;
        $integrationData['data'] = array_merge($data, [
            'purpose' => self::PURPOSE,
            'recipient_field_id' => $fieldId,
            'send_to' => $this->syncFieldMention($sendTo, $field),
        ]);

        return $integrationData;
    }

    public function isManaged(FormIntegration $integration): bool
    {
        return $integration->integration_id === 'email'
            && ($integration->data->purpose ?? null) === self::PURPOSE
            && is_string($integration->data->recipient_field_id ?? null);
    }

    public function cleanupPdfSettingsAfterEmailIntegrationDeletion(Form $form): void
    {
        $this->disableUnusedEmailPdfSettings($form);
    }

    private function enable(Form $form, array $field, Collection $integrations, ?int $attachToIntegrationId = null): void
    {
        $fieldId = (string) $field['id'];

        if ($attachToIntegrationId !== null) {
            $this->attachToIntegration($form, $field, $integrations, $attachToIntegrationId);

            return;
        }

        $customIntegration = $integrations
            ->filter(fn (FormIntegration $integration): bool => ! $integration->trashed())
            ->sortByDesc(fn (FormIntegration $integration): int => $integration->status === FormIntegration::STATUS_ACTIVE ? 1 : 0)
            ->first(function (FormIntegration $integration) use ($fieldId): bool {
                return ! $this->isManaged($integration)
                    && $this->mentionsField((string) ($integration->data->send_to ?? ''), $fieldId);
            });
        $managedIntegrations = $integrations
            ->filter(function (FormIntegration $integration) use ($fieldId): bool {
                return $this->isManaged($integration)
                    && (string) $integration->data->recipient_field_id === $fieldId;
            })
            ->values();

        if ($customIntegration !== null) {
            if ($customIntegration->status !== FormIntegration::STATUS_ACTIVE) {
                $customIntegration->update(['status' => FormIntegration::STATUS_ACTIVE]);
            }
            $managedIntegrations
                ->filter(fn (FormIntegration $integration): bool => ! $integration->trashed())
                ->each(fn (FormIntegration $integration) => $this->releaseOrDelete($integration, $fieldId));
            $this->markIntegrationAttachesPdf($customIntegration);
            $this->enableEmailPdfSettings($form);

            return;
        }

        /** @var FormIntegration|null $managedIntegration */
        $managedIntegration = $managedIntegrations
            ->first(fn (FormIntegration $integration): bool => ! $integration->trashed())
            ?? $managedIntegrations->first();
        if ($managedIntegration === null) {
            $managedIntegration = new FormIntegration([
                'form_id' => $form->id,
                'integration_id' => 'email',
            ]);
        } elseif ($managedIntegration->trashed()) {
            $managedIntegration->restore();
        }

        $existingData = (array) ($managedIntegration->data ?? []);
        $managedIntegration->fill([
            'form_id' => $form->id,
            'integration_id' => 'email',
            'status' => FormIntegration::STATUS_ACTIVE,
            'logic' => (array) ($managedIntegration->logic ?? []),
            'oauth_id' => null,
            'data' => array_merge(
                $this->defaultIntegrationData($form),
                $existingData,
                [
                    'purpose' => self::PURPOSE,
                    'recipient_field_id' => $fieldId,
                    'send_to' => $this->syncFieldMention((string) ($existingData['send_to'] ?? ''), $field),
                ]
            ),
        ]);
        $managedIntegration->save();

        $managedIntegrations
            ->reject(fn (FormIntegration $integration): bool => $integration->is($managedIntegration))
            ->filter(fn (FormIntegration $integration): bool => ! $integration->trashed())
            // A duplicate may still carry recipients the owner added to it.
            ->each(fn (FormIntegration $integration) => $this->releaseOrDelete($integration, $fieldId));

        $this->enableEmailPdfSettings($form);
    }

    /**
     * Add the field as one more recipient of a notification the owner already
     * built, instead of forking a second one that is nearly identical. The
     * integration stays the owner's — it is not marked managed, so its subject,
     * logic and other recipients keep working exactly as before.
     */
    private function attachToIntegration(
        Form $form,
        array $field,
        Collection $integrations,
        int $attachToIntegrationId
    ): void {
        $fieldId = (string) $field['id'];
        $target = $integrations->first(function (FormIntegration $integration) use ($attachToIntegrationId, $fieldId): bool {
            // The same eligibility the panel offers. Without this an id that the
            // panel never listed — another field's managed notification, say —
            // would take on this field's mention while keeping the other field's
            // link metadata, leaving both fields describing a row neither of
            // them owns and neither of them can recover.
            return $integration->id === $attachToIntegrationId
                && $this->canAttachTo($integration, $fieldId);
        });

        if ($target === null) {
            throw ValidationException::withMessages([
                'integration_id' => trans('messages.submission_copy.integration_not_found'),
            ]);
        }

        $data = (array) $target->data;
        $data['send_to'] = $this->syncFieldMention((string) ($data['send_to'] ?? ''), $field);
        $target->update([
            'data' => $data,
            'status' => FormIntegration::STATUS_ACTIVE,
        ]);

        // A managed integration for the same field would now be a duplicate.
        $integrations
            ->filter(function (FormIntegration $integration) use ($fieldId, $target): bool {
                return ! $integration->trashed()
                    && ! $integration->is($target)
                    && $this->isManaged($integration)
                    && (string) $integration->data->recipient_field_id === $fieldId;
            })
            ->each(fn (FormIntegration $integration) => $this->releaseOrDelete($integration, $fieldId));

        $this->enableEmailPdfSettings($form);
    }

    private function disable(Form $form, string $fieldId, Collection $integrations): void
    {
        $integrations
            ->filter(function (FormIntegration $integration) use ($fieldId): bool {
                if ($integration->trashed()) {
                    return false;
                }

                // Both the shortcut's own notification and one the owner built
                // by hand: "stop sending a copy to this field" has to mean the
                // same thing on either.
                return ($this->isManaged($integration)
                    && (string) $integration->data->recipient_field_id === $fieldId)
                    || $this->mentionsField((string) ($integration->data->send_to ?? ''), $fieldId);
            })
            ->each(fn (FormIntegration $integration) => $this->releaseOrDelete($integration, $fieldId));

        $this->disableUnusedEmailPdfSettings($form);
    }

    /**
     * Stop a managed integration from following the field without throwing away
     * anything else the owner built on it. The linked mention is only ever one
     * recipient among several, and the subject, content and appearance are the
     * owner's work — so the row is deleted only when the field was the whole
     * reason it existed.
     *
     * @return bool whether the integration was deleted
     */
    private function releaseOrDelete(FormIntegration $integration, string $fieldId): bool
    {
        $remaining = $this->stripFieldMention(
            (string) ($integration->data->send_to ?? ''),
            $fieldId
        );

        if (! $this->hasRecipient($remaining)) {
            if (! $this->isManaged($integration)) {
                // The shortcut did not create this one: its subject, content and
                // logic are the owner's work, and stripping its only recipient
                // would leave a notification that can never deliver. Pause it
                // intact instead — re-enabling the shortcut picks it back up.
                $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);

                return false;
            }

            $integration->delete();

            return true;
        }

        $data = (array) $integration->data;
        unset($data['purpose'], $data['recipient_field_id']);
        $data['send_to'] = $remaining;
        $integration->update(['data' => $data]);

        return false;
    }

    /**
     * Enabling a *respondent* copy must not start attaching PDFs to the
     * owner's own notification email — that is their setting to make. Only
     * the respondent flag is turned on here; the per-integration
     * `data.attach_pdf` decides the rest (see
     * FormEmailNotification::maybeAttachSubmissionPdf).
     */
    private function enableEmailPdfSettings(Form $form): void
    {
        $settings = (array) ($form->pdf_settings ?? []);
        $settings['enabled'] = true;
        $settings['attach_to_respondent_email'] = true;
        $settings['attach_to_owner_email'] = (bool) ($settings['attach_to_owner_email'] ?? false);
        $form->update(['pdf_settings' => $settings]);
    }

    private function markIntegrationAttachesPdf(FormIntegration $integration): void
    {
        $data = (array) ($integration->data ?? []);
        if (($data['attach_pdf'] ?? null) === true) {
            return;
        }

        $data['attach_pdf'] = true;
        $integration->update(['data' => $data]);
    }

    private function disableUnusedEmailPdfSettings(Form $form, bool $save = true): void
    {
        $hasActiveEmailIntegration = $form->integrations()
            ->where('integration_id', 'email')
            ->where('status', FormIntegration::STATUS_ACTIVE)
            ->exists();
        if ($hasActiveEmailIntegration) {
            return;
        }

        $form->pdf_settings = $this->withoutEmailPdfSettings((array) ($form->pdf_settings ?? []));
        if ($save) {
            $form->save();
        }
    }

    private function withoutEmailPdfSettings(array $settings): array
    {
        $settings['attach_to_owner_email'] = false;
        $settings['attach_to_respondent_email'] = false;
        $hasOtherDeliveryChannel = ! empty($settings['show_on_thank_you'])
            || ! empty($settings['include_in_webhooks']);
        $settings['enabled'] = $hasOtherDeliveryChannel;
        return $settings;
    }

    private function defaultIntegrationData(Form $form): array
    {
        return array_merge($this->defaultCopy($form), [
            // The workspace name is only a good From name when the owner
            // actually chose it — auto-provisioned workspaces carry a generic
            // literal. See EmailSenderName.
            'sender_name' => EmailSenderName::forWorkspace($form->workspace),
            'attach_pdf' => true,
            'include_submission_data' => true,
            'include_hidden_fields_submission_data' => false,
            'reply_to' => null,
            'link_edit_submission' => false,
            'logo_url' => null,
            'font_family' => null,
            'font_color' => null,
            'outer_background_color' => '#f0f0f0',
            'inner_background_color' => '#ffffff',
        ]);
    }

    /**
     * Subject and body are a snapshot of the form title, so they go stale the
     * moment the form is renamed. Stamp them with a fingerprint of exactly
     * what we generated; `refreshDefaultCopy()` uses it to tell "the owner
     * never touched this" from "the owner wrote their own words", and only
     * regenerates the former.
     *
     * They are rendered under the same locale the email itself renders in
     * (see FormEmailNotification::$locale) rather than the locale of whoever
     * happened to click the toggle — otherwise an English-UI owner stores an
     * English subject that arrives wrapped in a Hebrew template.
     *
     * @return array{subject:string, email_content:string, default_copy_hash:string}
     */
    private function defaultCopy(Form $form): array
    {
        $locale = (string) config('formy.mail_locale');
        $subject = trans('messages.notifications.submission_copy', [
            'form' => $form->title,
        ], $locale);
        $emailContent = '<p>' . e(trans('messages.notifications.submission_copy_body', [
            'form' => $form->title,
        ], $locale)) . '</p>';

        return [
            'subject' => $subject,
            'email_content' => $emailContent,
            'default_copy_hash' => self::copyHash($subject, $emailContent),
        ];
    }

    /**
     * Regenerate a still-untouched subject/body against the form's current
     * title. Returns the fields to overwrite, or an empty array when the
     * owner has edited the copy (or the integration predates the stamp).
     *
     * @return array<string, string>
     */
    private function refreshDefaultCopy(Form $form, array $data): array
    {
        $stamp = $data['default_copy_hash'] ?? null;
        if (! is_string($stamp) || $stamp === '') {
            return [];
        }

        $current = self::copyHash(
            (string) ($data['subject'] ?? ''),
            (string) ($data['email_content'] ?? ''),
        );
        if (! hash_equals($stamp, $current)) {
            return [];
        }

        $fresh = $this->defaultCopy($form);

        return $fresh['default_copy_hash'] === $stamp ? [] : $fresh;
    }

    private static function copyHash(string $subject, string $emailContent): string
    {
        return hash('sha256', $subject . "\0" . $emailContent);
    }

    /**
     * @return array{default_copy_hash?:string}
     */
    private function stampIfStillDefault(Form $form, array $data): array
    {
        $incoming = self::copyHash(
            (string) ($data['subject'] ?? ''),
            (string) ($data['email_content'] ?? ''),
        );

        return $incoming === $this->defaultCopy($form)['default_copy_hash']
            ? ['default_copy_hash' => $incoming]
            : [];
    }

    private function buildStatus(Form $form, array $field, Collection $integrations): array
    {
        $fieldId = (string) $field['id'];
        $integration = $this->describingIntegration($integrations, $fieldId);
        $isManaged = $integration !== null && $this->isManaged($integration);
        $settings = (array) ($form->pdf_settings ?? []);
        $pdfReady = ! empty($settings['enabled'])
            && (! empty($settings['attach_to_owner_email'])
                || ! empty($settings['attach_to_respondent_email']));
        $isPaused = $integration !== null
            && $integration->status !== FormIntegration::STATUS_ACTIVE;
        // "Is mail going out" and "does that mail carry the PDF" are two
        // different questions. Collapsing them hid the off switch from owners
        // whose integration was still delivering, so both are reported.
        $sending = $integration !== null && ! $isPaused;
        $canEnable = $this->canEnable($form);

        return [
            'state' => $integration === null
                ? 'off'
                : ($isManaged ? 'managed' : 'custom'),
            'enabled' => $integration !== null && $pdfReady && ! $isPaused,
            'paused' => $isPaused,
            'sending' => $sending,
            'pdf_ready' => $pdfReady,
            // The mention-span recipient of a managed copy cannot be resolved
            // without the plan feature, so a downgrade stops delivery even
            // though the integration is still ACTIVE. Report it rather than
            // showing a generic upgrade box.
            'paused_by_plan' => $isManaged && $sending && ! $canEnable,
            'integration_id' => $integration?->id,
            // The panel lists the real recipients instead of promising a copy
            // goes only to this field, which stopped being true once owners
            // could add more.
            'send_to' => (string) ($integration?->data->send_to ?? ''),
            'other_integrations' => $this->attachCandidates($integrations, $fieldId),
            'field_id' => $fieldId,
            'field_persisted' => true,
            'field_required' => (bool) ($field['required'] ?? false),
            'can_enable' => $canEnable,
            'pdf_settings' => $settings,
        ];
    }

    /**
     * The one notification the field's panel is talking about: its own managed
     * one if it has one, otherwise any notification that mentions the field.
     * An active integration always describes the state better than a paused one.
     */
    private function describingIntegration(Collection $integrations, string $fieldId): ?FormIntegration
    {
        $integrations = $integrations
            ->reject(fn (FormIntegration $integration): bool => $integration->trashed())
            ->sortByDesc(
                fn (FormIntegration $integration): int => $integration->status === FormIntegration::STATUS_ACTIVE ? 1 : 0
            );

        return $integrations->first(function (FormIntegration $integration) use ($fieldId): bool {
            return $this->isManaged($integration)
                && (string) $integration->data->recipient_field_id === $fieldId;
        }) ?? $integrations->first(function (FormIntegration $integration) use ($fieldId): bool {
            return ! $this->isManaged($integration)
                && $this->mentionsField((string) ($integration->data->send_to ?? ''), $fieldId);
        });
    }

    /**
     * Email notifications the field could be added to instead of forking a
     * second, nearly identical one.
     */
    private function attachCandidates(Collection $integrations, string $fieldId): array
    {
        return $integrations
            ->filter(fn (FormIntegration $integration): bool => $this->canAttachTo($integration, $fieldId))
            ->map(fn (FormIntegration $integration): array => [
                'id' => $integration->id,
                'send_to' => (string) ($integration->data->send_to ?? ''),
                'subject' => (string) ($integration->data->subject ?? ''),
                'active' => $integration->status === FormIntegration::STATUS_ACTIVE,
            ])
            ->values()
            ->all();
    }

    /**
     * A notification this field could join: one the owner built themselves, that
     * is not already sending to this field. Another field's managed
     * notification is off limits — it belongs to that field's panel.
     */
    private function canAttachTo(FormIntegration $integration, string $fieldId): bool
    {
        return ! $integration->trashed()
            && ! $this->isManaged($integration)
            && ! $this->mentionsField((string) ($integration->data->send_to ?? ''), $fieldId);
    }

    private function missingFieldStatus(Form $form, string $fieldId): array
    {
        return [
            'state' => 'off',
            'enabled' => false,
            'paused' => false,
            'sending' => false,
            'pdf_ready' => false,
            'paused_by_plan' => false,
            'integration_id' => null,
            'send_to' => '',
            'other_integrations' => [],
            'field_id' => $fieldId,
            'field_persisted' => false,
            'field_required' => false,
            'can_enable' => $this->canEnable($form),
            'pdf_settings' => (array) ($form->pdf_settings ?? []),
        ];
    }

    private function canEnable(Form $form): bool
    {
        return PlanPolicy::workspaceHasFeature($form->workspace, 'email_advanced_recipients')
            || $this->isUnmanagedSelfHosted();
    }

    private function assertCanEnable(Form $form): void
    {
        if ($this->isUnmanagedSelfHosted()) {
            return;
        }

        PlanPolicy::assertCanUseAdvancedEmailRecipients($form->workspace);
    }

    private function isUnmanagedSelfHosted(): bool
    {
        return config('app.self_hosted')
            && ! config('formy.managed_mail_transport');
    }

    private function requireEmailField(Form $form, string $fieldId): array
    {
        $field = $this->findField($form, $fieldId);
        if ($field === null) {
            throw ValidationException::withMessages([
                'field_id' => trans('messages.submission_copy.field_not_found'),
            ]);
        }
        if (($field['type'] ?? null) !== 'email') {
            throw ValidationException::withMessages([
                'field_id' => trans('messages.submission_copy.field_not_email'),
            ]);
        }

        return $field;
    }

    private function findField(Form $form, string $fieldId): ?array
    {
        foreach ((array) $form->properties as $property) {
            if (is_array($property) && (string) ($property['id'] ?? '') === $fieldId) {
                return $property;
            }
        }

        return null;
    }

    private function mentionForField(array $field, string $fallback = ''): string
    {
        $fieldId = htmlspecialchars((string) $field['id'], ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $fieldName = htmlspecialchars((string) ($field['name'] ?? ''), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

        return '<span mention="true" mention-field-id="' . $fieldId
            . '" mention-field-name="' . $fieldName
            . '" mention-fallback="' . htmlspecialchars($fallback, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8')
            . '" contenteditable="false" class="mention-item">'
            . $this->mentionLabel((string) ($field['name'] ?? ''))
            . '</span>';
    }

    /**
     * Mirrors `MentionInput.createMentionSpan` on the client, so a form save
     * does not rewrite the label the owner sees.
     */
    private function mentionLabel(string $fieldName): string
    {
        $label = mb_strlen($fieldName) > 25
            ? mb_substr($fieldName, 0, 25) . '...'
            : $fieldName;

        return htmlspecialchars($label, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    /**
     * Keep the linked field mention in sync (name changes, restoration) without
     * touching the other recipients the owner configured.
     */
    private function syncFieldMention(string $content, array $field): string
    {
        $fieldId = (string) $field['id'];

        if (! $this->mentionsField($content, $fieldId)) {
            $mention = $this->mentionForField($field);

            return trim($content) === '' ? $mention : rtrim($content) . '<br>' . $mention;
        }

        $synced = preg_replace_callback(
            $this->fieldMentionPattern($fieldId),
            function (array $matches) use ($field): string {
                // A fallback address is the owner's configuration, not ours.
                preg_match('/\bmention-fallback="([^"]*)"/i', $matches[0], $fallback);

                return $this->mentionForField(
                    $field,
                    html_entity_decode($fallback[1] ?? '', ENT_QUOTES | ENT_HTML5, 'UTF-8')
                );
            },
            $content
        );

        return $synced ?? $content;
    }

    /**
     * Drop the linked mention and tidy the separators it leaves behind, so what
     * is left is exactly the recipients the owner added themselves.
     */
    private function stripFieldMention(string $content, string $fieldId): string
    {
        $stripped = preg_replace($this->fieldMentionPattern($fieldId), '', $content) ?? $content;
        $stripped = preg_replace('/(?:\s|<br\s*\/?>|&nbsp;)*(<br\s*\/?>)(?:\s|<br\s*\/?>|&nbsp;)*/i', '<br>', $stripped) ?? $stripped;
        $stripped = preg_replace('/^(?:\s|<br\s*\/?>|&nbsp;)+/i', '', $stripped) ?? $stripped;
        $stripped = preg_replace('/(?:\s|<br\s*\/?>|&nbsp;)+$/i', '', $stripped) ?? $stripped;

        return trim($stripped);
    }

    private function hasRecipient(string $content): bool
    {
        if (str_contains($content, 'mention-field-id')) {
            return true;
        }

        return (bool) preg_match(
            '/[^\s<>@,;]+@[^\s<>@,;]+\.[A-Za-z]{2,}/',
            strip_tags(RecipientChips::expand($content))
        );
    }

    private function fieldMentionPattern(string $fieldId): string
    {
        $escapedFieldId = preg_quote(
            htmlspecialchars($fieldId, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'),
            '/'
        );

        return '/<span\b[^>]*\bmention-field-id="' . $escapedFieldId . '"[^>]*>.*?<\/span>/is';
    }

    private function mentionsField(string $content, string $fieldId): bool
    {
        if ($content === '' || ! str_contains($content, 'mention-field-id')) {
            return false;
        }

        $document = new DOMDocument();
        $internalErrors = libxml_use_internal_errors(true);
        $document->loadHTML(
            '<?xml encoding="UTF-8"><root>' . $content . '</root>',
            LIBXML_HTML_NOIMPLIED | LIBXML_HTML_NODEFDTD
        );
        libxml_clear_errors();
        libxml_use_internal_errors($internalErrors);

        foreach ($document->getElementsByTagName('span') as $element) {
            if ($element instanceof DOMElement
                && $element->hasAttribute('mention-field-id')
                && $element->getAttribute('mention-field-id') === $fieldId) {
                return true;
            }
        }

        return false;
    }
}
