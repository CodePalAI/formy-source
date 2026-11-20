<?php

namespace App\Service\Mcp\Schemas;

use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Contracts\OperationRegistry;
use InvalidArgumentException;

final class AuthoringSchemas
{
    public const OPERATIONS = [
        'forms.fields.draft',
        'forms.settings.draft',
        'forms.calculations.draft',
        'forms.logic.draft',
    ];

    public const CHANGE_KINDS = [
        'field_added', 'field_updated', 'field_removed', 'field_moved', 'field_duplicated',
        'setting_changed', 'calculation_changed', 'logic_changed',
    ];

    public const CONSEQUENCES = [
        'changes_live_form',
        'removes_definition_fields',
        'changes_required_answers',
        'changes_visibility_rules',
        'changes_calculation_results',
        'changes_respondent_routing',
        'changes_form_presentation',
        'changes_future_submission_behavior',
        'changes_sensitive_field_definition',
        'requires_plan_entitlement',
        'preserves_existing_submissions',
        'standard_automated_safety_processing',
        'no_change',
    ];

    public static function saved(?OperationContract $settings = null): ValueSchema
    {
        return ValueSchema::object(CoreSchemas::target() + [
            'previous_revision' => Scalars::id(), 'revision' => Scalars::id(),
            'etag' => ValueSchema::text(80, 1, '^"form-[1-9][0-9]*-v[1-9][0-9]*"$'),
            'status' => ValueSchema::enum(['updated', 'no_op']),
            'idempotency_key' => Scalars::uuid(),
            'changed_field_ids' => ValueSchema::list(Scalars::field(), 200, unique: true),
            'changed_settings' => ValueSchema::list(ValueSchema::enum(self::settingNames($settings)), 30, unique: true),
            'generated_ids' => ValueSchema::list(ValueSchema::object([
                'reference' => ValueSchema::text(200, 1), 'id' => Scalars::reference(),
            ]), 0),
            // This slice rejects stripping instead of calling it a successful edit.
            'warnings' => ValueSchema::list(ValueSchema::enum(['feature_removed']), 0),
            'cleanings' => ValueSchema::list(ValueSchema::enum(['feature_removed']), 0),
        ]);
    }

    public static function preview(string $operationId, ?OperationContract $settings = null): ValueSchema
    {
        if (! in_array($operationId, self::OPERATIONS, true)) {
            throw new InvalidArgumentException('The authoring preview operation is not supported.');
        }

        return ValueSchema::object([
            'kind' => ValueSchema::enum(['form_authoring']),
            'version' => ValueSchema::integer(1, 1),
            'operation_type' => ValueSchema::enum([$operationId]),
            'operation_version' => ValueSchema::integer(1, 1),
            'target' => ValueSchema::object(CoreSchemas::target() + [
                'expected_revision' => Scalars::id(),
                'title' => ValueSchema::text(255),
                'visibility' => ValueSchema::enum(['draft', 'public', 'closed']),
            ]),
            'affected_field_ids' => ValueSchema::list(Scalars::field(), 200, unique: true),
            'referenced_field_ids' => ValueSchema::list(Scalars::field(), 500, unique: true),
            'changes' => ValueSchema::list(ValueSchema::object([
                'kind' => ValueSchema::enum(self::CHANGE_KINDS),
                'field_id' => Scalars::field()->nullable(),
                'setting' => ValueSchema::enum(self::settingNames($settings))->nullable(),
                'facts' => ValueSchema::list(ValueSchema::object([
                    'name' => ValueSchema::text(100, 1),
                    'before' => self::previewValue(),
                    'after' => self::previewValue(),
                ]), 100, 1),
            ]), 100),
            'counts' => ValueSchema::object([
                'changes' => ValueSchema::integer(0, 100),
                'affected_fields' => ValueSchema::integer(0, 200),
                'settings' => ValueSchema::integer(0, 100),
            ]),
            'consequences' => ValueSchema::list(ValueSchema::enum(self::CONSEQUENCES), 12, unique: true),
            'cost' => ValueSchema::object(['kind' => ValueSchema::enum(['not_applicable'])]),
            'quota' => ValueSchema::list(ValueSchema::object([
                'resource' => ValueSchema::enum(['form_fields']),
                'delta' => ValueSchema::integer(-200, 200),
            ]), 1),
            'effect' => ValueSchema::enum(['not_executed']),
        ]);
    }

    public static function previewValue(): ValueSchema
    {
        $case = fn (string $kind, array $properties = []) => ValueSchema::object([
            'kind' => ValueSchema::enum([$kind]),
            ...$properties,
        ]);

        return ValueSchema::variant('kind', [
            'absent' => $case('absent'),
            'null' => $case('null'),
            'text' => $case('text', ['text' => ValueSchema::text(10000)]),
            'boolean' => $case('boolean', ['value' => ValueSchema::boolean()]),
            'integer' => $case('integer', ['value' => ValueSchema::integer(-9007199254740991)]),
            'decimal' => $case('decimal', ['value' => Scalars::decimal()]),
            'references' => $case('references', ['values' => ValueSchema::list(Scalars::field(), 200, unique: true)]),
            'options' => $case('options', ['values' => ValueSchema::list(ValueSchema::object([
                'id' => Scalars::reference(), 'name' => ValueSchema::text(200),
            ]), 100)]),
            'lines' => $case('lines', [
                'format' => ValueSchema::enum(['logic', 'validation', 'repeater', 'field_definition']),
                'values' => ValueSchema::list(ValueSchema::text(500, 1), 100, 1),
            ]),
        ]);
    }

    /** This is preview vocabulary, not executable-setting readiness. */
    public static function settingNames(?OperationContract $settings = null): array
    {
        $settings ??= OperationRegistry::application()->get('forms.settings.draft');
        if ($settings->id !== 'forms.settings.draft') {
            throw new InvalidArgumentException('Authoring settings require the canonical settings operation.');
        }

        return array_values(array_filter(
            $settings->variants,
            fn (string $variant): bool => preg_match('/\A[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*\z/', $variant) === 1,
        ));
    }
}
