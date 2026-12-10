<?php

namespace App\Service\Mcp\Schemas\FormsLifecycle;

use App\Models\Forms\Form;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\CoreSchemas;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

final class TrashSchemas
{
    public const OPERATION = 'forms.trash';

    public const MAX_TARGETS = 25;

    public static function variants(): array
    {
        return ['single', 'trash'];
    }

    public static function input(): ValueSchema
    {
        return ValueSchema::object([
            'variant' => ValueSchema::enum(self::variants()),
            'workspace_id' => Scalars::id(),
            'targets' => ValueSchema::list(ValueSchema::object([
                'form_id' => Scalars::id(),
                'expected_revision' => Scalars::id(),
            ]), self::MAX_TARGETS, 1),
            'idempotency_key' => Scalars::uuid(),
        ]);
    }

    public static function validateInput(stdClass $arguments): stdClass
    {
        $input = (new SchemaValidator())->validate(self::input(), $arguments);
        $ids = array_column($input->targets, 'form_id');
        if (count(array_unique($ids)) !== count($ids) || ($input->variant === 'single' && count($ids) !== 1)) {
            throw ContractViolation::at(ErrorCode::InvalidInput, '$.targets', ViolationCode::Inconsistent);
        }
        usort($input->targets, fn (stdClass $left, stdClass $right) => $left->form_id <=> $right->form_id);

        return $input;
    }

    public static function preview(): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum(['form_lifecycle']),
            'version' => ValueSchema::integer(1, 1),
            'operation_type' => ValueSchema::enum([self::OPERATION]),
            'operation_version' => ValueSchema::integer(1, 1),
            'variant' => ValueSchema::enum(self::variants()),
            'targets' => ValueSchema::list(ValueSchema::object(CoreSchemas::target() + [
                'expected_revision' => Scalars::id(),
                'title' => ValueSchema::text(500, 1),
                'visibility' => ValueSchema::enum(Form::VISIBILITY),
                'transition' => ValueSchema::enum(['trash', 'no_op']),
            ]), self::MAX_TARGETS, 1),
            'counts' => self::counts(),
            'consequences' => ValueSchema::list(ValueSchema::enum([
                'hides_forms',
                'prevents_new_submissions',
                'preserves_submissions_and_versions',
                'does_not_recall_prior_deliveries',
                'no_change',
            ]), 5, 1, true),
            'cost' => ValueSchema::object(['kind' => ValueSchema::enum(['not_applicable'])]),
            'quota' => ValueSchema::list(ValueSchema::object([]), 0),
            'effect' => ValueSchema::enum(['not_executed']),
        ]);
    }

    public static function result(): ValueSchema
    {
        return ValueSchema::object([
            'kind' => ValueSchema::enum(['form_lifecycle_result']),
            'version' => ValueSchema::integer(1, 1),
            'operation_type' => ValueSchema::enum([self::OPERATION]),
            'operation_version' => ValueSchema::integer(1, 1),
            'variant' => ValueSchema::enum(self::variants()),
            'items' => ValueSchema::list(ValueSchema::object(CoreSchemas::target() + [
                'previous_revision' => Scalars::id(),
                'revision' => Scalars::id(),
                'etag' => ValueSchema::text(80, 1, '^"form-[1-9][0-9]*-v[1-9][0-9]*"$'),
                'outcome' => ValueSchema::enum(['trashed', 'already_trashed']),
            ]), self::MAX_TARGETS, 1),
            'counts' => self::counts(),
            'effect' => ValueSchema::enum(['committed']),
        ]);
    }

    private static function counts(): ValueSchema
    {
        return ValueSchema::object([
            'targets' => ValueSchema::integer(1, self::MAX_TARGETS),
            'changes' => ValueSchema::integer(0, self::MAX_TARGETS),
            'unchanged' => ValueSchema::integer(0, self::MAX_TARGETS),
        ]);
    }
}
