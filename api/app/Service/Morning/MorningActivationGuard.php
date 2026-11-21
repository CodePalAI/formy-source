<?php

namespace App\Service\Morning;

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningConnection;
use App\Service\Morning\Config\MorningIntegrationSettings;

/**
 * The single place that decides a Morning integration may go live.
 *
 * Saving a draft is always allowed — an admin needs to be able to leave a
 * half-configured integration and come back to it. Activation is different:
 * from that moment a real submission produces a real, permanent document, so
 * it requires both a locally complete configuration and a fresh provider
 * preview that proves Morning accepts it.
 */
class MorningActivationGuard
{
    public function __construct(
        private readonly MorningConfigurationValidator $validator,
        private readonly MorningPreviewService $previews,
    ) {
    }

    /**
     * Configuring Morning at all is a workspace-admin act.
     *
     * `manageIntegrations` resolves to any non-readonly member, which is the
     * right bar for a Slack webhook and the wrong one here: choosing the
     * connection decides which business a document is issued in the name of,
     * and activating decides that submissions start producing permanent tax
     * documents. Neither belongs to someone who was added to edit a form.
     */
    public function assertAdministrable(Form $form): void
    {
        abort_unless(
            $form->workspace && $form->workspace->isAdminUser(auth()->user()),
            403,
            trans('messages.morning.admin_only'),
        );
    }

    /**
     * @param array<string, mixed> $integrationData the envelope about to be persisted
     */
    public function assertCanPersist(Form $form, array $integrationData): void
    {
        $this->assertAdministrable($form);

        if (($integrationData['status'] ?? null) !== FormIntegration::STATUS_ACTIVE) {
            return;
        }

        $settings = MorningIntegrationSettings::fromArray($integrationData['data'] ?? []);
        $connection = $this->resolveConnection($form, $settings);

        $problems = $this->validator->problems($form, $settings, $connection);

        if ($this->validator->hasBlockingProblem($problems)) {
            throw new MorningConfigurationException($problems);
        }

        if (!$this->previews->hasFreshPreview($form, $settings, $connection)) {
            throw new MorningConfigurationException($problems, 'preview_required');
        }
    }

    public function resolveConnection(Form $form, MorningIntegrationSettings $settings): ?MorningConnection
    {
        if ($settings->connectionId === null) {
            return null;
        }

        // Scoped to the workspace rather than looked up by id alone: a
        // connection id from another workspace must read as "missing", not as
        // someone else's credentials.
        return MorningConnection::query()
            ->where('workspace_id', $form->workspace_id)
            ->find($settings->connectionId);
    }
}
