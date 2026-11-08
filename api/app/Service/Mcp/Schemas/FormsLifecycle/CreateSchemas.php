<?php

namespace App\Service\Mcp\Schemas\FormsLifecycle;

use App\Service\Forms\NativeFormCreationContext;
use App\Service\Mcp\Schemas\CoreSchemas;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use stdClass;

final class CreateSchemas
{
    public const OPERATION = 'forms.create';
    public const PROPOSAL_VERSION = 2;

    public static function variants(): array
    {
        return ['blank'];
    }

    public static function input(): ValueSchema
    {
        return ValueSchema::object([
            'variant' => ValueSchema::enum(self::variants()),
            'workspace_id' => Scalars::id(),
            'title' => ValueSchema::text(255, 1),
            'idempotency_key' => Scalars::uuid(),
        ]);
    }

    public static function validateInput(stdClass $arguments): stdClass
    {
        return (new SchemaValidator())->validate(self::input(), $arguments);
    }

    public static function target(): ValueSchema
    {
        return ValueSchema::object([
            'type' => ValueSchema::enum(['form_initialization']),
            'workspace_id' => Scalars::id(),
            'creation_key' => Scalars::uuid(),
        ]);
    }

    public static function preview(): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum(['form_initialization']),
            'version' => ValueSchema::integer(1, 1),
            'operation_type' => ValueSchema::enum([self::OPERATION]),
            'operation_version' => ValueSchema::integer(1, 1),
            'variant' => ValueSchema::enum(self::variants()),
            'workspace_id' => Scalars::id(),
            'creation_key' => Scalars::uuid(),
            'profile' => ValueSchema::enum([NativeFormCreationContext::PROFILE]),
            'mode' => ValueSchema::enum(['create', 'recover']),
            'title' => ValueSchema::text(255, 1),
            'cost' => ValueSchema::object(['kind' => ValueSchema::enum(['not_applicable'])]),
            'quota' => ValueSchema::list(ValueSchema::object([]), 0),
            'effect' => ValueSchema::enum(['not_executed']),
        ]);
    }

    public static function result(): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum(['form_creation_result']),
            'version' => ValueSchema::integer(1, 1),
            'operation_type' => ValueSchema::enum([self::OPERATION]),
            'operation_version' => ValueSchema::integer(1, 1),
            'variant' => ValueSchema::enum(self::variants()),
            'observation' => ValueSchema::enum(['recorded']),
            ...CoreSchemas::target(),
            'initial_revision' => ValueSchema::integer(1, 1),
            'initial_etag' => ValueSchema::text(80, 1, '^"form-[1-9][0-9]*-v1"$'),
            'visibility' => ValueSchema::enum(['draft']),
            'outcome' => ValueSchema::enum(['created', 'recovered']),
            'effect' => ValueSchema::enum(['committed', 'not_reexecuted']),
        ]);
    }
}
