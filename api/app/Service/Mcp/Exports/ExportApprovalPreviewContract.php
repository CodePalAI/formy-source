<?php

namespace App\Service\Mcp\Exports;

use App\Service\Mcp\Approvals\ApprovalPreviewContract;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ValueSchema;
use stdClass;

final class ExportApprovalPreviewContract implements ApprovalPreviewContract
{
    public function operationId(): string
    {
        return 'submissions.export';
    }

    public function operationVersion(): int
    {
        return 1;
    }

    public function kind(): string
    {
        return 'submission_export_snapshot';
    }

    public function version(): int
    {
        return 1;
    }

    public function schema(): ValueSchema
    {
        return ExportSchemas::preview();
    }

    public function assertBindings(stdClass $preview, SemanticProposal $proposal): void
    {
        $plan = ExportPlan::fromProposal($proposal);
        if (JsonValue::canonical($preview) !== JsonValue::canonical($plan->value()->preview)) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
    }
}
