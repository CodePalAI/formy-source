<?php

namespace App\Service\Mcp\Schemas;

use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Projections\FieldDefinition;

final class CoreSchemas
{
    public static function target(): array
    {
        return ['workspace_id' => Scalars::id(), 'form_id' => Scalars::id()];
    }

    public static function pagination(): array
    {
        return ['limit' => ValueSchema::integer(1, 50), 'cursor' => Scalars::cursor()->nullable()];
    }

    public static function page(ValueSchema $item): ValueSchema
    {
        return ValueSchema::object([
            'items' => ValueSchema::list($item, 50),
            'next_cursor' => Scalars::cursor()->nullable(),
        ]);
    }

    public static function context(): ValueSchema
    {
        $grants = ValueSchema::list(ValueSchema::enum(array_column(Grant::cases(), 'value')), count(Grant::cases()), unique: true);
        $form = ValueSchema::object([
            'form_id' => Scalars::id(),
            'field_ids' => ValueSchema::list(Scalars::field(), 500, unique: true)->nullable(),
        ]);

        return ValueSchema::object([
            'user_id' => Scalars::id(),
            'client_id' => Scalars::uuid(),
            'connection_id' => Scalars::uuid(),
            'consent_version' => Scalars::id(),
            'policy_version' => Scalars::id(),
            'account_grants' => $grants,
            'workspaces' => ValueSchema::list(ValueSchema::object([
                'workspace_id' => Scalars::id(),
                'grants' => $grants,
                'forms' => ValueSchema::list($form, 100, unique: true)->nullable(),
            ]), 100, unique: true),
        ]);
    }

    public static function workspace(): ValueSchema
    {
        return ValueSchema::object([
            'workspace_id' => Scalars::id(),
            'name' => ValueSchema::text(255, 1),
            'role' => ValueSchema::enum([User::ROLE_ADMIN, User::ROLE_USER, User::ROLE_READONLY]),
        ]);
    }

    public static function formSummary(): ValueSchema
    {
        return ValueSchema::object(self::target() + [
            'title' => ValueSchema::text(500, 1),
            'visibility' => ValueSchema::enum(Form::VISIBILITY),
            'revision' => Scalars::id(),
            'updated_at' => Scalars::timestamp(),
        ]);
    }

    public static function fieldMetadata(bool $includeChildren = true): ValueSchema
    {
        $properties = [
            'field_id' => Scalars::field(), 'name' => ValueSchema::text(500),
            'field_type' => ValueSchema::enum(FieldDefinition::types()),
            'provenance' => ValueSchema::enum(['current_definition', 'archived_definition', 'submission_snapshot', 'current_fallback']),
            'required' => ValueSchema::boolean(), 'hidden' => ValueSchema::boolean(),
        ];
        if ($includeChildren) {
            $properties['children'] = ValueSchema::list(self::fieldMetadata(false), 70);
        }

        return ValueSchema::object($properties);
    }

    public static function formDefinition(array $settingCases): ValueSchema
    {
        return ValueSchema::object(self::formSummary()->properties + [
            'projection' => ValueSchema::enum(['safe_definition_v1']),
            'fields' => ValueSchema::list(self::fieldMetadata(), 200),
            'settings' => ValueSchema::list(ValueSchema::variant('setting', $settingCases), 30),
        ]);
    }

    public static function history(): ValueSchema
    {
        return ValueSchema::object([
            'version_id' => Scalars::id(), 'form_id' => Scalars::id(),
            'created_at' => Scalars::timestamp(), 'creator_id' => Scalars::id()->nullable(),
        ]);
    }

    public static function integration(array $integrationTypes): ValueSchema
    {
        return ValueSchema::object([
            'integration_id' => Scalars::id(), 'form_id' => Scalars::id(),
            'integration_type' => ValueSchema::enum($integrationTypes),
            'status' => ValueSchema::enum(['active', 'inactive']),
        ]);
    }

    public static function artifact(): ValueSchema
    {
        return ValueSchema::object([
            'artifact_id' => Scalars::uuid(), 'workspace_id' => Scalars::id(), 'form_id' => Scalars::id(),
            'media_type' => ValueSchema::text(100, 3, '^[a-z0-9][a-z0-9.+-]*/[a-z0-9][a-z0-9.+-]*$'),
            'bytes' => ValueSchema::integer(0, 1073741824),
            'created_at' => Scalars::timestamp(), 'expires_at' => Scalars::timestamp(),
            'status' => ValueSchema::enum(['available', 'expired', 'revoked']),
        ]);
    }
}
