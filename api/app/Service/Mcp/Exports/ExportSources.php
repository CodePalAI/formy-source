<?php

namespace App\Service\Mcp\Exports;

use App\Models\Mcp\McpExportSource;
use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\StoredOperation;
use Illuminate\Support\Facades\DB;

final readonly class ExportSources
{
    public function __construct(private StoredOperation $stored, private OperationAdapters $adapters)
    {
    }

    public function created(McpOperation $operation): void
    {
        if ($operation->operation_type !== 'submissions.export') {
            return;
        }
        if (! $this->adapters->get($operation->operation_type, $operation->operation_version) instanceof SubmissionExportAdapter) {
            return;
        }
        if ($operation->execution_authority_version !== 1) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $proposal = $this->stored->proposal($operation);
        $plan = ExportPlan::fromProposal($proposal);
        $value = $plan->value()->snapshot;
        $expires = $plan->deadline()->min($operation->expires_at)->min($operation->retain_until);
        if ($expires->lte(now())) {
            throw new OperationException(OperationFailure::Expired);
        }
        (new McpExportSource())->forceFill([
            'operation_id' => $operation->id, 'workspace_id' => $value->workspace_id,
            'form_id' => $value->form_id, 'definition_revision' => $value->revision,
            'row_ids' => $proposal->rowIds, 'created_at' => $operation->created_at, 'expires_at' => $expires,
            'next_check_at' => now()->addMinutes(5)->min($expires),
        ])->save();
    }

    public function forOperation(McpOperation $operation, ExportPlan $plan): McpExportSource
    {
        $source = McpExportSource::query()->find($operation->id);
        $value = $plan->value()->snapshot;
        $deadline = $plan->deadline()->min($operation->expires_at)->min($operation->retain_until);
        if ($source === null || $source->workspace_id !== $value->workspace_id || $source->form_id !== $value->form_id
            || $source->definition_revision !== $value->revision || $source->row_ids !== array_column($value->rows, 'submission_id')
            || ! $source->expires_at->equalTo($deadline)) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        if ($source->expires_at->lte(now())) {
            throw new OperationException(OperationFailure::Expired);
        }

        return $source;
    }
}
