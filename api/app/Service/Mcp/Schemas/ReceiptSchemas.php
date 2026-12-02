<?php

namespace App\Service\Mcp\Schemas;

final class ReceiptSchemas
{
    public static function saved(): ValueSchema
    {
        return ValueSchema::object(CoreSchemas::target() + [
            'previous_revision' => Scalars::id(), 'revision' => Scalars::id(),
            'idempotency_key' => Scalars::uuid(),
            'changed_field_ids' => ValueSchema::list(Scalars::field(), 100, unique: true),
            'changed_settings' => ValueSchema::list(ValueSchema::text(100, 1, '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$'), 30, unique: true),
        ]);
    }

    public static function approval(): ValueSchema
    {
        return ValueSchema::object(CoreSchemas::target() + [
            'approval_id' => Scalars::uuid(), 'expires_at' => Scalars::timestamp(),
            'effect' => ValueSchema::enum(['not_executed']),
            'continuation' => ValueSchema::enum(['fresh_confirmation_in_formy']),
            'selection_count' => ValueSchema::integer(1, 500),
            'field_ids' => ValueSchema::list(Scalars::field(), 100, 1, true),
        ]);
    }

    /** @param list<string> $operationIds Canonical, eligible customer operation IDs. */
    public static function job(array $operationIds): ValueSchema
    {
        return ValueSchema::object([
            'operation_id' => Scalars::uuid(),
            'operation_type' => ValueSchema::enum($operationIds),
            'operation_version' => Scalars::id(),
            'state' => ValueSchema::enum(array_column(JobState::cases(), 'value')),
            'total' => ValueSchema::integer(),
            'completed' => ValueSchema::integer(), 'failed' => ValueSchema::integer(),
            'accepted' => ValueSchema::integer(), 'uncertain' => ValueSchema::integer(),
            'cancel_requested' => ValueSchema::boolean(),
            'artifact_ids' => ValueSchema::list(Scalars::uuid(), 20, unique: true),
            'outcomes' => ValueSchema::list(ValueSchema::object([
                'item_id' => Scalars::id(),
                'state' => ValueSchema::enum(['queued', 'running', 'accepted', 'delivered', 'succeeded', 'failed', 'cancelled', 'uncertain']),
                'code' => ValueSchema::enum(array_column(ItemOutcomeCode::cases(), 'value'))->nullable(),
            ]), 100),
            'outcomes_truncated' => ValueSchema::boolean(),
        ]);
    }
}
