<?php

namespace App\Service\Mcp\Schemas;

use App\Service\AI\FormChat\FormSettingsCatalog;
use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Mcp\Contracts\OperationContract;
use LogicException;

final class DraftSchemas
{
    public const FIELD_TYPES = ['text', 'number', 'date', 'email', 'phone_number', 'url', 'checkbox', 'select'];

    public const LOGIC_GROUP_DEPTH = 3;
    public const LOGIC_NODES = 16;
    public const LOGIC_CHILDREN = 8;
    public const LOGIC_ACTIONS = 8;
    public const LOGIC_TEXT = 200;
    public const LOGIC_BYTES = 8192;

    public static function base(): array
    {
        return CoreSchemas::target() + [
            'expected_revision' => Scalars::id(),
            'idempotency_key' => Scalars::uuid(),
        ];
    }

    public static function fieldChanges(): ValueSchema
    {
        $common = [
            'name' => ValueSchema::text(500, 1), 'help' => ValueSchema::text(2000),
            'required' => ValueSchema::boolean(), 'hidden' => ValueSchema::boolean(),
            'disabled' => ValueSchema::boolean(), 'placeholder' => ValueSchema::text(500),
            'width' => ValueSchema::enum(FormFieldSchemas::BASE_PROPERTY_SCHEMA['properties']['width']['enum']),
        ];
        $options = ValueSchema::list(ValueSchema::object([
            'id' => Scalars::reference(), 'name' => ValueSchema::text(200, 1),
        ]), 100, 1, true);
        $fieldCases = [];
        foreach (self::FIELD_TYPES as $type) {
            $properties = ['id' => Scalars::reference(), 'type' => ValueSchema::enum([$type])] + $common;
            $required = ['id', 'type', 'name'];
            if ($type === 'select') {
                $properties['options'] = $options;
                $required[] = 'options';
            }
            $fieldCases[$type] = ValueSchema::object($properties, $required);
        }
        $commands = ValueSchema::variant('kind', [
            'add' => ValueSchema::object([
                'kind' => ValueSchema::enum(['add']), 'field' => ValueSchema::variant('type', $fieldCases),
                'before_field_id' => Scalars::reference()->nullable(),
            ]),
            'update' => ValueSchema::object([
                'kind' => ValueSchema::enum(['update']), 'field_id' => Scalars::reference(),
                'patch' => ValueSchema::object($common + ['options' => $options], [], 1),
            ]),
            'remove' => ValueSchema::object([
                'kind' => ValueSchema::enum(['remove']), 'field_id' => Scalars::reference(),
            ]),
            'move' => ValueSchema::object([
                'kind' => ValueSchema::enum(['move']), 'field_id' => Scalars::reference(),
                'before_field_id' => Scalars::reference()->nullable(),
            ]),
        ]);

        return ValueSchema::object(self::base() + ['changes' => ValueSchema::list($commands, 50, 1)]);
    }

    /** Only exact direct keys with fully implemented scalar semantics are executable. */
    public static function settingCases(OperationContract $operation): array
    {
        $cases = [];
        foreach (FormSettingsCatalog::spec() as $group => $settings) {
            foreach ($settings as $key => $descriptor) {
                $name = $group.'.'.$key;
                if (! in_array($name, $operation->variants, true) || in_array($descriptor['kind'], ['rich', 'url'], true)) {
                    continue;
                }
                $value = match ($descriptor['kind']) {
                    'bool' => ValueSchema::boolean(),
                    'enum' => ValueSchema::enum($descriptor['values']),
                    'text' => ValueSchema::text($descriptor['max']),
                    'int' => ValueSchema::integer($descriptor['min'], $descriptor['max']),
                    'color' => ValueSchema::text(7, 4, '^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$'),
                    default => throw new LogicException('New settings kinds require an explicit MCP contract review.'),
                };
                $cases[$name] = ValueSchema::object([
                    'setting' => ValueSchema::enum([$name]),
                    'value' => ($descriptor['nullable'] ?? false) ? $value->nullable() : $value,
                ]);
            }
        }

        return $cases;
    }

    public static function settings(array $cases): ValueSchema
    {
        return ValueSchema::object(self::base() + ['changes' => ValueSchema::list(ValueSchema::variant('setting', $cases), 30, 1)]);
    }

    public static function calculations(): ValueSchema
    {
        return ValueSchema::object(self::base() + [
            'changes' => ValueSchema::list(ValueSchema::object([
                'field_id' => Scalars::reference(),
                'formula' => ValueSchema::text(ComputedFieldResolver::MAX_FORMULA_LENGTH, 1),
            ]), 30, 1),
        ]);
    }

    public static function clearLogic(): ValueSchema
    {
        return ValueSchema::object(self::base() + [
            'field_ids' => ValueSchema::list(Scalars::reference(), 50, 1, true),
        ]);
    }

    public static function logic(): ValueSchema
    {
        $required = self::base() + ['field_ids' => ValueSchema::list(Scalars::reference(), 50, 1, true)];

        return ValueSchema::object($required + [
            'logic' => ValueSchema::object([
                'conditions' => self::logicNode(0),
                'actions' => ValueSchema::list(self::logicAction(), self::LOGIC_ACTIONS, 1, true),
            ]),
        ], array_keys($required));
    }

    private static function logicNode(int $depth): ValueSchema
    {
        $comparisons = [
            'text' => [
                ['equals', 'does_not_equal', 'contains', 'does_not_contain', 'starts_with', 'ends_with'],
                ['value' => ValueSchema::text(self::LOGIC_TEXT)],
            ],
            'number' => [
                ['equals', 'does_not_equal', 'greater_than', 'less_than', 'greater_than_or_equal_to', 'less_than_or_equal_to'],
                ['value' => ValueSchema::number()],
            ],
            'date' => [
                ['equals', 'before', 'after', 'on_or_before', 'on_or_after'],
                ['value' => Scalars::date()],
            ],
            'option' => [
                ['equals', 'does_not_equal'],
                ['option_id' => Scalars::reference()],
            ],
            'state' => [
                ['is_empty', 'is_not_empty', 'is_checked', 'is_not_checked'],
                [],
            ],
            'length' => [
                [
                    'content_length_equals', 'content_length_does_not_equal', 'content_length_greater_than',
                    'content_length_greater_than_or_equal_to', 'content_length_less_than', 'content_length_less_than_or_equal_to',
                ],
                ['value' => ValueSchema::integer(0, 1000000)],
            ],
        ];
        $cases = [];
        foreach ($comparisons as $kind => [$operators, $value]) {
            $cases[$kind] = ValueSchema::object([
                'kind' => ValueSchema::enum([$kind]), 'field_id' => Scalars::reference(),
                'operator' => ValueSchema::enum($operators),
            ] + $value);
        }
        if ($depth < self::LOGIC_GROUP_DEPTH) {
            $cases['group'] = ValueSchema::object([
                'kind' => ValueSchema::enum(['group']),
                'operator' => ValueSchema::enum(['and', 'or']),
                'children' => ValueSchema::list(self::logicNode($depth + 1), self::LOGIC_CHILDREN, 1),
            ]);
        }

        return ValueSchema::variant('kind', $cases);
    }

    private static function logicAction(): ValueSchema
    {
        $cases = [];
        foreach (['show-block', 'hide-block', 'make-it-optional', 'require-answer', 'enable-block', 'disable-block'] as $kind) {
            $cases[$kind] = ValueSchema::object(['kind' => ValueSchema::enum([$kind])]);
        }
        $cases['skip-to-page'] = ValueSchema::object([
            'kind' => ValueSchema::enum(['skip-to-page']), 'field_id' => Scalars::reference(),
        ]);
        $values = [];
        foreach ([
            'text' => ['value' => ValueSchema::text(self::LOGIC_TEXT)],
            'number' => ['value' => ValueSchema::number()],
            'date' => ['value' => Scalars::date()],
            'option' => ['option_id' => Scalars::reference()],
            'field' => ['field_id' => Scalars::reference()],
        ] as $kind => $properties) {
            $values[$kind] = ValueSchema::object(['kind' => ValueSchema::enum([$kind])] + $properties);
        }
        $cases['set-value'] = ValueSchema::object([
            'kind' => ValueSchema::enum(['set-value']), 'value' => ValueSchema::variant('kind', $values),
        ]);

        return ValueSchema::variant('kind', $cases);
    }
}
