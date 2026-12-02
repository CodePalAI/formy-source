<?php

namespace App\Service\Mcp\Authoring;

use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Forms\FormLogicValueResolver;
use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\DraftSchemas;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ViolationCode;
use stdClass;

/** Compiles a validated inert expression using only already-authorized definitions. */
final class AuthoringLogicAssignment
{
    public static function validate(stdClass $logic): void
    {
        JsonValue::assertBudget($logic, new ContractLimits(
            bytes: DraftSchemas::LOGIC_BYTES,
            nodes: 1024,
            arrayItems: DraftSchemas::LOGIC_CHILDREN,
            objectProperties: 4,
            stringBytes: 4 * DraftSchemas::LOGIC_TEXT,
        ), ErrorCode::InvalidInput);
        $nodes = 0;
        self::visit($logic->conditions, function (stdClass $node) use (&$nodes): void {
            if (++$nodes > DraftSchemas::LOGIC_NODES) {
                self::reject(ViolationCode::Limit);
            }
            if ($node->kind === 'text') {
                self::literalText($node->value);
            }
        });
        $actions = [];
        foreach ($logic->actions as $action) {
            if (isset($actions[$action->kind])) {
                self::reject(ViolationCode::Duplicate);
            }
            $actions[$action->kind] = true;
            if ($action->kind === 'set-value' && $action->value->kind === 'text') {
                self::literalText($action->value->value);
            }
        }
        foreach ([['show-block', 'hide-block'], ['require-answer', 'make-it-optional'], ['enable-block', 'disable-block']] as [$left, $right]) {
            if (isset($actions[$left], $actions[$right])) {
                self::reject(ViolationCode::Constraint);
            }
        }
    }

    /** No definition lookup: derive every reference before authority resolution. */
    public static function references(stdClass $logic): array
    {
        $ids = [];
        self::visit($logic->conditions, function (stdClass $node) use (&$ids): void {
            if ($node->kind !== 'group') {
                $ids[] = $node->field_id;
            }
        });
        foreach ($logic->actions as $action) {
            if ($action->kind === 'skip-to-page') {
                $ids[] = $action->field_id;
            } elseif ($action->kind === 'set-value' && $action->value->kind === 'field') {
                $ids[] = $action->value->field_id;
            }
        }

        return array_values(array_unique($ids));
    }

    public static function derivedTexts(stdClass $logic, array $fields): array
    {
        $values = [];
        self::visit($logic->conditions, function (stdClass $node) use ($fields, &$values): void {
            if ($node->kind === 'group') {
                return;
            }
            $field = $fields[$node->field_id] ?? [];
            $values[] = $field['name'] ?? null;
            if ($node->kind === 'option') {
                foreach ($field['select']['options'] ?? [] as $option) {
                    if (($option['id'] ?? null) === $node->option_id) {
                        $values[] = $option['name'] ?? null;
                    }
                }
            }
        });

        return $values;
    }

    /** @param array<string, array> $fields Exact authorized current definitions. */
    public static function compile(stdClass $logic, array $fields, string $targetId): array
    {
        self::validate($logic);
        $target = self::field($fields, $targetId);
        $native = [
            'conditions' => self::rootCondition($logic->conditions, $fields, $target['logic']['conditions'] ?? null),
            'actions' => [],
        ];
        foreach ($logic->actions as $action) {
            $native['actions'][] = $action->kind;
            if ($action->kind === 'skip-to-page') {
                $destination = self::field($fields, $action->field_id);
                if ($target['type'] !== 'nf-page-break' || $destination['type'] !== 'nf-page-break' || $targetId === $action->field_id) {
                    self::reject(ViolationCode::Field);
                }
                $native['skipTo'] = $action->field_id;
            } elseif ($action->kind === FormLogicValueResolver::ACTION) {
                $native['setValue'] = self::setValue($action->value, $target, $fields);
            }
        }
        $candidate = array_replace($target, ['logic' => $native]);
        if ((new LogicPropertyValidator())->validate($candidate, 0, []) !== []) {
            self::reject(ViolationCode::Constraint);
        }
        AuthoringLogic::describe($native);

        return $native;
    }

    private static function rootCondition(stdClass $node, array $fields, mixed $existing): array
    {
        if ($node->kind === 'group') {
            return self::condition($node, $fields, $existing);
        }
        // The native editor reads root.children, even though the validator also accepts a bare leaf.
        $wrapped = is_array($existing) && in_array($existing['operatorIdentifier'] ?? null, ['and', 'or'], true)
            && is_array($existing['children'] ?? null) && count($existing['children']) === 1;
        $group = [
            'operatorIdentifier' => $wrapped ? $existing['operatorIdentifier'] : 'and',
            'children' => [self::condition($node, $fields, $wrapped ? $existing['children'][0] : $existing)],
        ];
        if ($wrapped && array_key_exists('identifier', $existing)) {
            $group['identifier'] = $existing['identifier'];
        }

        return $group;
    }

    private static function condition(stdClass $node, array $fields, mixed $existing): array
    {
        if ($node->kind === 'group') {
            $group = ['operatorIdentifier' => $node->operator, 'children' => []];
            if (is_array($existing) && array_key_exists('children', $existing) && array_key_exists('identifier', $existing)) {
                $group['identifier'] = $existing['identifier'];
            }
            foreach ($node->children as $index => $child) {
                $group['children'][] = self::condition($child, $fields, $existing['children'][$index] ?? null);
            }

            return $group;
        }
        $field = self::field($fields, $node->field_id);
        self::literalField($field, $node->kind);
        $comparator = LogicPropertyValidator::getConditionMapping()[$field['type']]['comparators'][$node->operator] ?? null;
        if (! is_array($comparator) || ($comparator['custom_validation_only'] ?? false)) {
            self::reject(ViolationCode::Unsupported);
        }
        $value = [
            'property_meta' => ['id' => $field['id'], 'type' => $field['type'], 'name' => $field['name']],
            'operator' => $node->operator,
        ];
        if ($node->kind === 'state') {
            if (in_array($node->operator, ['is_checked', 'is_not_checked'], true)) {
                if ($field['type'] !== 'checkbox' || $comparator !== []) {
                    self::reject(ViolationCode::Unsupported);
                }
            } else {
                if (($comparator['expected_type'] ?? null) !== 'boolean' || ($comparator['format']['values'] ?? null) !== [true]) {
                    self::reject(ViolationCode::Unsupported);
                }
                $value['value'] = true;
            }
        } else {
            $expected = in_array($node->kind, ['number', 'length'], true) ? 'number' : 'string';
            if (($comparator['expected_type'] ?? null) !== $expected) {
                self::reject(ViolationCode::Unsupported);
            }
            $value['value'] = $node->kind === 'option' ? self::option($field, $node->option_id) : $node->value;
        }
        $identifier = $field['id'];
        if (is_array($existing) && ($existing['value']['property_meta']['id'] ?? null) === $field['id']
            && ($existing['value']['property_meta']['type'] ?? null) === $field['type']) {
            if (is_string($existing['identifier'] ?? null)) {
                $identifier = $existing['identifier'];
            }
            if (! array_key_exists('name', $existing['value']['property_meta'])) {
                unset($value['property_meta']['name']);
            }
        }

        return ['identifier' => $identifier, 'value' => $value];
    }

    private static function setValue(stdClass $value, array $target, array $fields): array
    {
        if (! in_array($target['type'], array_intersect(DraftSchemas::FIELD_TYPES, FormLogicValueResolver::TARGET_TYPES), true)) {
            self::reject(ViolationCode::Unsupported);
        }
        if ($value->kind === 'field') {
            $source = self::field($fields, $value->field_id);
            if ($source['id'] === $target['id'] || $source['type'] !== $target['type']) {
                self::reject(ViolationCode::Field);
            }
            if ($target['type'] === 'date') {
                self::literalField($source, 'date');
                self::literalField($target, 'date');
            }
            if ($target['type'] === 'select') {
                $sourceOptions = self::options($source);
                $targetOptions = self::options($target);
                if (($source['allow_creation'] ?? false) || ($source['allow_other'] ?? false)
                    || array_diff(array_column($sourceOptions, 'name'), array_column($targetOptions, 'name')) !== []) {
                    self::reject(ViolationCode::Field);
                }
            }

            return ['source' => 'field', 'fieldId' => $source['id']];
        }
        self::literalField($target, $value->kind);
        $literal = $value->kind === 'option' ? self::option($target, $value->option_id) : $value->value;
        if (is_string($literal) && trim($literal) === '') {
            self::reject(ViolationCode::Constraint);
        }

        return ['source' => 'literal', 'value' => $literal];
    }

    private static function field(array $fields, string $id): array
    {
        $field = $fields[$id] ?? null;
        if (! is_array($field) || ($field['id'] ?? null) !== $id || ! is_string($field['name'] ?? null)) {
            self::reject(ViolationCode::Field);
        }
        $definition = FieldDefinition::fromStored($field);
        if ($definition->secret) {
            throw new ContractViolation(ErrorCode::Forbidden);
        }
        if ($definition->uploads || ! in_array($definition->type, [...DraftSchemas::FIELD_TYPES, 'computed', 'nf-divider', 'nf-page-break'], true)) {
            self::reject(ViolationCode::Unsupported);
        }

        return $field;
    }

    private static function literalField(array $field, string $kind): void
    {
        $types = match ($kind) {
            'text' => ['text', 'email', 'phone_number', 'url', 'computed'],
            'number' => ['number', 'computed'],
            'date' => ['date'],
            'option' => ['select'],
            'state' => [...DraftSchemas::FIELD_TYPES, 'computed'],
            'length' => ['text', 'email', 'phone_number', 'url', 'number'],
            default => [],
        };
        if (! in_array($field['type'], $types, true)) {
            self::reject(ViolationCode::Field);
        }
        if ($field['type'] === 'date' && (($field['with_time'] ?? false) || ($field['time_only'] ?? false) || ($field['date_range'] ?? false))) {
            self::reject(ViolationCode::Unsupported);
        }
    }

    private static function option(array $field, string $id): string
    {
        foreach (self::options($field) as $option) {
            if ($option['id'] === $id) {
                self::literalText($option['name']);

                return $option['name'];
            }
        }
        self::reject(ViolationCode::Field);
    }

    private static function options(array $field): array
    {
        $options = $field['select']['options'] ?? null;
        if (! is_array($options) || ! array_is_list($options) || $options === []) {
            self::reject(ViolationCode::Field);
        }
        $ids = $names = [];
        foreach ($options as $option) {
            if (! is_string($option['id'] ?? null) || ! is_string($option['name'] ?? null)
                || trim($option['name']) === '' || mb_strlen($option['name']) > DraftSchemas::LOGIC_TEXT) {
                self::reject(ViolationCode::Field);
            }
            if (isset($ids[$option['id']]) || isset($names[$option['name']])) {
                self::reject(ViolationCode::Duplicate);
            }
            $ids[$option['id']] = $names[$option['name']] = true;
        }

        return $options;
    }

    private static function literalText(string $value): void
    {
        if (stripos($value, 'mention-field-id') !== false || ComputedFieldResolver::extractDependencies($value) !== []) {
            self::reject(ViolationCode::Unsupported);
        }
    }

    private static function visit(stdClass $node, callable $callback): void
    {
        $callback($node);
        if ($node->kind === 'group') {
            foreach ($node->children as $child) {
                self::visit($child, $callback);
            }
        }
    }

    private static function reject(ViolationCode $code): never
    {
        throw ContractViolation::at(ErrorCode::InvalidInput, '$.logic', $code);
    }
}
