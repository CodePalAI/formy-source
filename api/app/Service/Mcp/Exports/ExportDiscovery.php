<?php

namespace App\Service\Mcp\Exports;

use App\Models\Forms\Form;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\Gate;

final readonly class ExportDiscovery
{
    public function __construct(private McpReadAccess $access, private OperationRegistry $operations)
    {
    }

    public function allowed(McpCredentialContext $context): bool
    {
        $requirements = $this->operations->get('submissions.export')->authorization;
        $grants = [...$requirements->grants, ...$requirements->disclosureGrants, Grant::SensitiveDataRead];
        foreach ($grants as $grant) {
            if (! in_array($grant->value, $context->scopeCeiling(), true)) {
                return false;
            }
        }
        foreach ($context->grants()->selection()['workspaces'] as $scope) {
            foreach ($grants as $grant) {
                if (! in_array($grant->value, $scope['grants'], true)) {
                    continue 2;
                }
            }
            $formIds = $scope['forms'] === null ? null : array_column(array_filter(
                $scope['forms'],
                fn (array $form) => $form['field_ids'] === null || $form['field_ids'] !== [],
            ), 'form_id');
            if ($formIds === []) {
                continue;
            }
            try {
                $workspace = $this->access->workspace($context, $scope['workspace_id']);
                $query = Form::query()->where('workspace_id', $workspace->id)->orderBy('id');
                if ($formIds !== null) {
                    $query->whereKey($formIds);
                }
                $form = $query->first(['id', 'workspace_id', 'definition_revision']);
                if ($form !== null && Gate::forUser($this->access->actor($context))->allows('view', $form)) {
                    return true;
                }
            } catch (AuthorizationException|ModelNotFoundException|McpRuntimeFailure) {
                continue;
            }
        }

        return false;
    }
}
