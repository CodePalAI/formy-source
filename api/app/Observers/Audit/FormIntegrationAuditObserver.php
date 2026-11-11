<?php

namespace App\Observers\Audit;

use App\Models\Integration\FormIntegration;
use App\Service\Audit\AuditLogger;

/**
 * Integration lifecycle — which connector was attached to which form, by whom,
 * and when it was switched off.
 *
 * `data` is never copied onto the row. Integration settings are exactly where
 * webhook secrets, API keys and OAuth tokens live, and an audit log is a table
 * a lot of people can read for a long time. The connector id, the form and the
 * status are enough to answer every question this log exists for.
 */
class FormIntegrationAuditObserver
{
    public function created(FormIntegration $integration): void
    {
        AuditLogger::recordAfterCommit('integration.created', [
            'target' => $integration,
            'workspace_id' => $integration->form?->workspace_id,
            'summary' => 'Integration added to a form.',
            'meta' => array_filter([
                'integration_id' => $integration->integration_id,
                'form_id' => $integration->form_id,
                'form_title' => $integration->form?->title,
                'form_slug' => $integration->form?->slug,
                'status' => $integration->status,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function updated(FormIntegration $integration): void
    {
        $changed = array_values(array_diff(array_keys($integration->getChanges()), ['updated_at']));
        if ($changed === []) {
            return;
        }

        // Enabling or disabling a connector is a different event from
        // reconfiguring one, and it is the one that explains "why did this
        // form stop sending emails".
        $statusChanged = in_array('status', $changed, true);

        AuditLogger::recordAfterCommit($statusChanged ? 'integration.status_changed' : 'integration.updated', [
            'target' => $integration,
            'workspace_id' => $integration->form?->workspace_id,
            'summary' => $statusChanged
                ? 'Integration enabled or disabled.'
                : 'Integration settings changed.',
            'meta' => array_filter([
                'integration_id' => $integration->integration_id,
                'form_id' => $integration->form_id,
                'form_slug' => $integration->form?->slug,
                'changed' => $changed,
                'status_from' => $statusChanged ? $integration->getOriginal('status') : null,
                'status_to' => $statusChanged ? $integration->status : null,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function deleted(FormIntegration $integration): void
    {
        AuditLogger::recordAfterCommit('integration.deleted', [
            'target' => $integration,
            'workspace_id' => $integration->form?->workspace_id,
            'summary' => 'Integration removed from a form.',
            'meta' => array_filter([
                'integration_id' => $integration->integration_id,
                'form_id' => $integration->form_id,
                'form_slug' => $integration->form?->slug,
            ], static fn ($value) => $value !== null),
        ]);
    }
}
