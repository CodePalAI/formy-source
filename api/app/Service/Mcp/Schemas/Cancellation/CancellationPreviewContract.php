<?php

namespace App\Service\Mcp\Schemas\Cancellation;

use App\Service\Mcp\Approvals\ApprovalPreviewContract;
use App\Service\Mcp\Cancellation\CancellationPlan;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

final readonly class CancellationPreviewContract implements ApprovalPreviewContract
{
    public function operationId(): string
    {
        return CancellationSchemas::OPERATION;
    }

    public function operationVersion(): int
    {
        return 1;
    }

    public function kind(): string
    {
        return 'operation_cancellation';
    }

    public function version(): int
    {
        return 1;
    }

    public function schema(): ValueSchema
    {
        return CancellationSchemas::preview();
    }

    public function assertBindings(stdClass $preview, SemanticProposal $proposal): void
    {
        if (JsonValue::canonical($preview) !== JsonValue::canonical(CancellationPlan::fromProposal($proposal)->preview())) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Inconsistent);
        }
    }
}
