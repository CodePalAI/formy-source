<?php

namespace App\Service\Integrations\Drive;

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\DriveSubmissionDelivery;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;

class DriveDeliveryGuard
{
    public static function enabled(): bool
    {
        return (bool) config('google_drive.enabled', false)
            && (bool) config('google_drive.delivery_receipts_enabled', false);
    }

    public static function accountHash(OAuthProvider $provider): string
    {
        return hash('sha256', implode('|', [
            $provider->getRawOriginal('provider'),
            $provider->id,
            $provider->user_id,
            $provider->provider_user_id,
        ]));
    }

    public function integrationError(Form $form, FormIntegration $integration): ?string
    {
        if ($integration->integration_id !== DriveDeliveryRegistrar::INTEGRATION_ID
            || (int) $integration->form_id !== (int) $form->id) {
            return 'drive_binding_invalid';
        }
        if ($integration->trashed() || $integration->status !== FormIntegration::STATUS_ACTIVE) {
            return 'drive_integration_inactive';
        }

        $provider = $integration->provider;
        if (!$provider || $provider->provider !== OAuthProviderService::Google
            || trim((string) $provider->provider_user_id) === '') {
            return 'drive_account_unavailable';
        }
        if (!$form->workspace?->hasProvider((int) $provider->id)) {
            return 'drive_account_not_in_workspace';
        }
        if (!in_array('https://www.googleapis.com/auth/drive.file', $provider->scopes ?? [], true)) {
            return 'drive_scope_missing';
        }

        return null;
    }

    public function deliveryError(DriveSubmissionDelivery $delivery): ?string
    {
        if (!self::enabled()) {
            return 'drive_delivery_disabled';
        }
        if ($delivery->payload_version !== DriveSubmissionDelivery::PAYLOAD_VERSION) {
            return 'drive_payload_version_unsupported';
        }
        if (!is_array($delivery->payload)
            || !is_array($delivery->payload['answers'] ?? null)
            || !is_array($delivery->payload['schema']['properties'] ?? null)
            || DriveDeliveryRegistrar::sourceHash($delivery->payload['answers']) !== $delivery->source_hash) {
            return 'drive_snapshot_unavailable';
        }

        $delivery->load(['form.workspace', 'submission', 'formIntegration.provider', 'provider']);
        $form = $delivery->form;
        $integration = $delivery->formIntegration;
        if (!$form || !$delivery->submission || !$integration
            || (int) $delivery->submission->form_id !== (int) $delivery->form_id
            || (int) $form->workspace_id !== (int) $delivery->workspace_id
            || $delivery->submission->status !== FormSubmission::STATUS_COMPLETED) {
            return 'drive_source_unavailable';
        }
        if ((int) $integration->oauth_id !== (int) $delivery->oauth_id
            || !$delivery->provider
            || self::accountHash($delivery->provider) !== $delivery->account_hash) {
            return 'drive_account_changed';
        }

        return $this->integrationError($form, $integration);
    }
}
