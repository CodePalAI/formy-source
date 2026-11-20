<?php

namespace App\Service\Mcp\Schemas;

use App\Service\Mcp\Projections\FieldSelection;
use stdClass;

final readonly class CursorBinding
{
    public string $fingerprint;

    /**
     * $query is the complete validated/normalized query without its cursor.
     * $authorityFingerprint comes from live-revalidated credential context, never caller arguments.
     */
    public function __construct(
        public string $operationId,
        public int $operationVersion,
        public string $authorityFingerprint,
        stdClass $query,
        ?FieldSelection $selection = null,
    ) {
        $validator = new SchemaValidator();
        $validator->validate(ValueSchema::text(100, 1, '^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$'), $operationId);
        $validator->validate(Scalars::id(), $operationVersion);
        $validator->validate(ValueSchema::text(64, 64, '^[a-f0-9]{64}$'), $authorityFingerprint);
        if (property_exists($query, 'cursor')) {
            throw ContractViolation::at(ErrorCode::InvalidInput, '$.cursor', ViolationCode::Unknown);
        }
        JsonValue::assertBudget($query, new ContractLimits(), ErrorCode::InvalidInput);
        $this->fingerprint = hash('sha256', JsonValue::canonical((object) [
            'operation' => $operationId,
            'version' => $operationVersion,
            'authority' => $authorityFingerprint,
            'selection' => $selection?->fingerprint(),
            'query' => $query,
        ]));
    }
}
