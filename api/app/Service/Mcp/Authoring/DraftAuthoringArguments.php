<?php

namespace App\Service\Mcp\Authoring;

use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Mcp\Schemas\AuthoringSchemas;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

final readonly class DraftAuthoringArguments
{
    public function __construct(private SafeContractValidator $contracts)
    {
    }

    public function validate(string $operation, stdClass $arguments): stdClass
    {
        if (! in_array($operation, AuthoringSchemas::OPERATIONS, true)) {
            throw new ContractViolation(ErrorCode::UnsupportedContract);
        }

        $input = $this->contracts->inputShape($operation, $arguments);
        if ($operation === 'forms.logic.draft' && isset($input->logic)) {
            AuthoringLogicAssignment::validate($input->logic);
        }

        return $input;
    }

    public function batch(string $operation, stdClass $arguments, array $fields = []): array
    {
        $operations = [];
        if ($operation === 'forms.fields.draft') {
            foreach ($arguments->changes as $change) {
                $operations[] = match ($change->kind) {
                    'add' => [
                        'action' => 'add', 'block' => $this->field($change->field),
                        'before_id' => $change->before_field_id,
                    ],
                    'update' => ['action' => 'update', 'id' => $change->field_id, 'block' => $this->field($change->patch)],
                    'remove' => ['action' => 'delete', 'id' => $change->field_id],
                    'move' => ['action' => 'move', 'id' => $change->field_id, 'before_id' => $change->before_field_id],
                    default => throw new ContractViolation(ErrorCode::UnsupportedContract),
                };
            }
        } elseif ($operation === 'forms.calculations.draft') {
            foreach ($arguments->changes as $change) {
                $operations[] = ['action' => 'update', 'id' => $change->field_id, 'block' => ['formula' => $change->formula]];
            }
        } elseif ($operation === 'forms.logic.draft') {
            foreach ($arguments->field_ids as $id) {
                $operations[] = ['action' => 'clear_logic', 'id' => $id];
                if (isset($arguments->logic)) {
                    $operations[] = [
                        'action' => 'update', 'id' => $id,
                        'block' => ['logic' => AuthoringLogicAssignment::compile($arguments->logic, $fields, $id)],
                    ];
                }
            }
        } else {
            throw new ContractViolation(ErrorCode::UnsupportedContract);
        }

        return ['operations' => $operations];
    }

    public function touched(string $operation, stdClass $arguments): array
    {
        if ($operation === 'forms.settings.draft') {
            return [];
        }
        if ($operation === 'forms.logic.draft') {
            return $arguments->field_ids;
        }

        return array_values(array_unique(array_map(
            fn (stdClass $change): string => ($change->kind ?? null) === 'add' ? $change->field->id : $change->field_id,
            $arguments->changes,
        )));
    }

    public function references(string $operation, stdClass $arguments): array
    {
        $ids = $this->touched($operation, $arguments);
        if ($operation === 'forms.logic.draft' && isset($arguments->logic)) {
            $ids = [...$ids, ...AuthoringLogicAssignment::references($arguments->logic)];
        }
        foreach ($arguments->changes ?? [] as $change) {
            if (isset($change->before_field_id)) {
                $ids[] = $change->before_field_id;
            }
            if (isset($change->formula)) {
                $ids = [...$ids, ...ComputedFieldResolver::extractDependencies($change->formula)];
            }
        }

        return array_values(array_unique($ids));
    }

    public function needsWholeForm(string $operation, stdClass $arguments): bool
    {
        if ($operation === 'forms.settings.draft') {
            return true;
        }
        foreach ($arguments->changes ?? [] as $change) {
            if (in_array($change->kind ?? null, ['add', 'remove', 'move'], true)) {
                return true;
            }
        }

        return false;
    }

    public static function native(mixed $value): mixed
    {
        if ($value instanceof stdClass) {
            return array_map(self::native(...), get_object_vars($value));
        }
        if (is_array($value)) {
            return array_map(self::native(...), $value);
        }

        return $value;
    }

    private function field(stdClass $field): array
    {
        if (isset($field->id) && strlen($field->id) > 64) {
            throw ContractViolation::at(ErrorCode::InvalidInput, '$.changes', ViolationCode::Constraint);
        }
        $block = self::native($field);
        if (isset($block['options'])) {
            $block['select'] = ['options' => $block['options']];
            unset($block['options']);
        }

        return $block;
    }
}
