<?php

namespace App\Service\Plans;

enum EntitlementProfile: string
{
    case FormDefinition = 'form_definition.full';
    case WorkspaceRead = 'workspace.entitlements.read';
    case AccountWorkspaces = 'account.workspace_entitlements';
    case SubmissionQuota = 'submission.quota';

    public const VERSION = 1;
    public const WRITER_GENERATION = 1;

    public function includesAccountWorkspaces(): bool
    {
        return $this === self::AccountWorkspaces;
    }

    public function includesQuotaWorkspaces(): bool
    {
        return $this === self::SubmissionQuota;
    }
}
