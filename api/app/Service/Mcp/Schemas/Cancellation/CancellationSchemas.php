<?php

namespace App\Service\Mcp\Schemas\Cancellation;

use App\Service\Mcp\Schemas\ReceiptSchemas;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\ValueSchema;

final class CancellationSchemas
{
    public const OPERATION = 'operations.cancel';

    public const ORIGINS = [
        'forms.fields.draft',
        'forms.settings.draft',
        'forms.calculations.draft',
        'forms.logic.draft',
        'forms.trash',
        'forms.visibility',
        'submissions.export',
    ];

    public const WARNINGS = [
        'work_continues_until_confirmation',
        'in_flight_effects_may_complete',
        'accepted_effects_not_recalled',
        'uncertain_effects_not_retried',
        'no_rollback',
    ];

    public static function input(): ValueSchema
    {
        return ValueSchema::object([
            'operation_id' => Scalars::uuid(),
            'idempotency_key' => Scalars::uuid(),
        ]);
    }

    public static function preview(): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum(['operation_cancellation']),
            'version' => ValueSchema::integer(1, 1),
            'operation_type' => ValueSchema::enum([self::OPERATION]),
            'operation_version' => ValueSchema::integer(1, 1),
            'target_operation_id' => Scalars::uuid(),
            'target_operation_type' => ValueSchema::enum(self::ORIGINS),
            'target_operation_version' => ValueSchema::integer(1, 1),
            'source_proof_mode' => ValueSchema::enum(['pending', 'committed']),
            'observed_state' => ValueSchema::enum(['awaiting_approval', 'queued', 'running']),
            'pending_approval_included' => ValueSchema::boolean(),
            'planned_items' => ValueSchema::integer(0, 500),
            'max_unstarted_items' => ValueSchema::integer(0, 500),
            'expires_no_later_than' => Scalars::timestamp(),
            'warnings' => ValueSchema::list(ValueSchema::enum(self::WARNINGS), 5, 5, true),
        ]);
    }

    public static function result(): ValueSchema
    {
        $receipt = ReceiptSchemas::job(self::ORIGINS);
        $properties = $receipt->properties;
        $properties['operation_version'] = ValueSchema::integer(1, 1);
        foreach (['total', 'completed', 'failed', 'accepted', 'uncertain'] as $name) {
            $properties[$name] = ValueSchema::integer(0, 500);
        }

        return ValueSchema::object([
            'target_operation_id' => Scalars::uuid(),
            'outcome' => ValueSchema::enum(['cancellation_requested', 'already_requested', 'no_unstarted_work']),
            'pending_approval_cancelled' => ValueSchema::boolean(),
            'newly_cancelled_items' => ValueSchema::integer(0, 500),
            'target_receipt_at_commit' => ValueSchema::object($properties),
            'rollback' => ValueSchema::enum(['not_performed']),
        ]);
    }

    public static function plan(): ValueSchema
    {
        $digest = ValueSchema::text(64, 64, '^[a-f0-9]{64}$');

        return ValueSchema::object([
            'profile' => ValueSchema::enum(['operation_cancellation_v1']),
            'arguments' => self::input(),
            'source' => ValueSchema::object([
                'operation_id' => Scalars::uuid(),
                'operation_type' => ValueSchema::enum(self::ORIGINS),
                'operation_version' => ValueSchema::integer(1, 1),
                'schema_version' => ValueSchema::integer(1, 1),
                'proof_mode' => ValueSchema::enum(['pending', 'committed']),
                'binding_hash' => $digest,
                'proposal_hash' => $digest,
                'requirements_hash' => $digest,
                'requirements' => ValueSchema::object([
                    'targets' => ValueSchema::list(ValueSchema::object([
                        'workspace_id' => Scalars::id(),
                        'form_id' => Scalars::id(),
                        'field_ids' => ValueSchema::list(Scalars::field(), 500, unique: true),
                        'collection_kind' => ValueSchema::enum(['form_collection', 'workspace_navigation'])->nullable(),
                        'collection_ids' => ValueSchema::list(Scalars::id(), 0),
                    ]), 500, 1),
                    'uses_sensitive_data' => ValueSchema::boolean(),
                    'requires_approval' => ValueSchema::boolean(),
                    'additional_grants' => ValueSchema::list(ValueSchema::enum(array_column(Grant::cases(), 'value')), count(Grant::cases()), unique: true),
                ]),
                'expires_at' => Scalars::timestamp(),
                'retain_until' => Scalars::timestamp(),
                'effect_keys' => ValueSchema::list($digest, 500, unique: true),
            ]),
            'preview' => self::preview(),
        ]);
    }
}
