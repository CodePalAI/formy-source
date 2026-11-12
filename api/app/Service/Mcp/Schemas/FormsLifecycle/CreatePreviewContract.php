<?php

namespace App\Service\Mcp\Schemas\FormsLifecycle;

use App\Service\Mcp\Approvals\ApprovalPreviewContract;
use App\Service\Mcp\Lifecycle\FormCreatePlan;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

/** Internal proposal contract only; the direct adapter refuses browser approval. */
final class CreatePreviewContract implements ApprovalPreviewContract
{
    public function operationId(): string
    {
        return CreateSchemas::OPERATION;
    }

    public function operationVersion(): int
    {
        return 1;
    }

    public function kind(): string
    {
        return 'form_initialization';
    }

    public function version(): int
    {
        return 1;
    }

    public function schema(): ValueSchema
    {
        return CreateSchemas::preview();
    }

    public function assertBindings(stdClass $preview, SemanticProposal $proposal): void
    {
        FormCreatePlan::fromProposal($proposal);
        if (JsonValue::canonical($preview) !== JsonValue::canonical($proposal->changes->preview)) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$', ViolationCode::Inconsistent);
        }
    }
}
