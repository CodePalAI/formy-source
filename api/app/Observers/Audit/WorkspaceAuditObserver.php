<?php

namespace App\Observers\Audit;

use App\Models\Workspace;
use App\Service\Audit\AuditLogger;

/**
 * Workspace lifecycle. Low volume and high value: a workspace disappearing
 * takes every form in it, so "who deleted it and when" has to survive the
 * deletion itself.
 */
class WorkspaceAuditObserver
{
    public function created(Workspace $workspace): void
    {
        AuditLogger::recordAfterCommit('workspace.created', [
            'target' => $workspace,
            'workspace_id' => $workspace->id,
            'summary' => 'Workspace created.',
            'meta' => array_filter([
                'name' => $workspace->name,
                'owner_id' => $workspace->user_id,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function updated(Workspace $workspace): void
    {
        $changed = array_values(array_diff(array_keys($workspace->getChanges()), ['updated_at']));
        if ($changed === []) {
            return;
        }

        AuditLogger::recordAfterCommit('workspace.updated', [
            'target' => $workspace,
            'workspace_id' => $workspace->id,
            'summary' => 'Workspace settings changed.',
            'meta' => [
                'name' => $workspace->name,
                'changed' => $changed,
            ],
        ]);
    }

    public function deleted(Workspace $workspace): void
    {
        AuditLogger::recordAfterCommit('workspace.deleted', [
            'target' => $workspace,
            'workspace_id' => $workspace->id,
            'summary' => 'Workspace deleted.',
            'meta' => array_filter([
                'name' => $workspace->name,
                'owner_id' => $workspace->user_id,
            ], static fn ($value) => $value !== null),
        ]);
    }
}
