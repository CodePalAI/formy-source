<?php

namespace Tests\Helpers;

use App\Service\Mcp\Approvals\ApprovalPreviewContract;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\ValueSchema;
use stdClass;

/** Closed synthetic fixture, never registered in production or rendered by the real approval UI. */
final readonly class McpOperationTestPreviewContract implements ApprovalPreviewContract
{
    public function __construct(private string $operation)
    {
    }

    public function operationId(): string
    {
        return $this->operation;
    }

    public function operationVersion(): int
    {
        return 1;
    }

    public function kind(): string
    {
        return 'test_delivery';
    }

    public function version(): int
    {
        return 1;
    }

    public function schema(): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum([$this->kind()]),
            'version' => ValueSchema::integer(1, 1),
            'operation_type' => ValueSchema::enum([$this->operation]),
            'operation_version' => ValueSchema::integer(1, 1),
            'form_id' => Scalars::id(),
            'revision' => Scalars::id(),
            'recipient_ids' => ValueSchema::list(Scalars::id(), 500, unique: true),
            'destination' => ValueSchema::object([
                'kind' => ValueSchema::enum(['test_destination']),
                'identity' => ValueSchema::text(1024, 1),
            ]),
            'cost' => ValueSchema::object([
                'amount_minor' => ValueSchema::integer(),
                'currency' => ValueSchema::enum(['ILS']),
            ]),
        ]);
    }

    public function assertBindings(stdClass $preview, SemanticProposal $proposal): void
    {
        $expected = (object) [
            'kind' => $this->kind(), 'version' => 1,
            'operation_type' => $this->operation, 'operation_version' => 1,
            'form_id' => $proposal->targets[0]->id, 'revision' => $proposal->targets[0]->revision,
            'recipient_ids' => $proposal->recipientIds, 'destination' => $proposal->destination, 'cost' => $proposal->cost,
        ];
        if (JsonValue::canonical($preview) !== JsonValue::canonical($expected)) {
            throw new ContractViolation(ErrorCode::InvalidOutput);
        }
    }
}
